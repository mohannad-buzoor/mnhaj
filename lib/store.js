'use strict';

/* طبقة البيانات: المستخدمون، الاشتراكات، المدفوعات، الوصول المميز، وتقارير الإدارة. */
const DAY_MS = 24 * 60 * 60 * 1000;

function nowIso() {
  return new Date().toISOString();
}

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (e) { /* تجاهل */ }
    throw err;
  }
}

function toBool(value) {
  return value ? true : false;
}

function findUserById(db, id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
}

function findUserByEmail(db, email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim().toLowerCase()) || null;
}

function findUserBySub(db, sub) {
  return db.prepare('SELECT * FROM users WHERE google_sub = ?').get(String(sub)) || null;
}

function userBase(user) {
  return {
    id: user.id,
    sub: user.google_sub || ('user-' + user.id),
    email: user.email,
    name: user.name || user.email,
    picture: user.picture || '',
    provider: user.provider,
    isDemo: toBool(user.is_demo),
    isPlaceholder: toBool(user.is_placeholder),
    createdAt: user.created_at,
    lastLoginAt: user.last_login_at,
    lastSeenAt: user.last_seen_at,
    lastIp: user.last_ip,
    lastUserAgent: user.last_user_agent,
    loginCount: user.login_count
  };
}

function publicUser(user) {
  return {
    id: user.id,
    sub: user.google_sub || ('user-' + user.id),
    email: user.email,
    name: user.name || user.email,
    picture: user.picture || '',
    provider: user.provider,
    isDemo: toBool(user.is_demo),
    createdAt: user.created_at
  };
}

function createPlaceholderUser(db, email, name) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const existing = findUserByEmail(db, cleanEmail);
  if (existing) return existing;
  const now = nowIso();
  const displayName = String(name || '').trim() || cleanEmail.split('@')[0];
  const info = db.prepare(
    'INSERT INTO users (google_sub, email, name, picture, provider, is_demo, is_placeholder, created_at) VALUES (NULL, ?, ?, ?, ?, 0, 1, ?)'
  ).run(cleanEmail, displayName, '', 'placeholder', now);
  return findUserById(db, Number(info.lastInsertRowid));
}

function upsertGoogleUser(db, profile) {
  const now = nowIso();
  const bySub = findUserBySub(db, profile.sub);
  if (bySub) {
    const other = findUserByEmail(db, profile.email);
    const emailFree = !other || other.id === bySub.id;
    const emailToUse = emailFree ? profile.email : bySub.email;
    db.prepare(
      'UPDATE users SET email = ?, name = ?, picture = ?, provider = ?, is_placeholder = 0 WHERE id = ?'
    ).run(emailToUse, profile.name || bySub.name || profile.email, profile.picture || '', 'google', bySub.id);
    return findUserById(db, bySub.id);
  }

  const byEmail = findUserByEmail(db, profile.email);
  if (byEmail) {
    if (byEmail.google_sub && byEmail.google_sub !== profile.sub) {
      throw new Error('هذا البريد الإلكتروني مرتبط بحساب Google آخر.');
    }
    db.prepare(
      'UPDATE users SET google_sub = ?, name = ?, picture = ?, provider = ?, is_placeholder = 0 WHERE id = ?'
    ).run(profile.sub, profile.name || byEmail.name || profile.email, profile.picture || '', 'google', byEmail.id);
    return findUserById(db, byEmail.id);
  }

  const info = db.prepare(
    'INSERT INTO users (google_sub, email, name, picture, provider, is_demo, is_placeholder, created_at) VALUES (?, ?, ?, ?, ?, 0, 0, ?)'
  ).run(profile.sub, profile.email, profile.name || profile.email, profile.picture || '', 'google', now);
  return findUserById(db, Number(info.lastInsertRowid));
}

function ensureDemoUser(db) {
  const now = nowIso();
  let user = findUserBySub(db, 'demo-user');
  if (!user) user = findUserByEmail(db, 'demo@minhaj.local');
  if (user) {
    db.prepare(
      'UPDATE users SET google_sub = COALESCE(google_sub, ?), is_demo = 1, provider = ?, is_placeholder = 0 WHERE id = ?'
    ).run('demo-user', 'demo', user.id);
    return findUserById(db, user.id);
  }
  const info = db.prepare(
    'INSERT INTO users (google_sub, email, name, picture, provider, is_demo, is_placeholder, created_at) VALUES (?, ?, ?, ?, ?, 1, 0, ?)'
  ).run('demo-user', 'demo@minhaj.local', 'معلم تجريبي', '', 'demo', now);
  return findUserById(db, Number(info.lastInsertRowid));
}

