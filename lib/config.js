'use strict';

/* قراءة إعدادات الواجهة (config.js) من جهة الخادم حتى تكون الأسعار ومدة الخطط ومعرّف Google مصدرًا واحدًا. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'assets', 'js', 'config.js');

let cache = { mtimeMs: -1, value: {} };

function loadRawConfig() {
  let stat;
  try {
    stat = fs.statSync(CONFIG_PATH);
  } catch (e) {
    return {};
  }
  if (cache.value && cache.mtimeMs === stat.mtimeMs) return cache.value;
  const source = fs.readFileSync(CONFIG_PATH, 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(source, sandbox, { timeout: 1000, filename: CONFIG_PATH });
  const raw = sandbox.window.MINHAJ_CONFIG;
  const value = raw && typeof raw === 'object' ? raw : {};
  cache = { mtimeMs: stat.mtimeMs, value };
  return value;
}

function normalizePlan(plan) {
  if (!plan || typeof plan !== 'object' || !plan.id) return null;
  const price = Number(plan.price);
  const durationDays = Number(plan.durationDays);
  if (!Number.isFinite(price) || price < 0) return null;
  if (!Number.isFinite(durationDays) || durationDays <= 0) return null;
  return {
    id: String(plan.id),
    name: String(plan.name || plan.id),
    price: price,
    priceCents: Math.round(price * 100),
    currency: String(plan.currency || 'USD').toUpperCase(),
    period: String(plan.period || ''),
    durationDays: Math.round(durationDays),
    description: String(plan.description || ''),
    badge: String(plan.badge || ''),
    features: Array.isArray(plan.features) ? plan.features.map(String) : []
  };
}

function getConfig() {
  const raw = loadRawConfig();
  const googleClientId = String(
    process.env.GOOGLE_CLIENT_ID !== undefined ? process.env.GOOGLE_CLIENT_ID : (raw.googleClientId || '')
  ).trim();
  const allowDemoLogin = process.env.ALLOW_DEMO_LOGIN !== undefined
    ? process.env.ALLOW_DEMO_LOGIN !== '0'
    : raw.allowDemoLogin !== false;
  const plans = (Array.isArray(raw.plans) ? raw.plans : []).map(normalizePlan).filter(Boolean);
  return {
    raw: raw,
    root: ROOT,
    configPath: CONFIG_PATH,
    googleClientId: googleClientId,
    allowDemoLogin: allowDemoLogin,
    plans: plans
  };
}

function findPlan(config, planId) {
  if (!config || !Array.isArray(config.plans)) return null;
  return config.plans.find(function (plan) { return plan.id === planId; }) || null;
}

module.exports = { getConfig, findPlan, normalizePlan };
