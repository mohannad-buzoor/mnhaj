/* =========================================================
   منهاج — Google Drive من جهة المتصفح
   يطلب صلاحية Drive (ملفات التطبيق + بيانات التطبيق) عبر Google Identity
   Services، ويحفظ Access Token في sessionStorage فقط. الخادم لا يخزنه.
   ========================================================= */
(function () {
  'use strict';

  const TOKEN_KEY = 'minhaj.drive.token.v1';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.appdata';
  const GIS_URL = 'https://accounts.google.com/gsi/client';

  function clientId() {
    const raw = window.MINHAJ_CONFIG ? window.MINHAJ_CONFIG.googleClientId : '';
    return String(raw || '').trim();
  }

  function makeError(message, status, code) {
    const err = new Error(message || 'تعذر تنفيذ طلب Google Drive.');
    err.status = status || 0;
    err.code = code || null;
    return err;
  }

  function readStoredToken() {
    try {
      const raw = sessionStorage.getItem(TOKEN_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || !data.accessToken) return null;
      if (data.expiresAt && Number(data.expiresAt) <= Date.now() + 30000) {
        sessionStorage.removeItem(TOKEN_KEY);
        return null;
      }
      return data;
    } catch (e) {
      return null;
    }
  }

  function storeToken(response) {
    const data = {
      accessToken: String(response.access_token || ''),
      expiresAt: Date.now() + Math.max(60, Number(response.expires_in) || 3600) * 1000 - 45000
    };
    try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify(data)); } catch (e) { /* تجاهل */ }
    return data;
  }

  function getToken() {
    const data = readStoredToken();
    return data ? data.accessToken : null;
  }

  function isConnected() {
    return !!getToken();
  }

  function disconnect() {
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* تجاهل */ }
  }

  function csrfToken() {
    return window.MinhajAuth && typeof window.MinhajAuth.getCsrfToken === 'function'
      ? (window.MinhajAuth.getCsrfToken() || '')
      : '';
  }

  function loadGis() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) {
      return Promise.resolve();
    }
    return new Promise(function (resolve, reject) {
      const existing = document.querySelector('script[data-minhaj-gis="1"]');
      if (existing) {
        existing.addEventListener('load', function () { resolve(); }, { once: true });
        existing.addEventListener('error', function () { reject(makeError('تعذر تحميل خدمة Google.')); }, { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = GIS_URL;
      script.async = true;
      script.defer = true;
      script.dataset.minhajGis = '1';
      script.onload = function () { resolve(); };
      script.onerror = function () { reject(makeError('تعذر تحميل خدمة Google. تحقق من الاتصال.')); };
      document.head.appendChild(script);
    });
  }

  async function connect(options) {
    const opts = options || {};
    const existing = getToken();
    if (existing && !opts.force) return existing;
    const id = clientId();
    if (!id) {
      throw makeError('لم يتم ضبط Google Client ID. لا يمكن ربط Google Drive.', 0, 'GOOGLE_NOT_CONFIGURED');
    }
    await loadGis();
    return new Promise(function (resolve, reject) {
      let settled = false;
      let timer = null;
      const finish = function (fn, value) {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        fn(value);
      };
      timer = setTimeout(function () {
        finish(reject, makeError('لم تستجب نافذة Google Drive. تأكد من السماح بالنوافذ المنبثقة، ومن إضافة نطاق الموقع إلى Authorized JavaScript origins، وتفعيل Google Drive API.', 401, 'DRIVE_CONNECT_TIMEOUT'));
      }, 30000);
      try {
        const tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: id,
          scope: SCOPE,
          include_granted_scopes: true,
          callback: function (response) {
            if (response && response.error) {
              finish(reject, makeError('لم يتم منح صلاحية Google Drive: ' + (response.error_description || response.error), 403, 'DRIVE_CONSENT_DENIED'));
              return;
            }
            if (!response || !response.access_token) {
              finish(reject, makeError('لم يصل رمز Google Drive.', 401, 'DRIVE_TOKEN_MISSING'));
              return;
            }
            storeToken(response);
            finish(resolve, response.access_token);
          },
          error_callback: function (err) {
            const type = err && err.type ? err.type : 'unknown';
            const message = type === 'popup_closed'
              ? 'تم إغلاق نافذة ربط Google Drive قبل إكمال الصلاحية.'
              : 'تعذر ربط Google Drive. تأكد من السماح بالنوافذ المنبثقة، ومن إضافة نطاق الموقع إلى Authorized JavaScript origins، وتفعيل Google Drive API.';
            finish(reject, makeError(message, 401, 'DRIVE_CONNECT_CANCELLED'));
          }
        });
        tokenClient.requestAccessToken({ prompt: opts.force ? 'consent' : '' });
      } catch (err) {
        finish(reject, makeError('تعذر فتح نافذة ربط Google Drive: ' + (err && err.message ? err.message : err), 401, 'DRIVE_CONNECT_FAILED'));
      }
    });
  }

  async function parseError(res) {
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    const err = makeError((data && data.error) || 'تعذر تنفيذ طلب Google Drive.', res.status, data && data.code ? data.code : null);
    if (res.status === 401) disconnect();
    return err;
  }

  async function requestJson(path, options) {
    const token = getToken();
    if (!token) throw makeError('اربط Google Drive أولًا لحفظ ملفاتك وقراءتها.', 401, 'DRIVE_CONNECT_REQUIRED');
    const opts = options || {};
    const method = opts.method || 'GET';
    const headers = { Accept: 'application/json', Authorization: 'Bearer ' + token };
    const init = { method: method, headers: headers, credentials: 'same-origin', cache: 'no-store' };
    if (method !== 'GET' && method !== 'HEAD') {
      const csrf = csrfToken();
      if (csrf) headers['X-CSRF-Token'] = csrf;
    }
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    let res;
    try {
      res = await fetch(path, init);
    } catch (e) {
      throw makeError('تعذر الاتصال بالخادم. تحقق من الإنترنت.', 0, 'NETWORK');
    }
    if (!res.ok) throw await parseError(res);
    try {
      return await res.json();
    } catch (e) {
      return null;
    }
  }

  async function requestBlob(path) {
    const token = getToken();
    if (!token) throw makeError('اربط Google Drive أولًا لحفظ ملفاتك وقراءتها.', 401, 'DRIVE_CONNECT_REQUIRED');
    let res;
    try {
      res = await fetch(path, {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/pdf' },
        credentials: 'same-origin',
        cache: 'no-store'
      });
    } catch (e) {
      throw makeError('تعذر الاتصال بالخادم. تحقق من الإنترنت.', 0, 'NETWORK');
    }
    if (!res.ok) throw await parseError(res);
    return await res.blob();
  }

  async function listLibrary() {
    return await requestJson('/api/drive/library', { method: 'GET' });
  }

  async function saveToDrive(payload) {
    return await requestJson('/api/drive/library', { method: 'POST', body: payload });
  }

  async function deleteFromDrive(id) {
    return await requestJson('/api/drive/library/' + encodeURIComponent(id), { method: 'DELETE' });
  }

  async function fetchLibraryPdf(id) {
    return await requestBlob('/api/drive/library/' + encodeURIComponent(id) + '/file');
  }

  async function downloadPdf(payload) {
    const csrf = csrfToken();
    const headers = { 'Content-Type': 'application/json', Accept: 'application/pdf' };
    if (csrf) headers['X-CSRF-Token'] = csrf;
    let res;
    try {
      res = await fetch('/api/files/pdf', {
        method: 'POST',
        credentials: 'same-origin',
        headers: headers,
        body: JSON.stringify(payload || {})
      });
    } catch (e) {
      throw makeError('تعذر الاتصال بالخادم. تحقق من الإنترنت.', 0, 'NETWORK');
    }
    if (!res.ok) throw await parseError(res);
    return await res.blob();
  }

  window.MinhajDrive = {
    connect: connect,
    disconnect: disconnect,
    isConnected: isConnected,
    getToken: getToken,
    listLibrary: listLibrary,
    saveToDrive: saveToDrive,
    deleteFromDrive: deleteFromDrive,
    fetchLibraryPdf: fetchLibraryPdf,
    downloadPdf: downloadPdf
  };
})();
