'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { getConfig, findPlan } = require('./lib/config');
const { openDatabase } = require('./lib/database');
const security = require('./lib/security');
const { verifyGoogleIdToken } = require('./lib/google');
const store = require('./lib/store');

/* Load local .env (ignored by Git) before environment-backed settings are read. */
(function loadDotEnv() {
  try {
    const envPath = path.join(__dirname, '.env');
    if (!fs.existsSync(envPath)) return;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const equal = trimmed.indexOf('=');
      if (equal <= 0) continue;
      const key = trimmed.slice(0, equal).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      let value = trimmed.slice(equal + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  } catch (err) {
    console.warn('[env] تعذر تحميل ملف .env:', err.message);
  }
})();

const examService = require('./lib/exam-service');
const examImages = require('./lib/exam-images');
const deepseek = require('./lib/deepseek');
const pdf = require('./lib/pdf');
const drive = require('./lib/drive');

const ROOT = __dirname;
const DEFAULT_PORT = Number(process.env.PORT) || 5173;
const DEFAULT_HOST = process.env.HOST || '127.0.0.1';
const DB_PATH = process.env.MINHAJ_DB || path.join(ROOT, 'data', 'minhaj.db');
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const SECURE_COOKIES = process.env.COOKIE_SECURE === '1';

const USER_SESSION_DAYS = 30;
const ADMIN_SESSION_DAYS = 7;
const USER_COOKIE = 'minhaj_session';
const ADMIN_COOKIE = 'minhaj_admin';
const MAX_JSON_BYTES = 1024 * 1024;
const MAX_DOCUMENT_BYTES = 28 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

let db = null;

class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || null;
  }
}

function fail(status, message, code) {
  throw new ApiError(status, message, code);
}

function nowIso() {
  return new Date().toISOString();
}

function cleanText(value, maxLength) {
  return String(value === undefined || value === null ? '' : value).trim().slice(0, maxLength || 200);
}

function parseEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    fail(400, 'البريد الإلكتروني غير صالح.');
  }
  return email;
}

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) fail(400, 'المعرّف غير صالح.');
  return id;
}

function parseAmountCents(value, fallback) {
  if (value === undefined || value === null || value === '') {
    if (fallback !== undefined) return fallback;
    fail(400, 'المبلغ مطلوب.');
  }
  const cents = Number(value);
  if (!Number.isInteger(cents) || cents <= 0 || cents > 100000000) {
    fail(400, 'المبلغ غير صالح.');
  }
  return cents;
}

function parseOptionalFutureDate(value) {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  if (isNaN(date.getTime()) || date.getTime() <= Date.now()) {
    fail(400, 'تاريخ الانتهاء يجب أن يكون في المستقبل.');
  }
  return date.toISOString();
}

function requirePlan(planId, config) {
  const plan = findPlan(config, String(planId || ''));
  if (!plan) fail(400, 'الخطة المطلوبة غير معروفة.');
  return plan;
}

function getIp(req) {
  return security.clientIp(req, TRUST_PROXY);
}

function getUserAgent(req) {
  return cleanText(req.headers['user-agent'] || '', 300);
}

/* ---------------------------------------------------------
   استجابات HTTP
--------------------------------------------------------- */
function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function sendText(res, status, text, contentType) {
  if (res.writableEnded) return;
  const body = String(text || '');
  res.writeHead(status, {
    'Content-Type': contentType || 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function sendDownload(res, buffer, contentType, filename, disposition) {
  if (res.writableEnded) return;
  const safeName = String(filename || 'ملف.pdf')
    .replace(/[\r\n"\\/:*?<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'ملف.pdf';
  const encoded = encodeURIComponent(safeName);
  const fallback = safeName.replace(/[^\x20-\x7e]/g, '_') || 'file.pdf';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': buffer.length,
    'Content-Disposition': (disposition || 'attachment') + '; filename="' + fallback + '"; filename*=UTF-8\'\'' + encoded,
    'Cache-Control': 'no-store'
  });
  res.end(buffer);
}

function appendSetCookie(res, cookie) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookie]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', existing.concat(cookie));
  } else {
    res.setHeader('Set-Cookie', [existing, cookie]);
  }
}

function userCookie(session) {
  return security.serializeCookie(USER_COOKIE, session.token, {
    maxAge: USER_SESSION_DAYS * 86400,
    secure: SECURE_COOKIES,
    sameSite: 'Lax'
  });
}

function adminCookie(session) {
  return security.serializeCookie(ADMIN_COOKIE, session.token, {
    maxAge: ADMIN_SESSION_DAYS * 86400,
    secure: SECURE_COOKIES,
    sameSite: 'Lax'
  });
}

function clearCookieHeader(name) {
  return security.serializeCookie(name, '', { maxAge: 0, secure: SECURE_COOKIES, sameSite: 'Lax' });
}

