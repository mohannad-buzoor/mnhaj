/* =========================================================
   منهاج — منطق الموقع
   ========================================================= */
(function () {
  'use strict';

  const SKILLS = window.MINHAJ_SKILLS || [];
  const RENDERERS = window.MINHAJ_RENDERERS || {};
  const AI_SYSTEM = window.MINHAJ_AI_SYSTEM || '';

  const SKILL_MAP = {};
  SKILLS.forEach(function (skill) {
    SKILL_MAP[skill.id] = skill;
    skill.render = RENDERERS[skill.id];
  });

  const STORAGE_PREFIX = {
    settings: 'minhaj.settings.v2.',
    library: 'minhaj.library.v2.',
    draft: 'minhaj.draft.v2.'
  };

  function storageScope() {
    return window.MinhajAuth && typeof window.MinhajAuth.scopeKey === 'function'
      ? window.MinhajAuth.scopeKey()
      : 'guest';
  }

  function settingsStorageKey() { return STORAGE_PREFIX.settings + storageScope(); }
  function libraryStorageKey() { return STORAGE_PREFIX.library + storageScope(); }
  function draftStorageKey(skillId) { return STORAGE_PREFIX.draft + storageScope() + '.' + skillId; }

  const DEFAULT_SETTINGS = {
    teacher: '',
    school: '',
    year: '',
    ai: {
      baseUrl: '',
      model: '',
      apiKey: ''
    }
  };

  /* ---------------------------------------------------------
     حالة التطبيق
  --------------------------------------------------------- */
  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      toast('تعذر الحفظ في المتصفح. قد تكون المساحة ممتلئة — جرّب حذف بعض الملفات القديمة.', 'error');
      return false;
    }
  }

  function loadSettings() {
    const raw = loadJSON(settingsStorageKey(), null);
    const base = clone(DEFAULT_SETTINGS);
    if (raw && typeof raw === 'object') {
      base.teacher = typeof raw.teacher === 'string' ? raw.teacher : '';
      base.school = typeof raw.school === 'string' ? raw.school : '';
      base.year = typeof raw.year === 'string' ? raw.year : '';
      // إعدادات مزوّد الذكاء الاصطناعي القديمة (Base URL/Model/API Key) لم تعد مستخدمة؛
      // جميع الأدوات تستخدم DeepSeek عبر خادم الموقع. لا نعيد تحميل المفتاح القديم.
    }
    return base;
  }

  function loadLibrary() {
    const raw = loadJSON(libraryStorageKey(), []);
    if (!Array.isArray(raw)) return [];
    return raw.filter(function (doc) {
      return doc && typeof doc === 'object' && typeof doc.html === 'string' && typeof doc.title === 'string';
    });
  }

  function migrateLegacyStorage() {
    try {
      if (localStorage.getItem('minhaj.migrated.v2')) return;
      if (!currentUser()) return;
      const legacySettings = localStorage.getItem('minhaj.settings.v1');
      if (legacySettings && !localStorage.getItem(settingsStorageKey())) {
        localStorage.setItem(settingsStorageKey(), legacySettings);
      }
      const legacyLibrary = localStorage.getItem('minhaj.library.v1');
      if (legacyLibrary && !localStorage.getItem(libraryStorageKey())) {
        localStorage.setItem(libraryStorageKey(), legacyLibrary);
      }
      const draftKeys = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && key.indexOf('minhaj.draft.v1.') === 0) draftKeys.push(key);
      }
      draftKeys.forEach(function (key) {
        const skillId = key.slice('minhaj.draft.v1.'.length);
        const newKey = draftStorageKey(skillId);
        if (!localStorage.getItem(newKey)) {
          localStorage.setItem(newKey, localStorage.getItem(key) || '{}');
        }
      });
      localStorage.setItem('minhaj.migrated.v2', '1');
    } catch (e) {
      /* تجاهل أخطاء الترحيل */
    }
  }

  migrateLegacyStorage();
  let settings = loadSettings();
  let library = [];
  let legacyLibrary = loadLibrary();
  let currentPreview = null;
  let serverExamAI = false;

  /* ---------------------------------------------------------
     أدوات مساعدة
  --------------------------------------------------------- */
  function $(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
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

  function fmtDate(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' }).format(d);
    } catch (e) {
      return d.toLocaleDateString();
    }
  }

  function toast(message, type) {
    const host = $('toasts');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = message;
    host.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('show'); });
    setTimeout(function () {
      el.classList.remove('show');
      setTimeout(function () { el.remove(); }, 320);
    }, type === 'error' ? 5200 : 3400);
  }

  function isAIConfigured() {
    return !!serverExamAI;
  }

  function skillOf(doc) {
    return doc && doc.skillId ? SKILL_MAP[doc.skillId] || null : null;
  }

  function fieldLabel(skill, key) {
    const f = skill.fields.find(function (x) { return x.key === key; });
    return f ? f.label : key;
  }

  function currentRoute() {
    const raw = location.hash.replace(/^#\/?/, '');
    const parts = raw.split('/');
    const page = parts[0] || 'home';
    return { page: page, param: parts.slice(1).join('/') };
  }

  /* ---------------------------------------------------------
     الحساب والاشتراك
  --------------------------------------------------------- */
  function currentUser() {
    return window.MinhajAuth ? window.MinhajAuth.getUser() : null;
  }

  function subscriptionStatus() {
    if (!window.MinhajAuth) return { status: 'none', record: null, plan: null, expiresAt: null };
    return window.MinhajAuth.getSubscriptionStatus();
  }

  function hasActiveSubscription() {
    return subscriptionStatus().status === 'active';
  }

  function refreshUserStorage() {
    migrateLegacyStorage();
    settings = loadSettings();
    legacyLibrary = loadLibrary();
    library = [];
    updateLibCount();
    updateSidebarUser();
  }

  function driveAvailable() {
    return !!(window.MinhajDrive && window.MinhajDrive.isConnected());
  }

  async function refreshDriveLibrary(options) {
    const opts = options || {};
    if (!window.MinhajDrive || !window.MinhajDrive.isConnected()) {
      library = [];
      updateLibCount();
      return true;
    }
    try {
      const data = await window.MinhajDrive.listLibrary();
      library = Array.isArray(data && data.items) ? data.items : [];
      updateLibCount();
      if (!opts.silent && (location.hash === '#/library' || location.hash === '#/home')) renderRoute();
      return true;
    } catch (err) {
      const code = err && err.code ? err.code : '';
      if (code === 'DRIVE_TOKEN_EXPIRED' || code === 'DRIVE_CONNECT_REQUIRED') {
        if (window.MinhajDrive) window.MinhajDrive.disconnect();
        library = [];
        updateLibCount();
        if (!opts.silent) toast('انتهت صلاحية اتصال Google Drive. أعد ربطه من مكتبة الملفات.', 'warn');
      } else if (!opts.silent) {
        toast(err && err.message ? err.message : 'تعذر تحميل مكتبة Google Drive.', 'error');
      }
      if (!opts.silent && (location.hash === '#/library' || location.hash === '#/home')) renderRoute();
      if (opts.throwOnError) throw err;
      return false;
    }
  }

  async function ensureDriveConnection() {
    if (!window.MinhajDrive) throw new Error('خدمة Google Drive غير محمّلة.');
    if (window.MinhajDrive.isConnected()) return;
    await window.MinhajDrive.connect();
  }

  function pdfMetaFor(data) {
    const d = data && typeof data === 'object' ? data : {};
    return {
      teacherName: String(d.teacherName || d.teacher || d.teacher_name || settings.teacher || '').trim(),
      subject: String(d.subject || d.course || d.lessonSubject || d.material || d.section || '').trim(),
      grade: String(d.grade || d.className || d.classNameLabel || d.class || '').trim(),
      school: String(d.school || d.schoolName || settings.school || '').trim(),
      term: String(d.term || '').trim()
    };
  }

  /* ---------------------------------------------------------
     الشريط الجانبي
  --------------------------------------------------------- */
  function buildSidebar() {
    const sidebar = $('sidebar');
    if (!sidebar) return;

    const nav = [
      '<a class="nav-item" data-nav="home" href="#/home"><span class="nav-icon">🏠</span><span>الرئيسية</span></a>',
      '<a class="nav-item" data-nav="library" href="#/library"><span class="nav-icon">🗂️</span><span>مكتبة الملفات</span><span class="nav-count" id="libCount">' + library.length + '</span></a>',
      '<a class="nav-item" data-nav="plans" href="#/plans"><span class="nav-icon">💳</span><span>الخطط والاشتراك</span></a>',
      '<div class="nav-label">مهارات المعلم</div>'
    ].concat(SKILLS.map(function (skill) {
      return '<a class="nav-item" data-nav="tool/' + skill.id + '" href="#/tool/' + skill.id + '">' +
        '<span class="nav-icon">' + skill.icon + '</span><span>' + esc(skill.name) + '</span></a>';
    })).concat([
      '<div class="nav-label">الإدارة</div>',
      '<a class="nav-item" data-nav="settings" href="#/settings"><span class="nav-icon">⚙️</span><span>الإعدادات</span></a>'
    ]).join('');

    sidebar.innerHTML =
      '<div class="brand">' +
      '  <div class="brand-mark">م</div>' +
      '  <div><div class="brand-name">منهاج</div><div class="brand-tag">مساعد المعلم الذكي</div></div>' +
      '</div>' +
      '<nav class="nav" aria-label="التنقل">' + nav + '</nav>' +
      '<div id="sidebarUser" class="sidebar-user"></div>' +
      '<div class="sidebar-foot"><span class="beta">نسخة تجريبية</span><span>قوالب جاهزة للطباعة</span></div>';
    updateSidebarUser();
  }

  function updateSidebarUser() {
    const host = $('sidebarUser');
    if (!host) return;
    const user = currentUser();
    if (!user) {
      host.innerHTML = '';
      return;
    }

    const sub = subscriptionStatus();
    const pending = window.MinhajAuth && window.MinhajAuth.getPendingRequest ? window.MinhajAuth.getPendingRequest() : null;
    let planText = 'لا يوجد اشتراك — اختر خطة';
    let planClass = 'none';
    if (sub.status === 'active' && sub.type === 'special') {
      planClass = 'active';
      planText = '⭐ حساب مميز • ' + (sub.expiresAt ? 'حتى ' + esc(fmtDate(sub.expiresAt)) : 'وصول دائم');
    } else if (sub.status === 'active' && sub.plan) {
      planClass = 'active';
      planText = esc(sub.plan.name) + ' • تنتهي ' + esc(fmtDate(sub.record.expiresAt));
    } else if (sub.status === 'expired') {
      planText = 'انتهى اشتراكك — جدّد الآن';
    } else if (pending) {
      planClass = 'pending';
      planText = 'طلب قيد المراجعة • ' + esc(pending.planName || '');
    }

    const initial = String(user.name || user.email || 'م').trim().charAt(0) || 'م';
    const avatar = user.picture
      ? '<img src="' + esc(user.picture) + '" alt="">'
      : esc(initial);

    host.innerHTML =
      '<div class="su-top">' +
      '  <div class="su-avatar">' + avatar + '</div>' +
      '  <div class="su-info"><strong>' + esc(user.name || 'مستخدم') + '</strong><span>' + esc(user.email || '') + '</span></div>' +
      '  <button type="button" class="su-logout" id="logoutBtn" title="تسجيل الخروج">خروج</button>' +
      '</div>' +
      '<a class="su-plan ' + planClass + '" href="#/plans">💳 ' + planText + '</a>';
  }

  function updateLibCount() {
    const el = $('libCount');
    if (el) el.textContent = String(library.length);
    const view = $('libCountView');
    if (view) view.textContent = library.length + ' ملف';
  }

  async function refreshServerAIStatus() {
    try {
      const res = await fetch('/api/health', { credentials: 'same-origin', cache: 'no-store' });
      const data = await res.json();
      serverExamAI = !!(data && data.examAI);
    } catch (e) {
      serverExamAI = false;
    }
  }

  function closeSidebar() {
    document.body.classList.remove('sidebar-open');
  }

  /* ---------------------------------------------------------
     التوجيه
  --------------------------------------------------------- */
  function renderRoute() {
    const route = currentRoute();
    const page = route.page;
    const param = route.param;
    const auth = window.MinhajAuth;

    if (!auth) {
      $('view').innerHTML = '<div class="page"><div class="card empty-state"><div class="empty-emoji">⚠️</div><h3>تعذر تحميل نظام الحساب</h3><p>تأكد من تحميل ملفات الموقع بشكل صحيح.</p></div></div>';
      return;
    }

    const authenticated = auth.isAuthenticated();

    if (!authenticated && page !== 'login') {
      sessionStorage.setItem('minhaj.next', location.hash || '#/home');
      location.hash = '#/login';
      return;
    }

    if (authenticated && page === 'login') {
      location.hash = '#/home';
      return;
    }

    if (page === 'login') {
      closePreview();
      renderLogin();
      document.title = 'تسجيل الدخول — منهاج';
      document.body.classList.add('auth-layout');
      closeSidebar();
      return;
    }

    document.body.classList.remove('auth-layout');

    let title = 'الرئيسية';

    if (page === 'home') {
      renderHome();
      title = 'الرئيسية';
    } else if (page === 'tool' && SKILL_MAP[param]) {
      renderTool(SKILL_MAP[param]);
      title = SKILL_MAP[param].name;
    } else if (page === 'library') {
      renderLibrary();
      title = 'مكتبة الملفات';
    } else if (page === 'plans') {
      renderPlans();
      title = 'الخطط والاشتراك';
    } else if (page === 'settings') {
      renderSettings();
      title = 'الإعدادات';
    } else {
      location.hash = '#/home';
      return;
    }

    document.title = page === 'home' ? 'منهاج — مساعد المعلم الذكي' : title + ' — منهاج';
    const topTitle = $('topTitle');
    if (topTitle) topTitle.textContent = title;

    const navKey = page === 'tool' ? 'tool/' + param : page;
    document.querySelectorAll('.nav-item').forEach(function (a) {
      a.classList.toggle('active', a.dataset.nav === navKey);
    });

    updateSidebarUser();
    closeSidebar();
    window.scrollTo(0, 0);
  }

  /* ---------------------------------------------------------
     تسجيل الدخول
  --------------------------------------------------------- */
  async function completeLogin() {
    refreshUserStorage();
    let next = '#/home';
    try {
      const saved = sessionStorage.getItem('minhaj.next');
      if (saved && saved !== '#/login') next = saved;
      sessionStorage.removeItem('minhaj.next');
    } catch (e) {
      /* تجاهل */
    }
    await refreshDriveLibrary({ silent: true });
    location.hash = next;
  }

  async function handleLogout() {
    if (!window.confirm('هل تريد تسجيل الخروج من حسابك؟')) return;
    if (window.MinhajDrive) window.MinhajDrive.disconnect();
    if (window.MinhajAuth) await window.MinhajAuth.logout();
    try {
      sessionStorage.removeItem('minhaj.next');
    } catch (e) {
      /* تجاهل */
    }
    closePaywall();
    refreshUserStorage();
    location.hash = '#/login';
  }

  function renderLogin() {
    const view = $('view');
    const auth = window.MinhajAuth;
    const rawGoogleId = auth && auth.getGoogleClientId ? auth.getGoogleClientId() : '';
    const googleId = String(rawGoogleId || '').trim();
    const googleConfigured = /^[0-9A-Za-z_-]+\.apps\.googleusercontent\.com$/.test(googleId);
    const demoAllowed = !(window.MINHAJ_CONFIG && window.MINHAJ_CONFIG.allowDemoLogin === false);

    view.innerHTML = `
      <div class="auth-screen">
        <section class="auth-hero">
          <div class="auth-brand">
            <div class="brand-mark">م</div>
            <div><div class="auth-brand-name">منهاج</div><div class="auth-brand-tag">مساعد المعلم الذكي</div></div>
          </div>
          <h1>أهلًا بك في <span>منهاج</span></h1>
          <p class="auth-lead">خطّط دروسك، جهّز أوراقك، وابدأ حصتك التالية بثقة — كل ذلك من حساب واحد.</p>
          <ul class="auth-benefits">
            <li><span>✓</span> 7 مهارات للمعلم وقوالب جاهزة للطباعة</li>
            <li><span>✓</span> ذكاء اصطناعي يساعدك في إعداد المحتوى</li>
            <li><span>✓</span> مكتبة خاصة بك تحفظ مستنداتك</li>
          </ul>
          <div class="auth-pricing">
            <div class="auth-price-card"><span>فصلية</span><strong dir="ltr">$5</strong><small>فصل دراسي واحد</small></div>
            <div class="auth-price-card"><span>سنوية</span><strong dir="ltr">$10</strong><small>سنة كاملة</small></div>
          </div>
          <p class="auth-price-note">الأسعار بالدولار الأمريكي • اختر خطتك بعد تسجيل الدخول</p>
        </section>
        <section class="auth-panel">
          <div class="auth-card">
            <div class="auth-card-icon">🔐</div>
            <h2>تسجيل الدخول</h2>
            <p class="auth-card-sub">سجّل الدخول بحساب Google الخاص بك للوصول إلى حسابك وخططك.</p>
            ${googleConfigured
              ? '<div id="googleButtonContainer" class="google-btn-container"><div class="google-loading">جارٍ تحميل زر Google...</div></div>'
              : '<button type="button" class="google-fake-btn" id="googleFallbackBtn" disabled><span class="g-mark">G</span><span>تسجيل الدخول عبر Google</span><span class="soon">غير مفعّل</span></button>'}
            <div id="googleHint" class="auth-hint" hidden></div>
            ${demoAllowed
              ? '<div class="auth-or"><span>أو</span></div><button type="button" id="demoLoginBtn" class="btn ghost lg auth-demo-btn">🧪 تجربة الموقع بدون حساب (دخول تجريبي)</button>'
              : ''}
            <div class="auth-security">🔒 نستخدم حساب Google للتعريف بك فقط، ولا نطّلع على كلمة مرورك.</div>
            <div class="auth-admin-link"><a href="/admin">دخول لوحة الإدارة</a></div>
          </div>
        </section>
      </div>`;

    function setHint(message, isError) {
      const hint = $('googleHint');
      if (!hint) return;
      if (!message) {
        hint.hidden = true;
        hint.textContent = '';
        hint.classList.remove('error');
        return;
      }
      hint.hidden = false;
      hint.textContent = message;
      hint.classList.toggle('error', !!isError);
    }

    if (googleConfigured) {
      const container = $('googleButtonContainer');
      auth.mountGoogleButton(container, {
        onSuccess: function () { completeLogin(); },
        onError: function (err) { setHint(err && err.message ? err.message : 'تعذر تسجيل الدخول عبر Google.', true); }
      }).catch(function (err) {
        if (container) container.innerHTML = '';
        setHint(err && err.message ? err.message : 'تعذر تحميل خدمة Google.', true);
      });
    } else {
      setHint(
        demoAllowed
          ? 'الدخول عبر Google غير مفعّل حاليًا. يمكنك استخدام الدخول التجريبي.'
          : 'الدخول عبر Google غير مفعّل حاليًا. تواصل مع مسؤول الموقع.',
        false
      );
    }

    const demoBtn = $('demoLoginBtn');
    if (demoBtn) {
      demoBtn.addEventListener('click', async function () {
        const original = demoBtn.textContent;
        demoBtn.disabled = true;
        demoBtn.textContent = 'جارٍ الدخول...';
        try {
          await auth.loginDemo();
          completeLogin();
        } catch (err) {
          demoBtn.disabled = false;
          demoBtn.textContent = original;
          toast(err && err.message ? err.message : 'تعذر الدخول التجريبي.', 'error');
        }
      });
    }
  }

  /* ---------------------------------------------------------
     خطط الاشتراك
  --------------------------------------------------------- */
  function renderPlans() {
    const view = $('view');
    const auth = window.MinhajAuth;
    const status = subscriptionStatus();
    const plans = auth && Array.isArray(auth.PLANS) ? auth.PLANS : [];
    const user = currentUser();
    const isDemo = !!(user && user.isDemo);
    const pending = auth && auth.getPendingRequest ? auth.getPendingRequest() : null;
    const access = auth && auth.getAccess ? auth.getAccess() : { allowed: false, type: 'none' };
    const active = status.status === 'active';
    const activePlanId = active && status.type === 'subscription' && status.plan ? status.plan.id : null;
    const daysLeft = active && status.expiresAt
      ? Math.max(1, Math.ceil((status.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000)))
      : 0;

    let statusTitle = 'لا يوجد اشتراك نشط';
    let statusText = 'اختر خطة لتفعيل إنشاء المستندات وميزات الذكاء الاصطناعي.';
    let statusIcon = '💳';
    let statusClass = '';

    if (active && status.type === 'special') {
      statusIcon = '⭐';
      statusClass = 'active';
      statusTitle = 'لديك حساب مميز — وصول بدون اشتراك';
      statusText = status.expiresAt
        ? 'الوصول المجاني مفعّل حتى ' + fmtDate(status.expiresAt) + '.'
        : 'الوصول المجاني مفعّل بشكل دائم.';
    } else if (active && status.plan) {
      statusIcon = '✅';
      statusClass = 'active';
      statusTitle = 'خطتك الحالية: ' + status.plan.name;
      statusText = 'مفعّلة حتى ' + fmtDate(status.expiresAt) + ' — متبقٍ ' + daysLeft + ' يومًا.' +
        (isDemo ? ' (حساب تجريبي: التفعيل للاختبار فقط)' : '');
    } else if (status.status === 'expired') {
      statusIcon = '⌛';
      statusClass = 'expired';
      statusTitle = 'انتهى اشتراكك';
      statusText = 'انتهت خطتك في ' + (status.expiresAt ? fmtDate(status.expiresAt) : '—') + '. جدّد للعودة إلى كل الميزات.';
    }

    const pendingHtml = pending
      ? '<div class="sub-status pending">' +
        '  <div class="sub-status-icon">⏳</div>' +
        '  <div><h3>طلبك قيد المراجعة</h3>' +
        '  <p>طلب خطة «' + esc(pending.planName) + '» بتاريخ ' + esc(fmtDate(pending.createdAt)) +
        ' — بانتظار تأكيد الدفع من الإدارة. سيتم تفعيل الخطة تلقائيًا بعد الموافقة.</p></div>' +
        '</div>'
      : '';

    const cards = plans.map(function (plan) {
      const isCurrent = activePlanId === plan.id;
      const featured = plan.id === 'annual';
      let buttonLabel = 'اشترك الآن';
      let disabled = false;

      if (access.type === 'special') {
        buttonLabel = 'لديك وصول مميز';
        disabled = true;
      } else if (pending) {
        buttonLabel = 'بانتظار مراجعة الطلب';
        disabled = true;
      } else if (active) {
        if (isDemo) {
          buttonLabel = isCurrent ? 'تجديد تجريبي' : 'تحويل تجريبي إلى هذه الخطة';
        } else {
          buttonLabel = isCurrent ? 'طلب التجديد' : 'طلب التحويل إلى هذه الخطة';
        }
      } else {
        buttonLabel = isDemo ? 'تفعيل تجريبي' : 'طلب الاشتراك';
      }

      return '<article class="plan-card' + (featured ? ' featured' : '') + (isCurrent ? ' current' : '') + '">' +
        (plan.badge ? '<span class="plan-badge">' + esc(plan.badge) + '</span>' : '') +
        '<h3>' + esc(plan.name) + '</h3>' +
        '<p class="plan-desc">' + esc(plan.description) + '</p>' +
        '<div class="plan-price"><span class="plan-amount" dir="ltr">$' + esc(plan.price) + '</span><span class="plan-period">لمدة ' + esc(plan.period) + '</span></div>' +
        '<ul class="plan-features">' + plan.features.map(function (feature) {
          return '<li><span>✓</span>' + esc(feature) + '</li>';
        }).join('') + '</ul>' +
        '<button type="button" class="btn ' + (featured ? 'primary' : 'ghost') + ' lg plan-btn" data-plan="' + esc(plan.id) + '"' + (disabled ? ' disabled' : '') + '>' + esc(buttonLabel) + '</button>' +
        (isCurrent ? '<div class="plan-current">✓ خطتك الحالية</div>' : '') +
        '</article>';
    }).join('');

    let note;
    if (access.type === 'special') {
      note = '⭐ حسابك المميز يمنحك وصولًا كاملًا إلى كل المهارات دون اشتراك، ولا تحتاج إلى الدفع.';
    } else if (isDemo) {
      note = '🧪 أنت في حساب تجريبي: التفعيل فوري ومجاني للاختبار، ولا يُحتسب ضمن الإيرادات أو المشتركين المدفوعين.';
    } else {
      note = '💳 الدفع حاليًا يدوي: عند إرسال طلب الاشتراك ستراجعه الإدارة، وبعد تأكيد الدفع تُفعّل خطتك تلقائيًا. لا توجد بوابة دفع إلكتروني مربوطة بعد.';
    }

    view.innerHTML =
      '<div class="page plans-page">' +
      '  <div class="page-head">' +
      '    <div><div class="breadcrumb">منهاج</div><h1>الخطط والاشتراك</h1>' +
      '    <p>اختر الخطة التي تناسبك. كلتا الخطتين تمنحانك وصولًا كاملًا إلى جميع مهارات المعلم وميزات الذكاء الاصطناعي.</p></div>' +
      '  </div>' +
      '  <div class="sub-status ' + statusClass + '">' +
      '    <div class="sub-status-icon">' + statusIcon + '</div>' +
      '    <div><h3>' + esc(statusTitle) + '</h3><p>' + esc(statusText) + '</p></div>' +
      '  </div>' +
      pendingHtml +
      '  <div class="plans-grid">' + cards + '</div>' +
      '  <div class="plan-note' + (access.type === 'special' ? ' special' : '') + '">' + esc(note) + '</div>' +
      '</div>';

    view.querySelectorAll('[data-plan]:not([disabled])').forEach(function (btn) {
      btn.addEventListener('click', function () { handlePlanAction(btn.dataset.plan, btn); });
    });
  }

  async function handlePlanAction(planId, btn) {
    const auth = window.MinhajAuth;
    if (!auth) return;
    const plan = auth.getPlan(planId);
    if (!plan) return;
    const user = currentUser();
    const isDemo = !!(user && user.isDemo);

    try {
      if (isDemo) {
        const status = auth.getSubscriptionStatus();
        const activeSame = status.status === 'active' && status.type === 'subscription' && status.plan && status.plan.id === planId;
        const message = activeSame
          ? 'تجديد «' + plan.name + '» تجريبيًا؟ سيتم تمديد الاشتراك ' + plan.durationDays + ' يومًا من تاريخ الانتهاء الحالي. لن يُخصم أي مبلغ.'
          : 'تفعيل «' + plan.name + '» تجريبيًا؟ لن يُخصم أي مبلغ.';
        if (!window.confirm(message)) return;
        if (btn) btn.disabled = true;
        await auth.activateDemo(planId);
        updateSidebarUser();
        renderRoute();
        toast('تم تفعيل الخطة تجريبيًا.', 'ok');
      } else {
        const message = 'إرسال طلب اشتراك «' + plan.name + '» بسعر ' + plan.price + ' دولارًا؟\n' +
          'سيتم تفعيل الخطة بعد أن تؤكد الإدارة استلام الدفع.';
        if (!window.confirm(message)) return;
        if (btn) btn.disabled = true;
        await auth.requestSubscription(planId);
        updateSidebarUser();
        renderRoute();
        toast('تم إرسال طلب الاشتراك. سيتم تفعيله بعد تأكيد الدفع من الإدارة.', 'ok');
      }
    } catch (err) {
      if (btn) btn.disabled = false;
      if (err && err.status === 401) {
        toast('انتهت الجلسة. سجّل الدخول مرة أخرى.', 'warn');
        location.hash = '#/login';
        return;
      }
      if (err && err.code === 'REQUEST_PENDING') {
        toast('لديك طلب قيد المراجعة بالفعل.', 'warn');
        renderRoute();
        return;
      }
      toast(err && err.message ? err.message : 'تعذر إتمام العملية.', 'error');
    }
  }

  /* ---------------------------------------------------------
     بوابة الاشتراك
  --------------------------------------------------------- */
  function closePaywall() {
    const existing = $('paywallModal');
    if (existing) existing.remove();
    document.body.classList.remove('modal-open');
  }

  function showPaywall(featureName) {
    closePaywall();
    const sub = subscriptionStatus();
    const pending = window.MinhajAuth && window.MinhajAuth.getPendingRequest
      ? window.MinhajAuth.getPendingRequest()
      : null;
    let title = 'هذه الميزة للمشتركين';
    let message;
    if (pending) {
      title = 'طلبك قيد المراجعة';
      message = 'طلب اشتراكك لخطة «' + pending.planName + '» قيد المراجعة. سيتم تفعيل حسابك بعد تأكيد الدفع من الإدارة.';
    } else if (sub.status === 'expired') {
      message = 'انتهى اشتراكك. جدّد خطتك لمتابعة: ' + featureName + '.';
    } else {
      message = 'تحتاج إلى اشتراك نشط لمتابعة: ' + featureName + '.';
    }

    const overlay = document.createElement('div');
    overlay.id = 'paywallModal';
    overlay.className = 'modal';
    overlay.innerHTML =
      '<div class="modal-backdrop" data-close-paywall></div>' +
      '<div class="paywall-card" role="dialog" aria-modal="true" aria-labelledby="paywallTitle">' +
      '  <div class="paywall-icon">' + (pending ? '⏳' : '🔒') + '</div>' +
      '  <h3 id="paywallTitle">' + esc(title) + '</h3>' +
      '  <p>' + esc(message) + '</p>' +
      '  <div class="paywall-price"><span>فصلية <strong dir="ltr">$5</strong></span><span>سنوية <strong dir="ltr">$10</strong></span></div>' +
      '  <div class="paywall-actions">' +
      '    <a class="btn primary" href="#/plans" data-close-paywall>عرض الخطط</a>' +
      '    <button type="button" class="btn ghost" data-close-paywall>ليس الآن</button>' +
      '  </div>' +
      '</div>';

    document.body.appendChild(overlay);
    document.body.classList.add('modal-open');
    overlay.addEventListener('click', function (e) {
      if (e.target.closest('[data-close-paywall]')) closePaywall();
    });
  }

  function ensureSubscription(featureName) {
    if (hasActiveSubscription()) return true;
    showPaywall(featureName || 'هذه الميزة');
    return false;
  }

  /* ---------------------------------------------------------
     الصفحة الرئيسية
  --------------------------------------------------------- */
  function renderHome() {
    const view = $('view');
    const sub = subscriptionStatus();
    const subActive = sub.status === 'active';
    const sorted = library.slice().sort(function (a, b) {
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    });
    const recent = sorted.slice(0, 3);

    const skillCards = SKILLS.map(function (skill, i) {
      return '<a class="skill-card" href="#/tool/' + skill.id + '" style="--tint:' + skill.tint + ';--tint-soft:' + skill.tintSoft + ';animation-delay:' + (i * 30) + 'ms">' +
        '<div class="skill-icon">' + skill.icon + '</div>' +
        '<div class="skill-body">' +
        '  <h3>' + esc(skill.name) + '</h3>' +
        '  <p>' + esc(skill.description) + '</p>' +
        '  <span class="skill-cta">فتح المهارة <span>←</span></span>' +
        '</div>' +
        '</a>';
    }).join('');

    const recentHtml = recent.length
      ? '<div class="recent-list">' + recent.map(function (doc) {
          const skill = skillOf(doc);
          return '<button type="button" class="recent-item" data-open-doc="' + esc(doc.id) + '">' +
            '<span class="recent-icon">' + (skill ? skill.icon : '📄') + '</span>' +
            '<span class="recent-info"><strong>' + esc(doc.title) + '</strong>' +
            '<small>' + esc(skill ? skill.name : 'ملف') + ' • ' + esc(fmtDate(doc.createdAt)) + '</small></span>' +
            '<span class="recent-open">فتح ←</span>' +
            '</button>';
        }).join('') + '</div>'
      : '<div class="empty-hint">لم تنشئ أي مستند بعد — اختر مهارة من الأعلى وابدأ خلال أقل من دقيقة. 🚀</div>';

    view.innerHTML =
      '<div class="page">' +
      '  <section class="hero">' +
      '    <div class="hero-copy">' +
      '      <span class="eyebrow">✨ مساعد المعلم الذكي</span>' +
      '      <h1>وفّر ساعات من التحضير،<br><span class="hl">وخلّي تركيزك على طلابك.</span></h1>' +
      '      <p>منهاج يجمع لك أدوات المعلم في مكان واحد: خطط دروس، أوراق عمل واختبارات، خطط فصلية، دروس تفاعلية، سلالم تقدير، قوائم شطب، وسجلات أداء — بأوامر ذكاء اصطناعي مخصصة وقوالب جاهزة للطباعة بصيغة PDF.</p>' +
      '      <div class="hero-actions">' +
      (subActive
        ? '<a class="btn primary lg" href="#/tool/lesson-plan">ابدأ بخطة درس ←</a>'
        : '<a class="btn primary lg" href="#/plans">اختر خطتك ←</a>') +
      '        <a class="btn ghost lg" href="#/library">📁 مكتبة الملفات</a>' +
      '      </div>' +
      '      <div class="hero-points">' +
      '        <span>✓ قوالب عربية RTL جاهزة للطباعة</span>' +
      '        <span>✓ تصدير PDF وحفظ في Google Drive</span>' +
      '        <span>✓ تعمل القوالب حتى بدون ذكاء اصطناعي</span>' +
      '      </div>' +
      '    </div>' +
      '    <div class="hero-art" aria-hidden="true">' +
      '      <div class="mock-doc mock-back"></div>' +
      '      <div class="mock-doc mock-main">' +
      '        <div class="mock-head"><span></span><span></span></div>' +
      '        <div class="mock-line w70"></div>' +
      '        <div class="mock-line w90"></div>' +
      '        <div class="mock-table"><i></i><i></i><i></i><i></i></div>' +
      '        <div class="mock-chip">✓ خطة درس جاهزة</div>' +
      '      </div>' +
      '      <div class="mock-badge b1">✓ معاينة فورية</div>' +
      '      <div class="mock-badge b2">🖨 PDF</div>' +
      '    </div>' +
      '  </section>' +

      '  <section class="stats-row">' +
      '    <div class="stat-card"><div class="stat-icon">🗂️</div><div><div class="stat-num">' + library.length + '</div><div class="stat-label">ملف محفوظ</div></div></div>' +
      '    <div class="stat-card"><div class="stat-icon">🧩</div><div><div class="stat-num">' + SKILLS.length + '</div><div class="stat-label">مهارة جاهزة</div></div></div>' +
      '  </section>' +
      (subActive
        ? ''
        : '<div class="plan-banner">🚀 <span>لإنشاء المستندات واستخدام ميزات الذكاء الاصطناعي تحتاج إلى اشتراك نشط. الخطط تبدأ من <strong>$5</strong>.</span><a class="btn primary sm" href="#/plans">عرض الخطط</a></div>') +

      '  <section class="section">' +
      '    <div class="section-head"><div><h2>مهارات المعلم</h2><p>اختر المهارة، عبّئ البيانات، واحصل على مستند جاهز.</p></div><a href="#/library" class="link">عرض كل الملفات</a></div>' +
      '    <div class="skill-grid">' + skillCards + '</div>' +
      '  </section>' +

      '  <section class="section">' +
      '    <div class="section-head"><div><h2>آخر الملفات</h2></div><a href="#/library" class="link">المكتبة</a></div>' +
      '    ' + recentHtml +
      '  </section>' +
      '</div>';
  }

  /* ---------------------------------------------------------
     صفحة المهارة (النموذج)
  --------------------------------------------------------- */
  function selectOptions(field) {
    return (field.options || []).map(function (opt) {
      const value = typeof opt === 'string' ? opt : opt.value;
      const label = typeof opt === 'string' ? opt : opt.label;
      return { value: String(value), label: String(label) };
    });
  }

  function renderField(field, value) {
    const id = 'f_' + field.key;
    const req = field.required ? '<span class="req">*</span>' : '';
    const hint = field.hint
      ? '<div class="field-hint">' + esc(field.hint).replace(/\n/g, '<br>') + '</div>'
      : '';
    const full = field.full || field.type === 'textarea' || field.type === 'checkbox' ? ' full' : '';
    let control = '';

    if (field.type === 'textarea') {
      control = '<textarea id="' + id + '" name="' + field.key + '" rows="' + (field.rows || 4) + '" ' +
        'placeholder="' + esc(field.placeholder || '') + '"' + (field.required ? ' required' : '') + '>' +
        esc(value) + '</textarea>';
    } else if (field.type === 'select') {
      const options = selectOptions(field).map(function (opt) {
        return '<option value="' + esc(opt.value) + '"' + (String(value) === opt.value ? ' selected' : '') + '>' + esc(opt.label) + '</option>';
      }).join('');
      control = '<select id="' + id + '" name="' + field.key + '"' + (field.required ? ' required' : '') + '>' +
        '<option value="">— اختر —</option>' + options + '</select>';
    } else if (field.type === 'checkbox') {
      control = '<label class="check-label"><input type="checkbox" id="' + id + '" name="' + field.key + '"' + (value ? ' checked' : '') + '>' +
        '<span>' + esc(field.label) + '</span></label>';
      return '<div class="field checkbox-field' + full + '">' + control + hint + '</div>';
    } else if (field.type === 'number') {
      control = '<input type="number" id="' + id + '" name="' + field.key + '" value="' + esc(value) + '"' +
        (field.min !== undefined ? ' min="' + field.min + '"' : '') +
        (field.max !== undefined ? ' max="' + field.max + '"' : '') +
        ' placeholder="' + esc(field.placeholder || '') + '"' + (field.required ? ' required' : '') + '>';
    } else {
      control = '<input type="text" id="' + id + '" name="' + field.key + '" value="' + esc(value) + '"' +
        ' placeholder="' + esc(field.placeholder || '') + '" autocomplete="off"' + (field.required ? ' required' : '') + '>';
    }

    return '<div class="field' + full + '" data-field="' + esc(field.key) + '"' +
      (field.dependsOn ? ' data-depends-on="' + esc(field.dependsOn) + '"' : '') + '>' +
      '<label for="' + id + '">' + esc(field.label) + ' ' + req + '</label>' +
      control + hint +
      '</div>';
  }

  function collectFormData(skill, form) {
    const data = {};
    skill.fields.forEach(function (field) {
      const el = form.elements[field.key];
      if (!el) return;
      if (field.type === 'checkbox') {
        data[field.key] = !!el.checked;
      } else if (field.type === 'number') {
        data[field.key] = el.value === '' ? '' : Number(el.value);
      } else {
        data[field.key] = String(el.value || '').trim();
      }
    });
    return data;
  }

  function saveDraft(skill, data) {
    try {
      localStorage.setItem(draftStorageKey(skill.id), JSON.stringify(data));
    } catch (e) {
      /* تجاهل امتلاء المساحة عند الحفظ التلقائي للمسودة */
    }
  }

  function loadDraft(skillId) {
    const raw = loadJSON(draftStorageKey(skillId), null);
    return raw && typeof raw === 'object' ? raw : {};
  }

  function setupExamDependentFields(form, initial) {
    const gradeEl = form.elements.grade;
    const termEl = form.elements.term;
    const subjectEl = form.elements.subject;
    const contentEl = form.elements.includedContent;
    const termWrap = form.querySelector('[data-field="term"]');
    const subjectWrap = form.querySelector('[data-field="subject"]');
    const contentWrap = form.querySelector('[data-field="includedContent"]');
    if (!gradeEl || !termEl || !subjectEl || !termWrap || !subjectWrap) return;

    const curriculum = window.MINHAJ_EXAM_PROMPT || {};
    const subjectsByGrade = curriculum.EXAM_SUBJECTS_BY_GRADE || {};

    function fillSubjects(grade, selected) {
      const subjects = subjectsByGrade[grade] || [];
      subjectEl.innerHTML = '<option value="">— اختر —</option>' + subjects.map(function (subject) {
        return '<option value="' + esc(subject) + '">' + esc(subject) + '</option>';
      }).join('');
      if (selected && subjects.indexOf(selected) !== -1) subjectEl.value = selected;
    }

    function toggleDependent(show) {
      [termWrap, subjectWrap, contentWrap].forEach(function (wrap) {
        if (!wrap) return;
        wrap.style.display = show ? '' : 'none';
        const control = wrap.querySelector('select, textarea, input');
        if (control) control.disabled = !show;
      });
    }

    gradeEl.addEventListener('change', function () {
      termEl.value = '';
      subjectEl.value = '';
      if (contentEl) contentEl.value = '';
      fillSubjects(gradeEl.value, '');
      toggleDependent(!!gradeEl.value);
    });

    if (gradeEl.value) {
      fillSubjects(gradeEl.value, initial && initial.subject ? initial.subject : '');
      toggleDependent(true);
    } else {
      fillSubjects('', '');
      toggleDependent(false);
    }
  }

  function renderTool(skill) {
    const view = $('view');
    if (!skill || typeof skill.render !== 'function') {
      view.innerHTML = '<div class="page"><div class="card empty-state"><div class="empty-emoji">⚠️</div><h3>تعذر تحميل هذه المهارة</h3><p>تحقق من تحميل ملفات الموقع بشكل صحيح.</p><a class="btn primary" href="#/home">العودة للرئيسية</a></div></div>';
      return;
    }

    const initial = {};
    skill.fields.forEach(function (field) {
      initial[field.key] = field.default !== undefined ? field.default : (field.type === 'checkbox' ? false : '');
    });
    const draft = loadDraft(skill.id);
    skill.fields.forEach(function (field) {
      if (Object.prototype.hasOwnProperty.call(draft, field.key) && draft[field.key] !== undefined && draft[field.key] !== null) {
        initial[field.key] = draft[field.key];
      }
    });

    const isServerAI = !!skill.serverAI;
    const aiOn = isServerAI ? true : isAIConfigured();
    const subActive = hasActiveSubscription();
    const visibleFields = skill.fields.filter(function (field) { return field.type !== 'hidden'; });
    const hiddenFields = skill.fields.filter(function (field) { return field.type === 'hidden'; });
    const fieldsHtml = visibleFields.map(function (field) { return renderField(field, initial[field.key]); }).join('');
    const hiddenFieldsHtml = hiddenFields.map(function (field) {
      return '<input type="hidden" id="f_' + field.key + '" name="' + field.key + '" value="' + esc(initial[field.key]) + '">';
    }).join('');
    const submitLabel = skill.submitLabel || '📄 إنشاء المستند';
    const formNote = isServerAI
      ? 'سيُجهّز الاختبار مع الصور اللازمة ثم تُفتح المعاينة.'
      : (aiOn ? 'ستُقترح الحقول ثم تبقى قابلة للتعديل.' : 'املأ الحقول ثم اضغط الزر لإنشاء المستند.');
    const aiButtonHtml = isServerAI
      ? ''
      : '<button type="button" class="btn sparkle" id="btnAI">' + esc(skill.ai.label || '✨ اقتراح المحتوى') + '</button>';

    view.innerHTML =
      '<div class="page tool-page">' +
      '  <div class="page-head">' +
      '    <div>' +
      '      <div class="breadcrumb"><a href="#/home">الرئيسية</a> / مهارات المعلم</div>' +
      '      <h1><span class="tool-emoji" style="background:' + skill.tintSoft + '">' + skill.icon + '</span> ' + esc(skill.name) + '</h1>' +
      '      <p>' + esc(skill.description) + '</p>' +
      '    </div>' +
      '    <div class="page-actions"><a class="btn ghost" href="#/home">← كل المهارات</a></div>' +
      '  </div>' +
      '  <div class="tool-layout no-aside">' +
      '    <form id="toolForm" class="card form-card">' +
      '      <div class="form-grid">' + fieldsHtml + '</div>' +
      hiddenFieldsHtml +
      (subActive ? '' : '      <div class="lock-banner">🔒 إنشاء المستندات واستخدام الذكاء الاصطناعي متاحان للمشتركين. <a href="#/plans">اختر خطة</a></div>') +
      '      <div class="form-actions">' +
      '        <button type="submit" class="btn primary lg" id="btnGenerate">' + esc(submitLabel) + '</button>' +
      aiButtonHtml +
      '        <span class="form-note">' + esc(formNote) + '</span>' +
      '      </div>' +
      '    </form>' +
      '  </div>' +
      '</div>';

    const form = $('toolForm');
    if (skill.id === 'exams') setupExamDependentFields(form, initial);

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (form.dataset.busy === '1') return;
      if (!form.reportValidity()) return;
      if (!ensureSubscription('إنشاء المستندات')) return;

      form.dataset.busy = '1';
      const btn = $('btnGenerate');
      const oldHTML = btn ? btn.innerHTML : '';

      try {
        const data = collectFormData(skill, form);
        let generatedWarnings = [];

        if (skill.serverAI) {
          if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span> جارٍ إنشاء الاختبار والصور...';
          }
          const generated = await requestServerExam(data);
          data.examImages = generated.images || {};
          data.examData = JSON.stringify(generated.exam);
          generatedWarnings = generated.warnings || [];
          const hidden = form.elements.examData;
          if (hidden) hidden.value = data.examData;
        }

        let result;
        try {
          result = skill.render(data, settings);
        } catch (err) {
          toast('تعذر إنشاء المستند: ' + (err && err.message ? err.message : 'خطأ غير متوقع'), 'error');
          return;
        }
        if (!result || !result.html) {
          toast('تعذر إنشاء المستند.', 'error');
          return;
        }
        saveDraft(skill, collectFormData(skill, form));
        openPreview(result.html, result.title, {
          mode: result.mode,
          source: { skillId: skill.id, data: data }
        });
        if (skill.serverAI && generatedWarnings.length) {
          const warningText = generatedWarnings.length === 1
            ? generatedWarnings[0]
            : 'تعذر إدراج ' + generatedWarnings.length + ' صور في الاختبار.';
          toast(warningText + ' يمكنك إعادة المحاولة لاحقًا.', 'warn');
        }
      } catch (err) {
        toast(err && err.message ? err.message : 'تعذر إنشاء الاختبار.', 'error');
      } finally {
        form.dataset.busy = '0';
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = oldHTML;
        }
      }
    });

    const onFormChange = debounce(function () {
      if (!form.isConnected) return;
      saveDraft(skill, collectFormData(skill, form));
    }, 350);
    form.addEventListener('input', onFormChange);
    form.addEventListener('change', onFormChange);

    const aiBtn = $('btnAI');
    if (aiBtn) {
      aiBtn.addEventListener('click', function () { handleAIFill(skill, form); });
    }
  }

  /* ---------------------------------------------------------
     الذكاء الاصطناعي
  --------------------------------------------------------- */
  function parseAIJSON(text) {
    let t = String(text || '').trim();
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start !== -1 && end > start) t = t.slice(start, end + 1);
    try {
      const parsed = JSON.parse(t);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('ليست كائن JSON.');
      }
      return parsed;
    } catch (e) {
      throw new Error('تعذر قراءة استجابة الذكاء الاصطناعي. حاول مرة أخرى.');
    }
  }

  async function chatCompletion(cfg, messages, options) {
    const opts = options || {};
    const headers = { 'Content-Type': 'application/json' };
    const csrf = window.MinhajAuth && typeof window.MinhajAuth.getCsrfToken === 'function'
      ? window.MinhajAuth.getCsrfToken()
      : null;
    if (csrf) headers['X-CSRF-Token'] = csrf;

    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, 180000);
    let res;
    try {
      res = await fetch('/api/ai/chat', {
        method: 'POST',
        credentials: 'same-origin',
        headers: headers,
        body: JSON.stringify({
          messages: messages,
          format: opts.format === 'json' ? 'json' : ''
        }),
        signal: controller.signal
      });
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('انتهت مهلة انتظار خدمة DeepSeek. حاول مرة أخرى.');
      }
      throw new Error('تعذر الاتصال بخادم الموقع لاستخدام DeepSeek.');
    } finally {
      clearTimeout(timer);
    }

    let raw = '';
    try {
      raw = await res.text();
    } catch (e) {
      throw new Error('تعذر قراءة استجابة خدمة DeepSeek.');
    }

    let payload = null;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch (e) {
      payload = null;
    }

    if (!res.ok) {
      if (payload && payload.code === 'SUBSCRIPTION_REQUIRED') {
        throw new Error('استخدام الذكاء الاصطناعي متاح للمشتركين أو الحسابات ذات الوصول الخاص.');
      }
      throw new Error(payload && payload.error ? payload.error : 'فشل طلب الذكاء الاصطناعي (' + res.status + ').');
    }

    const content = payload && typeof payload.content === 'string' ? payload.content : '';
    if (!content.trim()) {
      throw new Error('لم تُرجع خدمة DeepSeek أي محتوى.');
    }
    return content;
  }

  async function requestAIFill(skill, data) {
    const system = AI_SYSTEM + '\nأعد إجابة JSON صالحًا فقط (بدون أي نص إضافي) تحتوي على المفاتيح التالية: ' +
      skill.ai.keys.join(', ') + '.\nاجعل كل القيم نصوصًا عربية، ولا تضف مفاتيح أخرى.';
    const content = await chatCompletion(null, [
      { role: 'system', content: system },
      { role: 'user', content: skill.ai.prompt(data) }
    ], { format: 'json' });
    return parseAIJSON(content);
  }

  async function requestServerExam(data) {
    const headers = { 'Content-Type': 'application/json' };
    const csrf = window.MinhajAuth && typeof window.MinhajAuth.getCsrfToken === 'function'
      ? window.MinhajAuth.getCsrfToken()
      : null;
    if (csrf) headers['X-CSRF-Token'] = csrf;

    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, 5400000);
    let res;
    try {
      res = await fetch('/api/exams/generate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: headers,
        body: JSON.stringify({
          teacherName: data.teacherName,
          subject: data.subject,
          grade: data.grade,
          term: data.term,
          includedContent: data.includedContent,
          school: data.school,
          directorate: data.directorate,
          finalMark: data.finalMark,
          conditions: data.conditions
        }),
        signal: controller.signal
      });
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('انتهت مهلة إنشاء الاختبار. حاول مرة أخرى.');
      }
      throw new Error('تعذر الاتصال بخادم الموقع لإنشاء الاختبار.');
    } finally {
      clearTimeout(timer);
    }

    let payload = null;
    try {
      payload = await res.json();
    } catch (e) {
      payload = null;
    }

    if (!res.ok) {
      if (payload && payload.code === 'SUBSCRIPTION_REQUIRED') {
        throw new Error('أداة الاختبارات متاحة للمشتركين أو الحسابات ذات الوصول الخاص.');
      }
      throw new Error(payload && payload.error ? payload.error : 'تعذر إنشاء الاختبار (' + res.status + ').');
    }
    if (!payload || !payload.exam) {
      throw new Error('لم يُرجع الخادم بيانات اختبار صالحة.');
    }
    return {
      exam: payload.exam,
      images: payload.images || {},
      warnings: Array.isArray(payload.warnings) ? payload.warnings : []
    };
  }

  async function handleAIFill(skill, form) {
    if (!skill.ai) return;

    if (!ensureSubscription('استخدام الذكاء الاصطناعي')) return;

    if (!isAIConfigured()) {
      toast('خدمة DeepSeek غير متاحة حاليًا عبر خادم الموقع.', 'warn');
      setTimeout(function () { location.hash = '#/settings'; }, 1000);
      return;
    }

    if (!form.reportValidity()) return;

    const data = collectFormData(skill, form);
    const hasContent = skill.ai.keys.some(function (key) {
      return String(data[key] === undefined || data[key] === null ? '' : data[key]).trim() !== '';
    });
    if (hasContent && !window.confirm('سيقوم التوليد باستبدال المحتوى الموجود في الحقول المقترحة. هل تريد المتابعة؟')) {
      return;
    }

    const btn = $('btnAI');
    if (!btn) return;
    const oldHTML = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> جارٍ التوليد...';

    try {
      const obj = await requestAIFill(skill, data);
      if (!form.isConnected) return;
      let filled = 0;
      skill.ai.keys.forEach(function (key) {
        let value = obj[key];
        if (Array.isArray(value)) value = value.join('\n');
        if (typeof value !== 'string' || !value.trim()) return;
        const el = form.elements[key];
        if (el) {
          el.value = value.trim();
          filled += 1;
        }
      });
      if (!filled) throw new Error('لم يصل محتوى صالح من مزوّد الذكاء الاصطناعي.');
      saveDraft(skill, collectFormData(skill, form));
      toast('تم اقتراح المحتوى وتعبئة الحقول. عدّل ما تشاء ثم أنشئ المستند.', 'ok');
    } catch (err) {
      toast(err && err.message ? err.message : 'تعذر التوليد بالذكاء الاصطناعي.', 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = oldHTML;
    }
  }

  /* ---------------------------------------------------------
     المعاينة
  --------------------------------------------------------- */
  function openPreview(html, title, opts) {
    opts = opts || {};
    currentPreview = {
      html: html,
      title: title || 'مستند',
      mode: opts.mode || 'print',
      saved: !!opts.saved,
      docId: opts.docId || null,
      source: opts.source || null,
      meta: opts.meta || pdfMetaFor(opts.source && opts.source.data)
    };

    $('previewTitle').textContent = currentPreview.title;
    $('previewBadge').textContent = currentPreview.mode === 'interactive' ? 'درس تفاعلي' : 'معاينة المستند';
    $('btnPrint').style.display = currentPreview.mode === 'interactive' ? 'none' : '';

    const saveBtn = $('btnSave');
    if (currentPreview.saved) {
      saveBtn.textContent = '✓ محفوظ في Drive';
      saveBtn.disabled = true;
    } else {
      saveBtn.textContent = '☁️ حفظ في Google Drive';
      saveBtn.disabled = false;
    }

    $('previewFrame').srcdoc = html;
    $('previewModal').hidden = false;
    document.body.classList.add('modal-open');
  }

  function closePreview() {
    const modal = $('previewModal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove('modal-open');
    $('previewFrame').srcdoc = '';
    currentPreview = null;
  }

  function printCurrent() {
    if (!currentPreview) return;
    const frame = $('previewFrame');
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } catch (e) {
      toast('تعذر فتح نافذة الطباعة. جرّب «فتح في نافذة» ثم اطبع من هناك.', 'error');
    }
  }

  function sanitizeFileName(name) {
    return String(name || 'مستند')
      .replace(/[\\/:*?"<>|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'مستند';
  }

  function triggerFileDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 6000);
  }

  async function downloadCurrent() {
    if (!currentPreview) return;
    const btn = $('btnDownload');
    const oldHTML = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> تجهيز PDF...';
    }
    try {
      const blob = await window.MinhajDrive.downloadPdf({
        html: currentPreview.html,
        title: currentPreview.title,
        meta: currentPreview.meta || pdfMetaFor(currentPreview.source && currentPreview.source.data)
      });
      if (!blob || !blob.size) throw new Error('تعذر إنشاء ملف PDF.');
      triggerFileDownload(blob, sanitizeFileName(currentPreview.title) + '.pdf');
      toast('تم تجهيز ملف PDF.', 'ok');
    } catch (err) {
      toast(err && err.message ? err.message : 'تعذر إنشاء ملف PDF.', 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = oldHTML;
      }
    }
  }

  function openCurrentInNewWindow() {
    if (!currentPreview) return;
    const blob = new Blob([currentPreview.html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank');
    if (!win) {
      toast('فعّل النوافذ المنبثقة لفتح المستند في نافذة جديدة.', 'warn');
    }
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  async function saveCurrentToLibrary() {
    if (!currentPreview || currentPreview.saved) return;
    const saveBtn = $('btnSave');
    const oldHTML = saveBtn ? saveBtn.innerHTML : '';
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<span class="spinner"></span> حفظ في Google Drive...';
    }
    try {
      await ensureDriveConnection();
      const payload = {
        title: currentPreview.title,
        skillId: currentPreview.source && currentPreview.source.skillId ? currentPreview.source.skillId : null,
        mode: currentPreview.mode,
        html: currentPreview.html,
        meta: currentPreview.meta || pdfMetaFor(currentPreview.source && currentPreview.source.data)
      };
      const result = await window.MinhajDrive.saveToDrive(payload);
      const item = result && result.item ? result.item : null;
      if (!item || !item.id) throw new Error('تعذر حفظ الملف في Google Drive.');
      if (!library.some(function (doc) { return doc.id === item.id; })) library.unshift(item);
      currentPreview.saved = true;
      currentPreview.docId = item.id;
      if (saveBtn) {
        saveBtn.textContent = '✓ محفوظ في Drive';
        saveBtn.disabled = true;
      }
      updateLibCount();
      toast('تم حفظ ملف PDF في Google Drive.', 'ok');
    } catch (err) {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = oldHTML || '☁️ حفظ في Google Drive';
      }
      const message = err && err.code === 'DRIVE_CONNECT_CANCELLED'
        ? 'لم يتم ربط Google Drive. يمكنك حفظ النسخة PDF على جهازك بدلًا من ذلك.'
        : (err && err.message ? err.message : 'تعذر حفظ الملف في Google Drive.');
      toast(message, 'error');
    }
  }

  function libraryTitleFor(id) {
    const doc = library.find(function (d) { return d.id === id; });
    return doc ? doc.title : 'ملف';
  }

  async function openLibraryPdf(id) {
    const doc = library.find(function (d) { return d.id === id; });
    if (!doc) return;
    let win = null;
    try {
      win = window.open('', '_blank');
    } catch (e) { win = null; }
    try {
      await ensureDriveConnection();
      const blob = await window.MinhajDrive.fetchLibraryPdf(id);
      const url = URL.createObjectURL(blob);
      if (win) {
        win.location.href = url;
      } else {
        triggerFileDownload(blob, sanitizeFileName(doc.title) + '.pdf');
      }
      setTimeout(function () { URL.revokeObjectURL(url); }, 120000);
    } catch (err) {
      if (win) { try { win.close(); } catch (e) { /* تجاهل */ } }
      toast(err && err.message ? err.message : 'تعذر فتح الملف من Google Drive.', 'error');
    }
  }

  async function downloadLibraryPdf(id) {
    const doc = library.find(function (d) { return d.id === id; });
    if (!doc) return;
    try {
      await ensureDriveConnection();
      const blob = await window.MinhajDrive.fetchLibraryPdf(id);
      triggerFileDownload(blob, sanitizeFileName(doc.title) + '.pdf');
      toast('تم تنزيل PDF.', 'ok');
    } catch (err) {
      toast(err && err.message ? err.message : 'تعذر تنزيل الملف من Google Drive.', 'error');
    }
  }

  /* ---------------------------------------------------------
     المكتبة
  --------------------------------------------------------- */
  function renderLibrary() {
    const view = $('view');
    const connected = driveAvailable();
    const docs = library.slice().sort(function (a, b) {
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    });
    const legacyCount = legacyLibrary.length;

    const head =
      '<div class="page-head">' +
      '  <div><div class="breadcrumb">منهاج</div><h1>مكتبة الملفات</h1>' +
      '  <p>ملفات PDF محفوظة في Google Drive الخاص بك، ويُستخدم Drive قاعدة بيانات لمكتبتك.</p></div>' +
      '  <div class="page-actions"><a class="btn primary" href="#/home">＋ ملف جديد</a></div>' +
      '</div>';

    if (!connected) {
      view.innerHTML =
        '<div class="page">' + head +
        '  <div class="card drive-connect-card">' +
        '    <div class="drive-connect-icon">☁️</div>' +
        '    <h2>اربط Google Drive الخاص بك</h2>' +
        '    <p>ستُحفظ ملفات PDF التي تنشئها في مجلد «منهاج — ملفاتي» داخل Google Drive، وتُقرأ مكتبتك من Drive على أي جهاز بعد ربط الحساب نفسه.</p>' +
        '    <p class="drive-note">لا يستطيع الموقع رؤية بقية ملفات Drive؛ الصلاحية محصورة في الملفات التي ينشئها التطبيق وبياناته.</p>' +
        '    <p class="drive-note">إن ظهر خطأ في الربط: أضف النطاق <strong dir="ltr">' + esc(location.origin) + '</strong> إلى Authorized JavaScript origins، وفعّل Google Drive API، وأضف صلاحيتي drive.file و drive.appdata في Google Cloud.</p>' +
        (legacyCount ? '    <p class="drive-note">لديك ' + legacyCount + ' ملفًا محفوظًا سابقًا في هذا المتصفح؛ سيمكنك نقلها إلى Drive بعد الربط.</p>' : '') +
        '    <button type="button" class="btn primary lg" data-drive-connect="1">☁️ ربط Google Drive</button>' +
        '  </div>' +
        '</div>';
      return;
    }

    const list = docs.map(function (doc) {
      const skill = skillOf(doc);
      const searchText = (doc.title + ' ' + (skill ? skill.name : '')).toLowerCase();
      return '<article class="lib-item" data-title="' + esc(searchText) + '">' +
        '<div class="lib-icon" style="background:' + (skill ? skill.tintSoft : '#f1f5f9') + '">' + (skill ? skill.icon : '📄') + '</div>' +
        '<div class="lib-main">' +
        '  <h3>' + esc(doc.title) + '</h3>' +
        '  <div class="lib-meta"><span class="pill">' + esc(skill ? skill.name : 'ملف') + '</span><span class="pill drive-pill">PDF • Drive</span><span>' + esc(fmtDate(doc.createdAt)) + '</span></div>' +
        '</div>' +
        '<div class="lib-actions">' +
        '  <button type="button" class="btn sm ghost" data-open-doc="' + esc(doc.id) + '">👁 عرض</button>' +
        '  <button type="button" class="btn sm ghost" data-download-doc="' + esc(doc.id) + '">⬇ تنزيل</button>' +
        '  <button type="button" class="btn sm ghost danger" data-delete-doc="' + esc(doc.id) + '">🗑 حذف</button>' +
        '</div>' +
        '</article>';
    }).join('');

    const toolbar =
      '<div class="drive-toolbar">' +
      '  <span class="drive-status"><span class="drive-dot"></span> متصل بـ Google Drive</span>' +
      '  <div class="drive-toolbar-actions">' +
      '    <button type="button" class="btn sm ghost" data-drive-refresh="1">↻ تحديث</button>' +
      '    <button type="button" class="btn sm ghost" data-drive-disconnect="1">قطع الاتصال</button>' +
      '  </div>' +
      '</div>' +
      (legacyCount
        ? '<div class="drive-banner"><span>📦 لديك ' + legacyCount + ' ملفًا محفوظًا سابقًا في هذا المتصفح.</span><button type="button" class="btn sm primary" data-import-local="1">نقلها إلى Google Drive</button></div>'
        : '');

    view.innerHTML =
      '<div class="page">' + head +
      (docs.length
        ? '<div class="card library-card">' + toolbar +
          '  <div class="library-toolbar">' +
          '    <div class="search-box"><span>🔍</span><input id="libSearch" type="search" placeholder="ابحث باسم الملف أو نوعه..."></div>' +
          '    <span class="library-count" id="libCountView">' + docs.length + ' ملف</span>' +
          '  </div>' +
          '  <div class="library-list" id="libraryList">' + list + '</div>' +
          '  <div class="empty-state" id="libEmptySearch" hidden>لا توجد نتائج مطابقة.</div>' +
          '</div>'
        : '<div class="card library-card">' + toolbar +
          '  <div class="empty-state big">' +
          '    <div class="empty-emoji">📂</div>' +
          '    <h3>المكتبة فارغة حاليًا</h3>' +
          '    <p>أنشئ أول مستند من أي مهارة، ثم اضغط «حفظ في Google Drive» ليظهر هنا كملف PDF.</p>' +
          '    <a class="btn primary" href="#/tool/lesson-plan">ابدأ بخطة درس</a>' +
          '  </div>' +
          '</div>') +
      '</div>';

    const search = $('libSearch');
    if (search) {
      search.addEventListener('input', function () {
        const q = search.value.trim().toLowerCase();
        let shown = 0;
        document.querySelectorAll('.lib-item').forEach(function (item) {
          const match = !q || item.dataset.title.indexOf(q) !== -1;
          item.hidden = !match;
          if (match) shown += 1;
        });
        const empty = $('libEmptySearch');
        if (empty) empty.hidden = shown > 0;
      });
    }
  }

  async function deleteDoc(id) {
    const doc = library.find(function (d) { return d.id === id; });
    if (!doc) return;
    if (!window.confirm('حذف «' + doc.title + '» نهائيًا من Google Drive؟')) return;
    try {
      await window.MinhajDrive.deleteFromDrive(id);
      library = library.filter(function (d) { return d.id !== id; });
      updateLibCount();
      toast('تم حذف الملف من Google Drive.', 'ok');
      renderRoute();
    } catch (err) {
      toast(err && err.message ? err.message : 'تعذر حذف الملف من Google Drive.', 'error');
    }
  }

  async function importLegacyLibrary() {
    if (!legacyLibrary.length) return;
    if (!window.confirm('سيتم تحويل الملفات المحفوظة في هذا المتصفح إلى PDF ونقلها إلى Google Drive ثم إزالتها من التخزين المحلي. هل تريد المتابعة؟')) return;
    try {
      await ensureDriveConnection();
    } catch (err) {
      toast(err && err.message ? err.message : 'تعذر ربط Google Drive.', 'error');
      return;
    }
    let moved = 0;
    let failed = 0;
    for (const doc of legacyLibrary.slice()) {
      try {
        const result = await window.MinhajDrive.saveToDrive({
          title: doc.title,
          skillId: doc.skillId || null,
          mode: doc.mode || 'print',
          html: doc.html,
          meta: pdfMetaFor(null)
        });
        if (result && result.item) {
          library.unshift(result.item);
          moved += 1;
          legacyLibrary = legacyLibrary.filter(function (entry) { return entry.id !== doc.id; });
          saveJSON(libraryStorageKey(), legacyLibrary);
        } else {
          failed += 1;
        }
      } catch (err) {
        failed += 1;
      }
    }
    updateLibCount();
    renderRoute();
    if (moved && !failed) toast('تم نقل ' + moved + ' ملفًا إلى Google Drive.', 'ok');
    else if (moved && failed) toast('تم نقل ' + moved + ' ملفًا، وتعذر نقل ' + failed + ' ملفًا.', 'warn');
    else toast('تعذر نقل الملفات المحلية. حاول مرة أخرى.', 'error');
  }

  /* ---------------------------------------------------------
     الإعدادات
  --------------------------------------------------------- */
  function renderSettings() {
    const view = $('view');

    view.innerHTML =
      '<div class="page">' +
      '  <div class="page-head"><div><div class="breadcrumb">منهاج</div><h1>الإعدادات</h1><p>بيانات المعلم والمدرسة التي تظهر في ترويسة المستندات.</p></div></div>' +
      '  <form id="settingsForm" class="settings-grid">' +
      '    <section class="card">' +
      '      <h2 class="card-title">👤 بيانات المعلم والمدرسة</h2>' +
      '      <p class="card-sub">تظهر هذه البيانات في ترويسة كل مستند تنشئه.</p>' +
      '      <div class="form-grid">' +
      '        <div class="field"><label for="setTeacher">اسم المعلم</label><input type="text" id="setTeacher" name="teacher" value="' + esc(settings.teacher) + '" placeholder="مثال: أ. محمد علي" autocomplete="off"></div>' +
      '        <div class="field"><label for="setSchool">المدرسة</label><input type="text" id="setSchool" name="school" value="' + esc(settings.school) + '" placeholder="مثال: مدرسة النور الابتدائية" autocomplete="off"></div>' +
      '        <div class="field"><label for="setYear">العام الدراسي</label><input type="text" id="setYear" name="year" value="' + esc(settings.year) + '" placeholder="مثال: 1447 / 1448هـ" autocomplete="off"></div>' +
      '      </div>' +
      '    </section>' +
      '    <div class="settings-actions">' +
      '      <button type="submit" class="btn primary lg">💾 حفظ الإعدادات</button>' +
      '      <button type="button" class="btn ghost" id="resetSettings">استعادة الافتراضي</button>' +
      '    </div>' +
      '  </form>' +
      '</div>';

    const form = $('settingsForm');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      settings.teacher = $('setTeacher').value.trim();
      settings.school = $('setSchool').value.trim();
      settings.year = $('setYear').value.trim();
      settings.ai = clone(DEFAULT_SETTINGS.ai);
      saveJSON(settingsStorageKey(), settings);
      toast('تم حفظ الإعدادات.', 'ok');
    });

    $('resetSettings').addEventListener('click', function () {
      if (!window.confirm('استعادة الإعدادات الافتراضية؟ سيتم مسح بيانات المعلم والمدرسة من هذا المتصفح.')) return;
      settings = clone(DEFAULT_SETTINGS);
      saveJSON(settingsStorageKey(), settings);
      renderRoute();
      toast('تمت استعادة الإعدادات الافتراضية.', 'ok');
    });
  }

  /* ---------------------------------------------------------
     ربط الأحداث العامة
  --------------------------------------------------------- */
  function bindGlobal() {
    $('menuBtn').addEventListener('click', function () {
      document.body.classList.toggle('sidebar-open');
    });
    $('sidebarOverlay').addEventListener('click', closeSidebar);
    $('sidebar').addEventListener('click', function (e) {
      if (e.target.closest('#logoutBtn')) {
        handleLogout();
        return;
      }
      if (e.target.closest('.nav-item')) closeSidebar();
    });

    const view = $('view');
    view.addEventListener('click', async function (e) {
      const connectBtn = e.target.closest('[data-drive-connect]');
      if (connectBtn) {
        connectBtn.disabled = true;
        const old = connectBtn.textContent;
        connectBtn.innerHTML = '<span class="spinner"></span> جارٍ ربط Google Drive...';
        try {
          await ensureDriveConnection();
          await refreshDriveLibrary({ silent: true, throwOnError: true });
          toast('تم ربط Google Drive بنجاح.', 'ok');
          renderRoute();
        } catch (err) {
          if (window.MinhajDrive) window.MinhajDrive.disconnect();
          library = [];
          updateLibCount();
          toast(err && err.message ? err.message : 'تعذر ربط Google Drive.', 'error');
          renderRoute();
        }
        return;
      }
      const refreshBtn = e.target.closest('[data-drive-refresh]');
      if (refreshBtn) {
        refreshBtn.disabled = true;
        await refreshDriveLibrary();
        return;
      }
      const disconnectBtn = e.target.closest('[data-drive-disconnect]');
      if (disconnectBtn) {
        if (!window.confirm('قطع اتصال Google Drive؟ ستبقى ملفاتك في Drive، ويمكنك إعادة الربط لاحقًا.')) return;
        if (window.MinhajDrive) window.MinhajDrive.disconnect();
        library = [];
        legacyLibrary = loadLibrary();
        updateLibCount();
        toast('تم قطع الاتصال. ملفات PDF باقية في Google Drive.', 'ok');
        renderRoute();
        return;
      }
      const importBtn = e.target.closest('[data-import-local]');
      if (importBtn) {
        importBtn.disabled = true;
        await importLegacyLibrary();
        return;
      }
      const openBtn = e.target.closest('[data-open-doc]');
      if (openBtn) {
        openLibraryPdf(openBtn.dataset.openDoc);
        return;
      }
      const downloadBtn = e.target.closest('[data-download-doc]');
      if (downloadBtn) {
        downloadLibraryPdf(downloadBtn.dataset.downloadDoc);
        return;
      }
      const deleteBtn = e.target.closest('[data-delete-doc]');
      if (deleteBtn) {
        deleteDoc(deleteBtn.dataset.deleteDoc);
      }
    });

    $('btnClosePreview').addEventListener('click', closePreview);
    document.querySelector('.modal-backdrop').addEventListener('click', closePreview);
    $('btnPrint').addEventListener('click', printCurrent);
    $('btnDownload').addEventListener('click', downloadCurrent);
    $('btnOpen').addEventListener('click', openCurrentInNewWindow);
    $('btnSave').addEventListener('click', saveCurrentToLibrary);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if ($('paywallModal')) {
          closePaywall();
          return;
        }
        const modal = $('previewModal');
        if (modal && !modal.hidden) {
          closePreview();
          return;
        }
        closeSidebar();
      }
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 1024) closeSidebar();
    });
  }

  /* ---------------------------------------------------------
     التشغيل
  --------------------------------------------------------- */
  async function init() {
    buildSidebar();
    bindGlobal();
    const view = $('view');
    view.innerHTML = '<div class="page"><div class="card empty-state"><div class="empty-emoji">⏳</div><h3>جارٍ تحميل الموقع...</h3></div></div>';

    refreshServerAIStatus();
    await window.MinhajAuth.init();

    if (window.MinhajAuth.getError()) {
      view.innerHTML =
        '<div class="page"><div class="card empty-state">' +
        '  <div class="empty-emoji">🔌</div>' +
        '  <h3>تعذر الاتصال بالخادم</h3>' +
        '  <p>' + esc(window.MinhajAuth.getError()) + '</p>' +
        '  <p>شغّل الموقع عبر <code>node serve.js</code> ثم افتح <code>http://localhost:5173</code>.</p>' +
        '  <button type="button" class="btn primary" onclick="location.reload()">إعادة المحاولة</button>' +
        '</div></div>';
      return;
    }

    refreshUserStorage();
    await refreshDriveLibrary({ silent: true });
    window.addEventListener('hashchange', renderRoute);
    if (!location.hash) {
      location.hash = '#/home';
    } else {
      renderRoute();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