function touchLogin(db, userId, ip, userAgent, provider) {
  const now = nowIso();
  db.prepare(
    'UPDATE users SET last_login_at = ?, last_seen_at = ?, last_ip = ?, last_user_agent = ?, login_count = login_count + 1 WHERE id = ?'
  ).run(now, now, ip, userAgent, userId);
  db.prepare(
    'INSERT INTO login_events (user_id, ip, user_agent, provider, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(userId, ip, userAgent, provider, now);
}

function touchPresence(db, user, ip, userAgent) {
  if (!user) return;
  const now = nowIso();
  const recent = user.last_seen_at && (Date.now() - new Date(user.last_seen_at).getTime() < 5 * 60 * 1000);
  const sameAddress = user.last_ip === ip && user.last_user_agent === userAgent;
  if (recent && sameAddress) return;
  db.prepare('UPDATE users SET last_seen_at = ?, last_ip = ?, last_user_agent = ? WHERE id = ?').run(now, ip, userAgent, user.id);
  user.last_seen_at = now;
  user.last_ip = ip;
  user.last_user_agent = userAgent;
}

function latestSubscriptionRow(db, userId) {
  return db.prepare(
    'SELECT * FROM subscriptions WHERE user_id = ? ORDER BY expires_at DESC, id DESC LIMIT 1'
  ).get(userId) || null;
}

function activeSubscriptionRow(db, userId, now) {
  return db.prepare(
    'SELECT * FROM subscriptions WHERE user_id = ? AND expires_at > ? ORDER BY expires_at DESC, id DESC LIMIT 1'
  ).get(userId, now || nowIso()) || null;
}

function activeSpecialRow(db, userId, now) {
  return db.prepare(
    'SELECT * FROM special_access WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?) ORDER BY id DESC LIMIT 1'
  ).get(userId, now || nowIso()) || null;
}

function pendingRequestRow(db, userId) {
  return db.prepare(
    "SELECT * FROM subscription_requests WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1"
  ).get(userId) || null;
}

function computeAccess(db, userId, now) {
  const moment = now || nowIso();
  const sub = activeSubscriptionRow(db, userId, moment);
  if (sub) {
    return {
      allowed: true,
      type: 'subscription',
      planId: sub.plan_id,
      planName: sub.plan_name,
      expiresAt: sub.expires_at,
      source: sub.source
    };
  }
  const special = activeSpecialRow(db, userId, moment);
  if (special) {
    return {
      allowed: true,
      type: 'special',
      planId: null,
      planName: null,
      expiresAt: special.expires_at,
      reason: special.reason || ''
    };
  }
  return { allowed: false, type: 'none', planId: null, planName: null, expiresAt: null };
}

function subscriptionApi(row, now) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    planId: row.plan_id,
    planName: row.plan_name,
    priceCents: row.price_cents,
    currency: row.currency,
    source: row.source,
    paymentId: row.payment_id,
    startedAt: row.started_at,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    createdByAdminId: row.created_by_admin_id,
    note: row.note,
    active: row.expires_at > (now || nowIso())
  };
}

function paymentApi(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    userEmail: row.user_email || null,
    userName: row.user_name || null,
    planId: row.plan_id,
    planName: row.plan_name,
    amountCents: row.amount_cents,
    currency: row.currency,
    status: row.status,
    method: row.method,
    reference: row.reference,
    note: row.note,
    gateway: row.gateway,
    gatewayRef: row.gateway_ref,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    recordedByAdminEmail: row.admin_email || null
  };
}

function requestApi(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    userEmail: row.user_email || null,
    userName: row.user_name || null,
    userLastIp: row.user_last_ip || null,
    planId: row.plan_id,
    planName: row.plan_name,
    amountCents: row.amount_cents,
    currency: row.currency,
    status: row.status,
    note: row.note,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
    reviewedByAdminId: row.reviewed_by_admin_id
  };
}

