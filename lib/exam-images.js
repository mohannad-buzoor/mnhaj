/* =========================================================
   منهاج — جلب الصور وإدراجها في الاختبارات
   المصادر: رسوم SVG يولدها DeepSeek، صور من كتب PDF المحلية،
   وصور Wikimedia Commons. تُخزَّن الصور في data/exam-images.
   ========================================================= */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const sharp = require('sharp');
const examPrompt = require('../assets/js/exam-prompt.js');
const deepseek = require('./deepseek');

const execFileAsync = promisify(execFile);

const IMAGE_DIR = process.env.MINHAJ_IMAGE_DIR || path.join(__dirname, '..', 'data', 'exam-images');
const BOOKS_DIR = process.env.MINHAJI_DIR || path.join(process.env.USERPROFILE || '', 'Downloads', 'منهاجي');
const BOOK_CATALOG_PATH = path.join(__dirname, '..', 'scripts', 'minhaji-catalog-selected.json');
const BOOK_SCRIPT_PATH = path.join(__dirname, '..', 'scripts', 'book-image-search.py');
const BOOK_SCOPE_SCRIPT_PATH = path.join(__dirname, '..', 'scripts', 'book-toc.py');
const MAX_IMAGE_DIMENSION = 1000;
const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const MAX_SVG_LENGTH = 80000;
const IMAGE_MODEL_TIMEOUT_MS = 900000;
const NETWORK_TIMEOUT_MS = 60000;

const ALLOWED_LICENSES = new Set(['cc0', 'pdm', 'by', 'by-sa']);
const SUBJECT_ALIAS_GROUPS = [
  ['اللغة العربية', 'العربية لغتي'],
  ['الحاسوب', 'المهارات الرقمية'],
  ['التربية الوطنية', 'التربية الوطنية والمدنية'],
  ['الأحياء', 'العلوم الحياتية'],
  ['الاجتماعيات', 'الدراسات الاجتماعية'],
  ['الرياض أطفال', 'كتب رياض أطفال'],
  ['رياض الأطفال', 'كتب رياض أطفال'],
  ['الفنون', 'التربية الفنية'],
  ['التربية البدنية', 'التربية الرياضية'],
  ['التربية الدينية', 'التربية الإسلامية'],
  ['علم النفس', 'علوم النفس والاجتماع']
].map(function (group) { return group.map(normalizeArabic); });

class ImageResolveError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ImageResolveError';
  }
}