function readJsonBody(req, maxBytes) {
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : MAX_JSON_BYTES;
  return new Promise(function (resolve, reject) {
    const contentType = String(req.headers['content-type'] || '');
    if (contentType && !/^application\/json\b/i.test(contentType)) {
      reject(new ApiError(415, 'يجب إرسال البيانات بصيغة JSON.'));
      req.resume();
      return;
    }
    let size = 0;
    const chunks = [];
    let failed = false;
    req.on('data', function (chunk) {
      if (failed) return;
      size += chunk.length;
      if (size > limit) {
        failed = true;
        reject(new ApiError(413, 'حجم البيانات كبير جدًا.'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', function () {
      if (failed) return;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not object');
        resolve(parsed);
      } catch (e) {
        reject(new ApiError(400, 'صيغة البيانات غير صالحة.'));
      }
    });
    req.on('error', function (err) {
      if (!failed) reject(err);
    });
  });
}

function isSameOriginRequest(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.host === req.headers.host;
  } catch (e) {
    return false;
  }
}

/* ---------------------------------------------------------
   الجلسات
--------------------------------------------------------- */
function createSession(req, kind, ids) {
  const token = security.randomToken(32);
  const csrfToken = security.randomToken(24);
  const now = new Date();
  const days = kind === 'admin' ? ADMIN_SESSION_DAYS : USER_SESSION_DAYS;
  const expiresAt = new Date(now.getTime() + days * DAY_MS);
  const ip = getIp(req);
  const userAgent = getUserAgent(req);
  db.prepare(
    'INSERT INTO sessions (token_hash, kind, user_id, admin_id, csrf_token, created_at, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    security.hashToken(token),
    kind,
    ids && ids.userId ? ids.userId : null,
    ids && ids.adminId ? ids.adminId : null,
    csrfToken,
    now.toISOString(),
    expiresAt.toISOString(),
    ip,
    userAgent
  );
  return { token: token, csrfToken: csrfToken, expiresAt: expiresAt.toISOString(), ip: ip, userAgent: userAgent };
}

function getSession(req, kind) {
  const cookies = security.parseCookies(req.headers.cookie || '');
  const token = cookies[kind === 'admin' ? ADMIN_COOKIE : USER_COOKIE];
  if (!token) return null;
  const tokenHash = security.hashToken(token);
  const session = db.prepare('SELECT * FROM sessions WHERE token_hash = ? AND kind = ?').get(tokenHash, kind);
  if (!session) return null;
  if (session.expires_at <= nowIso()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return session;
}

function getUserAuth(req) {
  const session = getSession(req, 'user');
  if (!session || !session.user_id) return null;
  const user = store.findUserById(db, session.user_id);
  if (!user) return null;
  store.touchPresence(db, user, getIp(req), getUserAgent(req));
  return { session: session, user: user };
}

function getAdminAuth(req) {
  const session = getSession(req, 'admin');
  if (!session || !session.admin_id) return null;
  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(session.admin_id);
  if (!admin) return null;
  return { session: session, admin: admin };
}

function requireCsrf(req, session) {
  const provided = req.headers['x-csrf-token'];
  if (!provided || !security.safeEqual(provided, session.csrf_token)) {
    fail(403, 'رمز الحماية غير صالح. أعد تحميل الصفحة وحاول مرة أخرى.', 'CSRF');
  }
}

function requireUser(req) {
  const auth = getUserAuth(req);
  if (!auth) fail(401, 'يلزم تسجيل الدخول.', 'UNAUTHENTICATED');
  return auth;
}

function requireExamAccess(req) {
  const auth = requireUser(req);
  requireCsrf(req, auth.session);
  const access = store.computeAccess(db, auth.user.id, nowIso());
  if (!access.allowed) {
    fail(403, 'أداة الاختبارات متاحة للمشتركين أو الحسابات ذات الوصول الخاص.', 'SUBSCRIPTION_REQUIRED');
  }
  return auth;
}

function requireAiAccess(req) {
  const auth = requireUser(req);
  requireCsrf(req, auth.session);
  const access = store.computeAccess(db, auth.user.id, nowIso());
  if (!access.allowed) {
    fail(403, 'استخدام الذكاء الاصطناعي متاح للمشتركين أو الحسابات ذات الوصول الخاص.', 'SUBSCRIPTION_REQUIRED');
  }
  return auth;
}

function requireFileAccess(req) {
  const auth = requireUser(req);
  requireCsrf(req, auth.session);
  const access = store.computeAccess(db, auth.user.id, nowIso());
  if (!access.allowed) {
    fail(403, 'تصدير المستندات متاح للمشتركين أو الحسابات ذات الوصول الخاص.', 'SUBSCRIPTION_REQUIRED');
  }
  return auth;
}

function getDriveToken(req) {
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  let token = match ? match[1].trim() : '';
  if (!token) token = String(req.headers['x-google-drive-token'] || '').trim();
  if (!token || token.length < 20 || token.length > 4096) {
    fail(401, 'اربط Google Drive أولًا لحفظ ملفاتك وقراءتها.', 'DRIVE_CONNECT_REQUIRED');
  }
  return token;
}

function driveMetaFromPdf(body) {
  const meta = body && body.meta && typeof body.meta === 'object' ? body.meta : {};
  return {
    teacherName: cleanText(meta.teacherName, 160),
    subject: cleanText(meta.subject, 120),
    grade: cleanText(meta.grade, 80),
    school: cleanText(meta.school, 160),
    term: cleanText(meta.term, 80)
  };
}

async function buildDocumentPdf(body) {
  const html = body && typeof body.html === 'string' ? body.html : '';
  if (!html.trim()) fail(400, 'محتوى المستند مطلوب لإنشاء PDF.');
  const title = cleanText(body && body.title, 160) || 'ملف';
  try {
    const buffer = await pdf.renderPdf({ html: html, title: title, meta: driveMetaFromPdf(body) });
    return { buffer: buffer, title: title };
  } catch (err) {
    if (err instanceof pdf.PdfError) {
      fail(err.code === 'HTML_TOO_LARGE' ? 413 : 503, err.message, err.code);
    }
    throw err;
  }
}

function asDriveApiError(err) {
  if (err instanceof drive.DriveError) fail(err.status || 502, err.message, err.code);
  throw err;
}

function asExamApiError(err) {
  if (err && (err instanceof examService.ExamError || err.name === 'ExamError')) {
    fail(err.status || 400, err.message, err.code);
  }
  throw err;
}

function requireAdmin(req) {
  const auth = getAdminAuth(req);
  if (!auth) fail(401, 'يلزم تسجيل الدخول إلى لوحة الإدارة.', 'UNAUTHENTICATED');
  return auth;
}

function adminPublic(admin) {
  return { id: admin.id, email: admin.email, name: admin.name || 'مسؤول' };
}

/* ---------------------------------------------------------
   حد محاولات دخول الإدارة
--------------------------------------------------------- */
const adminLoginAttempts = new Map();

function assertAdminLoginAllowed(ip) {
  const record = adminLoginAttempts.get(ip);
  if (!record) return;
  if (record.blockedUntil && record.blockedUntil > Date.now()) {
    fail(429, 'محاولات دخول كثيرة. حاول مرة أخرى بعد بضع دقائق.');
  }
  if (Date.now() - record.firstAt > 15 * 60 * 1000) {
    adminLoginAttempts.delete(ip);
  }
}

function recordAdminLoginFailure(ip) {
  const now = Date.now();
  let record = adminLoginAttempts.get(ip);
  if (!record || now - record.firstAt > 15 * 60 * 1000) {
    record = { firstAt: now, count: 0, blockedUntil: 0 };
  }
  record.count += 1;
  if (record.count >= 10) record.blockedUntil = now + 15 * 60 * 1000;
  adminLoginAttempts.set(ip, record);
}

function clearAdminLoginFailures(ip) {
  adminLoginAttempts.delete(ip);
}

/* ---------------------------------------------------------
   API
--------------------------------------------------------- */
async function handleApi(req, res, pathname, url) {
  const method = req.method || 'GET';
  const config = getConfig();

  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && !isSameOriginRequest(req)) {
    fail(403, 'طلب من مصدر غير مسموح.');
  }

  if (method === 'GET' && pathname === '/api/health') {
    const localAI = await deepseek.status(5000);
    sendJson(res, 200, {
      ok: true,
      time: nowIso(),
      examAI: !!localAI.ready,
      provider: 'deepseek',
      deepseek: {
        online: !!localAI.online,
        configured: !!localAI.configured,
        model: localAI.model,
        visionModel: localAI.visionModel,
        reviewModel: localAI.reviewModel || '',
        ready: !!localAI.ready,
        visionReady: !!localAI.visionReady,
        reviewReady: !!localAI.reviewReady,
        error: localAI.error || ''
      }
    });
    return;
  }

  /* ---------- الذكاء الاصطناعي المشترك لكل الأدوات (DeepSeek عبر الخادم) ---------- */
  if (method === 'POST' && pathname === '/api/ai/chat') {
    requireAiAccess(req);
    const body = await readJsonBody(req);
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    if (!rawMessages.length) fail(400, 'رسائل الذكاء الاصطناعي مفقودة.');
    if (rawMessages.length > 20) fail(400, 'عدد رسائل الذكاء الاصطناعي كبير جدًا.');
    let totalChars = 0;
    const messages = [];
    for (const message of rawMessages) {
      if (!message || typeof message !== 'object' || typeof message.content !== 'string') {
        fail(400, 'صيغة رسائل الذكاء الاصطناعي غير صالحة.');
      }
      const role = String(message.role || 'user');
      if (['system', 'user', 'assistant'].indexOf(role) === -1) {
        fail(400, 'دور رسالة الذكاء الاصطناعي غير صالح.');
      }
      if (message.content.length > 30000) fail(400, 'نص رسالة الذكاء الاصطناعي طويل جدًا.');
      totalChars += message.content.length;
      if (totalChars > 90000) fail(400, 'حجم محتوى الذكاء الاصطناعي كبير جدًا.');
      messages.push({ role: role, content: message.content });
    }
    try {
      const result = await deepseek.chat(deepseek.textModel, messages, {
        format: body.format === 'json' ? 'json' : undefined,
        temperature: 0.35,
        maxOutputTokens: 4096,
        timeoutMs: 180000
      });
      sendJson(res, 200, { ok: true, content: result.text, model: result.model });
    } catch (err) {
      if (err instanceof deepseek.DeepSeekError) {
        fail(err.status || 502, err.message, err.code);
      }
      throw err;
    }
    return;
  }

  /* ---------- أداة الاختبارات (DeepSeek ثم PDF) ---------- */
  if (method === 'POST' && pathname === '/api/exams/generate') {
    requireExamAccess(req);
    const body = await readJsonBody(req);
    const generationStartedAt = Date.now();
    let result;
    try {
      result = await examService.generateExam(body);
    } catch (err) {
      console.warn('[exam] generation failed after ' + Math.round((Date.now() - generationStartedAt) / 1000) + 's: ' + (err && err.message ? err.message : err));
      asExamApiError(err);
    }
    console.log('[exam] generated in ' + Math.round((Date.now() - generationStartedAt) / 1000) + 's with ' + (result.modelUsed || 'DeepSeek') + ', sections=' + ((result.exam && result.exam.sections) ? result.exam.sections.length : 0));

    let images = {};
    let warnings = [];
    try {
      const resolved = await examImages.resolveExamImages(result.exam);
      images = resolved.images || {};
      warnings = resolved.warnings || [];
    } catch (err) {
      console.warn('[exam-images] تعذر إدراج الصور:', err && err.message ? err.message : err);
      warnings.push('تعذر إدراج الصور المطلوبة في الاختبار.');
    }

    sendJson(res, 200, {
      ok: true,
      exam: result.exam,
      images: images,
      warnings: warnings,
      modelUsed: result.modelUsed,
      usedFallback: result.usedFallback
    });
    return;
  }

  /* ---------- تصدير أي مستند معاينة إلى PDF ---------- */
  if (method === 'POST' && pathname === '/api/files/pdf') {
    requireFileAccess(req);
    const body = await readJsonBody(req, MAX_DOCUMENT_BYTES);
    const built = await buildDocumentPdf(body);
    sendDownload(res, built.buffer, 'application/pdf', built.title + '.pdf');
    return;
  }

  /* ---------- مكتبة المعلم على Google Drive ---------- */
  if (method === 'GET' && pathname === '/api/drive/library') {
    requireUser(req);
    const token = getDriveToken(req);
    try {
      const result = await drive.listLibrary(token);
      sendJson(res, 200, { ok: true, items: result.items, folderId: result.folderId });
    } catch (err) {
      asDriveApiError(err);
    }
    return;
  }

  if (method === 'POST' && pathname === '/api/drive/library') {
    requireFileAccess(req);
    const token = getDriveToken(req);
    const body = await readJsonBody(req, MAX_DOCUMENT_BYTES);
    const built = await buildDocumentPdf(body);
    try {
      const item = await drive.savePdfToLibrary(token, {
        title: built.title,
        buffer: built.buffer,
        skillId: cleanText(body && body.skillId, 80) || null,
        mode: cleanText(body && body.mode, 30) || 'print'
      });
      sendJson(res, 201, { ok: true, item: item });
    } catch (err) {
      asDriveApiError(err);
    }
    return;
  }

  const driveFileMatch = pathname.match(/^\/api\/drive\/library\/([^/]+)\/file$/);
  if (method === 'GET' && driveFileMatch) {
    requireUser(req);
    const token = getDriveToken(req);
    let file;
    try {
      file = await drive.getPdfFromLibrary(token, decodeURIComponent(driveFileMatch[1]));
    } catch (err) {
      asDriveApiError(err);
    }
    sendDownload(res, file.buffer, 'application/pdf', (file.item.title || 'ملف') + '.pdf', 'inline');
    return;
  }

  const driveItemMatch = pathname.match(/^\/api\/drive\/library\/([^/]+)$/);
  if (method === 'DELETE' && driveItemMatch) {
    requireFileAccess(req);
    const token = getDriveToken(req);
    try {
      await drive.deletePdfFromLibrary(token, decodeURIComponent(driveItemMatch[1]));
      sendJson(res, 200, { ok: true });
    } catch (err) {
      asDriveApiError(err);
    }
    return;
  }

  /* ---------- الدخول عبر Google / التجريبي ---------- */
  if (method === 'POST' && pathname === '/api/auth/google') {
    const body = await readJsonBody(req);
    if (!body.credential) fail(400, 'رمز الدخول من Google مفقود.');
    let profile;
    try {
      profile = await verifyGoogleIdToken(body.credential, config.googleClientId);
    } catch (err) {
      console.warn('[google-auth]', err.message);
      fail(401, 'تعذر التحقق من حساب Google. حاول مرة أخرى.');
    }

    let user;
    try {
      user = store.upsertGoogleUser(db, profile);
    } catch (err) {
      console.warn('[google-user]', err.message);
      fail(409, err.message || 'تعذر إنشاء الحساب أو تحديثه.');
    }

    store.touchLogin(db, user.id, getIp(req), getUserAgent(req), 'google');
    user = store.findUserById(db, user.id);
    const session = createSession(req, 'user', { userId: user.id });
    appendSetCookie(res, userCookie(session));
    sendJson(res, 200, store.buildUserPayload(db, user, session.csrfToken));
    return;
  }

  if (method === 'POST' && pathname === '/api/auth/demo') {
    if (!config.allowDemoLogin) fail(403, 'الدخول التجريبي غير مفعّل.');
    const user = store.ensureDemoUser(db);
    store.touchLogin(db, user.id, getIp(req), getUserAgent(req), 'demo');
    const fresh = store.findUserById(db, user.id);
    const session = createSession(req, 'user', { userId: fresh.id });
    appendSetCookie(res, userCookie(session));
    sendJson(res, 200, store.buildUserPayload(db, fresh, session.csrfToken));
    return;
  }

  if (method === 'GET' && pathname === '/api/me') {
    const auth = requireUser(req);
    sendJson(res, 200, store.buildUserPayload(db, auth.user, auth.session.csrf_token));
    return;
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    const auth = getUserAuth(req);
    if (auth) {
      requireCsrf(req, auth.session);
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(auth.session.token_hash);
    }
    appendSetCookie(res, clearCookieHeader(USER_COOKIE));
    sendJson(res, 200, { ok: true });
    return;
  }

  /* ---------- طلبات الاشتراك (للمستخدمين الحقيقيين) ---------- */
  if (method === 'POST' && pathname === '/api/subscription-requests') {
    const auth = requireUser(req);
    requireCsrf(req, auth.session);
    const body = await readJsonBody(req);
    const plan = requirePlan(body.planId, config);
    if (auth.user.is_demo) fail(403, 'الحساب التجريبي يفعّل الخطط مباشرة من صفحة الخطط.');
    if (store.pendingRequestRow(db, auth.user.id)) {
      fail(409, 'لديك طلب قيد المراجعة بالفعل.', 'REQUEST_PENDING');
    }
    db.prepare(
      "INSERT INTO subscription_requests (user_id, plan_id, plan_name, amount_cents, currency, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)"
    ).run(auth.user.id, plan.id, plan.name, plan.priceCents, plan.currency, nowIso());
    sendJson(res, 200, store.buildUserPayload(db, auth.user, auth.session.csrf_token));
    return;
  }

  /* ---------- تفعيل تجريبي (للحساب التجريبي فقط) ---------- */
  if (method === 'POST' && pathname === '/api/subscriptions/demo') {
    const auth = requireUser(req);
    requireCsrf(req, auth.session);
    if (!auth.user.is_demo) fail(403, 'هذا الإجراء متاح للحساب التجريبي فقط.');
    if (!config.allowDemoLogin) fail(403, 'التفعيل التجريبي غير مفعّل.');
    const body = await readJsonBody(req);
    const plan = requirePlan(body.planId, config);
    store.transaction(db, function () {
      store.activateSubscription(db, auth.user.id, plan, { source: 'demo' });
    });
    sendJson(res, 200, store.buildUserPayload(db, auth.user, auth.session.csrf_token));
    return;
  }

  /* ---------- حالة وإعداد لوحة الإدارة ---------- */
  if (method === 'GET' && pathname === '/api/admin/status') {
    const count = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
    sendJson(res, 200, { initialized: count > 0 });
    return;
  }

  if (method === 'POST' && pathname === '/api/admin/setup') {
    const body = await readJsonBody(req);
    const existing = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
    if (existing > 0) fail(409, 'تم إعداد حساب المسؤول مسبقًا.');
    const email = parseEmail(body.email);
    const password = String(body.password || '');
    if (password.length < 8) fail(400, 'كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
    if (password.length > 200) fail(400, 'كلمة المرور طويلة جدًا.');
    const name = cleanText(body.name, 80) || 'مسؤول';
    const now = nowIso();
    const info = db.prepare('INSERT INTO admins (email, name, password_hash, created_at, last_login_at, last_ip) VALUES (?, ?, ?, ?, ?, ?)').run(
      email, name, security.hashPassword(password), now, now, getIp(req)
    );
    const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(Number(info.lastInsertRowid));
    const session = createSession(req, 'admin', { adminId: admin.id });
    appendSetCookie(res, adminCookie(session));
    sendJson(res, 201, { admin: adminPublic(admin), csrfToken: session.csrfToken });
    return;
  }

  if (method === 'POST' && pathname === '/api/admin/login') {
    const ip = getIp(req);
    assertAdminLoginAllowed(ip);
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const admin = db.prepare('SELECT * FROM admins WHERE email = ?').get(email);
    if (!admin || !security.verifyPassword(password, admin.password_hash)) {
      recordAdminLoginFailure(ip);
      fail(401, 'البريد الإلكتروني أو كلمة المرور غير صحيحة.');
    }
    clearAdminLoginFailures(ip);
    db.prepare('UPDATE admins SET last_login_at = ?, last_ip = ? WHERE id = ?').run(nowIso(), ip, admin.id);
    const session = createSession(req, 'admin', { adminId: admin.id });
    appendSetCookie(res, adminCookie(session));
    sendJson(res, 200, { admin: adminPublic(admin), csrfToken: session.csrfToken });
    return;
  }

  if (method === 'GET' && pathname === '/api/admin/me') {
    const auth = requireAdmin(req);
    sendJson(res, 200, { admin: adminPublic(auth.admin), csrfToken: auth.session.csrf_token });
    return;
  }

  if (method === 'POST' && pathname === '/api/admin/logout') {
    const auth = getAdminAuth(req);
    if (auth) {
      requireCsrf(req, auth.session);
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(auth.session.token_hash);
    }
    appendSetCookie(res, clearCookieHeader(ADMIN_COOKIE));
    sendJson(res, 200, { ok: true });
    return;
  }

  /* ---------- لوحة الإدارة ---------- */
  if (method === 'GET' && pathname === '/api/admin/dashboard') {
    requireAdmin(req);
    sendJson(res, 200, store.getDashboard(db, config));
    return;
  }

  if (method === 'GET' && pathname === '/api/admin/users') {
    requireAdmin(req);
    const search = cleanText(url.searchParams.get('search') || '', 200);
    const filter = cleanText(url.searchParams.get('filter') || 'all', 40);
    sendJson(res, 200, { users: store.listUsers(db, { search: search, filter: filter }) });
    return;
  }

  let match = pathname.match(/^\/api\/admin\/users\/(\d+)$/);
  if (method === 'GET' && match) {
    requireAdmin(req);
    const id = parseId(match[1]);
    const detail = store.getUserDetail(db, id);
    if (!detail) fail(404, 'المستخدم غير موجود.');
    sendJson(res, 200, detail);
    return;
  }

  match = pathname.match(/^\/api\/admin\/users\/(\d+)\/special-access$/);
  if (method === 'POST' && match) {
    const auth = requireAdmin(req);
    requireCsrf(req, auth.session);
    const id = parseId(match[1]);
    const user = store.findUserById(db, id);
    if (!user) fail(404, 'المستخدم غير موجود.');
    const body = await readJsonBody(req);
    const expiresAt = parseOptionalFutureDate(body.expiresAt);
    const grant = store.grantSpecialAccess(db, id, {
      reason: cleanText(body.reason, 300),
      expiresAt: expiresAt,
      adminId: auth.admin.id
    });
    sendJson(res, 200, {
      special: store.specialApi(grant, nowIso()),
      user: store.getUserSummary(db, user, nowIso())
    });
    return;
  }

  match = pathname.match(/^\/api\/admin\/users\/(\d+)\/special-access\/revoke$/);
  if (method === 'POST' && match) {
    const auth = requireAdmin(req);
    requireCsrf(req, auth.session);
    const id = parseId(match[1]);
    const user = store.findUserById(db, id);
    if (!user) fail(404, 'المستخدم غير موجود.');
    store.revokeSpecialAccess(db, id);
    sendJson(res, 200, { ok: true, user: store.getUserSummary(db, user, nowIso()) });
    return;
  }

  if (method === 'POST' && pathname === '/api/admin/special-access') {
    const auth = requireAdmin(req);
    requireCsrf(req, auth.session);
    const body = await readJsonBody(req);
    const email = parseEmail(body.email);
    const user = store.createPlaceholderUser(db, email, cleanText(body.name, 80));
    const expiresAt = parseOptionalFutureDate(body.expiresAt);
    const grant = store.grantSpecialAccess(db, user.id, {
      reason: cleanText(body.reason, 300),
      expiresAt: expiresAt,
      adminId: auth.admin.id
    });
    sendJson(res, 200, {
      special: store.specialApi(grant, nowIso()),
      user: store.getUserSummary(db, user, nowIso())
    });
    return;
  }

  if (method === 'GET' && pathname === '/api/admin/special') {
    requireAdmin(req);
    const status = cleanText(url.searchParams.get('status') || 'active', 20);
    sendJson(res, 200, { specialAccess: store.listSpecialAccess(db, status) });
    return;
  }

  if (method === 'POST' && pathname === '/api/admin/payments') {
    const auth = requireAdmin(req);
    requireCsrf(req, auth.session);
    const body = await readJsonBody(req);
    const email = parseEmail(body.email);
    const plan = requirePlan(body.planId, config);
    const amountCents = parseAmountCents(body.amountCents, plan.priceCents);
    const methodLabel = cleanText(body.method, 60) || 'يدوي';
    const reference = cleanText(body.reference, 160);
    const note = cleanText(body.note, 500);
    const user = store.createPlaceholderUser(db, email, cleanText(body.name, 80));
    if (user.is_demo) fail(400, 'لا يمكن تسجيل دفعة مالية للحساب التجريبي.');
    let result;
    try {
      result = store.recordPaymentAndActivate(db, {
        userId: user.id,
        plan: plan,
        amountCents: amountCents,
        method: methodLabel,
        reference: reference,
        note: note,
        adminId: auth.admin.id,
        gateway: 'manual'
      });
    } catch (err) {
      console.error('[payment]', err);
      fail(500, 'تعذر تسجيل الدفعة.');
    }
    sendJson(res, 201, {
      ok: true,
      userId: user.id,
      paymentId: result.payment.id,
      subscriptionId: result.subscription.id
    });
    return;
  }

  if (method === 'GET' && pathname === '/api/admin/payments') {
    requireAdmin(req);
    const limit = Number(url.searchParams.get('limit') || 200);
    sendJson(res, 200, { payments: store.listPayments(db, limit) });
    return;
  }

  if (method === 'GET' && pathname === '/api/admin/requests') {
    requireAdmin(req);
    const status = cleanText(url.searchParams.get('status') || 'all', 20);
    sendJson(res, 200, { requests: store.listRequests(db, status) });
    return;
  }

  match = pathname.match(/^\/api\/admin\/requests\/(\d+)\/approve$/);
  if (method === 'POST' && match) {
    const auth = requireAdmin(req);
    requireCsrf(req, auth.session);
    const id = parseId(match[1]);
    const body = await readJsonBody(req);
    const request = db.prepare('SELECT * FROM subscription_requests WHERE id = ?').get(id);
    if (!request) fail(404, 'طلب الاشتراك غير موجود.');
    if (request.status !== 'pending') fail(409, 'تمت معالجة هذا الطلب مسبقًا.');
    const user = store.findUserById(db, request.user_id);
    if (!user) fail(404, 'المستخدم المرتبط بالطلب غير موجود.');
    if (user.is_demo) fail(400, 'لا يمكن تسجيل دفعة مالية للحساب التجريبي.');
    const plan = requirePlan(request.plan_id, config);
    const amountCents = parseAmountCents(body.amountCents, request.amount_cents);
    const methodLabel = cleanText(body.method, 60) || 'يدوي';
    const reference = cleanText(body.reference, 160);
    const note = cleanText(body.note, 500);
    let result;
    try {
      result = store.recordPaymentAndActivate(db, {
        userId: user.id,
        plan: plan,
        amountCents: amountCents,
        method: methodLabel,
        reference: reference,
        note: note,
        adminId: auth.admin.id,
        gateway: 'manual',
        requestId: id
      });
    } catch (err) {
      console.error('[approve-request]', err);
      fail(409, err.message || 'تعذر اعتماد الطلب.');
    }
    sendJson(res, 200, {
      ok: true,
      requestId: id,
      userId: user.id,
      paymentId: result.payment.id,
      subscriptionId: result.subscription.id
    });
    return;
  }

  match = pathname.match(/^\/api\/admin\/requests\/(\d+)\/reject$/);
  if (method === 'POST' && match) {
    const auth = requireAdmin(req);
    requireCsrf(req, auth.session);
    const id = parseId(match[1]);
    const body = await readJsonBody(req);
    const request = db.prepare('SELECT * FROM subscription_requests WHERE id = ?').get(id);
    if (!request) fail(404, 'طلب الاشتراك غير موجود.');
    if (request.status !== 'pending') fail(409, 'تمت معالجة هذا الطلب مسبقًا.');
    db.prepare(
      "UPDATE subscription_requests SET status = 'rejected', reviewed_at = ?, reviewed_by_admin_id = ?, note = COALESCE(?, note) WHERE id = ? AND status = 'pending'"
    ).run(nowIso(), auth.admin.id, cleanText(body.note, 500) || null, id);
    sendJson(res, 200, { ok: true });
    return;
  }

  fail(404, 'المسار المطلوب غير موجود.', 'NOT_FOUND');
}

/* ---------------------------------------------------------
   الملفات الثابتة
--------------------------------------------------------- */
function resolveStaticFile(pathname) {
  if (pathname === '/' || pathname === '') return path.join(ROOT, 'index.html');
  if (pathname === '/admin' || pathname === '/admin/') return path.join(ROOT, 'admin.html');
  if (pathname === '/index.html') return path.join(ROOT, 'index.html');
  if (pathname === '/admin.html') return path.join(ROOT, 'admin.html');

  const resolved = path.resolve(ROOT, '.' + pathname);
  const assetsRoot = path.join(ROOT, 'assets') + path.sep;
  const docsRoot = path.join(ROOT, 'docs') + path.sep;
  if (pathname.startsWith('/assets/') && resolved.startsWith(assetsRoot)) return resolved;
  if (pathname.startsWith('/docs/') && resolved.startsWith(docsRoot)) return resolved;
  return null;
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'الطريقة غير مسموحة.');
    return;
  }
  const filePath = resolveStaticFile(pathname);
  if (!filePath) {
    sendText(res, 404, 'الصفحة غير موجودة.');
    return;
  }
  fs.readFile(filePath, function (err, data) {
    if (err) {
      if (err.code === 'ENOENT' || err.code === 'EISDIR') {
        sendText(res, 404, 'الصفحة غير موجودة.');
      } else {
        console.error('[static]', err.message);
        sendText(res, 500, 'تعذر قراءة الملف.');
      }
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const isHtml = ext === '.html';
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': isHtml ? 'no-store' : 'no-cache'
    });
    if (req.method === 'HEAD') res.end();
    else res.end(data);
  });
}