function specialApi(row, now) {
  if (!row) return null;
  const moment = now || nowIso();
  const active = !row.revoked_at && (!row.expires_at || row.expires_at > moment);
  return {
    id: row.id,
    userId: row.user_id,
    userEmail: row.user_email || null,
    userName: row.user_name || null,
    reason: row.reason,
    expiresAt: row.expires_at,
    grantedByAdminId: row.granted_by_admin_id,
    grantedByAdminEmail: row.admin_email || null,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
    active: active
  };
}

function buildUserPayload(db, user, csrfToken) {
  const now = nowIso();
  const access = computeAccess(db, user.id, now);
  const latestSub = latestSubscriptionRow(db, user.id);
  const special = activeSpecialRow(db, user.id, now);
  const pending = pendingRequestRow(db, user.id);
  return {
    user: publicUser(user),
    csrfToken: csrfToken,
    access: access,
    subscription: subscriptionApi(latestSub, now),
    specialAccess: specialApi(special, now),
    pendingRequest: pending ? {
      id: pending.id,
      planId: pending.plan_id,
      planName: pending.plan_name,
      amountCents: pending.amount_cents,
      currency: pending.currency,
      createdAt: pending.created_at
    } : null
  };
}

function activateSubscription(db, userId, plan, opts) {
  const options = opts || {};
  const now = options.now instanceof Date ? options.now : new Date();
  const nowS = now.toISOString();
  const current = db.prepare(
    'SELECT * FROM subscriptions WHERE user_id = ? AND plan_id = ? AND expires_at > ? ORDER BY expires_at DESC LIMIT 1'
  ).get(userId, plan.id, nowS);
  const base = current ? new Date(current.expires_at) : now;
  const expiresAt = new Date(base.getTime() + plan.durationDays * DAY_MS);
  const info = db.prepare(
    'INSERT INTO subscriptions (user_id, plan_id, plan_name, price_cents, currency, source, payment_id, started_at, expires_at, created_at, created_by_admin_id, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    userId,
    plan.id,
    plan.name,
    plan.priceCents,
    plan.currency,
    options.source || 'manual',
    options.paymentId || null,
    nowS,
    expiresAt.toISOString(),
    nowS,
    options.adminId || null,
    options.note || null
  );
  return db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(Number(info.lastInsertRowid));
}

function recordPaymentAndActivate(db, opts) {
  const now = new Date();
  const nowS = now.toISOString();
  const plan = opts.plan;
  return transaction(db, function () {
    let payment;
    const paymentInfo = db.prepare(
      'INSERT INTO payments (user_id, plan_id, plan_name, amount_cents, currency, status, method, reference, note, gateway, created_at, paid_at, recorded_by_admin_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      opts.userId,
      plan.id,
      plan.name,
      opts.amountCents,
      plan.currency,
      'paid',
      opts.method || 'يدوي',
      opts.reference || null,
      opts.note || null,
      opts.gateway || 'manual',
      nowS,
      nowS,
      opts.adminId || null
    );
    payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(paymentInfo.lastInsertRowid));
    const subscription = activateSubscription(db, opts.userId, plan, {
      source: opts.gateway || 'manual',
      paymentId: payment.id,
      adminId: opts.adminId || null,
      note: opts.note || null,
      now: now
    });
    if (opts.requestId) {
      const update = db.prepare(
        "UPDATE subscription_requests SET status = 'approved', reviewed_at = ?, reviewed_by_admin_id = ?, note = COALESCE(?, note) WHERE id = ? AND status = 'pending'"
      ).run(nowS, opts.adminId || null, opts.note || null, opts.requestId);
      if (!update.changes) throw new Error('طلب الاشتراك لم يعد قيد المراجعة.');
    }
    return { payment: payment, subscription: subscription };
  });
}

