/* =========================================================
   منهاج — لوحة الإدارة
   ========================================================= */
(function () {
  'use strict';

  const PLANS = (window.MINHAJ_CONFIG && Array.isArray(window.MINHAJ_CONFIG.plans))
    ? window.MINHAJ_CONFIG.plans.slice()
    : [];

  const state = {
    admin: null,
    csrfToken: null,
    page: 'dashboard',
    dashboard: null,
    users: [],
    userSearch: '',
    userFilter: 'all',
    requests: [],
    requestFilter: 'all',
    payments: [],
    specialAccounts: [],
    specialStatus: 'active'
  };

  const $ = function (sel, root) { return (root || document).querySelector(sel); };
  const $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function money(cents) {
    const value = (Number(cents) || 0) / 100;
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
    } catch (e) {
      return '$' + value.toFixed(2);
    }
  }

  function fmtDate(iso, withTime) {
    if (!iso) return '—';
    const date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    try {
      const options = { year: 'numeric', month: 'short', day: 'numeric' };
      if (withTime) {
        options.hour = '2-digit';
        options.minute = '2-digit';
      }
      return new Intl.DateTimeFormat('ar-EG', options).format(date);
    } catch (e) {
      return date.toLocaleString();
    }
  }

  function monthKeyLabel(key, withYear) {
    const parts = String(key || '').split('-');
    const date = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, 1));
    try {
      const opts = { month: 'short' };
      if (withYear) opts.year = 'numeric';
      return new Intl.DateTimeFormat('ar-EG', opts).format(date);
    } catch (e) {
      return key;
    }
  }

  function debounce(fn, wait) {
    let timer = null;
    return function () {
      const args = arguments;
      const self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, wait);
    };
  }

  function dateInputToIso(value) {
    if (!value) return null;
    const date = new Date(value + 'T23:59:59');
    if (isNaN(date.getTime())) return null;
    return date.toISOString();
  }

  function providerLabel(provider) {
    return ({ google: 'Google', demo: 'تجريبي', placeholder: 'لم يسجل الدخول بعد' })[provider] || provider || '—';
  }

  function sourceLabel(source) {
    return ({ manual: 'دفعة يدوية', gateway: 'بوابة دفع', demo: 'تجريبي', admin: 'إدارة' })[source] || source || '—';
  }

  function requestStatusBadge(status) {
    const labels = { pending: 'قيد المراجعة', approved: 'معتمد', rejected: 'مرفوض' };
    const classes = { pending: 'pending', approved: 'active', rejected: 'expired' };
    return '<span class="badge ' + (classes[status] || 'none') + '">' + esc(labels[status] || status) + '</span>';
  }

  function toast(message, type) {
    const host = $('#adminToasts');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'admin-toast ' + (type || '');
    el.textContent = message;
    host.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('show'); });
    setTimeout(function () {
      el.classList.remove('show');
      setTimeout(function () { el.remove(); }, 280);
    }, type === 'error' ? 5000 : 3200);
  }

  function showFormError(form, message) {
    if (!form) return;
    const el = form.querySelector('[data-form-error]');
    if (!el) return;
    el.textContent = message || '';
    el.hidden = !message;
  }

  function loadingBlock(text) {
    return '<div class="loading-block">' + esc(text || 'جارٍ التحميل...') + '</div>';
  }

  function errorBlock(message) {
    return '<div class="acard"><div class="empty-state"><strong>تعذر تحميل البيانات</strong>' + esc(message || '') + '</div></div>';
  }

  /* ---------------------------------------------------------
     API والجلسة
  --------------------------------------------------------- */
  async function api(path, options) {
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
    if (method !== 'GET' && state.csrfToken) {
      headers['X-CSRF-Token'] = state.csrfToken;
    }

    let res;
    try {
      res = await fetch(path, init);
    } catch (e) {
      const err = new Error('تعذر الاتصال بالخادم. تأكد من تشغيل الخادم.');
      err.status = 0;
      throw err;
    }

    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      data = null;
    }

    if (!res.ok) {
      const err = new Error((data && data.error) || 'تعذر تنفيذ الطلب.');
      err.status = res.status;
      err.code = data && data.code ? data.code : null;
      if (res.status === 401 && state.admin) {
        err.handled = true;
        sessionExpired();
      }
      throw err;
    }
    return data;
  }

  function sessionExpired() {
    state.admin = null;
    state.csrfToken = null;
    closeModal();
    renderAuth('login', 'انتهت الجلسة. سجّل الدخول مرة أخرى.');
  }

  /* ---------------------------------------------------------
     نوافذ منبثقة
  --------------------------------------------------------- */
  function openModal(html) {
    const host = $('#adminModalHost');
    if (!host) return;
    host.innerHTML = html;
    document.body.classList.add('modal-open');
  }

  function closeModal() {
    const host = $('#adminModalHost');
    if (host) host.innerHTML = '';
    document.body.classList.remove('modal-open');
  }

  function modalShell(title, subtitle, body, size) {
    return '<div class="amodal">' +
      '<div class="amodal-backdrop" data-close-modal></div>' +
      '<div class="amodal-card ' + (size || '') + '">' +
      '<div class="amodal-head"><div><h3>' + esc(title) + '</h3>' +
      (subtitle ? '<p>' + esc(subtitle) + '</p>' : '') +
      '</div><button type="button" class="xbtn" data-close-modal aria-label="إغلاق">✕</button></div>' +
      body + '</div></div>';
  }

  function historyTable(headers, rows) {
    if (!rows.length) return '<p class="muted">لا توجد بيانات.</p>';
    return '<div class="atable-wrap"><table class="atable"><thead><tr>' +
      headers.map(function (header) { return '<th>' + esc(header) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }

  function arrowDetailItem(label, value, ltr) {
    return '<div class="detail-item"><span class="detail-label">' + esc(label) + '</span>' +
      '<span class="detail-value' + (ltr ? ' ltr' : '') + '">' + esc(value === null || value === undefined || value === '' ? '—' : value) + '</span></div>';
  }

  /* ---------------------------------------------------------
     المصادقة
  --------------------------------------------------------- */
  async function boot() {
    const root = $('#adminApp');
    if (!root) return;
    root.innerHTML = '<div class="admin-auth"><div class="admin-auth-card">' + loadingBlock('جارٍ تحميل لوحة الإدارة...') + '</div></div>';

    try {
      const status = await api('/api/admin/status');
      if (!status.initialized) {
        renderAuth('setup');
        return;
      }
      try {
        const me = await api('/api/admin/me');
        state.admin = me.admin;
        state.csrfToken = me.csrfToken;
        renderShell();
        showPage('dashboard');
      } catch (err) {
        if (err && err.handled) return;
        renderAuth('login', err && err.status === 401 ? '' : (err.message || ''));
      }
    } catch (err) {
      renderAuth('login', err && err.message ? err.message : 'تعذر الاتصال بالخادم.');
    }
  }

  function renderAuth(mode, initialError) {
    state.admin = null;
    state.csrfToken = null;
    closeModal();

    const setup = mode === 'setup';
    const root = $('#adminApp');
    root.innerHTML =
      '<div class="admin-auth">' +
      '  <div class="admin-auth-card">' +
      '    <div class="admin-auth-brand"><div class="brand-mark">م</div><div><div class="brand-name">منهاج</div><div class="brand-tag">لوحة الإدارة</div></div></div>' +
      '    <h1>' + (setup ? 'إنشاء حساب المسؤول' : 'تسجيل الدخول إلى لوحة الإدارة') + '</h1>' +
      '    <p class="auth-sub">' + (setup
        ? 'هذه أول مرة تُشغّل فيها لوحة الإدارة. أنشئ حساب المسؤول للوصول إلى الإحصائيات والمستخدمين والاشتراكات.'
        : 'أدخل بريد المسؤول وكلمة المرور للوصول إلى الإحصائيات والمشتركين.') + '</p>' +
      '    <div id="adminAuthError" class="auth-error"' + (initialError ? '' : ' hidden') + '>' + esc(initialError || '') + '</div>' +
      '    <form id="adminAuthForm" class="auth-form" autocomplete="off">' +
      (setup ? '      <div class="afield"><label for="authName">اسم المسؤول</label><input type="text" id="authName" placeholder="مثال: محمد" autocomplete="name"></div>' : '') +
      '      <div class="afield"><label for="authEmail">البريد الإلكتروني</label><input type="email" id="authEmail" dir="ltr" placeholder="admin@example.com" autocomplete="username" required></div>' +
      '      <div class="afield"><label for="authPassword">كلمة المرور</label><input type="password" id="authPassword" dir="ltr" placeholder="8 أحرف على الأقل" autocomplete="' + (setup ? 'new-password' : 'current-password') + '" required></div>' +
      (setup ? '      <div class="afield"><label for="authConfirm">تأكيد كلمة المرور</label><input type="password" id="authConfirm" dir="ltr" autocomplete="new-password" required></div>' : '') +
      '      <button type="submit" class="btn primary lg full">' + (setup ? 'إنشاء الحساب والدخول' : 'دخول') + '</button>' +
      '    </form>' +
      '    <div class="auth-foot"><a href="/">← العودة إلى الموقع</a></div>' +
      '  </div>' +
      '</div>';

    const form = $('#adminAuthForm');
    const errorEl = $('#adminAuthError');

    function showAuthError(message) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    }

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      errorEl.hidden = true;
      errorEl.textContent = '';
      const email = $('#authEmail').value.trim();
      const password = $('#authPassword').value;

      if (setup) {
        if (password.length < 8) {
          showAuthError('كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
          return;
        }
        if (password !== $('#authConfirm').value) {
          showAuthError('كلمتا المرور غير متطابقتين.');
          return;
        }
      }
      if (!email || !password) {
        showAuthError('أدخل البريد الإلكتروني وكلمة المرور.');
        return;
      }

      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;

      try {
        let data;
        if (setup) {
          data = await api('/api/admin/setup', {
            method: 'POST',
            body: {
              email: email,
              password: password,
              name: $('#authName') ? $('#authName').value.trim() : ''
            }
          });
        } else {
          data = await api('/api/admin/login', {
            method: 'POST',
            body: { email: email, password: password }
          });
        }
        state.admin = data.admin;
        state.csrfToken = data.csrfToken;
        state.page = 'dashboard';
        renderShell();
        showPage('dashboard');
        toast(setup ? 'تم إنشاء حساب المسؤول بنجاح.' : 'مرحبًا بك في لوحة الإدارة.', 'ok');
      } catch (err) {
        submitBtn.disabled = false;
        showAuthError(err && err.message ? err.message : 'تعذر إتمام الدخول.');
      }
    });
  }

  /* ---------------------------------------------------------
     هيكل اللوحة
  --------------------------------------------------------- */
  function openSidebar() {
    const sidebar = $('#adminSidebar');
    const overlay = $('#adminSidebarOverlay');
    if (sidebar) sidebar.classList.add('open');
    if (overlay) overlay.classList.add('open');
  }

  function closeSidebar() {
    const sidebar = $('#adminSidebar');
    const overlay = $('#adminSidebarOverlay');
    if (sidebar) sidebar.classList.remove('open');
    if (overlay) overlay.classList.remove('open');
  }

  function renderShell() {
    const admin = state.admin || {};
    const app = $('#adminApp');
    app.innerHTML =
      '<div class="admin-shell">' +
      '  <div class="admin-sidebar-overlay" id="adminSidebarOverlay"></div>' +
      '  <aside class="admin-sidebar" id="adminSidebar">' +
      '    <div class="admin-brand"><div class="brand-mark">م</div><div><div class="brand-name">منهاج</div><div class="brand-tag">لوحة الإدارة</div></div></div>' +
      '    <nav class="admin-nav" aria-label="أقسام لوحة الإدارة">' +
      '      <button type="button" class="admin-nav-btn" data-page="dashboard"><span class="nav-ico">📊</span><span>لوحة التحكم</span></button>' +
      '      <button type="button" class="admin-nav-btn" data-page="users"><span class="nav-ico">👥</span><span>المستخدمون والمشتركون</span></button>' +
      '      <button type="button" class="admin-nav-btn" data-page="requests"><span class="nav-ico">📥</span><span>طلبات الاشتراك</span></button>' +
      '      <button type="button" class="admin-nav-btn" data-page="payments"><span class="nav-ico">💰</span><span>المدفوعات والإيرادات</span></button>' +
      '      <button type="button" class="admin-nav-btn" data-page="special"><span class="nav-ico">⭐</span><span>الحسابات المميزة</span></button>' +
      '    </nav>' +
      '    <div class="admin-user-box">' +
      '      <div class="admin-user-name">' + esc(admin.name || 'مسؤول') + '</div>' +
      '      <div class="admin-user-email">' + esc(admin.email || '') + '</div>' +
      '      <button type="button" class="admin-logout-btn" id="adminLogoutBtn">تسجيل الخروج</button>' +
      '    </div>' +
      '    <a class="admin-back-link" href="/">← العودة إلى الموقع</a>' +
      '  </aside>' +
      '  <div class="admin-main">' +
      '    <header class="admin-topbar">' +
      '      <button type="button" class="admin-menu-btn" id="adminMenuBtn" aria-label="فتح القائمة">☰</button>' +
      '      <h1 class="admin-page-title" id="adminPageTitle">لوحة التحكم</h1>' +
      '    </header>' +
      '    <main class="admin-view" id="adminView"></main>' +
      '  </div>' +
      '</div>';

    $$('.admin-nav-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeSidebar();
        showPage(btn.dataset.page);
      });
    });

    const menuBtn = $('#adminMenuBtn');
    if (menuBtn) menuBtn.addEventListener('click', openSidebar);
    const overlay = $('#adminSidebarOverlay');
    if (overlay) overlay.addEventListener('click', closeSidebar);

    const logoutBtn = $('#adminLogoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async function () {
        if (!window.confirm('هل تريد تسجيل الخروج من لوحة الإدارة؟')) return;
        try {
          await api('/api/admin/logout', { method: 'POST', body: {} });
          state.admin = null;
          state.csrfToken = null;
          closeModal();
          renderAuth('login');
        } catch (err) {
          if (err && err.handled) return;
          toast(err && err.message ? err.message : 'تعذر تسجيل الخروج.', 'error');
        }
      });
    }
  }

  const PAGE_TITLES = {
    dashboard: 'لوحة التحكم',
    users: 'المستخدمون والمشتركون',
    requests: 'طلبات الاشتراك',
    payments: 'المدفوعات والإيرادات',
    special: 'الحسابات المميزة'
  };

  function showPage(page) {
    if (!PAGE_TITLES[page]) page = 'dashboard';
    state.page = page;
    closeModal();
    $$('.admin-nav-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.page === page);
    });
    const title = $('#adminPageTitle');
    if (title) title.textContent = PAGE_TITLES[page];
    const view = $('#adminView');
    if (!view) return;
    view.innerHTML = loadingBlock('جارٍ التحميل...');

    if (page === 'dashboard') loadDashboard();
    else if (page === 'users') loadUsersPage();
    else if (page === 'requests') loadRequestsPage();
    else if (page === 'payments') loadPaymentsPage();
    else if (page === 'special') loadSpecialPage();
  }

  /* ---------------------------------------------------------
     لوحة التحكم
  --------------------------------------------------------- */
  async function loadDashboard() {
    try {
      const data = await api('/api/admin/dashboard');
      if (state.page !== 'dashboard') return;
      state.dashboard = data;
      renderDashboard();
    } catch (err) {
      if (err && err.handled) return;
      const view = $('#adminView');
      if (view) view.innerHTML = errorBlock(err && err.message ? err.message : '');
      toast(err && err.message ? err.message : 'تعذر تحميل لوحة التحكم.', 'error');
    }
  }

  function renderDashboard() {
    const view = $('#adminView');
    if (!view) return;
    const data = state.dashboard || {};
    const totals = data.totals || {};
    const monthly = data.monthly || [];
    const maxRevenue = Math.max.apply(null, monthly.map(function (m) { return Number(m.revenueCents) || 0; }).concat([1]));

    const chartBars = monthly.map(function (m) {
      const cents = Number(m.revenueCents) || 0;
      const height = cents > 0 ? Math.max(4, Math.round((cents / maxRevenue) * 100)) : 0;
      const title = monthKeyLabel(m.month, true) + ': ' + money(cents) + ' — ' + m.payments + ' دفعة';
      return '<div class="chart-col" title="' + esc(title) + '">' +
        '<div class="chart-value">' + (cents > 0 ? esc(money(cents)) : '') + '</div>' +
        '<div class="chart-track"><div class="chart-bar" style="height:' + height + '%"></div></div>' +
        '<div class="chart-label">' + esc(monthKeyLabel(m.month, false)) + '</div>' +
        '</div>';
    }).join('');

    const planRows = (data.planBreakdown || []).map(function (plan) {
      return '<tr><td>' + esc(plan.planName) + '</td><td>' + esc(plan.activeSubscribers) + '</td><td class="nowrap">' + esc(money(plan.revenueCents)) + '</td></tr>';
    }).join('');

    const recentPayments = (data.recentPayments || []).map(function (p) {
      return '<tr>' +
        '<td><div class="user-cell"><span class="user-name">' + esc(p.userName || '—') + '</span><span class="user-email">' + esc(p.userEmail || '') + '</span></div></td>' +
        '<td>' + esc(p.planName || '—') + '</td>' +
        '<td class="nowrap">' + esc(money(p.amountCents)) + '</td>' +
        '<td>' + esc(p.method || '—') + '</td>' +
        '<td class="nowrap">' + esc(fmtDate(p.paidAt || p.createdAt, true)) + '</td>' +
        '</tr>';
    }).join('');

    const recentUsers = (data.recentUsers || []).map(function (u) {
      return '<tr>' +
        '<td><div class="user-cell"><span class="user-name">' + esc(u.name || '—') + '</span><span class="user-email">' + esc(u.email) + '</span></div></td>' +
        '<td class="nowrap">' + esc(fmtDate(u.createdAt)) + '</td>' +
        '<td class="nowrap"><span dir="ltr">' + esc(u.lastIp || '—') + '</span></td>' +
        '</tr>';
    }).join('');

    view.innerHTML =
      '<div class="apage-head"><div><h2>لوحة التحكم</h2><p>نظرة سريعة على الإيرادات والمستخدمين والاشتراكات.</p></div>' +
      '<div class="apage-actions"><button type="button" class="btn ghost sm" id="dashRefreshBtn">↻ تحديث</button></div></div>' +

      '<div class="stats-grid">' +
      '  <div class="stat-card revenue"><div class="stat-ico">💰</div><div><div class="stat-label">إجمالي الإيرادات المحصّلة</div><div class="stat-value">' + esc(money(totals.revenueCents)) + '</div><div class="stat-note">مجموع المدفوعات المسجّلة</div></div></div>' +
      '  <div class="stat-card"><div class="stat-ico">📅</div><div><div class="stat-label">إيرادات هذا الشهر</div><div class="stat-value">' + esc(money(totals.monthRevenueCents)) + '</div><div class="stat-note">' + esc(monthKeyLabel(String(data.generatedAt || '').slice(0, 7), true)) + '</div></div></div>' +
      '  <div class="stat-card"><div class="stat-ico">👥</div><div><div class="stat-label">المشتركون النشطون</div><div class="stat-value">' + esc(totals.activeSubscribers) + '</div><div class="stat-note">خطط مدفوعة أو مسجّلة</div></div></div>' +
      '  <div class="stat-card"><div class="stat-ico">⭐</div><div><div class="stat-label">الحسابات المميزة</div><div class="stat-value">' + esc(totals.specialAccounts) + '</div><div class="stat-note">وصول بدون اشتراك</div></div></div>' +
      '  <div class="stat-card"><div class="stat-ico">👤</div><div><div class="stat-label">المستخدمون</div><div class="stat-value">' + esc(totals.registeredUsers) + '</div><div class="stat-note">حسابات تجريبية: ' + esc(totals.demoUsers) + '</div></div></div>' +
      '  <div class="stat-card"><div class="stat-ico">📥</div><div><div class="stat-label">طلبات قيد الانتظار</div><div class="stat-value">' + esc(totals.pendingRequests) + '</div><div class="stat-note">تحتاج إلى مراجعة</div></div></div>' +
      '</div>' +

      '<div class="dash-grid">' +
      '  <div class="acard">' +
      '    <div class="acard-head"><div><h3 class="acard-title">الإيرادات آخر 12 شهرًا</h3><p class="acard-sub">المدفوعات المسجّلة بحالة «مدفوع».</p></div></div>' +
      '    <div class="chart">' + chartBars + '</div>' +
      '  </div>' +
      '  <div class="acard">' +
      '    <div class="acard-head"><div><h3 class="acard-title">توزيع الخطط</h3><p class="acard-sub">المشتركون النشطون والإيرادات لكل خطة.</p></div></div>' +
      '    <div class="atable-wrap"><table class="atable"><thead><tr><th>الخطة</th><th>نشطون</th><th>الإيراد</th></tr></thead><tbody>' +
      (planRows || '<tr><td colspan="3" class="muted">لا توجد خطط.</td></tr>') +
      '    </tbody></table></div>' +
      '  </div>' +
      '</div>' +

      '<div class="dash-grid" style="margin-top:16px">' +
      '  <div class="acard">' +
      '    <div class="acard-head"><div><h3 class="acard-title">أحدث المدفوعات</h3><p class="acard-sub">آخر 5 مدفوعات مسجّلة.</p></div></div>' +
      '    <div class="atable-wrap"><table class="atable"><thead><tr><th>المستخدم</th><th>الخطة</th><th>المبلغ</th><th>الطريقة</th><th>التاريخ</th></tr></thead><tbody>' +
      (recentPayments || '<tr><td colspan="5" class="muted">لا توجد مدفوعات بعد.</td></tr>') +
      '    </tbody></table></div>' +
      '  </div>' +
      '  <div class="acard">' +
      '    <div class="acard-head"><div><h3 class="acard-title">أحدث المستخدمين</h3><p class="acard-sub">آخر الحسابات المسجّلة.</p></div></div>' +
      '    <div class="atable-wrap"><table class="atable"><thead><tr><th>المستخدم</th><th>التسجيل</th><th>آخر IP</th></tr></thead><tbody>' +
      (recentUsers || '<tr><td colspan="3" class="muted">لا يوجد مستخدمون بعد.</td></tr>') +
      '    </tbody></table></div>' +
      '  </div>' +
      '</div>' +

      '<div class="definition-note">💰 <strong>تعريف الإيراد هنا:</strong> مجموع المدفوعات المسجّلة بحالة «مدفوع». التفعيل التجريبي لا يُحتسب ضمن الإيرادات. صافي الربح يحتاج تسجيل المصروفات، وهي غير متوفرة في هذه النسخة بعد.</div>';

    const refreshBtn = $('#dashRefreshBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', function () { showPage('dashboard'); });
  }

  /* ---------------------------------------------------------
     المستخدمون
  --------------------------------------------------------- */
  function primaryAccessBadge(user) {
    if (user.access && user.access.allowed) {
      if (user.access.type === 'special') return '<span class="badge special">حساب مميز</span>';
      return '<span class="badge active">مشترك</span>';
    }
    if (user.pendingRequest) return '<span class="badge pending">طلب قيد المراجعة</span>';
    if (user.subscription && !user.subscription.active) return '<span class="badge expired">اشتراك منتهٍ</span>';
    return '<span class="badge none">بدون وصول</span>';
  }

  function userTypeBadges(user) {
    let html = '';
    if (user.isDemo) html += '<span class="badge demo">تجريبي</span>';
    if (user.isPlaceholder) html += '<span class="badge placeholder">لم يسجل الدخول</span>';
    return html;
  }

  function extraAccessBadges(user) {
    let html = '';
    if (user.specialAccess && !(user.access && user.access.type === 'special')) {
      html += '<span class="badge special">وصول مميز</span>';
    }
    if (user.pendingRequest && user.access && user.access.allowed) {
      html += '<span class="badge pending">طلب معلّق</span>';
    }
    return html;
  }

  function planAccessText(user) {
    if (user.access && user.access.allowed && user.access.type === 'subscription') {
      return esc(user.access.planName || '') + '<br><span class="muted">حتى ' + esc(fmtDate(user.access.expiresAt)) + '</span>';
    }
    if (user.access && user.access.allowed && user.access.type === 'special') {
      return 'وصول مجاني' + (user.access.expiresAt
        ? '<br><span class="muted">حتى ' + esc(fmtDate(user.access.expiresAt)) + '</span>'
        : '<br><span class="muted">دائم</span>');
    }
    if (user.subscription) {
      return esc(user.subscription.planName || '') + '<br><span class="muted">' +
        (user.subscription.active ? 'نشط' : 'انتهى ' + esc(fmtDate(user.subscription.expiresAt))) + '</span>';
    }
    return '<span class="muted">—</span>';
  }

  function userFilterOptions() {
    const options = [
      ['all', 'كل المستخدمين'],
      ['subscribed', 'مشتركون نشطون'],
      ['special', 'حسابات مميزة'],
      ['pending', 'لديهم طلب قيد المراجعة'],
      ['none', 'بدون وصول'],
      ['demo', 'حسابات تجريبية'],
      ['placeholder', 'لم يسجلوا الدخول']
    ];
    return options.map(function (pair) {
      return '<option value="' + esc(pair[0]) + '"' + (state.userFilter === pair[0] ? ' selected' : '') + '>' + esc(pair[1]) + '</option>';
    }).join('');
  }

  function renderUsersTable(users) {
    if (!users.length) {
      return '<div class="empty-state"><strong>لا يوجد مستخدمون مطابقون</strong>جرّب تغيير البحث أو الفلتر.</div>';
    }
    const rows = users.map(function (user) {
      return '<tr>' +
        '<td><div class="user-cell"><span class="user-name">' + esc(user.name || '—') + '</span>' +
        '<span class="user-email">' + esc(user.email) + '</span>' +
        '<div class="user-badges">' + userTypeBadges(user) + '</div></div></td>' +
        '<td><div class="user-badges">' + primaryAccessBadge(user) + extraAccessBadges(user) + '</div></td>' +
        '<td>' + planAccessText(user) + '</td>' +
        '<td class="nowrap"><span dir="ltr">' + esc(user.lastIp || '—') + '</span></td>' +
        '<td class="nowrap">' + esc(fmtDate(user.lastLoginAt)) + '</td>' +
        '<td><button type="button" class="btn sm ghost" data-user-details="' + user.id + '">عرض التفاصيل</button></td>' +
        '</tr>';
    }).join('');

    return '<div class="atable-wrap"><table class="atable"><thead><tr>' +
      '<th>المستخدم</th><th>الحالة</th><th>الخطة / الانتهاء</th><th>آخر IP</th><th>آخر دخول</th><th>إجراء</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function loadUsersPage() {
    const view = $('#adminView');
    if (!view) return;
    view.innerHTML =
      '<div class="apage-head"><div><h2>المستخدمون والمشتركون</h2><p>ابحث في الحسابات واعرض بيانات الدخول وعناوين IP والإجراءات.</p></div>' +
      '<div class="apage-actions"><button type="button" class="btn ghost sm" id="usersRefreshBtn">↻ تحديث</button></div></div>' +
      '<div class="acard">' +
      '  <div class="filter-row">' +
      '    <input type="search" id="userSearch" class="search-input" placeholder="ابحث بالبريد أو الاسم أو آخر IP..." value="' + esc(state.userSearch) + '">' +
      '    <select id="userFilter" class="select-input">' + userFilterOptions() + '</select>' +
      '    <span class="list-count" id="usersCount"></span>' +
      '  </div>' +
      '  <div id="usersTableHost"><div class="loading-block">جارٍ تحميل المستخدمين...</div></div>' +
      '</div>';

    const search = $('#userSearch');
    search.addEventListener('input', debounce(function () {
      state.userSearch = search.value.trim();
      fetchUsersIntoTable();
    }, 300));
    $('#userFilter').addEventListener('change', function () {
      state.userFilter = this.value;
      fetchUsersIntoTable();
    });
    $('#usersRefreshBtn').addEventListener('click', function () { fetchUsersIntoTable(); });
    fetchUsersIntoTable();
  }

  async function fetchUsersIntoTable() {
    const host = $('#usersTableHost');
    if (!host) return;
    host.innerHTML = '<div class="loading-block">جارٍ تحميل المستخدمين...</div>';
    try {
      const query = '?search=' + encodeURIComponent(state.userSearch || '') + '&filter=' + encodeURIComponent(state.userFilter || 'all');
      const data = await api('/api/admin/users' + query);
      const freshHost = $('#usersTableHost');
      if (!freshHost || state.page !== 'users') return;
      state.users = data.users || [];
      freshHost.innerHTML = renderUsersTable(state.users);
      const countEl = $('#usersCount');
      if (countEl) countEl.textContent = state.users.length + ' مستخدم';
      $$('[data-user-details]', freshHost).forEach(function (btn) {
        btn.addEventListener('click', function () { openUserDetail(Number(btn.dataset.userDetails)); });
      });
    } catch (err) {
      if (err && err.handled) return;
      const freshHost = $('#usersTableHost');
      if (freshHost) {
        freshHost.innerHTML = '<div class="empty-state"><strong>تعذر تحميل المستخدمين</strong>' + esc(err && err.message ? err.message : '') + '</div>';
      }
      toast(err && err.message ? err.message : 'تعذر تحميل المستخدمين.', 'error');
    }
  }

  /* ---------------------------------------------------------
     تفاصيل المستخدم
  --------------------------------------------------------- */
  async function openUserDetail(userId) {
    try {
      const detail = await api('/api/admin/users/' + userId);
      renderUserDetailModal(detail);
    } catch (err) {
      if (err && err.handled) return;
      toast(err && err.message ? err.message : 'تعذر تحميل المستخدم.', 'error');
    }
  }

  function renderUserDetailModal(detail) {
    const user = detail.user;
    const sub = user.subscription;
    const special = user.specialAccess;
    const pending = user.pendingRequest;

    const accessLabel = user.access && user.access.allowed
      ? (user.access.type === 'special' ? 'حساب مميز (بدون اشتراك)' : 'اشتراك نشط')
      : (sub && !sub.active ? 'اشتراك منتهٍ' : 'بدون وصول');

    const subscriptionLabel = sub
      ? sub.planName + ' — ' + (sub.active ? 'نشط حتى ' + fmtDate(sub.expiresAt) : 'منتهٍ في ' + fmtDate(sub.expiresAt))
      : '—';

    const specialLabel = special
      ? (special.expiresAt ? 'نشط حتى ' + fmtDate(special.expiresAt) : 'نشط — دائم')
      : '—';

    const pendingLabel = pending ? pending.planName : '—';

    const detailGrid =
      '<div class="detail-grid">' +
      arrowDetailItem('الاسم', user.name || '—') +
      arrowDetailItem('البريد الإلكتروني', user.email, true) +
      arrowDetailItem('نوع الحساب', providerLabel(user.provider)) +
      arrowDetailItem('معرّف المستخدم', '#' + user.id) +
      arrowDetailItem('تاريخ التسجيل', fmtDate(user.createdAt, true)) +
      arrowDetailItem('آخر دخول', fmtDate(user.lastLoginAt, true)) +
      arrowDetailItem('آخر ظهور', fmtDate(user.lastSeenAt, true)) +
      arrowDetailItem('عدد مرات الدخول', String(user.loginCount || 0)) +
      arrowDetailItem('آخر IP', user.lastIp || '—', true) +
      arrowDetailItem('حالة الوصول', accessLabel) +
      arrowDetailItem('الخطة الحالية', subscriptionLabel) +
      arrowDetailItem('الوصول المميز', specialLabel) +
      arrowDetailItem('طلب معلّق', pendingLabel) +
      arrowDetailItem('آخر متصفح', user.lastUserAgent || '—', true) +
      '</div>';

    const actionButtons =
      '<div class="modal-actions">' +
      '<button type="button" class="btn sm primary" data-detail-action="special">' + (special ? 'تجديد / تعديل الوصول المميز' : 'منح وصول مميز') + '</button>' +
      (special ? '<button type="button" class="btn sm danger" data-detail-action="revoke-special">إلغاء الوصول المميز</button>' : '') +
      (user.isDemo ? '' : '<button type="button" class="btn sm ghost" data-detail-action="payment">تسجيل دفعة</button>') +
      '</div>';

    const subscriptionRows = (detail.subscriptions || []).map(function (s) {
      return '<tr><td>' + esc(s.planName) + '</td><td>' + esc(sourceLabel(s.source)) + '</td>' +
        '<td class="nowrap">' + esc(fmtDate(s.startedAt)) + '</td>' +
        '<td class="nowrap">' + esc(fmtDate(s.expiresAt)) + '</td>' +
        '<td>' + (s.active ? '<span class="badge active">نشط</span>' : '<span class="badge expired">منتهٍ</span>') + '</td></tr>';
    });

    const paymentRows = (detail.payments || []).map(function (p) {
      return '<tr><td>' + esc(p.planName || '—') + '</td><td class="nowrap">' + esc(money(p.amountCents)) + '</td>' +
        '<td>' + esc(p.method || '—') + '</td><td>' + esc(p.reference || '—') + '</td>' +
        '<td class="nowrap">' + esc(fmtDate(p.paidAt || p.createdAt, true)) + '</td>' +
        '<td>' + esc(p.recordedByAdminEmail || '—') + '</td></tr>';
    });

    const requestRows = (detail.requests || []).map(function (r) {
      return '<tr><td>' + esc(r.planName) + '</td><td class="nowrap">' + esc(money(r.amountCents)) + '</td>' +
        '<td>' + requestStatusBadge(r.status) + '</td><td class="nowrap">' + esc(fmtDate(r.createdAt, true)) + '</td>' +
        '<td class="nowrap">' + esc(fmtDate(r.reviewedAt, true)) + '</td></tr>';
    });

    const specialRows = (detail.specialAccess || []).map(function (s) {
      let badge;
      if (s.active) badge = '<span class="badge special">نشط</span>';
      else if (s.revokedAt) badge = '<span class="badge expired">ملغى</span>';
      else badge = '<span class="badge none">منتهٍ</span>';
      return '<tr><td>' + esc(s.reason || '—') + '</td><td class="nowrap">' + (s.expiresAt ? esc(fmtDate(s.expiresAt)) : 'دائم') + '</td>' +
        '<td>' + badge + '</td><td>' + esc(s.grantedByAdminEmail || '—') + '</td>' +
        '<td class="nowrap">' + esc(fmtDate(s.createdAt, true)) + '</td></tr>';
    });

    const loginRows = (detail.loginEvents || []).map(function (e) {
      return '<tr><td class="nowrap">' + esc(fmtDate(e.createdAt, true)) + '</td>' +
        '<td class="nowrap"><span dir="ltr">' + esc(e.ip || '—') + '</span></td>' +
        '<td>' + esc(providerLabel(e.provider)) + '</td>' +
        '<td><span class="ua" title="' + esc(e.userAgent || '') + '">' + esc(e.userAgent || '—') + '</span></td></tr>';
    });

    const body =
      actionButtons +
      detailGrid +
      '<div class="amodal-section"><h4>الاشتراكات</h4>' +
      historyTable(['الخطة', 'المصدر', 'البداية', 'الانتهاء', 'الحالة'], subscriptionRows) + '</div>' +
      '<div class="amodal-section"><h4>المدفوعات</h4>' +
      historyTable(['الخطة', 'المبلغ', 'الطريقة', 'المرجع', 'تاريخ الدفع', 'سجلها'], paymentRows) + '</div>' +
      '<div class="amodal-section"><h4>طلبات الاشتراك</h4>' +
      historyTable(['الخطة', 'المبلغ', 'الحالة', 'تاريخ الطلب', 'تاريخ المراجعة'], requestRows) + '</div>' +
      '<div class="amodal-section"><h4>سجل الوصول المميز</h4>' +
      historyTable(['السبب', 'ينتهي', 'الحالة', 'منحه', 'تاريخ المنح'], specialRows) + '</div>' +
      '<div class="amodal-section"><h4>سجل الدخول وعناوين IP</h4>' +
      historyTable(['التاريخ', 'IP', 'المزوّد', 'المتصفح'], loginRows) + '</div>';

    openModal(modalShell(user.email, user.name || '', body, 'wide'));

    const host = $('#adminModalHost');
    const specialBtn = $('[data-detail-action="special"]', host);
    if (specialBtn) {
      specialBtn.addEventListener('click', function () { openSpecialGrantModal(user); });
    }
    const paymentBtn = $('[data-detail-action="payment"]', host);
    if (paymentBtn) {
      paymentBtn.addEventListener('click', function () {
        openPaymentModal({ email: user.email, name: user.name, lockEmail: true });
      });
    }
    const revokeBtn = $('[data-detail-action="revoke-special"]', host);
    if (revokeBtn) {
      revokeBtn.addEventListener('click', async function () {
        if (!window.confirm('إلغاء الوصول المميز لهذا الحساب؟')) return;
        try {
          await api('/api/admin/users/' + user.id + '/special-access/revoke', { method: 'POST', body: {} });
          toast('تم إلغاء الوصول المميز.', 'ok');
          showPage(state.page);
        } catch (err) {
          if (err && err.handled) return;
          toast(err && err.message ? err.message : 'تعذر إلغاء الوصول المميز.', 'error');
        }
      });
    }
  }

  /* ---------------------------------------------------------
     نوافذ الإجراءات
  --------------------------------------------------------- */
  function openSpecialGrantModal(user) {
    const title = user.specialAccess ? 'تجديد / تعديل وصول مميز' : 'منح وصول مميز';
    const body =
      '<form id="specialGrantForm" autocomplete="off">' +
      '  <div class="form-error" data-form-error hidden></div>' +
      '  <div class="form-grid">' +
      '    <div class="afield full"><label for="sgReason">سبب المنح / ملاحظة</label><textarea id="sgReason" rows="2" placeholder="مثال: معلم متعاون / حساب ضيف"></textarea></div>' +
      '    <div class="afield full"><label for="sgExpiry">تاريخ انتهاء الوصول (اختياري)</label><input type="date" id="sgExpiry"><div class="field-hint">اتركه فارغًا للوصول الدائم.</div></div>' +
      '  </div>' +
      '  <div class="form-actions"><button type="submit" class="btn primary">حفظ الوصول المميز</button><button type="button" class="btn ghost" data-close-modal>إلغاء</button></div>' +
      '</form>';
    openModal(modalShell(title, user.email || '', body));

    const form = $('#specialGrantForm');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      showFormError(form, '');
      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        await api('/api/admin/users/' + user.id + '/special-access', {
          method: 'POST',
          body: {
            reason: $('#sgReason').value.trim(),
            expiresAt: dateInputToIso($('#sgExpiry').value)
          }
        });
        toast('تم حفظ الوصول المميز.', 'ok');
        showPage(state.page);
      } catch (err) {
        submitBtn.disabled = false;
        if (err && err.handled) return;
        showFormError(form, err && err.message ? err.message : 'تعذر حفظ الوصول المميز.');
      }
    });
  }

  function openPaymentModal(prefill) {
    const data = prefill || {};
    if (!PLANS.length) {
      toast('لا توجد خطط معرّفة في الإعدادات.', 'error');
      return;
    }
    const options = PLANS.map(function (plan, index) {
      return '<option value="' + esc(plan.id) + '" data-price="' + esc(plan.price) + '"' + (index === 0 ? ' selected' : '') + '>' +
        esc(plan.name) + ' — ' + esc(money(Math.round(plan.price * 100))) + '</option>';
    }).join('');

    const body =
      '<form id="paymentForm" autocomplete="off">' +
      '  <div class="form-error" data-form-error hidden></div>' +
      '  <div class="form-grid">' +
      '    <div class="afield"><label for="payEmail">بريد المستخدم</label><input type="email" id="payEmail" dir="ltr" value="' + esc(data.email || '') + '"' + (data.lockEmail ? ' readonly' : '') + ' required></div>' +
      '    <div class="afield"><label for="payName">الاسم (اختياري)</label><input type="text" id="payName" value="' + esc(data.name || '') + '" placeholder="يُستخدم لإنشاء حساب جديد"></div>' +
      '    <div class="afield"><label for="payPlan">الخطة</label><select id="payPlan">' + options + '</select></div>' +
      '    <div class="afield"><label for="payAmount">المبلغ المحصّل (دولار)</label><input type="number" id="payAmount" min="0.01" step="0.01" value="' + esc(Number(PLANS[0].price).toFixed(2)) + '" required></div>' +
      '    <div class="afield"><label for="payMethod">طريقة الدفع</label><input type="text" id="payMethod" placeholder="تحويل بنكي / STC Pay / نقدًا..." value="يدوي"></div>' +
      '    <div class="afield"><label for="payReference">المرجع (اختياري)</label><input type="text" id="payReference" placeholder="رقم الحوالة / الإيصال"></div>' +
      '    <div class="afield full"><label for="payNote">ملاحظة (اختيارية)</label><textarea id="payNote" rows="2"></textarea></div>' +
      '  </div>' +
      '  <div class="form-actions"><button type="submit" class="btn primary">تسجيل الدفعة وتفعيل الخطة</button><button type="button" class="btn ghost" data-close-modal>إلغاء</button></div>' +
      '</form>';

    openModal(modalShell('تسجيل دفعة', data.email || 'إضافة دفعة جديدة', body));

    const form = $('#paymentForm');
    const planSelect = $('#payPlan');
    const amountInput = $('#payAmount');
    planSelect.addEventListener('change', function () {
      const selected = planSelect.options[planSelect.selectedIndex];
      if (selected && selected.dataset.price) {
        amountInput.value = Number(selected.dataset.price).toFixed(2);
      }
    });

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      showFormError(form, '');
      const email = $('#payEmail').value.trim();
      const amount = Number($('#payAmount').value);
      const amountCents = Math.round(amount * 100);
      if (!email) {
        showFormError(form, 'أدخل بريد المستخدم.');
        return;
      }
      if (!Number.isFinite(amount) || amountCents <= 0) {
        showFormError(form, 'أدخل مبلغًا صحيحًا أكبر من صفر.');
        return;
      }
      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        await api('/api/admin/payments', {
          method: 'POST',
          body: {
            email: email,
            name: $('#payName').value.trim(),
            planId: planSelect.value,
            amountCents: amountCents,
            method: $('#payMethod').value.trim(),
            reference: $('#payReference').value.trim(),
            note: $('#payNote').value.trim()
          }
        });
        toast('تم تسجيل الدفعة وتفعيل الخطة.', 'ok');
        showPage(state.page);
      } catch (err) {
        submitBtn.disabled = false;
        if (err && err.handled) return;
        showFormError(form, err && err.message ? err.message : 'تعذر تسجيل الدفعة.');
      }
    });
  }

  /* ---------------------------------------------------------
     طلبات الاشتراك
  --------------------------------------------------------- */
  function requestFilterOptions() {
    const options = [
      ['all', 'كل الطلبات'],
      ['pending', 'قيد المراجعة'],
      ['approved', 'معتمدة'],
      ['rejected', 'مرفوضة']
    ];
    return options.map(function (pair) {
      return '<option value="' + esc(pair[0]) + '"' + (state.requestFilter === pair[0] ? ' selected' : '') + '>' + esc(pair[1]) + '</option>';
    }).join('');
  }

  function loadRequestsPage() {
    const view = $('#adminView');
    if (!view) return;
    view.innerHTML =
      '<div class="apage-head"><div><h2>طلبات الاشتراك</h2><p>طلبات المستخدمين التي تحتاج إلى تأكيد الدفع ثم الاعتماد.</p></div>' +
      '<div class="apage-actions"><button type="button" class="btn ghost sm" id="requestsRefreshBtn">↻ تحديث</button></div></div>' +
      '<div class="acard">' +
      '  <div class="filter-row">' +
      '    <select id="requestStatus" class="select-input">' + requestFilterOptions() + '</select>' +
      '    <span class="list-count" id="requestsCount"></span>' +
      '  </div>' +
      '  <div id="requestsTableHost"><div class="loading-block">جارٍ تحميل الطلبات...</div></div>' +
      '</div>';

    $('#requestStatus').addEventListener('change', function () {
      state.requestFilter = this.value;
      fetchRequestsIntoTable();
    });
    $('#requestsRefreshBtn').addEventListener('click', function () { fetchRequestsIntoTable(); });
    fetchRequestsIntoTable();
  }

  async function fetchRequestsIntoTable() {
    const host = $('#requestsTableHost');
    if (!host) return;
    host.innerHTML = '<div class="loading-block">جارٍ تحميل الطلبات...</div>';
    try {
      const data = await api('/api/admin/requests?status=' + encodeURIComponent(state.requestFilter || 'all'));
      const freshHost = $('#requestsTableHost');
      if (!freshHost || state.page !== 'requests') return;
      state.requests = data.requests || [];
      freshHost.innerHTML = renderRequestsTable(state.requests);
      const countEl = $('#requestsCount');
      if (countEl) countEl.textContent = state.requests.length + ' طلب';
      $$('[data-request-approve]', freshHost).forEach(function (btn) {
        btn.addEventListener('click', function () {
          const request = state.requests.find(function (r) { return r.id === Number(btn.dataset.requestApprove); });
          if (request) openApproveRequestModal(request);
        });
      });
      $$('[data-request-reject]', freshHost).forEach(function (btn) {
        btn.addEventListener('click', function () {
          const request = state.requests.find(function (r) { return r.id === Number(btn.dataset.requestReject); });
          if (request) openRejectRequestModal(request);
        });
      });
    } catch (err) {
      if (err && err.handled) return;
      const freshHost = $('#requestsTableHost');
      if (freshHost) freshHost.innerHTML = '<div class="empty-state"><strong>تعذر تحميل الطلبات</strong>' + esc(err && err.message ? err.message : '') + '</div>';
      toast(err && err.message ? err.message : 'تعذر تحميل الطلبات.', 'error');
    }
  }

  function renderRequestsTable(requests) {
    if (!requests.length) {
      return '<div class="empty-state"><strong>لا توجد طلبات مطابقة</strong>لا توجد طلبات في هذا الفلتر حاليًا.</div>';
    }
    const rows = requests.map(function (request) {
      const actions = request.status === 'pending'
        ? '<button type="button" class="btn sm primary" data-request-approve="' + request.id + '">اعتماد الدفع</button> ' +
          '<button type="button" class="btn sm danger" data-request-reject="' + request.id + '">رفض</button>'
        : '<span class="muted">—</span>';
      return '<tr>' +
        '<td><div class="user-cell"><span class="user-name">' + esc(request.userName || '—') + '</span><span class="user-email">' + esc(request.userEmail || '') + '</span></div></td>' +
        '<td>' + esc(request.planName) + '</td>' +
        '<td class="nowrap">' + esc(money(request.amountCents)) + '</td>' +
        '<td class="nowrap">' + esc(fmtDate(request.createdAt, true)) + '</td>' +
        '<td>' + requestStatusBadge(request.status) + '</td>' +
        '<td class="nowrap"><span dir="ltr">' + esc(request.userLastIp || '—') + '</span></td>' +
        '<td class="nowrap">' + actions + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="atable-wrap"><table class="atable"><thead><tr>' +
      '<th>المستخدم</th><th>الخطة</th><th>المبلغ</th><th>التاريخ</th><th>الحالة</th><th>آخر IP</th><th>إجراء</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function openApproveRequestModal(request) {
    const body =
      '<form id="approveRequestForm" autocomplete="off">' +
      '  <div class="form-error" data-form-error hidden></div>' +
      '  <p class="muted">اعتماد طلب <strong>' + esc(request.userEmail) + '</strong> للخطة «' + esc(request.planName) + '». بعد الاعتماد ستُسجّل دفعة وتُفعّل الخطة.</p>' +
      '  <div class="form-grid">' +
      '    <div class="afield"><label for="apAmount">المبلغ المحصّل (دولار)</label><input type="number" id="apAmount" min="0.01" step="0.01" value="' + esc((request.amountCents / 100).toFixed(2)) + '" required></div>' +
      '    <div class="afield"><label for="apMethod">طريقة الدفع</label><input type="text" id="apMethod" value="يدوي" placeholder="تحويل بنكي / STC Pay / نقدًا..."></div>' +
      '    <div class="afield"><label for="apReference">المرجع (اختياري)</label><input type="text" id="apReference" placeholder="رقم الحوالة / الإيصال"></div>' +
      '    <div class="afield full"><label for="apNote">ملاحظة (اختيارية)</label><textarea id="apNote" rows="2"></textarea></div>' +
      '  </div>' +
      '  <div class="form-actions"><button type="submit" class="btn primary">اعتماد الطلب وتفعيل الخطة</button><button type="button" class="btn ghost" data-close-modal>إلغاء</button></div>' +
      '</form>';
    openModal(modalShell('اعتماد طلب اشتراك', request.userEmail, body));

    const form = $('#approveRequestForm');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      showFormError(form, '');
      const amount = Number($('#apAmount').value);
      const amountCents = Math.round(amount * 100);
      if (!Number.isFinite(amount) || amountCents <= 0) {
        showFormError(form, 'أدخل مبلغًا صحيحًا أكبر من صفر.');
        return;
      }
      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        await api('/api/admin/requests/' + request.id + '/approve', {
          method: 'POST',
          body: {
            amountCents: amountCents,
            method: $('#apMethod').value.trim(),
            reference: $('#apReference').value.trim(),
            note: $('#apNote').value.trim()
          }
        });
        toast('تم اعتماد الطلب وتفعيل الخطة.', 'ok');
        showPage(state.page);
      } catch (err) {
        submitBtn.disabled = false;
        if (err && err.handled) return;
        showFormError(form, err && err.message ? err.message : 'تعذر اعتماد الطلب.');
      }
    });
  }

  function openRejectRequestModal(request) {
    const body =
      '<form id="rejectRequestForm" autocomplete="off">' +
      '  <div class="form-error" data-form-error hidden></div>' +
      '  <p class="muted">رفض طلب <strong>' + esc(request.userEmail) + '</strong> للخطة «' + esc(request.planName) + '».</p>' +
      '  <div class="form-grid one">' +
      '    <div class="afield full"><label for="rjNote">سبب الرفض (اختياري)</label><textarea id="rjNote" rows="3"></textarea></div>' +
      '  </div>' +
      '  <div class="form-actions"><button type="submit" class="btn danger">رفض الطلب</button><button type="button" class="btn ghost" data-close-modal>إلغاء</button></div>' +
      '</form>';
    openModal(modalShell('رفض طلب اشتراك', request.userEmail, body));

    const form = $('#rejectRequestForm');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      showFormError(form, '');
      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        await api('/api/admin/requests/' + request.id + '/reject', {
          method: 'POST',
          body: { note: $('#rjNote').value.trim() }
        });
        toast('تم رفض الطلب.', 'ok');
        showPage(state.page);
      } catch (err) {
        submitBtn.disabled = false;
        if (err && err.handled) return;
        showFormError(form, err && err.message ? err.message : 'تعذر رفض الطلب.');
      }
    });
  }

  /* ---------------------------------------------------------
     المدفوعات
  --------------------------------------------------------- */
  function loadPaymentsPage() {
    const view = $('#adminView');
    if (!view) return;
    view.innerHTML =
      '<div class="apage-head"><div><h2>المدفوعات والإيرادات</h2><p>سجّل المدفوعات اليدوية (تحويل بنكي / STC Pay / نقدًا) وتابع الإيرادات.</p></div>' +
      '<div class="apage-actions"><button type="button" class="btn ghost sm" id="paymentsRefreshBtn">↻ تحديث</button>' +
      '<button type="button" class="btn primary" id="newPaymentBtn">＋ تسجيل دفعة جديدة</button></div></div>' +
      '<div class="acard">' +
      '  <div id="paymentsTableHost"><div class="loading-block">جارٍ تحميل المدفوعات...</div></div>' +
      '</div>';

    $('#newPaymentBtn').addEventListener('click', function () { openPaymentModal({}); });
    $('#paymentsRefreshBtn').addEventListener('click', function () { fetchPaymentsIntoTable(); });
    fetchPaymentsIntoTable();
  }

  async function fetchPaymentsIntoTable() {
    const host = $('#paymentsTableHost');
    if (!host) return;
    host.innerHTML = '<div class="loading-block">جارٍ تحميل المدفوعات...</div>';
    try {
      const data = await api('/api/admin/payments?limit=200');
      const freshHost = $('#paymentsTableHost');
      if (!freshHost || state.page !== 'payments') return;
      state.payments = data.payments || [];
      freshHost.innerHTML = renderPaymentsTable(state.payments);
    } catch (err) {
      if (err && err.handled) return;
      const freshHost = $('#paymentsTableHost');
      if (freshHost) freshHost.innerHTML = '<div class="empty-state"><strong>تعذر تحميل المدفوعات</strong>' + esc(err && err.message ? err.message : '') + '</div>';
      toast(err && err.message ? err.message : 'تعذر تحميل المدفوعات.', 'error');
    }
  }

  function renderPaymentsTable(payments) {
    if (!payments.length) {
      return '<div class="empty-state"><strong>لا توجد مدفوعات بعد</strong>سيظهر هنا أي مبلغ تسجّله أو تُفعّله من طلب اشتراك.</div>';
    }
    const rows = payments.map(function (p) {
      return '<tr>' +
        '<td class="nowrap">' + esc(fmtDate(p.paidAt || p.createdAt, true)) + '</td>' +
        '<td><div class="user-cell"><span class="user-name">' + esc(p.userName || '—') + '</span><span class="user-email">' + esc(p.userEmail || '') + '</span></div></td>' +
        '<td>' + esc(p.planName || '—') + '</td>' +
        '<td class="nowrap">' + esc(money(p.amountCents)) + '</td>' +
        '<td>' + esc(p.method || '—') + '</td>' +
        '<td>' + esc(p.reference || '—') + '</td>' +
        '<td>' + esc(p.recordedByAdminEmail || '—') + '</td>' +
        '<td>' + esc(p.note || '—') + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="atable-wrap"><table class="atable"><thead><tr>' +
      '<th>التاريخ</th><th>المستخدم</th><th>الخطة</th><th>المبلغ</th><th>الطريقة</th><th>المرجع</th><th>سجلها</th><th>ملاحظات</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  /* ---------------------------------------------------------
     الحسابات المميزة
  --------------------------------------------------------- */
  function specialStatusBadge(row) {
    if (row.active) return '<span class="badge special">نشط</span>';
    if (row.revokedAt) return '<span class="badge expired">ملغى</span>';
    return '<span class="badge none">منتهٍ</span>';
  }

  function loadSpecialPage() {
    const view = $('#adminView');
    if (!view) return;
    view.innerHTML =
      '<div class="apage-head"><div><h2>الحسابات المميزة</h2><p>امنح وصولًا كاملًا بدون اشتراك. يمكن منحه لبريد موجود أو لبريد جديد قبل أن يسجّل الدخول.</p></div>' +
      '<div class="apage-actions"><button type="button" class="btn ghost sm" id="specialRefreshBtn">↻ تحديث</button></div></div>' +
      '<div class="acard">' +
      '  <div class="acard-head"><div><h3 class="acard-title">إضافة حساب مميز</h3><p class="acard-sub">سيُنشأ حساب بانتظار أول دخول إذا لم يكن البريد موجودًا.</p></div></div>' +
      '  <form id="specialAddForm" autocomplete="off">' +
      '    <div class="form-error" data-form-error hidden></div>' +
      '    <div class="form-grid">' +
      '      <div class="afield"><label for="specialEmail">بريد الحساب</label><input type="email" id="specialEmail" dir="ltr" placeholder="teacher@example.com" required></div>' +
      '      <div class="afield"><label for="specialName">الاسم (اختياري)</label><input type="text" id="specialName" placeholder="يُستخدم إنشاء حساب جديد"></div>' +
      '      <div class="afield"><label for="specialReason">سبب المنح</label><input type="text" id="specialReason" placeholder="مثال: معلم متعاون"></div>' +
      '      <div class="afield"><label for="specialExpiry">تاريخ الانتهاء (اختياري)</label><input type="date" id="specialExpiry"><div class="field-hint">اتركه فارغًا للوصول الدائم.</div></div>' +
      '    </div>' +
      '    <div class="form-actions"><button type="submit" class="btn primary">منح الوصول المميز</button></div>' +
      '  </form>' +
      '</div>' +
      '<div class="acard">' +
      '  <div class="acard-head"><div><h3 class="acard-title">قائمة الحسابات المميزة</h3><p class="acard-sub">يمكنك إلغاء الحساب المميز في أي وقت.</p></div>' +
      '    <select id="specialStatus" class="select-input"><option value="active"' + (state.specialStatus === 'active' ? ' selected' : '') + '>النشطة فقط</option><option value="all"' + (state.specialStatus === 'all' ? ' selected' : '') + '>الجميع</option></select>' +
      '  </div>' +
      '  <div id="specialTableHost"><div class="loading-block">جارٍ تحميل الحسابات المميزة...</div></div>' +
      '</div>';

    $('#specialAddForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const form = this;
      showFormError(form, '');
      const email = $('#specialEmail').value.trim();
      if (!email) {
        showFormError(form, 'أدخل بريد الحساب.');
        return;
      }
      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        await api('/api/admin/special-access', {
          method: 'POST',
          body: {
            email: email,
            name: $('#specialName').value.trim(),
            reason: $('#specialReason').value.trim(),
            expiresAt: dateInputToIso($('#specialExpiry').value)
          }
        });
        toast('تم منح الوصول المميز.', 'ok');
        showPage('special');
      } catch (err) {
        submitBtn.disabled = false;
        if (err && err.handled) return;
        showFormError(form, err && err.message ? err.message : 'تعذر منح الوصول المميز.');
      }
    });
    $('#specialStatus').addEventListener('change', function () {
      state.specialStatus = this.value;
      fetchSpecialIntoTable();
    });
    $('#specialRefreshBtn').addEventListener('click', function () { fetchSpecialIntoTable(); });
    fetchSpecialIntoTable();
  }

  async function fetchSpecialIntoTable() {
    const host = $('#specialTableHost');
    if (!host) return;
    host.innerHTML = '<div class="loading-block">جارٍ تحميل الحسابات المميزة...</div>';
    try {
      const data = await api('/api/admin/special?status=' + encodeURIComponent(state.specialStatus || 'active'));
      const freshHost = $('#specialTableHost');
      if (!freshHost || state.page !== 'special') return;
      state.specialAccounts = data.specialAccess || [];
      freshHost.innerHTML = renderSpecialTable(state.specialAccounts);
      $$('[data-user-details]', freshHost).forEach(function (btn) {
        btn.addEventListener('click', function () { openUserDetail(Number(btn.dataset.userDetails)); });
      });
      $$('[data-revoke-special]', freshHost).forEach(function (btn) {
        btn.addEventListener('click', async function () {
          if (!window.confirm('إلغاء الوصول المميز لهذا الحساب؟')) return;
          try {
            await api('/api/admin/users/' + Number(btn.dataset.revokeSpecial) + '/special-access/revoke', { method: 'POST', body: {} });
            toast('تم إلغاء الوصول المميز.', 'ok');
            fetchSpecialIntoTable();
          } catch (err) {
            if (err && err.handled) return;
            toast(err && err.message ? err.message : 'تعذر إلغاء الوصول المميز.', 'error');
          }
        });
      });
    } catch (err) {
      if (err && err.handled) return;
      const freshHost = $('#specialTableHost');
      if (freshHost) freshHost.innerHTML = '<div class="empty-state"><strong>تعذر تحميل الحسابات المميزة</strong>' + esc(err && err.message ? err.message : '') + '</div>';
      toast(err && err.message ? err.message : 'تعذر تحميل الحسابات المميزة.', 'error');
    }
  }

  function renderSpecialTable(rows) {
    if (!rows.length) {
      return '<div class="empty-state"><strong>لا توجد حسابات مميزة</strong>أضف حسابًا من النموذج أعلى الصفحة.</div>';
    }
    const htmlRows = rows.map(function (row) {
      const actions = (row.active ? '<button type="button" class="btn sm danger" data-revoke-special="' + row.userId + '">إلغاء</button> ' : '') +
        '<button type="button" class="btn sm ghost" data-user-details="' + row.userId + '">عرض المستخدم</button>';
      return '<tr>' +
        '<td><div class="user-cell"><span class="user-name">' + esc(row.userName || '—') + '</span><span class="user-email">' + esc(row.userEmail || '') + '</span></div></td>' +
        '<td>' + esc(row.reason || '—') + '</td>' +
        '<td class="nowrap">' + (row.expiresAt ? esc(fmtDate(row.expiresAt)) : 'دائم') + '</td>' +
        '<td>' + esc(row.grantedByAdminEmail || '—') + '</td>' +
        '<td class="nowrap">' + esc(fmtDate(row.createdAt, true)) + '</td>' +
        '<td>' + specialStatusBadge(row) + '</td>' +
        '<td class="nowrap">' + actions + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="atable-wrap"><table class="atable"><thead><tr>' +
      '<th>المستخدم</th><th>السبب</th><th>ينتهي</th><th>منحه</th><th>تاريخ المنح</th><th>الحالة</th><th>إجراء</th>' +
      '</tr></thead><tbody>' + htmlRows + '</tbody></table></div>';
  }

  /* ---------------------------------------------------------
     التشغيل
  --------------------------------------------------------- */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeModal();
  });

  const modalHost = $('#adminModalHost');
  if (modalHost) {
    modalHost.addEventListener('click', function (e) {
      if (e.target.closest('[data-close-modal]')) closeModal();
    });
  }

  boot();
})();
