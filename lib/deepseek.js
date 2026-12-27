'use strict';

/* =========================================================
   منهاج — مزوّد DeepSeek API
   يستخدم واجهة Chat Completions المتوافقة مع OpenAI.
   ========================================================= */

const { fetch: longFetch, Agent } = require('undici');

const BASE_URL = String(process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '');
const API_KEY = String(process.env.DEEPSEEK_API_KEY || '').trim();
const TEXT_MODEL = String(process.env.DEEPSEEK_MODEL || 'deepseek-v4-pro').trim();
const VISION_MODEL = String(process.env.DEEPSEEK_VISION_MODEL || 'deepseek-flash').trim();
const SVG_MODEL = String(process.env.DEEPSEEK_SVG_MODEL || TEXT_MODEL).trim();
const REVIEW_MODEL = String(process.env.DEEPSEEK_REVIEW_MODEL || '').trim();
const TIMEOUT_MS = positiveInt(process.env.DEEPSEEK_TIMEOUT_MS, 600000);
const MAX_OUTPUT_TOKENS = positiveInt(process.env.DEEPSEEK_MAX_OUTPUT_TOKENS, 8192);
const THINK = process.env.DEEPSEEK_THINK === '1';

// DeepSeek قد يستغرق وقتًا في معالجة الطلب؛ لا نستخدم مهلة fetch الافتراضية (5 دقائق).
const API_AGENT = new Agent({
  headersTimeout: Math.max(TIMEOUT_MS, 900000) + 60000,
  bodyTimeout: Math.max(TIMEOUT_MS, 900000) + 60000,
  connectTimeout: 15000
});

class DeepSeekError extends Error {
  constructor(message, code, status) {
    super(message);
    this.name = 'DeepSeekError';
    this.code = code || 'DEEPSEEK_ERROR';
    this.status = status || 502;
  }
}

function positiveInt(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function isConfigured() {
  return !!(BASE_URL && API_KEY && TEXT_MODEL);
}

function apiKeyOrThrow() {
  if (!API_KEY) {
    throw new DeepSeekError(
      'مفتاح DeepSeek API غير مضبوط. أضف DEEPSEEK_API_KEY إلى ملف .env ثم أعد تشغيل الخادم.',
      'DEEPSEEK_KEY_MISSING',
      503
    );
  }
}

function extractError(data, fallback) {
  if (data && data.error) {
    if (typeof data.error === 'string') return data.error;
    if (data.error.message) return String(data.error.message);
  }
  if (data && data.message) return String(data.message);
  return fallback || '';
}

async function listModels(timeoutMs) {
  apiKeyOrThrow();
  let res;
  try {
    res = await longFetch(BASE_URL + '/models', {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: 'Bearer ' + API_KEY
      },
      signal: AbortSignal.timeout(timeoutMs || 15000),
      dispatcher: API_AGENT
    });
  } catch (err) {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new DeepSeekError('انتهت مهلة الاتصال بخدمة DeepSeek.', 'DEEPSEEK_TIMEOUT', 504);
    }
    throw new DeepSeekError('تعذّر الاتصال بخدمة DeepSeek.', 'DEEPSEEK_UNREACHABLE', 503);
  }
  let data = null;
  try { data = await res.json(); } catch (err) { data = null; }
  if (!res.ok) {
    const detail = extractError(data, '');
    if (res.status === 401) throw new DeepSeekError('مفتاح DeepSeek API غير صالح أو منتهي.', 'DEEPSEEK_AUTH', 401);
    if (res.status === 402) throw new DeepSeekError('رصيد حساب DeepSeek غير كافٍ.', 'DEEPSEEK_BALANCE', 402);
    if (res.status === 429) throw new DeepSeekError('تم تجاوز حد طلبات DeepSeek؛ حاول بعد قليل.', 'DEEPSEEK_RATE_LIMIT', 429);
    throw new DeepSeekError('فشل الاتصال بخدمة DeepSeek' + (detail ? ': ' + detail.slice(0, 200) : ''), 'DEEPSEEK_REQUEST_FAILED', res.status >= 500 ? 503 : res.status);
  }
  return (data && Array.isArray(data.data) ? data.data : []).map(function (model) {
    return String(model.id || model.name || '');
  }).filter(Boolean);
}

async function status(timeoutMs) {
  const base = {
    provider: 'deepseek',
    baseUrl: BASE_URL,
    configured: isConfigured(),
    model: TEXT_MODEL,
    visionModel: VISION_MODEL,
    svgModel: SVG_MODEL,
    reviewModel: REVIEW_MODEL,
    models: [],
    online: false,
    ready: false,
    visionReady: false,
    reviewReady: false,
    started: false
  };
  if (!isConfigured()) {
    return Object.assign(base, {
      error: API_KEY
        ? 'إعدادات DeepSeek غير مكتملة.'
        : 'مفتاح DeepSeek API غير مضبوط. أضف DEEPSEEK_API_KEY إلى ملف .env.'
    });
  }
  try {
    const models = await listModels(timeoutMs || 5000);
    return Object.assign(base, {
      online: true,
      models: models,
      ready: models.indexOf(TEXT_MODEL) !== -1,
      visionReady: models.indexOf(VISION_MODEL) !== -1,
      reviewReady: REVIEW_MODEL ? models.indexOf(REVIEW_MODEL) !== -1 : false
    });
  } catch (err) {
    return Object.assign(base, {
      error: err && err.message ? err.message : 'تعذّر الاتصال بخدمة DeepSeek.'
    });
  }
}

