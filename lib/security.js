'use strict';

const crypto = require('node:crypto');

function randomToken(bytes) {
  return crypto.randomBytes(bytes || 32).toString('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return 'scrypt$' + salt + '$' + derived;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  let expected;
  try {
    expected = Buffer.from(parts[2], 'hex');
  } catch (e) {
    return false;
  }
  let derived;
  try {
    derived = crypto.scryptSync(String(password), parts[1], 64);
  } catch (e) {
    return false;
  }
  if (!expected || expected.length !== derived.length) return false;
  return crypto.timingSafeEqual(expected, derived);
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  if (!left.length || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  String(header).split(';').forEach(function (part) {
    const index = part.indexOf('=');
    if (index === -1) return;
    const name = part.slice(0, index).trim();
    if (!name) return;
    let value = part.slice(index + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch (e) {
      /* اترك القيمة كما هي */
    }
    out[name] = value;
  });
  return out;
}

function serializeCookie(name, value, options) {
  const opts = options || {};
  const parts = [name + '=' + encodeURIComponent(value || '')];
  if (opts.maxAge !== undefined) parts.push('Max-Age=' + Math.max(0, Math.floor(opts.maxAge)));
  parts.push('Path=' + (opts.path || '/'));
  parts.push('HttpOnly');
  parts.push('SameSite=' + (opts.sameSite || 'Lax'));
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

function normalizeIp(ip) {
  let value = String(ip || '').trim();
  if (!value) return 'unknown';
  if (value.startsWith('::ffff:')) value = value.slice(7);
  if (value === '::ffff:127.0.0.1' || value === '127.0.0.1') return '127.0.0.1';
  if (value === '::1') return '::1';
  return value.slice(0, 100);
}

function clientIp(req, trustProxy) {
  if (trustProxy) {
    const header = req.headers['x-forwarded-for'];
    if (header) {
      const first = String(header).split(',')[0].trim();
      if (first) return normalizeIp(first);
    }
  }
  const socket = req.socket || {};
  return normalizeIp(socket.remoteAddress || '');
}

function isLoopbackIp(ip) {
  return ip === '127.0.0.1' || ip === '::1';
}

module.exports = {
  randomToken: randomToken,
  hashToken: hashToken,
  hashPassword: hashPassword,
  verifyPassword: verifyPassword,
  safeEqual: safeEqual,
  parseCookies: parseCookies,
  serializeCookie: serializeCookie,
  normalizeIp: normalizeIp,
  clientIp: clientIp,
  isLoopbackIp: isLoopbackIp
};
