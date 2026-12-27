'use strict';

/* التحقق من Google ID Token على الخادم باستخدام مفاتيح Google العامة (JWKS). */
const crypto = require('node:crypto');

const CERTS_URL = process.env.GOOGLE_CERTS_URL || 'https://www.googleapis.com/oauth2/v3/certs';
const CACHE_MS = 60 * 60 * 1000;

let certCache = { url: '', fetchedAt: 0, keys: new Map() };

function clearGoogleCertCache() {
  certCache = { url: '', fetchedAt: 0, keys: new Map() };
}

function decodeJwtSegment(segment) {
  let text;
  try {
    text = Buffer.from(segment, 'base64url').toString('utf8');
  } catch (e) {
    throw new Error('جزء من رمز Google غير صالح.');
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error('محتوى رمز Google غير صالح.');
  }
}

async function fetchGoogleKeys(url, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  } catch (e) {
    throw new Error('تعذر الاتصال بخدمات Google للتحقق من الدخول.');
  }
  if (!response || !response.ok) {
    throw new Error('تعذر جلب مفاتيح Google العامة.');
  }
  let data;
  try {
    data = await response.json();
  } catch (e) {
    throw new Error('استجابة مفاتيح Google غير صالحة.');
  }
  const keys = new Map();
  (Array.isArray(data.keys) ? data.keys : []).forEach(function (key) {
    if (key && key.kid) keys.set(key.kid, key);
  });
  if (!keys.size) throw new Error('لم ترجع Google أي مفاتيح تحقق.');
  return keys;
}

async function getGoogleSigningKey(kid, options) {
  const opts = options || {};
  const fetchImpl = opts.fetch || fetch;
  const url = opts.url || CERTS_URL;
  const now = typeof opts.nowMs === 'number' ? opts.nowMs : Date.now();
  const cacheAllowed = opts.noCache !== true;

  const usableCache = cacheAllowed && certCache.url === url && now - certCache.fetchedAt < CACHE_MS;
  if (usableCache && certCache.keys.has(kid)) {
    return certCache.keys.get(kid);
  }

  const keys = await fetchGoogleKeys(url, fetchImpl);
  if (cacheAllowed) {
    certCache = { url: url, fetchedAt: now, keys: keys };
  }
  const key = keys.get(kid);
  if (!key) throw new Error('مفتاح توقيع Google المطلوب غير موجود.');
  return key;
}

async function verifyGoogleIdToken(token, clientId, options) {
  const opts = options || {};
  if (!clientId) throw new Error('معرّف عميل Google غير مضبوط على الخادم.');
  if (!token || typeof token !== 'string') throw new Error('رمز الدخول من Google مفقود.');

  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error('رمز الدخول من Google غير صالح.');
  }

  const header = decodeJwtSegment(parts[0]);
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('نوع توقيع رمز Google غير مدعوم.');
  }

  const jwk = await getGoogleSigningKey(String(header.kid), opts);
  let publicKey;
  try {
    publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  } catch (e) {
    throw new Error('مفتاح Google العام غير صالح.');
  }

  const signedData = Buffer.from(parts[0] + '.' + parts[1], 'utf8');
  const signature = Buffer.from(parts[2], 'base64url');
  let signatureValid = false;
  try {
    signatureValid = crypto.verify('RSA-SHA256', signedData, publicKey, signature);
  } catch (e) {
    signatureValid = false;
  }
  if (!signatureValid) throw new Error('توقيع رمز Google غير صالح.');

  const payload = decodeJwtSegment(parts[1]);
  const nowSec = Math.floor((typeof opts.nowMs === 'number' ? opts.nowMs : Date.now()) / 1000);

  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (audiences.indexOf(clientId) === -1) {
    throw new Error('رمز Google صادر لتطبيق آخر.');
  }
  if (payload.iss !== 'https://accounts.google.com' && payload.iss !== 'accounts.google.com') {
    throw new Error('مصدر رمز Google غير موثوق.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('انتهت صلاحية رمز Google.');
  }
  if (typeof payload.iat === 'number' && payload.iat > nowSec + 300) {
    throw new Error('وقت إصدار رمز Google غير صالح.');
  }
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 60) {
    throw new Error('رمز Google غير نشط بعد.');
  }
  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
  if (!payload.sub || !payload.email || !emailVerified) {
    throw new Error('حساب Google لا يحتوي على بريد موثّق.');
  }

  return {
    sub: String(payload.sub),
    email: String(payload.email).trim().toLowerCase(),
    name: String(payload.name || payload.email).trim(),
    picture: String(payload.picture || ''),
    provider: 'google'
  };
}

module.exports = {
  verifyGoogleIdToken: verifyGoogleIdToken,
  clearGoogleCertCache: clearGoogleCertCache,
  fetchGoogleKeys: fetchGoogleKeys
};