async function ensureRunning() {
  // لا توجد خدمة محلية نبدأها؛ DeepSeek مزوّد سحابي.
  return status(5000);
}

function chatBody(model, messages, options) {
  const opts = options || {};
  const body = {
    model: model,
    messages: messages,
    stream: false,
    temperature: opts.temperature === undefined ? 0.35 : opts.temperature,
    max_tokens: positiveInt(opts.maxOutputTokens, MAX_OUTPUT_TOKENS)
  };
  if (!THINK) body.thinking = { type: 'disabled' };
  if (opts.format === 'json' || opts.responseMimeType === 'application/json') {
    body.response_format = { type: 'json_object' };
  }
  if (opts.topP !== undefined) body.top_p = opts.topP;
  return body;
}

async function chatRaw(model, messages, options) {
  apiKeyOrThrow();
  const opts = options || {};
  const timeoutMs = positiveInt(opts.timeoutMs, TIMEOUT_MS);
  let res;
  try {
    res = await longFetch(BASE_URL + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: 'Bearer ' + API_KEY
      },
      body: JSON.stringify(chatBody(model, messages, opts)),
      signal: AbortSignal.timeout(timeoutMs),
      dispatcher: API_AGENT
    });
  } catch (err) {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new DeepSeekError('انتهت مهلة انتظار DeepSeek. حاول مرة أخرى.', 'DEEPSEEK_TIMEOUT', 504);
    }
    const cause = err && err.cause;
    const code = cause && (cause.code || cause.errno);
    throw new DeepSeekError(
      'تعذّر الاتصال بخدمة DeepSeek' + (code ? ' (' + code + ')' : '') + '. تحقق من الإنترنت والمفتاح.',
      'DEEPSEEK_UNREACHABLE',
      503
    );
  }

  let data = null;
  try { data = await res.json(); } catch (err) { data = null; }
  if (!res.ok) {
    const detail = extractError(data, '');
    if (res.status === 401) {
      throw new DeepSeekError('مفتاح DeepSeek API غير صالح أو منتهي.', 'DEEPSEEK_AUTH', 401);
    }
    if (res.status === 402) {
      throw new DeepSeekError('رصيد حساب DeepSeek غير كافٍ.', 'DEEPSEEK_BALANCE', 402);
    }
    if (res.status === 429) {
      throw new DeepSeekError('تم تجاوز حد طلبات DeepSeek؛ حاول بعد قليل.', 'DEEPSEEK_RATE_LIMIT', 429);
    }
    if (res.status === 400) {
      throw new DeepSeekError('رفض DeepSeek الطلب: ' + (detail || 'إعدادات الطلب غير صالحة.'), 'DEEPSEEK_BAD_REQUEST', 400);
    }
    throw new DeepSeekError(
      'فشل نموذج DeepSeek (' + res.status + ')' + (detail ? ': ' + detail.slice(0, 300) : ''),
      'DEEPSEEK_REQUEST_FAILED',
      res.status >= 500 ? 503 : res.status
    );
  }

  const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
  const content = choice && choice.message && typeof choice.message.content === 'string' ? choice.message.content : '';
  if (!content.trim()) {
    throw new DeepSeekError('لم يُرجع نموذج DeepSeek أي محتوى.', 'DEEPSEEK_EMPTY', 502);
  }
  const usage = data.usage || {};
  return {
    text: content,
    model: data.model || model,
    finishReason: choice.finish_reason || '',
    timings: {
      model: data.model || model,
      promptEvalCount: usage.prompt_tokens,
      evalCount: usage.completion_tokens,
      durationMs: undefined
    },
    raw: data
  };
}

function chat(model, messages, options) {
  return chatRaw(model, messages, options);
}

function toDeepSeekContent(parts) {
  const content = [];
  for (const part of parts || []) {
    if (!part) continue;
    if (part.inlineData && part.inlineData.data) {
      const mime = part.inlineData.mimeType || 'image/png';
      content.push({
        type: 'image_url',
        image_url: {
          url: 'data:' + mime + ';base64,' + part.inlineData.data,
          detail: 'high'
        }
      });
    } else if (part.text !== undefined && part.text !== null) {
      content.push({ type: 'text', text: String(part.text) });
    }
  }
  return content;
}

function chatFromParts(parts, options) {
  const opts = options || {};
  const hasImages = Array.isArray(parts) && parts.some(function (part) {
    return part && part.inlineData && part.inlineData.data;
  });
  const model = opts.model || (hasImages ? VISION_MODEL : TEXT_MODEL);
  const messages = [];
  if (opts.systemPrompt) messages.push({ role: 'system', content: String(opts.systemPrompt) });
  const content = toDeepSeekContent(parts);
  messages.push({ role: 'user', content: content.length === 1 && content[0].type === 'text' ? content[0].text : content });
  return chat(model, messages, opts);
}

module.exports = {
  DeepSeekError: DeepSeekError,
  // اسم قديم للتوافق مع بقية الكود.
  OllamaError: DeepSeekError,
  BASE_URL: BASE_URL,
  textModel: TEXT_MODEL,
  visionModel: VISION_MODEL,
  svgModel: SVG_MODEL,
  reviewModel: REVIEW_MODEL,
  timeoutMs: TIMEOUT_MS,
  maxOutputTokens: MAX_OUTPUT_TOKENS,
  isConfigured: isConfigured,
  listModels: listModels,
  status: status,
  ensureRunning: ensureRunning,
  chat: chat,
  chatFromParts: chatFromParts
};
