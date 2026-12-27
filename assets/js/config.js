/* =========================================================
   منهاج — إعدادات النموذج (يقرأها المتصفح والخادم معًا)
   عدّل القيم التالية قبل نشر الموقع:

   googleClientId:
     معرّف عميل Google OAuth (Web application) لتفعيل تسجيل الدخول عبر Google
     وربط Google Drive. من Google Cloud Console > Google Auth Platform > Clients
     ولا تنسَ إضافة نطاق الموقع (مثل http://localhost:5173) إلى
     Authorized JavaScript origins.
     لتفعيل حفظ الملفات في Drive: فعّل Google Drive API، وأضف الصلاحيتين
     drive.file و drive.appdata في OAuth consent screen. لا يحتاج ربط Drive
     إلى Client Secret؛ يتم طلب Access Token من المتصفح.

   allowDemoLogin:
     true  = السماح بالدخول التجريبي (مناسب للتجربة).
     false = منعه (مناسب قبل النشر الفعلي).

   plans:
     خطط الاشتراك: السعر بالدولار، والمدة بالأيام.
   ========================================================= */
window.MINHAJ_CONFIG = {
  googleClientId: '96867879248-7hpk54pdrh2lvsainal90d21u4fk2kd2.apps.googleusercontent.com',
  allowDemoLogin: true,
  plans: [
    {
      id: 'semester',
      name: 'الخطة الفصلية',
      price: 5,
      currency: 'USD',
      period: 'فصل دراسي واحد',
      durationDays: 120,
      description: 'وصول كامل إلى جميع مهارات المعلم لمدة فصل دراسي.',
      badge: '',
      features: [
        'جميع مهارات المعلم السبع',
        'توليد المحتوى بالذكاء الاصطناعي',
        'تصدير PDF وحفظ في Google Drive',
        'مكتبة ملفات منفصلة لحسابك',
        'وصول لمدة 120 يومًا'
      ]
    },
    {
      id: 'annual',
      name: 'الخطة السنوية',
      price: 10,
      currency: 'USD',
      period: 'سنة كاملة',
      durationDays: 365,
      description: 'وصول كامل لمدة 12 شهرًا — الخيار الأوفر للسنة الدراسية.',
      badge: 'الأفضل قيمة',
      features: [
        'جميع مهارات المعلم السبع',
        'توليد المحتوى بالذكاء الاصطناعي',
        'تصدير PDF وحفظ في Google Drive',
        'مكتبة ملفات منفصلة لحسابك',
        'وصول لمدة 365 يومًا',
        'تغطية كاملة للسنة الدراسية'
      ]
    }
  ]
};