/* ---------------------------------------------------------
   التوجيه العام
--------------------------------------------------------- */
async function handleRequest(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  let url;
  try {
    url = new URL(req.url || '/', 'http://localhost');
  } catch (e) {
    sendText(res, 400, 'طلب غير صالح.');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch (e) {
    sendText(res, 400, 'طلب غير صالح.');
    return;
  }
  if (pathname.indexOf('\0') !== -1) {
    sendText(res, 400, 'طلب غير صالح.');
    return;
  }

  if (pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, pathname, url);
    } catch (err) {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (err instanceof ApiError) {
        const payload = { error: err.message };
        if (err.code) payload.code = err.code;
        sendJson(res, err.status, payload);
      } else {
        console.error('[api-error]', err);
        sendJson(res, 500, { error: 'حدث خطأ غير متوقع في الخادم.' });
      }
    }
    return;
  }

  serveStatic(req, res, pathname);
}

/* ---------------------------------------------------------
   التشغيل
--------------------------------------------------------- */
function startServer(options) {
  const opts = options || {};
  const port = opts.port !== undefined ? opts.port : DEFAULT_PORT;
  const host = opts.host || DEFAULT_HOST;
  const dbPath = opts.dbPath || DB_PATH;

  db = openDatabase(dbPath);
  try {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso());
  } catch (e) {
    console.warn('[sessions-cleanup]', e.message);
  }

  const server = http.createServer(handleRequest);

  server.on('error', function (err) {
    console.error('خطأ في الخادم:', err.message);
  });

  server.listen(port, host, function () {
    const address = server.address();
    const actualPort = address && typeof address === 'object' ? address.port : port;
    if (!opts.silent) {
      const config = getConfig();
      const adminCount = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
      console.log('منهاج يعمل الآن على: http://localhost:' + actualPort);
      console.log('لوحة الإدارة: http://localhost:' + actualPort + '/admin');
      console.log('قاعدة البيانات: ' + dbPath);
      if (!config.googleClientId) console.log('تنبيه: لم يتم ضبط Google Client ID.');
      if (adminCount === 0) console.log('لوحة الإدارة غير مهيأة: افتح /admin لإنشاء أول حساب مسؤول.');
      deepseek.status(5000).then(function (localAI) {
        if (!localAI.online) {
          console.log('تنبيه: خدمة DeepSeek غير متاحة؛ أداة الاختبارات لن تعمل.');
          if (localAI.error) console.log('سبب DeepSeek: ' + localAI.error);
        } else if (!localAI.ready) {
          console.log('تنبيه: نموذج DeepSeek «' + localAI.model + '» غير متاح في حسابك.');
        } else {
          console.log('الذكاء الاصطناعي: DeepSeek — ' + localAI.model);
          if (!localAI.visionReady) console.log('تنبيه: نموذج الرؤية «' + localAI.visionModel + '» غير متاح؛ صور الكتاب لن تعمل.');
          if (localAI.reviewModel && !localAI.reviewReady) console.log('تنبيه: نموذج المراجعة «' + localAI.reviewModel + '» غير متاح.');
        }
      }).catch(function () {});
    }
  });

  return { server: server, db: db };
}

if (require.main === module) {
  const instance = startServer();
  let shuttingDown = false;
  const shutdown = function () {
    if (shuttingDown) return;
    shuttingDown = true;
    try { instance.server.close(function () { try { instance.db.close(); } catch (e) { /* تجاهل */ } process.exit(0); }); } catch (e) { process.exit(0); }
    setTimeout(function () { process.exit(0); }, 2000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { startServer };