function normalizeArabic(value) {
  return String(value === undefined || value === null ? '' : value)
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function subjectTokens(value) {
  return normalizeArabic(value).split(' ').map(function (token) {
    let t = token.replace(/^و/, '');
    t = t.replace(/^ال/, '');
    return t;
  }).filter(function (token) {
    return token && token.length > 1 && ['لغه', 'لغتي', 'ماده', 'كتاب', 'تربيه'].indexOf(token) === -1;
  });
}

function ensureImageDir() {
  fs.mkdirSync(IMAGE_DIR, { recursive: true });
}

function isImageId(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
}

function extensionForMime(mime) {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/jpeg') return 'jpg';
  return '';
}

function readStoredImage(image) {
  if (!image || !isImageId(image.id)) return null;
  const ext = extensionForMime(image.mime);
  if (!ext) return null;
  try {
    return fs.readFileSync(path.join(IMAGE_DIR, image.id + '.' + ext));
  } catch (err) {
    return null;
  }
}

function dataUrlFor(buffer, mime) {
  return 'data:' + mime + ';base64,' + buffer.toString('base64');
}

async function saveImageBuffer(buffer, options) {
  const opts = options || {};
  ensureImageDir();

  let pipeline = sharp(buffer, { density: 144 }).rotate();
  pipeline = pipeline.resize({
    width: MAX_IMAGE_DIMENSION,
    height: MAX_IMAGE_DIMENSION,
    fit: 'inside',
    withoutEnlargement: true
  }).flatten({ background: '#ffffff' });

  if (opts.preferPng) pipeline = pipeline.png({ compressionLevel: 9 });
  else pipeline = pipeline.jpeg({ quality: 86, mozjpeg: true });

  const result = await pipeline.toBuffer({ resolveWithObject: true });
  const ext = opts.preferPng ? 'png' : 'jpg';
  const mime = opts.preferPng ? 'image/png' : 'image/jpeg';
  const id = crypto.randomUUID();
  fs.writeFileSync(path.join(IMAGE_DIR, id + '.' + ext), result.data);

  return {
    id: id,
    mime: mime,
    width: result.info.width,
    height: result.info.height,
    buffer: result.data,
    fileName: id + '.' + ext
  };
}

function stripCodeFence(value) {
  return String(value || '')
    .trim()
    .replace(/^```(?:json|svg|xml)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function extractJson(value) {
  const text = stripCodeFence(value);
  const start = text.indexOf('{');
  if (start === -1) throw new ImageResolveError('تعذر قراءة استجابة اختيار الصورة.');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') { inString = true; continue; }
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return JSON.parse(text.slice(start, i + 1));
    }
  }
  throw new ImageResolveError('تعذر قراءة استجابة اختيار الصورة.');
}

function parseVisionJson(value) {
  try {
    return extractJson(value);
  } catch (err) {
    const text = String(value || '');
    const foundMatch = text.match(/"found"\s*:\s*(true|false)/i);
    if (!foundMatch) throw err;
    if (/false/i.test(foundMatch[1])) return { found: false };
    const pageMatch = text.match(/"page"\s*:\s*(\d+)/i);
    const bboxMatch = text.match(/"bbox"\s*:\s*\[([^\]]+)\]/i);
    if (!pageMatch || !bboxMatch) throw err;
    const bbox = bboxMatch[1].split(',').map(function (part) { return Number(part.trim()); });
    return { found: true, page: Number(pageMatch[1]), bbox: bbox };
  }
}

function extractSvg(value) {
  let text = stripCodeFence(value);
  const lower = text.toLowerCase();
  const start = lower.indexOf('<svg');
  const end = lower.lastIndexOf('</svg>');
  if (start === -1 || end === -1) throw new ImageResolveError('لم يعرض نموذج الرسم كود SVG صالحًا.');
  return text.slice(start, end + 6);
}

function validateSvg(svg) {
  if (!svg || svg.length > MAX_SVG_LENGTH) throw new ImageResolveError('كود الرسم كبير جدًا أو فارغ.');
  if (!/^<svg[\s>]/i.test(svg)) throw new ImageResolveError('الرسم ليس محتوى SVG صالحًا.');
  if (/<\s*(?:script|foreignobject|image|iframe|object|embed|audio|video)\b/i.test(svg)) {
    throw new ImageResolveError('يحتوي الرسم على عنصر غير مسموح.');
  }
  if (/\son[a-z]+\s*=/i.test(svg)) throw new ImageResolveError('يحتوي الرسم على حدث غير مسموح.');
  if (/javascript\s*:/i.test(svg)) throw new ImageResolveError('يحتوي الرسم على رابط غير مسموح.');
  if (/\b(?:href|xlink:href)\s*=\s*["'](?!#)/i.test(svg)) {
    throw new ImageResolveError('يحتوي الرسم على رابط خارجي غير مسموح.');
  }
  if (/url\(\s*["']?\s*https?:/i.test(svg)) throw new ImageResolveError('يحتوي الرسم على مورد خارجي غير مسموح.');
  if (!/^<svg[^>]*\bxmlns\s*=/i.test(svg)) {
    svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

async function callDeepSeekModel(parts, options) {
  const opts = options || {};
  let response = null;
  try {
    response = await deepseek.chatFromParts(parts, opts);
    const parsed = typeof opts.parse === 'function' ? opts.parse(response.text) : response.text;
    return { value: parsed, text: response.text, modelUsed: response.model, finishReason: response.finishReason };
  } catch (err) {
    if (response && typeof opts.parse === 'function') {
      console.warn('[exam-image] model=' + (response.model || 'local') + ' parse failed: ' +
        String(response.text || '').replace(/\s+/g, ' ').slice(0, 600));
    }
    console.warn('[exam-image] DeepSeek model failed: ' + String(err && err.message ? err.message : err).slice(0, 300));
    throw err;
  }
}

function aspectRatio(aspect) {
  const parts = String(aspect || '4:3').split(':').map(Number);
  const ratioW = Number.isFinite(parts[0]) && parts[0] > 0 ? parts[0] : 4;
  const ratioH = Number.isFinite(parts[1]) && parts[1] > 0 ? parts[1] : 3;
  return ratioW / ratioH;
}

// A4 content area after the same 1.27 cm margins used by the Word exporter, and the
// maximum image height the exporter allows (360 px at 96 dpi = 9.525 cm).
const A4_CONTENT_WIDTH_CM = 18.46;
const IMAGE_MAX_HEIGHT_CM = 9.525;
const IMAGE_PRINT_DPI = 200;

function printBoxForImage(image) {
  const ratio = aspectRatio(image && image.aspect);
  const widthPercent = Math.min(85, Math.max(30, Number(image && image.widthPercent) || 55));
  let widthCm = A4_CONTENT_WIDTH_CM * widthPercent / 100;
  let heightCm = widthCm / ratio;
  if (heightCm > IMAGE_MAX_HEIGHT_CM) {
    heightCm = IMAGE_MAX_HEIGHT_CM;
    widthCm = heightCm * ratio;
  }
  let widthPx = Math.round(widthCm / 2.54 * IMAGE_PRINT_DPI);
  let heightPx = Math.round(heightCm / 2.54 * IMAGE_PRINT_DPI);
  widthPx = Math.max(240, Math.min(MAX_IMAGE_DIMENSION, widthPx));
  heightPx = Math.max(180, Math.min(MAX_IMAGE_DIMENSION, Math.round(widthPx / ratio)));
  return {
    widthCm: Math.round(widthCm * 100) / 100,
    heightCm: Math.round(heightCm * 100) / 100,
    widthPx: widthPx,
    heightPx: heightPx,
    widthPercent: widthPercent,
    aspect: (image && image.aspect) || '4:3'
  };
}

function printGuidance(print) {
  return [
    'مساحة الطباعة الفعلية على A4 بهوامش 1.27 سم: العرض ' + print.widthCm + ' سم × الارتفاع ' + print.heightCm + ' سم (' + print.widthPercent + '% من عرض المحتوى).',
    'المقاس الرقمي للرسم: ' + print.widthPx + '×' + print.heightPx + ' بكسل (نسبة ' + print.aspect + ').',
    'صمّم العناصر والخطوط بما يناسب الطباعة: لا تجعل أي نص أصغر من 9 نقاط (25 بكسل في هذا المقاس)، واترك هامشًا داخليًا آمنًا 5%، ولا تجعل الرسم مزدحمًا.'
  ].join('\n');
}

function normalizeAiBrief(raw, image, dims, print) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const labels = Array.from(new Set((Array.isArray(source.labels) ? source.labels : [])
    .map(function (label) { return String(label === undefined || label === null ? '' : label).trim().replace(/\s+/g, ' '); })
    .filter(function (label) { return label && label.length <= 100; })))
    .slice(0, 12);
  const renderPrompt = String(
    source.renderPrompt || source.precisePrompt || source.imagePrompt || source.prompt ||
    image.prompt || image.description || ''
  ).trim();
  return {
    goal: String(source.goal || image.goal || image.description || '').trim(),
    visualIdea: String(source.visualIdea || source.summary || '').trim(),
    labels: labels,
    elements: Array.isArray(source.elements) ? source.elements.slice(0, 20) : [],
    layout: String(source.layout || '').trim(),
    writing: String(source.writing || '').trim(),
    renderPrompt: renderPrompt.slice(0, 5000),
    canvas: {
      width: dims.width,
      height: dims.height,
      aspect: image.aspect || '4:3',
      printWidthCm: print.widthCm,
      printHeightCm: print.heightCm,
      widthPercent: print.widthPercent
    }
  };
}

async function createAiImageBrief(image, meta, context, dims, print) {
  const systemPrompt = [
    'أنت مصمم وسائل تعليمية أردنية خبير، ومهمتك الآن التخطيط فقط لا الرسم.',
    'حدد هدف الصورة التعليمي، ثم صف الرسم بدقة شديدة بحيث يمكن تحويله إلى SVG تعليمي واضح.',
    'أعد JSON صالحًا فقط دون أي شرح خارج JSON.',
    'لا تكشف إجابة السؤال في الصورة، ولا تضف عناصر أو نصوصًا لا تخدم الهدف.',
    'الصورة جزء من السؤال: يجب أن تعرض المعطيات اللازمة لحله، لا أن تكون زخرفة.',
    'يجب أن تكون التسميات عربية فصيحة، ويمكن كتابة النصوص العربية فقط داخل الرسم.',
    'التصميم للطباعة على ورق A4 بهوامش ضيقة؛ التزم بمساحة الطباعة والمقاس الرقمي المحددين، واجعل الخطوط والأشكال واضحة عند الحجم المطبوع، ولا تجعل التصميم مزدحمًا.'
  ].join('\n');

  const userPrompt = [
    'المبحث: ' + (meta.subject || ''),
    'الصف: ' + (meta.grade || ''),
    'الفصل الدراسي: ' + (meta.term || ''),
    'السؤال/السياق: ' + String(context || '').slice(0, 1800),
    'هدف الصورة التعليمي: ' + (image.goal || image.description || ''),
    'وصف الصورة المبدئي: ' + (image.description || ''),
    'المطلوب المبدئي: ' + (image.prompt || image.description || ''),
    'التعليق المقترح: ' + (image.caption || ''),
    'المقاس المطلوب: ' + dims.width + '×' + dims.height + ' (نسبة ' + (image.aspect || '4:3') + ')',
    printGuidance(print),
    '',
    'أعد JSON فقط بهذا الشكل:',
    '{',
    '  "goal": "الهدف التعليمي المحدد للصورة",',
    '  "visualIdea": "فكرة الرسم بإيجاز",',
    '  "labels": ["التسميات العربية التي يجب أن تظهر حرفيًا"],',
    '  "elements": [{"name": "اسم العنصر", "shape": "شكله", "position": "موضعه", "details": "تفاصيله"}],',
    '  "layout": "وصف توزيع العناصر والمساحات",',
    '  "writing": "قواعد الكتابة العربية وحجم الخط والمحاذاة",',
    '  "renderPrompt": "وصف عربي دقيق جدًا للرسم يشمل كل العناصر والألوان والمواضع والتسميات، ويصلح لأن يُرسم به SVG"',
    '}',
    '',
    'اجعل renderPrompt دقيقًا وقابلًا للتنفيذ، واذكر أبعاد اللوحة والتسميات حرفيًا. لا ترسم الآن.'
  ].join('\n');

  try {
    const result = await callDeepSeekModel([{ text: userPrompt }], {
      systemPrompt: systemPrompt,
      model: process.env.DEEPSEEK_SVG_MODEL || deepseek.svgModel,
      format: 'json',
      responseMimeType: 'application/json',
      temperature: 0.2,
      maxOutputTokens: 2400,
      timeoutMs: IMAGE_MODEL_TIMEOUT_MS,
      parse: extractJson
    });
    const brief = normalizeAiBrief(result.value, image, dims, print);
    console.log('[exam-image] AI design: ' + (brief.goal || '—') + ' | labels=' + brief.labels.length + ' | print=' + print.widthCm + '×' + print.heightCm + 'cm | prompt=' + brief.renderPrompt.slice(0, 160));
    return brief;
  } catch (err) {
    console.warn('[exam-image] AI design brief failed; falling back to the original prompt: ' + String(err && err.message ? err.message : err).slice(0, 300));
    return normalizeAiBrief({}, image, dims, print);
  }
}

function validateSvgForBrief(svg, dims, labels) {
  const rootMatch = svg.match(/^<svg\b[^>]*>/i);
  if (!rootMatch) throw new ImageResolveError('الرسم ليس SVG صالحًا.');
  const root = rootMatch[0];
  const viewBoxMatch = root.match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
  let width = null;
  let height = null;
  if (viewBoxMatch) {
    const numbers = viewBoxMatch[1].split(/[\s,]+/).map(Number);
    if (numbers.length === 4 && numbers.every(Number.isFinite)) {
      width = numbers[2];
      height = numbers[3];
    }
  }
  if (width === null) {
    const wm = root.match(/\bwidth\s*=\s*["']([0-9.]+)(?:px)?["']/i);
    const hm = root.match(/\bheight\s*=\s*["']([0-9.]+)(?:px)?["']/i);
    if (wm && hm) {
      width = Number(wm[1]);
      height = Number(hm[1]);
    }
  }
  if (!Number.isFinite(width) || !Number.isFinite(height) || Math.abs(width - dims.width) > 1.5 || Math.abs(height - dims.height) > 1.5) {
    throw new ImageResolveError('أبعاد SVG لا تطابق المطلوب (' + dims.width + '×' + dims.height + ').');
  }

  const fontSizes = [];
  const fontRegex = /font-size\s*:\s*([0-9.]+)(?:px)?|<text\b[^>]*\bfont-size\s*=\s*["']([0-9.]+)(?:px)?["']/gi;
  let fontMatch;
  while ((fontMatch = fontRegex.exec(svg))) {
    const size = Number(fontMatch[1] || fontMatch[2]);
    if (Number.isFinite(size)) fontSizes.push(size);
  }
  if (fontSizes.length && Math.min.apply(null, fontSizes) < 22) {
    throw new ImageResolveError('حجم أحد النصوص أصغر من الحد المطبوع الآمن (22 بكسل في مقاس الطباعة)؛ كبّر الخطوط.');
  }

  if (Array.isArray(labels) && labels.length) {
    const textParts = [];
    const textRegex = /<text\b[^>]*>([\s\S]*?)<\/text>/gi;
    let match;
    while ((match = textRegex.exec(svg))) {
      textParts.push(match[1].replace(/<[^>]+>/g, ' '));
    }
    const svgText = normalizeArabic(textParts.join(' '));
    const missing = labels.filter(function (label) {
      const normalized = normalizeArabic(label);
      return normalized.length >= 2 && svgText.indexOf(normalized) === -1;
    });
    if (missing.length) {
      throw new ImageResolveError('الرسم لا يتضمن التسميات المطلوبة: ' + missing.slice(0, 5).join('، ') + '.');
    }
  }
}

async function drawAiSvg(brief, image, meta, context, dims, print) {
  const systemPrompt = [
    'أنت رسام SVG محترف ومسؤول عن دقة الرسم التعليمي.',
    'حوّل مواصفات التصميم إلى كود SVG واحد دقيق، وأعد كود SVG خامًا فقط يبدأ بـ <svg ...> وينتهي بـ </svg> دون شرح أو Markdown.',
    'يجب أن يحتوي <svg> على viewBox="0 0 ' + dims.width + ' ' + dims.height + '" و width="' + dims.width + '" و height="' + dims.height + '".',
    'استخدم عناصر SVG الأساسية فقط: rect وcircle وellipse وline وpolyline وpolygon وpath وtext وg وdefs وmarker وlinearGradient.',
    'لا تستخدم <script> أو <foreignObject> أو <image> أو <iframe> أو <object> أو <embed> أو روابط خارجية أو JavaScript أو animations أو موارد CSS خارجية.',
    'استخدم خلفية بيضاء، ورسومات مسطحة واضحة، وألوانًا هادئة، وتخطيطًا لا يتداخل فيه النص مع العناصر.',
    'الصورة ستُطبع على A4 بهوامش ضيقة؛ التزم بمساحة الطباعة، ولا تجعل أي نص أصغر من 9 نقاط (25 بكسل في هذا المقاس)، واترك هامشًا داخليًا آمنًا، وتأكد من أن القياسات والنسب صحيحة.',
    'يجب كتابة كل تسمية عربية من القائمة الإلزامية حرفيًا داخل <text> مع font-family="Arial, Tahoma, sans-serif" و direction="rtl" و text-anchor="middle" حيث يلزم، وبحجم خط مناسب للطباعة.',
    'لا تضف عنوانًا أو فقرات أو نصوصًا غير مطلوبة، ولا تخرج أي عنصر أو نص عن حدود الـ viewBox.'
  ].join('\n');

  const userPrompt = [
    'المبحث: ' + (meta.subject || ''),
    'الصف: ' + (meta.grade || ''),
    'الفصل الدراسي: ' + (meta.term || ''),
    'السؤال/السياق: ' + String(context || '').slice(0, 1500),
    'الهدف: ' + (brief.goal || image.goal || ''),
    'مواصفات التصميم (JSON):',
    JSON.stringify(brief, null, 2),
    '',
    'التسميات الإلزامية: ' + (brief.labels.length ? brief.labels.join('، ') : 'لا توجد تسميات إلزامية'),
    'المقاس المطلوب: ' + dims.width + '×' + dims.height + ' (نسبة ' + (image.aspect || '4:3') + ')',
    printGuidance(print),
    'استخدم '+ dims.width + '×' + dims.height + ' بدقة. ارسم كل العناصر المطلوبة. أعد كود SVG فقط.'
  ].join('\n');

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const messages = [{ text: userPrompt }];
    if (attempt > 0 && lastError) {
      messages[0].text += '\n\nالمحاولة السابقة رُفضت بسبب: ' + lastError.message + '\nأعد الكود وصحح المشكلة المذكورة.';
    }
    try {
      const result = await callDeepSeekModel(messages, {
        systemPrompt: systemPrompt,
        model: process.env.DEEPSEEK_SVG_MODEL || deepseek.svgModel,
        temperature: 0.2,
        maxOutputTokens: 6000,
        timeoutMs: IMAGE_MODEL_TIMEOUT_MS,
        parse: function (text) {
          const svg = validateSvg(extractSvg(text));
          validateSvgForBrief(svg, dims, brief.labels);
          return svg;
        }
      });
      return result.value;
    } catch (err) {
      lastError = err;
      console.warn('[exam-image] SVG attempt ' + (attempt + 1) + ' rejected: ' + String(err && err.message ? err.message : err).slice(0, 250));
    }
  }
  throw lastError instanceof ImageResolveError ? lastError : new ImageResolveError('تعذر رسم الصورة بدقة.');
}

async function tryAiImage(image, meta, context) {
  const print = printBoxForImage(image);
  const dims = { width: print.widthPx, height: print.heightPx };
  const brief = await createAiImageBrief(image, meta, context, dims, print);
  const svg = await drawAiSvg(brief, image, meta, context, dims, print);
  const stored = await saveImageBuffer(Buffer.from(svg, 'utf8'), { preferPng: true });
  return {
    id: stored.id,
    mime: stored.mime,
    width: stored.width,
    height: stored.height,
    sourceUsed: 'ai_svg',
    attribution: '',
    designPrompt: brief.renderPrompt,
    requiredLabels: brief.labels,
    buffer: stored.buffer
  };
}

async function fetchLimited(url, options) {
  const res = await fetch(url, options);
  const contentLength = Number(res.headers.get('content-length') || 0);
  if (contentLength > MAX_DOWNLOAD_BYTES) throw new ImageResolveError('حجم الصورة كبير جدًا.');
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_DOWNLOAD_BYTES) throw new ImageResolveError('حجم الصورة كبير جدًا.');
  return { res: res, buffer: buffer };
}

function openverseLicenseAllowed(value) {
  const license = String(value || '').toLowerCase().trim();
  if (!license) return false;
  if (license.indexOf('nc') !== -1 || license.indexOf('nd') !== -1) return false;
  return ALLOWED_LICENSES.has(license);
}

function internetAttribution(result) {
  return String(result.attribution || '').trim() ||
    ('Wikimedia Commons: ' + (result.title || '') + ' — ' + (result.creator || '') + ' — CC ' + (result.license || ''));
}

async function chooseBestInternetCandidate(candidates, image, meta, context) {
  if (!candidates.length) return null;
  const parts = [{
    text: [
      'أنت مدقق بصري دقيق لاختيار الصورة الأكثر مطابقة لسؤال اختبار مدرسي.',
      'المبحث: ' + (meta && meta.subject || ''),
      'الصف: ' + (meta && meta.grade || ''),
      'السؤال/السياق: ' + String(context || '').slice(0, 1200),
      'هدف الصورة: ' + (image.goal || ''),
      'الوصف المطلوب: ' + (image.description || ''),
      'افحص كل مرشح بدقة. اختر فقط صورة مطابقة بوضوح للسؤال والهدف. لا تختر صورة غير مناسبة أو غير ذات صلة أو لا تظهر المطلوب.',
      'إذا لم توجد أي صورة مطابقة فاختر 0.'
    ].join('\n')
  }];
  candidates.forEach(function (candidate, index) {
    parts.push({ text: 'المرشح ' + (index + 1) + ': ' + (candidate.result.title || '') + ' — ' + (candidate.result.description || '') });
    parts.push({ inlineData: { mimeType: 'image/png', data: candidate.thumb.toString('base64') } });
  });
  parts.push({ text: 'أعد JSON صالحًا فقط بالشكل {"index":0} إذا لم توجد صورة مطابقة، أو {"index":رقم المرشح الأنسب من 1 إلى ' + candidates.length + '}.' });
  try {
    const result = await deepseek.chatFromParts(parts, {
      model: deepseek.visionModel,
      systemPrompt: 'أنت خبير صارم في اختيار الصور التعليمية. ارفض الصور غير المطابقة وأعد JSON فقط.',
      responseMimeType: 'application/json',
      temperature: 0.05,
      maxOutputTokens: 120,
      timeoutMs: 120000
    });
    const parsed = parseVisionJsonText(result.text);
    const index = Number(parsed && parsed.index);
    if (Number.isInteger(index) && index === 0) return null;
    if (Number.isInteger(index) && index >= 1 && index <= candidates.length) {
      return candidates[index - 1];
    }
  } catch (err) {
    console.warn('[exam-image] internet image selector failed: ' + String(err && err.message ? err.message : err).slice(0, 250));
  }
  return null;
}

async function tryInternetImage(image, meta, context) {
  const queries = [];
  [image.query, image.prompt, image.description].forEach(function (query) {
    const text = String(query || '').trim();
    if (text && queries.indexOf(text) === -1) queries.push(text);
  });
  if (!queries.length) throw new ImageResolveError('لا توجد عبارة بحث لصورة الإنترنت.');

  const candidates = [];
  let lastError = null;
  for (const query of queries.slice(0, 2)) {
    if (candidates.length >= 6) break;
    try {
      const url = 'https://api.openverse.org/v1/images/?q=' + encodeURIComponent(query) +
        '&page_size=12&source=wikimedia';
      const response = await fetch(url, {
        headers: { 'User-Agent': 'MinhajExamTool/1.0 (educational image sourcing)' },
        signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS)
      });
      if (!response.ok) throw new ImageResolveError('تعذر البحث عن صورة من الإنترنت (' + response.status + ').');
      const data = await response.json();
      const results = Array.isArray(data.results) ? data.results : [];
      for (const result of results) {
        if (candidates.length >= 6) break;
        if (result.source !== 'wikimedia' && result.provider !== 'wikimedia') continue;
        if (!openverseLicenseAllowed(result.license)) continue;
        if (!result.url) continue;
        try {
          const fetched = await fetchLimited(result.url.split('?')[0], {
            headers: { 'User-Agent': 'MinhajExamTool/1.0 (educational image sourcing)' },
            signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS)
          });
          const type = String(fetched.res.headers.get('content-type') || '').toLowerCase();
          if (!/^image\//.test(type)) continue;
          let thumb;
          try {
            thumb = await sharp(fetched.buffer, { density: 96 }).rotate()
              .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
              .png().toBuffer();
          } catch (err) {
            continue;
          }
          const preferPng = /svg|png/.test(type) || result.filetype === 'svg' || result.filetype === 'png';
          candidates.push({
            result: result,
            buffer: fetched.buffer,
            preferPng: preferPng,
            attribution: internetAttribution(result),
            thumb: thumb
          });
        } catch (err) {
          lastError = err;
        }
      }
    } catch (err) {
      lastError = err;
    }
  }

  if (!candidates.length) {
    throw lastError instanceof ImageResolveError ? lastError : new ImageResolveError('لم يتم العثور على صورة مناسبة من الإنترنت.');
  }
  const chosen = await chooseBestInternetCandidate(candidates, image, meta, context);
  if (!chosen) {
    throw new ImageResolveError('لم يتم العثور على صورة من الإنترنت مطابقة للسؤال.');
  }
  try {
    const stored = await saveImageBuffer(chosen.buffer, { preferPng: chosen.preferPng });
    return {
      id: stored.id,
      mime: stored.mime,
      width: stored.width,
      height: stored.height,
      sourceUsed: 'wikimedia',
      sourceUrl: chosen.result.url,
      sourceTitle: chosen.result.title || '',
      attribution: chosen.attribution,
      buffer: stored.buffer
    };
  } catch (err) {
    throw new ImageResolveError('تعذر حفظ الصورة المختارة من الإنترنت.');
  }
}

let catalogCache = null;

function loadCatalog() {
  if (catalogCache) return catalogCache;
  try {
    const raw = JSON.parse(fs.readFileSync(BOOK_CATALOG_PATH, 'utf8'));
    catalogCache = raw.files || [];
    return catalogCache;
  } catch (err) {
    console.warn('[exam-image] book catalog unavailable:', err.message);
    catalogCache = [];
    return catalogCache;
  }
}

function resolveGradeFolder(metaGrade) {
  let metaNorm = normalizeArabic(metaGrade);
  if (!metaNorm) return null;
  let directories = [];
  try {
    directories = fs.readdirSync(BOOKS_DIR, { withFileTypes: true })
      .filter(function (entry) { return entry.isDirectory(); })
      .map(function (entry) { return entry.name; });
  } catch (err) {
    return null;
  }

  const numberWords = {
    '1': 'الاول', '2': 'الثاني', '3': 'الثالث', '4': 'الرابع', '5': 'الخامس',
    '6': 'السادس', '7': 'السابع', '8': 'الثامن', '9': 'التاسع', '10': 'العاشر',
    '11': 'الحادي عشر', '12': 'الثاني عشر'
  };
  const numeric = metaNorm.match(/(?:^|\s)(1[0-2]|[1-9])(?:\s|$)/);
  if (numeric && numberWords[numeric[1]]) metaNorm += ' ' + numberWords[numeric[1]];
  if (/روضه|روضة|رياض/.test(metaNorm)) metaNorm += ' رياض الاطفال';

  let best = null;
  directories.forEach(function (folderName) {
    let token = normalizeArabic(folderName);
    if (token.startsWith('الصف ')) token = token.slice('الصف '.length);
    if (!token) return;
    if (metaNorm.indexOf(token) !== -1) {
      if (!best || token.length > best.token.length) best = { name: folderName, token: token };
    }
  });
  return best ? best.name : null;
}

function subjectScore(metaSubject, subjectName) {
  const metaNorm = normalizeArabic(metaSubject);
  const nameNorm = normalizeArabic(subjectName);
  if (!metaNorm || !nameNorm) return 0;
  if (metaNorm === nameNorm) return 1000;

  for (const group of SUBJECT_ALIAS_GROUPS) {
    if (group.indexOf(metaNorm) !== -1 && group.indexOf(nameNorm) !== -1) return 900;
  }
  if (nameNorm.indexOf(metaNorm) !== -1 || metaNorm.indexOf(nameNorm) !== -1) return 600;

  const metaTokens = subjectTokens(metaSubject);
  const nameTokens = subjectTokens(subjectName);
  let overlap = 0;
  metaTokens.forEach(function (token) {
    if (nameTokens.indexOf(token) !== -1) overlap += 1;
  });
  return overlap ? overlap * 120 : 0;
}

function chooseBooks(meta, image) {
  const gradeFolder = resolveGradeFolder(meta.grade);
  if (!gradeFolder) return [];
  const gradeFiles = loadCatalog().filter(function (file) { return file.grade === gradeFolder; });
  if (!gradeFiles.length) return [];

  const subjectNames = [];
  gradeFiles.forEach(function (file) {
    if (file.subjectName && subjectNames.indexOf(file.subjectName) === -1) subjectNames.push(file.subjectName);
  });
  let bestScore = 0;
  const chosenSubjects = [];
  subjectNames.forEach(function (name) {
    const score = subjectScore(meta.subject, name);
    if (score > bestScore) {
      bestScore = score;
      chosenSubjects.length = 0;
      chosenSubjects.push(name);
    } else if (score === bestScore && score > 0) {
      chosenSubjects.push(name);
    }
  });
  if (!chosenSubjects.length) return [];

  let files = gradeFiles.filter(function (file) { return chosenSubjects.indexOf(file.subjectName) !== -1; });
  if (image && image.bookTitle) {
    const wanted = normalizeArabic(image.bookTitle);
    const matching = files.filter(function (file) {
      return normalizeArabic(file.title).indexOf(wanted) !== -1 || wanted.indexOf(normalizeArabic(file.title)) !== -1;
    });
    if (matching.length) files = matching;
  }

  const termNorm = normalizeArabic(meta.term || '');
  const termPhrase = termNorm ? 'الفصل ' + termNorm : '';

  function typeRank(file) {
    const text = normalizeArabic((file.title || '') + ' ' + (file.categoryLabels || []).join(' '));
    if (text.indexOf('كتاب الطالب') !== -1) return 0;
    if (text.indexOf('كتاب الانشطه') !== -1 || text.indexOf('كتاب التمارين') !== -1 || text.indexOf('تمارين') !== -1) return 1;
    if (text.indexOf('دليل المعلم') !== -1) return 3;
    return 2;
  }

  let ranked = files.map(function (file) {
    const text = normalizeArabic((file.title || '') + ' ' + (file.categoryLabels || []).join(' '));
    const termRank = termNorm && text.indexOf(termPhrase) === -1 ? 1 : 0;
    return {
      file: file,
      path: path.join(BOOKS_DIR, ...(file.subjectPath || []), file.title + '.pdf'),
      title: file.title,
      termRank: termRank,
      typeRank: typeRank(file)
    };
  }).filter(function (item) {
    return fs.existsSync(item.path);
  });

  if (termNorm) {
    const termMatches = ranked.filter(function (item) { return item.termRank === 0; });
    if (termMatches.length) ranked = termMatches;
  }

  ranked.sort(function (a, b) {
    if (termNorm) {
      if (a.termRank !== b.termRank) return a.termRank - b.termRank;
    }
    if (a.typeRank !== b.typeRank) return a.typeRank - b.typeRank;
    return normalizeArabic(a.title).localeCompare(normalizeArabic(b.title));
  });

  return ranked.slice(0, 4).map(function (item) {
    return { path: item.path, title: item.title };
  });
}

function pythonExecutable() {
  if (process.env.MINHAJ_PYTHON) return process.env.MINHAJ_PYTHON;
  const home = process.env.USERPROFILE || '';
  if (home) {
    const bundled = path.join(home, '.dsh', 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe');
    if (fs.existsSync(bundled)) return bundled;
  }
  return 'python';
}

async function runBookSearch(books, terms) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minhaj-book-'));
  const inputPath = path.join(tempDir, 'input.json');
  fs.writeFileSync(inputPath, JSON.stringify({
    books: books,
    terms: terms,
    outDir: tempDir,
    maxPages: 2,
    pageScale: 1.6
  }), 'utf8');

  try {
    const result = await execFileAsync(pythonExecutable(), [BOOK_SCRIPT_PATH, '--input', inputPath], {
      timeout: 150000,
      maxBuffer: 12 * 1024 * 1024,
      env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' })
    });
    const stdout = String(result.stdout || '').trim();
    let parsed = null;
    try {
      parsed = JSON.parse(stdout);
    } catch (err) {
      throw new ImageResolveError('تعذر قراءة نتيجة البحث في الكتاب.');
    }
    if (!parsed || parsed.ok === false) {
      throw new ImageResolveError(parsed && parsed.error ? parsed.error : 'تعذر البحث في ملفات الكتاب.');
    }
    return { candidates: parsed.candidates || [], tempDir: tempDir };
  } catch (err) {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (cleanupError) { /* تجاهل */ }
    if (err && err.code === 'ENOENT') throw new ImageResolveError('Python غير متاح لاستخراج صور الكتاب.');
    throw err instanceof ImageResolveError ? err : new ImageResolveError('تعذر البحث في الكتاب: ' + String(err && err.message || err).slice(0, 200));
  }
}

async function visionFindFigure(candidates, image, context, meta) {
  const parts = [
    {
      text: [
        'أنت خبير في اختيار الرسوم التوضيحية من كتب المناهج الأردنية.',
        'سترى صورًا لصفحات من كتاب مدرسي. اختر الصفحة والرسم الأنسب للطلب التالي، ثم أعطني إحداثيات الرسم.',
        'المطلوب: ' + (image.description || ''),
        'هدف الصورة التعليمي: ' + (image.goal || ''),
        'عبارة البحث: ' + (image.query || ''),
        'المبحث: ' + (meta.subject || ''),
        'الصف: ' + (meta.grade || ''),
        'الفصل الدراسي: ' + (meta.term || ''),
        'سياق السؤال: ' + String(context || '').slice(0, 1200),
        'إن لم يوجد رسم مطابق فقل found=false. لا تختر رسمًا غير ذي صلة. يجب أن يحيط الإطار بالرسم وتسمياته فقط، وتجنب النص الطويل.'
      ].join('\n')
    }
  ];

  candidates.forEach(function (candidate, index) {
    parts.push({ text: 'الصورة ' + (index + 1) + ': صفحة ' + candidate.pageLabel + ' من كتاب ' + candidate.bookTitle + '.' });
    const buffer = fs.readFileSync(candidate.pageImage);
    parts.push({ inlineData: { mimeType: 'image/png', data: buffer.toString('base64') } });
  });

  parts.push({
    text: [
      'أعد JSON فقط بهذا الشكل:',
      '{"found":true,"page":رقم الصورة من 1,"bbox":[x1,y1,x2,y2]}',
      'أو {"found":false}.',
      'الإحداثيات من 0 إلى 1000 نسبة إلى عرض الصورة وارتفاعها، والإطار يجب أن يحيط بالرسم وتسمياته مع تجنب فقرات النص الطويلة. لا تكتب أي شرح خارج JSON.'
    ].join('\n')
  });

  const result = await callDeepSeekModel(parts, {
    systemPrompt: 'أنت مساعد دقيق لاختيار الرسوم التوضيحية من كتب المنهاج الأردني. لا تختر صورة غير مناسبة، وأعد JSON صالحًا فقط.',
    model: deepseek.visionModel,
    responseMimeType: 'application/json',
    temperature: 0.1,
    maxOutputTokens: 2048,
    timeoutMs: IMAGE_MODEL_TIMEOUT_MS,
    parse: parseVisionJson
  });

  const data = result.value;
  if (!data || data.found === false) throw new ImageResolveError('لم يُعثر على رسم مناسب في صفحات الكتاب.');
  const pageIndex = Number(data.page);
  if (!Number.isInteger(pageIndex) || pageIndex < 1 || pageIndex > candidates.length) {
    throw new ImageResolveError('اختار النموذج صفحة غير صالحة.');
  }
  const bbox = Array.isArray(data.bbox) ? data.bbox.map(Number) : null;
  if (!bbox || bbox.length !== 4 || bbox.some(function (value) { return !Number.isFinite(value); }) || bbox[0] < 0 || bbox[1] < 0 || bbox[2] <= bbox[0] || bbox[3] <= bbox[1] || bbox[2] > 1000 || bbox[3] > 1000) {
    throw new ImageResolveError('إحداثيات الرسم غير صالحة.');
  }
  return {
    candidate: candidates[pageIndex - 1],
    bbox: bbox,
    caption: typeof data.caption === 'string' ? data.caption.trim() : ''
  };
}

async function tryBookImage(image, meta, context) {
  const books = chooseBooks(meta, image);
  if (!books.length) throw new ImageResolveError('لم يُعثر على كتاب مطابق للمبحث والصف.');

  const terms = [];
  if (image.query) terms.push({ text: image.query, weight: 8 });
  if (image.description) terms.push({ text: image.description, weight: 3 });
  if (image.goal) terms.push({ text: image.goal, weight: 4 });
  if (context) terms.push({ text: context, weight: 2 });
  if (!terms.length) throw new ImageResolveError('لا توجد عبارة بحث لصورة الكتاب.');

  const search = await runBookSearch(books, terms);
  try {
    if (!search.candidates.length) throw new ImageResolveError('لم يُعثر على صفحة مناسبة في الكتاب.');
    const located = await visionFindFigure(search.candidates, image, context, meta);
    const candidate = located.candidate;
    const pageBuffer = fs.readFileSync(candidate.pageImage);
    const metadata = await sharp(pageBuffer).metadata();
    const pad = Math.max(4, Math.round(Math.min(metadata.width, metadata.height) * 0.01));
    const left = Math.max(0, Math.floor((located.bbox[0] / 1000) * metadata.width) - pad);
    const top = Math.max(0, Math.floor((located.bbox[1] / 1000) * metadata.height) - pad);
    const right = Math.min(metadata.width, Math.ceil((located.bbox[2] / 1000) * metadata.width) + pad);
    const bottom = Math.min(metadata.height, Math.ceil((located.bbox[3] / 1000) * metadata.height) + pad);
    const cropWidth = right - left;
    const cropHeight = bottom - top;
    if (cropWidth < 50 || cropHeight < 50) throw new ImageResolveError('مساحة الرسم المستخرج صغيرة جدًا.');
    if (cropWidth * cropHeight > metadata.width * metadata.height * 0.92) {
      throw new ImageResolveError('الرسم المستخرج يشغل الصفحة كاملة تقريبًا.');
    }

    const cropped = await sharp(pageBuffer).extract({
      left: left,
      top: top,
      width: cropWidth,
      height: cropHeight
    }).png().toBuffer();
    const stored = await saveImageBuffer(cropped, { preferPng: true });
    return {
      id: stored.id,
      mime: stored.mime,
      width: stored.width,
      height: stored.height,
      sourceUsed: 'book',
      sourcePage: candidate.pageLabel,
      sourceBook: candidate.bookTitle,
      bbox: located.bbox,
      cropBox: [left, top, cropWidth, cropHeight],
      attribution: 'المصدر: ' + candidate.bookTitle + ' — صفحة ' + candidate.pageLabel + '.',
      buffer: stored.buffer
    };
  } finally {
    try { fs.rmSync(search.tempDir, { recursive: true, force: true }); } catch (err) { /* تجاهل */ }
  }
}

function sectionContext(section) {
  return [section.instruction, section.passage].filter(Boolean).join(' ');
}

function itemContext(section, item) {
  if (section.type === 'mcq') return [item.question].concat(item.options || []).join(' ');
  if (section.type === 'trueFalse' || section.type === 'fillBlank') return item.statement || '';
  if (section.type === 'shortAnswer' || section.type === 'essay') return item.question || '';
  if (section.type === 'chart') return item.question || '';
  if (section.type === 'ordering') return [item.question].concat(item.statements || []).join(' ');
  return item.question || '';
}

function collectImageSlots(exam) {
  const slots = [];
  (exam.sections || []).forEach(function (section, sectionIndex) {
    const ordinal = 'السؤال ' + examPrompt.sectionOrdinal(sectionIndex);
    if (section.image) {
      slots.push({
        holder: section,
        image: section.image,
        label: ordinal,
        context: sectionContext(section),
        level: 'section'
      });
    }
    (section.items || []).forEach(function (item, itemIndex) {
      if (!item.image) return;
      slots.push({
        holder: item,
        image: item.image,
        label: ordinal + ' — ' + examPrompt.typeLabel(section.type) + ' رقم ' + (itemIndex + 1),
        context: itemContext(section, item),
        level: 'item'
      });
    });
  });
  return slots;
}

function fallbackSources(primary) {
  if (primary === 'book') return ['book', 'ai'];
  if (primary === 'internet') return ['internet', 'ai'];
  return ['ai', 'internet'];
}

async function fitImageToPlannedAspect(result, image) {
  if (!result || !result.buffer) return result;
  try {
    const target = aspectRatio(image && image.aspect);
    const meta = await sharp(result.buffer).metadata();
    if (!meta.width || !meta.height) return result;
    const current = meta.width / meta.height;
    if (Math.abs(current - target) <= 0.015) return result;
    let width = meta.width;
    let height = meta.height;
    if (current > target) height = Math.round(width / target);
    else width = Math.round(height * target);
    const preferPng = result.mime === 'image/png' || result.sourceUsed === 'ai_svg';
    const fitted = await sharp(result.buffer).rotate()
      .resize({ width: width, height: height, fit: 'contain', background: '#ffffff' })
      .toBuffer();
    const stored = await saveImageBuffer(fitted, { preferPng: preferPng });
    return Object.assign({}, result, {
      id: stored.id,
      mime: stored.mime,
      width: stored.width,
      height: stored.height,
      buffer: stored.buffer
    });
  } catch (err) {
    console.warn('[exam-image] aspect fit skipped: ' + String(err && err.message ? err.message : err).slice(0, 200));
    return result;
  }
}

async function resolveSlot(slot, examMeta) {
  const image = slot.image;
  const existingBuffer = readStoredImage(image);
  if (existingBuffer) {
    return {
      id: image.id,
      mime: image.mime,
      width: image.width,
      height: image.height,
      sourceUsed: image.sourceUsed || image.source,
      attribution: image.attribution || '',
      buffer: existingBuffer
    };
  }

  const requested = image.source;
  const attempts = fallbackSources(requested);
  let lastError = null;

  for (const source of attempts) {
    try {
      let result;
      if (source === 'book') result = await tryBookImage(image, examMeta, slot.context);
      else if (source === 'internet') result = await tryInternetImage(image, examMeta, slot.context);
      else result = await tryAiImage(image, examMeta, slot.context);
      return await fitImageToPlannedAspect(result, image);
    } catch (err) {
      lastError = err;
      console.warn('[exam-image] ' + slot.label + ' source=' + source + ' failed: ' + String(err && err.message ? err.message : err).slice(0, 240));
    }
  }

  throw lastError instanceof ImageResolveError ? lastError : new ImageResolveError('تعذر جلب الصورة.');
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function runner() {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }
  const runners = [];
  const count = Math.max(1, Math.min(limit, items.length));
  for (let i = 0; i < count; i += 1) runners.push(runner());
  await Promise.all(runners);
  return results;
}

async function resolveExamImages(exam) {
  const slots = collectImageSlots(exam);
  const images = {};
  const warnings = [];

  if (!slots.length) {
    return { exam: exam, images: images, warnings: warnings };
  }

  const examMeta = Object.assign({}, exam.meta || {}, { term: exam.term || '' });

  await mapLimit(slots, 2, async function (slot) {
    try {
      const resolved = await resolveSlot(slot, examMeta);
      const merged = Object.assign({}, slot.image, {
        id: resolved.id,
        mime: resolved.mime,
        width: resolved.width,
        height: resolved.height,
        sourceUsed: resolved.sourceUsed,
        attribution: resolved.attribution || ''
      });
      if (resolved.sourcePage) merged.sourcePage = resolved.sourcePage;
      if (resolved.sourceBook) merged.sourceBook = resolved.sourceBook;
      if (resolved.sourceUrl) merged.sourceUrl = resolved.sourceUrl;
      if (resolved.sourceTitle) merged.sourceTitle = resolved.sourceTitle;
      if (resolved.bbox) merged.bbox = resolved.bbox;
      if (resolved.cropBox) merged.cropBox = resolved.cropBox;
      if (resolved.designPrompt) merged.designPrompt = resolved.designPrompt;
      if (resolved.requiredLabels) merged.requiredLabels = resolved.requiredLabels;
      slot.holder.image = merged;
      if (resolved.buffer) images[resolved.id] = dataUrlFor(resolved.buffer, resolved.mime);
    } catch (err) {
      delete slot.holder.image;
      warnings.push('تعذر إدراج صورة في ' + slot.label + '.');
      console.warn('[exam-image] ' + slot.label + ' failed completely: ' + String(err && err.message ? err.message : err).slice(0, 300));
    }
  });

  return { exam: exam, images: images, warnings: warnings };
}

const termScopeCache = new Map();

function bookTitleHasTerm(title, termNorm) {
  if (!termNorm) return true;
  const text = normalizeArabic(title || '');
  return text.indexOf('الفصل ' + termNorm) !== -1;
}

function parseVisionJsonText(text) {
  const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch (err) {
    return null;
  }
}

async function extractScopeWithVision(meta, images, mode) {
  if (!Array.isArray(images) || !images.length) return '';
  const parts = [{
    text: [
      'أنت مساعد تربوي خبير في المناهج الأردنية.',
      'المبحث: ' + (meta.subject || ''),
      'الصف: ' + (meta.grade || ''),
      'الفصل الدراسي: ' + (meta.term || ''),
      'هذه صور الصفحات الأولى من كتاب الطالب المختار. ابحث فيها عن صفحة قائمة المحتويات، واستخرج منها وحدات ودروس الفصل الدراسي المذكور فقط.',
      'لا تستخدم أي وحدة أو درس من الفصل الآخر. إذا كانت الصفحات لا تتضمن قائمة محتويات واضحة فاترك contents فارغًا.'
    ].join('\n')
  }];
  images.forEach(function (image) {
    if (!image || !image.data) return;
    parts.push({ text: 'صفحة ' + (image.page || '') + ':' });
    parts.push({ inlineData: { mimeType: image.mime || 'image/png', data: image.data } });
  });
  parts.push({
    text: 'أعد JSON صالحًا فقط بالشكل {"contents":"قائمة الوحدات والدروس نصًا مختصرًا"}. لا تضع أي شرح خارج JSON.'
  });
  try {
    const result = await deepseek.chatFromParts(parts, {
      model: deepseek.visionModel,
      systemPrompt: 'أنت مساعد تعليمي دقيق. استخرج من صور كتاب الطالب قائمة المحتويات الخاصة بالفصل الدراسي المحدد فقط، وأعد JSON صالحًا.',
      responseMimeType: 'application/json',
      temperature: 0.1,
      maxOutputTokens: 2200,
      timeoutMs: 120000
    });
    const parsed = parseVisionJsonText(result.text);
    return String(parsed && parsed.contents ? parsed.contents : '').trim().slice(0, 9000);
  } catch (err) {
    console.warn('[exam-scope] vision fallback failed: ' + (err && err.message ? err.message : err).slice(0, 300));
    return '';
  }
}

async function getTermScope(meta) {
  if (!meta || !meta.subject || !meta.grade || !meta.term) return '';
  const termNorm = normalizeArabic(meta.term);
  if (!termNorm) return '';
  const books = chooseBooks(meta, null);
  if (!books.length) return '';
  const chosen = books.find(function (book) {
    const norm = normalizeArabic(book.title || '');
    return norm.indexOf('كتاب الطالب') !== -1 && bookTitleHasTerm(book.title, termNorm);
  });
  if (!chosen) return '';
  if (!fs.existsSync(chosen.path) || !fs.existsSync(BOOK_SCOPE_SCRIPT_PATH)) return '';

  let stat;
  try {
    stat = fs.statSync(chosen.path);
  } catch (err) {
    return '';
  }
  const cacheKey = chosen.path + '|' + stat.size + '|' + stat.mtimeMs;
  if (termScopeCache.has(cacheKey)) return termScopeCache.get(cacheKey);

  try {
    const result = await execFileAsync(pythonExecutable(), [BOOK_SCOPE_SCRIPT_PATH, chosen.path], {
      timeout: 60000,
      maxBuffer: 16 * 1024 * 1024,
      encoding: 'utf8'
    });
    const parsed = JSON.parse(String(result.stdout || '').trim());
    let text = String(parsed && parsed.text ? parsed.text : '').trim();
    let mode = parsed && parsed.mode ? parsed.mode : '';
    if ((mode !== 'toc' || !text) && Array.isArray(parsed && parsed.images) && parsed.images.length) {
      const visionText = await extractScopeWithVision(meta, parsed.images, mode);
      if (visionText) {
        text = visionText;
        mode = 'vision';
      }
    }
    termScopeCache.set(cacheKey, text);
    if (text) {
      console.log('[exam-scope] ' + path.basename(chosen.path) + ' | mode=' + mode + ' | chars=' + text.length);
    }
    return text;
  } catch (err) {
    console.warn('[exam-scope] تعذّر استخراج محتويات كتاب الفصل: ' + (err && err.message ? err.message : err));
    return '';
  }
}

module.exports = {
  resolveExamImages: resolveExamImages,
  readStoredImage: readStoredImage,
  isImageId: isImageId,
  imageDir: IMAGE_DIR,
  getTermScope: getTermScope
};
