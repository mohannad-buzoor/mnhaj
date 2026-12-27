/* =========================================================
   منهاج — المصادقة من جهة المتصفح
   الجلسة الآن من جهة الخادم (كوكي HttpOnly)، والخادم يتحقق من
   رمز Google. هذا الملف يدير حالة الحساب في الواجهة فقط.
   ========================================================= */
(function () {
  'use strict';

  const PLANS = (window.MINHAJ_CONFIG && Array.isArray(window.MINHAJ_CONFIG.plans))
    ? window.MINHAJ_CONFIG.plans.slice()
    : [];

  const state = {
    user: null,
    access: null,
    subscription: null,
    specialAccess: null,
    pendingRequest: null,
    csrfToken: null,
    error: null
  };

  function getUser() { return state.user; }
  function getAccess() { return state.access || { allowed: false, type: 'none', planId: null, planName: null, expiresAt: null }; }
  function isAuthenticated() { return !!state.user; }
  function getError() { return state.error; }
  function getCsrfToken() { return state.csrfToken; }
  function getPendingRequest() { return state.pendingRequest; }
  function getPlan(planId) {
    return PLANS.find(function (plan) { return plan.id === planId; }) || null;
  }
  function getGoogleClientId() {
    const raw = window.MINHAJ_CONFIG ? window.MINHAJ_CONFIG.googleClientId : '';
    return String(raw || '').trim();
  }
  function scopeKey() {
    const user = getUser();
    const raw = user ? (user.sub || user.id || user.email || 'user') : 'guest';
    return String(raw).replace(/[^\w.@+-]/g, '_');
  }

  function resetState() {
    state.user = null;
    state.access = null;
    state.subscription = null;
    state.specialAccess = null;
    state.pendingRequest = null;
    state.csrfToken = null;
  }

  function applyPayload(payload) {
    if (!payload || !payload.user) {
      resetState();
      return false;
    }
    state.user = payload.user;
    state.access = payload.access || { allowed: false, type: 'none', planId: null, planName: null, expiresAt: null };
    state.subscription = payload.subscription || null;
    state.specialAccess = payload.specialAccess || null;
    state.pendingRequest = payload.pendingRequest || null;
    state.csrfToken = payload.csrfToken || null;
    state.error = null;
    return true;
  }

  function makeError(res, data, fallback) {
    const err = new Error((data && data.error) || fallback || 'تعذر تنفيذ الطلب.');
    err.status = res ? res.status : 0;
    err.code = data && data.code ? data.code : null;
    return err;
  }

  async function fetchJson(path, options) {
    const opts = options || {};
    const method = opts.method || 'GET';
    const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    const init = {
      method: method,
      headers: headers,
      credentials: 'same-origin',
      cache: 'no-store'
    };
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }

    let res;
    try {
      res = await fetch(path, init);
    } catch (e) {
      const err = new Error('تعذر الاتصال بالخادم. تأكد أن الموقع يعمل عبر node serve.js.');
      err.status = 0;
      throw err;
    }

    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      data = null;
    }
    if (!res.ok) throw makeError(res, data);
    return data;
  }

  async function init() {
    state.error = null;
    try {
      const data = await fetchJson('/api/me');
      if (!applyPayload(data)) return false;
      return true;
    } catch (err) {
      resetState();
      if (err && err.status === 401) return false;
      state.error = (err && err.message) || 'تعذر تحميل حالة الحساب من الخادم.';
      return false;
    }
  }

  async function refresh() {
    if (!state.user) return false;
    try {
      const data = await fetchJson('/api/me');
      return applyPayload(data);
    } catch (err) {
      if (err && err.status === 401) {
        resetState();
        return false;
      }
      throw err;
    }
  }

  async function authedPost(path, body) {
    if (!state.user) {
      const err = new Error('يلزم تسجيل الدخول.');
      err.status = 401;
      throw err;
    }
    const headers = {};
    if (state.csrfToken) headers['X-CSRF-Token'] = state.csrfToken;
    try {
      const data = await fetchJson(path, { method: 'POST', headers: headers, body: body === undefined ? {} : body });
      if (data && data.user) applyPayload(data);
      return data;
    } catch (err) {
      if (err && err.status === 401) resetState();
      throw err;
    }
  }

  async function loginWithGoogle(credential) {
    const data = await fetchJson('/api/auth/google', { method: 'POST', body: { credential: credential } });
    if (!applyPayload(data)) throw new Error('تعذر إنشاء جلسة الدخول.');
    return state.user;
  }

  async function loginDemo() {
    const data = await fetchJson('/api/auth/demo', { method: 'POST', body: {} });
    if (!applyPayload(data)) throw new Error('تعذر إنشاء جلسة الدخول.');
    return state.user;
  }

  async function logout() {
    try {
      if (state.user) {
        const headers = {};
        if (state.csrfToken) headers['X-CSRF-Token'] = state.csrfToken;
        await fetchJson('/api/auth/logout', { method: 'POST', headers: headers, body: {} });
      }
    } catch (err) {
      /* حتى لو انتهت الجلسة من الخادم نمسح الحالة المحلية */
    }
    resetState();
  }

  async function requestSubscription(planId) {
    return authedPost('/api/subscription-requests', { planId: planId });
  }

  async function activateDemo(planId) {
    return authedPost('/api/subscriptions/demo', { planId: planId });
  }

  function asDate(value) {
    if (!value) return null;
    const d = value instanceof Date ? value : new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }

  function getSubscriptionStatus() {
    const access = state.access || { allowed: false, type: 'none', planId: null, planName: null, expiresAt: null };
    const sub = state.subscription;
    const accessExpires = asDate(access.expiresAt);
    if (access.allowed) {
      if (access.type === 'subscription') {
        const plan = getPlan(access.planId) || (sub ? {
          id: sub.planId,
          name: sub.planName,
          price: sub.priceCents / 100,
          currency: sub.currency,
          durationDays: 0,
          description: '',
          period: '',
          features: [],
          badge: ''
        } : null);
        return {
          status: 'active',
          type: 'subscription',
          plan: plan,
          record: { expiresAt: accessExpires },
          expiresAt: accessExpires,
          subscription: sub,
          specialAccess: state.specialAccess
        };
      }
      return {
        status: 'active',
        type: 'special',
        plan: null,
        record: { expiresAt: accessExpires },
        expiresAt: accessExpires,
        subscription: sub,
        specialAccess: state.specialAccess
      };
    }
    if (sub && !sub.active) {
      const plan = getPlan(sub.planId) || {
        id: sub.planId,
        name: sub.planName,
        price: sub.priceCents / 100,
        currency: sub.currency,
        durationDays: 0,
        description: '',
        period: '',
        features: [],
        badge: ''
      };
      const subExpires = asDate(sub.expiresAt);
      return {
        status: 'expired',
        type: 'none',
        plan: plan,
        record: { expiresAt: subExpires },
        expiresAt: subExpires,
        subscription: sub,
        specialAccess: null
      };
    }
    return {
      status: 'none',
      type: 'none',
      plan: null,
      record: null,
      expiresAt: null,
      subscription: sub,
      specialAccess: state.specialAccess
    };
  }

  let googleScriptPromise = null;

  function loadGoogleScript() {
    if (window.google && window.google.accounts && window.google.accounts.id) {
      return Promise.resolve();
    }
    if (googleScriptPromise) return googleScriptPromise;

    googleScriptPromise = new Promise(function (resolve, reject) {
      const existing = document.querySelector('script[data-minhaj-gis="1"]');
      if (existing) {
        existing.addEventListener('load', function () { resolve(); });
        existing.addEventListener('error', function () {
          googleScriptPromise = null;
          reject(new Error('تعذر تحميل خدمة Google. تحقق من الاتصال بالإنترنت.'));
        });
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.dataset.minhajGis = '1';
      script.addEventListener('load', function () { resolve(); });
      script.addEventListener('error', function () {
        googleScriptPromise = null;
        reject(new Error('تعذر تحميل خدمة Google. تحقق من الاتصال بالإنترنت.'));
      });
      document.head.appendChild(script);
    });

    return googleScriptPromise;
  }

  async function mountGoogleButton(container, opts) {
    opts = opts || {};
    const clientId = getGoogleClientId();
    if (!clientId) throw new Error('لم يتم إعداد Google Client ID في config.js.');
    if (!/^[0-9A-Za-z_-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
      throw new Error('معرّف Google Client ID غير صالح.');
    }

    await loadGoogleScript();
    if (!container || !container.isConnected) return;

    if (!window.google || !window.google.accounts || !window.google.accounts.id) {
      throw new Error('تعذر تحميل خدمة تسجيل الدخول من Google.');
    }

    container.innerHTML = '';

    window.google.accounts.id.initialize({
      client_id: clientId,
      auto_select: false,
      cancel_on_tap_outside: true,
      ux_mode: 'popup',
      context: 'signin',
      callback: function (response) {
        if (!response || !response.credential) {
          if (typeof opts.onError === 'function') opts.onError(new Error('لم يصل رمز الدخول من Google.'));
          return;
        }
        loginWithGoogle(response.credential).then(function (user) {
          if (typeof opts.onSuccess === 'function') opts.onSuccess(user);
        }).catch(function (err) {
          if (typeof opts.onError === 'function') opts.onError(err);
        });
      }
    });

    const containerWidth = Math.floor(container.clientWidth) || 300;
    const width = Math.max(200, Math.min(400, containerWidth));

    window.google.accounts.id.renderButton(container, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'signin_with',
      shape: 'pill',
      logo_alignment: 'center',
      locale: 'ar',
      width: width
    });
  }

  window.MinhajAuth = {
    PLANS: PLANS,
    init: init,
    refresh: refresh,
    isAuthenticated: isAuthenticated,
    getUser: getUser,
    getAccess: getAccess,
    getError: getError,
    getCsrfToken: getCsrfToken,
    getPendingRequest: getPendingRequest,
    getPlan: getPlan,
    scopeKey: scopeKey,
    loginWithGoogle: loginWithGoogle,
    loginDemo: loginDemo,
    logout: logout,
    requestSubscription: requestSubscription,
    activateDemo: activateDemo,
    getSubscriptionStatus: getSubscriptionStatus,
    getGoogleClientId: getGoogleClientId,
    loadGoogleScript: loadGoogleScript,
    mountGoogleButton: mountGoogleButton
  };
})();