function grantSpecialAccess(db, userId, opts) {
  const now = nowIso();
  return transaction(db, function () {
    db.prepare('UPDATE special_access SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, userId);
    const info = db.prepare(
      'INSERT INTO special_access (user_id, reason, expires_at, granted_by_admin_id, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(userId, opts.reason || null, opts.expiresAt || null, opts.adminId || null, now);
    return db.prepare('SELECT * FROM special_access WHERE id = ?').get(Number(info.lastInsertRowid));
  });
}

function revokeSpecialAccess(db, userId) {
  return db.prepare(
    'UPDATE special_access SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL'
  ).run(nowIso(), userId);
}

function getUserSummary(db, user, now) {
  const moment = now || nowIso();
  const access = computeAccess(db, user.id, moment);
  const latestSub = latestSubscriptionRow(db, user.id);
  const special = activeSpecialRow(db, user.id, moment);
  const pending = pendingRequestRow(db, user.id);
  return {
    ...userBase(user),
    access: access,
    subscription: subscriptionApi(latestSub, moment),
    specialAccess: specialApi(special, moment),
    pendingRequest: pending ? {
      id: pending.id,
      planId: pending.plan_id,
      planName: pending.plan_name,
      amountCents: pending.amount_cents,
      currency: pending.currency,
      createdAt: pending.created_at
    } : null
  };
}

function listUsers(db, opts) {
  const options = opts || {};
  const now = nowIso();
  const search = String(options.search || '').trim().toLowerCase();
  const filter = String(options.filter || 'all');
  const users = db.prepare('SELECT * FROM users ORDER BY COALESCE(last_login_at, created_at) DESC LIMIT 1000').all();
  let mapped = users.map(function (user) { return getUserSummary(db, user, now); });
  if (search) {
    mapped = mapped.filter(function (user) {
      return [user.email, user.name, user.lastIp, user.sub, String(user.id)].some(function (field) {
        return String(field || '').toLowerCase().indexOf(search) !== -1;
      });
    });
  }
  if (filter === 'subscribed') mapped = mapped.filter(function (u) { return u.access.type === 'subscription'; });
  else if (filter === 'special') mapped = mapped.filter(function (u) { return !!u.specialAccess; });
  else if (filter === 'none') mapped = mapped.filter(function (u) { return !u.access.allowed; });
  else if (filter === 'demo') mapped = mapped.filter(function (u) { return u.isDemo; });
  else if (filter === 'pending') mapped = mapped.filter(function (u) { return !!u.pendingRequest; });
  else if (filter === 'placeholder') mapped = mapped.filter(function (u) { return u.isPlaceholder; });
  return mapped;
}

function getUserDetail(db, userId) {
  const user = findUserById(db, userId);
  if (!user) return null;
  const now = nowIso();
  const summary = getUserSummary(db, user, now);
  const subscriptions = db.prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(userId)
    .map(function (row) { return subscriptionApi(row, now); });
  const payments = db.prepare(
    'SELECT p.*, u.email AS user_email, u.name AS user_name, a.email AS admin_email FROM payments p JOIN users u ON u.id = p.user_id LEFT JOIN admins a ON a.id = p.recorded_by_admin_id WHERE p.user_id = ? ORDER BY p.id DESC LIMIT 50'
  ).all(userId).map(paymentApi);
  const requests = db.prepare(
    'SELECT r.*, u.email AS user_email, u.name AS user_name, u.last_ip AS user_last_ip FROM subscription_requests r JOIN users u ON u.id = r.user_id WHERE r.user_id = ? ORDER BY r.id DESC LIMIT 50'
  ).all(userId).map(requestApi);
  const special = db.prepare(
    'SELECT s.*, u.email AS user_email, u.name AS user_name, a.email AS admin_email FROM special_access s JOIN users u ON u.id = s.user_id LEFT JOIN admins a ON a.id = s.granted_by_admin_id WHERE s.user_id = ? ORDER BY s.id DESC'
  ).all(userId).map(function (row) { return specialApi(row, now); });
  const loginEvents = db.prepare(
    'SELECT id, ip, user_agent, provider, created_at FROM login_events WHERE user_id = ? ORDER BY id DESC LIMIT 100'
  ).all(userId).map(function (row) {
    return { id: row.id, ip: row.ip, userAgent: row.user_agent, provider: row.provider, createdAt: row.created_at };
  });
  return {
    user: summary,
    subscriptions: subscriptions,
    payments: payments,
    requests: requests,
    specialAccess: special,
    loginEvents: loginEvents
  };
}

function listRequests(db, status) {
  const wanted = String(status || 'all');
  let rows;
  if (wanted === 'pending') {
    rows = db.prepare(
      'SELECT r.*, u.email AS user_email, u.name AS user_name, u.last_ip AS user_last_ip FROM subscription_requests r JOIN users u ON u.id = r.user_id WHERE r.status = \'pending\' ORDER BY r.id DESC LIMIT 300'
    ).all();
  } else if (wanted === 'all') {
    rows = db.prepare(
      'SELECT r.*, u.email AS user_email, u.name AS user_name, u.last_ip AS user_last_ip FROM subscription_requests r JOIN users u ON u.id = r.user_id ORDER BY CASE WHEN r.status = \'pending\' THEN 0 ELSE 1 END, r.id DESC LIMIT 300'
    ).all();
  } else {
    rows = db.prepare(
      'SELECT r.*, u.email AS user_email, u.name AS user_name, u.last_ip AS user_last_ip FROM subscription_requests r JOIN users u ON u.id = r.user_id WHERE r.status = ? ORDER BY r.id DESC LIMIT 300'
    ).all(wanted);
  }
  return rows.map(requestApi);
}

function listPayments(db, limit) {
  const max = Math.max(1, Math.min(500, Number(limit) || 200));
  return db.prepare(
    'SELECT p.*, u.email AS user_email, u.name AS user_name, a.email AS admin_email FROM payments p JOIN users u ON u.id = p.user_id LEFT JOIN admins a ON a.id = p.recorded_by_admin_id ORDER BY p.id DESC LIMIT ?'
  ).all(max).map(paymentApi);
}

function listSpecialAccess(db, status) {
  const now = nowIso();
  const rows = db.prepare(
    'SELECT s.*, u.email AS user_email, u.name AS user_name, a.email AS admin_email FROM special_access s JOIN users u ON u.id = s.user_id LEFT JOIN admins a ON a.id = s.granted_by_admin_id ORDER BY s.id DESC LIMIT 500'
  ).all();
  const mapped = rows.map(function (row) { return specialApi(row, now); });
  return status === 'all' ? mapped : mapped.filter(function (row) { return row.active; });
}

function getDashboard(db, config) {
  const now = new Date();
  const nowS = now.toISOString();
  const monthKey = nowS.slice(0, 7);
  const yearKey = nowS.slice(0, 4);

  const totalRevenue = db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS cents FROM payments WHERE status = 'paid'").get().cents;
  const monthRevenue = db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS cents FROM payments WHERE status = 'paid' AND substr(COALESCE(paid_at, created_at), 1, 7) = ?").get(monthKey).cents;
  const yearRevenue = db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS cents FROM payments WHERE status = 'paid' AND substr(COALESCE(paid_at, created_at), 1, 4) = ?").get(yearKey).cents;

  const activeSubscribers = db.prepare(
    "SELECT COUNT(DISTINCT s.user_id) AS count FROM subscriptions s JOIN users u ON u.id = s.user_id WHERE s.expires_at > ? AND s.source != 'demo' AND u.is_demo = 0"
  ).get(nowS).count;
  const activeSubscriptions = db.prepare(
    "SELECT COUNT(*) AS count FROM subscriptions s JOIN users u ON u.id = s.user_id WHERE s.expires_at > ? AND s.source != 'demo' AND u.is_demo = 0"
  ).get(nowS).count;
  const specialAccounts = db.prepare(
    "SELECT COUNT(DISTINCT s.user_id) AS count FROM special_access s JOIN users u ON u.id = s.user_id WHERE s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at > ?) AND u.is_demo = 0"
  ).get(nowS).count;
  const registeredUsers = db.prepare('SELECT COUNT(*) AS count FROM users WHERE is_demo = 0').get().count;
  const demoUsers = db.prepare('SELECT COUNT(*) AS count FROM users WHERE is_demo = 1').get().count;
  const pendingRequests = db.prepare("SELECT COUNT(*) AS count FROM subscription_requests WHERE status = 'pending'").get().count;

  const monthlyRows = db.prepare(
    "SELECT substr(COALESCE(paid_at, created_at), 1, 7) AS month, COALESCE(SUM(amount_cents), 0) AS cents, COUNT(*) AS count FROM payments WHERE status = 'paid' GROUP BY month"
  ).all();
  const monthlyMap = new Map();
  monthlyRows.forEach(function (row) { monthlyMap.set(row.month, row); });
  const monthly = [];
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = d.toISOString().slice(0, 7);
    const row = monthlyMap.get(key);
    monthly.push({
      month: key,
      revenueCents: row ? row.cents : 0,
      payments: row ? row.count : 0
    });
  }

  const planBreakdown = (config.plans || []).map(function (plan) {
    const activeCount = db.prepare(
      "SELECT COUNT(DISTINCT s.user_id) AS count FROM subscriptions s JOIN users u ON u.id = s.user_id WHERE s.plan_id = ? AND s.expires_at > ? AND s.source != 'demo' AND u.is_demo = 0"
    ).get(plan.id, nowS).count;
    const revenue = db.prepare(
      "SELECT COALESCE(SUM(amount_cents), 0) AS cents FROM payments WHERE status = 'paid' AND plan_id = ?"
    ).get(plan.id).cents;
    return {
      planId: plan.id,
      planName: plan.name,
      priceCents: plan.priceCents,
      activeSubscribers: activeCount,
      revenueCents: revenue
    };
  });

  const recentPayments = db.prepare(
    "SELECT p.*, u.email AS user_email, u.name AS user_name, a.email AS admin_email FROM payments p JOIN users u ON u.id = p.user_id LEFT JOIN admins a ON a.id = p.recorded_by_admin_id WHERE p.status = 'paid' ORDER BY COALESCE(p.paid_at, p.created_at) DESC LIMIT 5"
  ).all().map(paymentApi);

  const recentUsers = db.prepare(
    'SELECT id, email, name, created_at, last_login_at, last_seen_at, last_ip, is_demo, is_placeholder FROM users WHERE is_demo = 0 ORDER BY created_at DESC LIMIT 5'
  ).all().map(function (u) {
    return {
      id: u.id, email: u.email, name: u.name, createdAt: u.created_at, lastLoginAt: u.last_login_at,
      lastSeenAt: u.last_seen_at, lastIp: u.last_ip, isPlaceholder: toBool(u.is_placeholder)
    };
  });

  return {
    generatedAt: nowS,
    currency: 'USD',
    totals: {
      revenueCents: totalRevenue,
      monthRevenueCents: monthRevenue,
      yearRevenueCents: yearRevenue,
      activeSubscribers: activeSubscribers,
      activeSubscriptions: activeSubscriptions,
      specialAccounts: specialAccounts,
      registeredUsers: registeredUsers,
      demoUsers: demoUsers,
      pendingRequests: pendingRequests
    },
    monthly: monthly,
    planBreakdown: planBreakdown,
    recentPayments: recentPayments,
    recentUsers: recentUsers
  };
}

module.exports = {
  nowIso: nowIso,
  transaction: transaction,
  findUserById: findUserById,
  findUserByEmail: findUserByEmail,
  findUserBySub: findUserBySub,
  userBase: userBase,
  publicUser: publicUser,
  createPlaceholderUser: createPlaceholderUser,
  upsertGoogleUser: upsertGoogleUser,
  ensureDemoUser: ensureDemoUser,
  touchLogin: touchLogin,
  touchPresence: touchPresence,
  latestSubscriptionRow: latestSubscriptionRow,
  activeSubscriptionRow: activeSubscriptionRow,
  activeSpecialRow: activeSpecialRow,
  pendingRequestRow: pendingRequestRow,
  computeAccess: computeAccess,
  subscriptionApi: subscriptionApi,
  paymentApi: paymentApi,
  requestApi: requestApi,
  specialApi: specialApi,
  buildUserPayload: buildUserPayload,
  activateSubscription: activateSubscription,
  recordPaymentAndActivate: recordPaymentAndActivate,
  grantSpecialAccess: grantSpecialAccess,
  revokeSpecialAccess: revokeSpecialAccess,
  getUserSummary: getUserSummary,
  listUsers: listUsers,
  getUserDetail: getUserDetail,
  listRequests: listRequests,
  listPayments: listPayments,
  listSpecialAccess: listSpecialAccess,
  getDashboard: getDashboard
};
