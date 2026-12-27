/* =========================================================
   منهاج — برومبت أداة الاختبارات
   يشترك فيه المتصفح (لعرض الأمر) والخادم (للتوليد عبر DeepSeek).
   ========================================================= */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MINHAJ_EXAM_PROMPT = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SECTION_TYPES = ['mcq', 'trueFalse', 'fillBlank', 'shortAnswer', 'essay', 'matching', 'chart', 'ordering'];

  /* ---------------------------------------------------------
     قوائم الصفوف والمباحث الدراسية
  --------------------------------------------------------- */
  const EXAM_GRADES = [
    'الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس',
    'السابع', 'الثامن', 'التاسع', 'العاشر', 'الحادي عشر', 'الثاني عشر'
  ];

  const EXAM_TERMS = [
    { value: 'الأول', label: 'الفصل الدراسي الأول' },
    { value: 'الثاني', label: 'الفصل الدراسي الثاني' }
  ];

  const EXAM_SUBJECTS_BY_GRADE = {
    'الأول': ['اللغة العربية', 'الرياضيات', 'العلوم', 'اللغة الإنجليزية', 'التربية الإسلامية', 'الدراسات الاجتماعية', 'المهارات الرقمية', 'التربية الفنية', 'التربية الرياضية'],
    'الثاني': ['اللغة العربية', 'الرياضيات', 'العلوم', 'اللغة الإنجليزية', 'التربية الإسلامية', 'الدراسات الاجتماعية', 'المهارات الرقمية', 'التربية الفنية', 'التربية الرياضية'],
    'الثالث': ['اللغة العربية', 'الرياضيات', 'العلوم', 'اللغة الإنجليزية', 'التربية الإسلامية', 'الدراسات الاجتماعية', 'المهارات الرقمية', 'التربية الفنية', 'التربية الرياضية'],
    'الرابع': ['اللغة العربية', 'الرياضيات', 'العلوم', 'اللغة الإنجليزية', 'التربية الإسلامية', 'الدراسات الاجتماعية', 'التربية المهنية', 'المهارات الرقمية', 'التربية الفنية', 'التربية الرياضية'],
    'الخامس': ['اللغة العربية', 'الرياضيات', 'العلوم', 'اللغة الإنجليزية', 'التربية الإسلامية', 'الدراسات الاجتماعية', 'التربية المهنية', 'المهارات الرقمية', 'التربية الفنية', 'التربية الرياضية'],
    'السادس': ['اللغة العربية', 'الرياضيات', 'العلوم', 'اللغة الإنجليزية', 'التربية الإسلامية', 'الدراسات الاجتماعية', 'التربية المهنية', 'المهارات الرقمية', 'التربية الفنية', 'التربية الرياضية'],
    'السابع': ['اللغة العربية', 'الرياضيات', 'العلوم', 'اللغة الإنجليزية', 'التربية الإسلامية', 'الدراسات الاجتماعية', 'الثقافة المالية', 'التربية المهنية', 'المهارات الرقمية', 'التربية الفنية', 'التربية الرياضية'],
    'الثامن': ['اللغة العربية', 'الرياضيات', 'العلوم', 'اللغة الإنجليزية', 'التربية الإسلامية', 'الدراسات الاجتماعية', 'الثقافة المالية', 'التربية المهنية', 'المهارات الرقمية', 'التربية الفنية', 'التربية الرياضية'],
    'التاسع': ['اللغة العربية', 'الرياضيات', 'اللغة الإنجليزية', 'التربية الإسلامية', 'الكيمياء', 'الفيزياء', 'العلوم الحياتية', 'علوم الأرض والبيئة', 'التربية الوطنية والمدنية', 'التاريخ', 'الجغرافيا', 'المهارات الرقمية', 'الثقافة المالية', 'التربية المهنية', 'التربية الفنية', 'التربية الرياضية'],
    'العاشر': ['اللغة العربية', 'الرياضيات', 'اللغة الإنجليزية', 'التربية الإسلامية', 'الكيمياء', 'الفيزياء', 'العلوم الحياتية', 'علوم الأرض والبيئة', 'التربية الوطنية والمدنية', 'التاريخ', 'الجغرافيا', 'المهارات الرقمية', 'الثقافة المالية', 'التربية المهنية', 'التربية الفنية', 'التربية الرياضية'],
    'الحادي عشر': ['اللغة العربية', 'الرياضيات', 'اللغة الإنجليزية', 'التربية الإسلامية', 'الكيمياء', 'الفيزياء', 'العلوم الحياتية', 'علوم الأرض والبيئة', 'تاريخ الأردن', 'المهارات الرقمية', 'الثقافة المالية'],
    'الثاني عشر': ['اللغة العربية', 'الرياضيات', 'اللغة الإنجليزية', 'التربية الإسلامية', 'الكيمياء', 'الفيزياء', 'العلوم الحياتية', 'علوم الأرض والبيئة', 'التاريخ', 'الجغرافيا', 'علوم النفس والاجتماع', 'الفلسفة', 'تاريخ الأردن', 'المهارات الرقمية', 'الثقافة المالية']
  };

  function cleanGrade(value) {
    let text = String(value === undefined || value === null ? '' : value).trim();
    text = text.replace(/^الصف\s+/, '').trim();
    const aliases = {
      'الأول الابتدائي': 'الأول', 'الثاني الابتدائي': 'الثاني', 'الثالث الابتدائي': 'الثالث',
      'الرابع الابتدائي': 'الرابع', 'الخامس الابتدائي': 'الخامس', 'السادس الابتدائي': 'السادس',
      'الأول الأساسي': 'الأول', 'الثاني الأساسي': 'الثاني', 'الثالث الأساسي': 'الثالث',
      'الرابع الأساسي': 'الرابع', 'الخامس الأساسي': 'الخامس', 'السادس الأساسي': 'السادس',
      'الأول المتوسط': 'السابع', 'الثاني المتوسط': 'الثامن', 'الثالث المتوسط': 'التاسع',
      'الأول الثانوي': 'العاشر', 'الثاني الثانوي': 'الحادي عشر', 'الثالث الثانوي': 'الثاني عشر'
    };
    if (aliases[text]) text = aliases[text];
    return text;
  }

  function normalizeTerm(value) {
    return String(value === undefined || value === null ? '' : value).trim()
      .replace(/^الفصل\s+الدراسي\s*/, '')
      .replace(/^الفصل\s+/, '')
      .replace(/^أول$/, 'الأول')
      .replace(/^ثاني$/, 'الثاني')
      .trim();
  }

  function subjectsForGrade(value) {
    const grade = cleanGrade(value);
    return (EXAM_SUBJECTS_BY_GRADE[grade] || []).slice();
  }

  function isValidGrade(value) {
    return EXAM_GRADES.indexOf(cleanGrade(value)) !== -1;
  }

  function isValidTerm(value) {
    return ['الأول', 'الثاني'].indexOf(normalizeTerm(value)) !== -1;
  }

  const TYPE_LABELS = {
    mcq: 'الاختيار من متعدد',
    trueFalse: 'الصح والخطأ',
    fillBlank: 'أكمل الفراغ',
    shortAnswer: 'الأسئلة القصيرة',
    essay: 'الأسئلة المقالية',
    matching: 'التوصيل',
    chart: 'السؤال البياني',
    ordering: 'الترتيب'
  };

  const DEFAULT_INSTRUCTIONS = {
    mcq: 'اختر رمز الإجابة الصحيحة في كل مما يأتي:',
    trueFalse: 'ضع إشارة (✓) أمام العبارة الصحيحة، وإشارة (✗) أمام العبارة الخاطئة فيما يأتي:',
    fillBlank: 'أكمل الفراغات التالية:',
    shortAnswer: 'أجب عن الأسئلة التالية:',
    essay: 'أجب عن الأسئلة التالية:',
    matching: 'صل بخط بين العمود (أ) وما يناسبه في العمود (ب):',
    chart: 'تأمل الرسم البياني التالي، ثم أجب عن الأسئلة التي تليه:',
    ordering: 'رتّب العبارات التالية حسب الترتيب الصحيح:'
  };

  const ORDINALS = [
    'الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر',
    'الحادي عشر', 'الثاني عشر', 'الثالث عشر', 'الرابع عشر', 'الخامس عشر', 'السادس عشر', 'السابع عشر',
    'الثامن عشر', 'التاسع عشر', 'العشرون'
  ];

  const OFFICIAL_SECTION_TYPES = ['mcq', 'chart', 'matching', 'trueFalse'];

  function sectionOrdinal(index) {
    const n = Number(index);
    if (Number.isInteger(n) && n >= 0 && n < ORDINALS.length) return ORDINALS[n];
    return String((Number.isFinite(n) ? n : 0) + 1);
  }

  function typeLabel(type) {
    return TYPE_LABELS[type] || 'سؤال';
  }

  function defaultInstruction(type) {
    return DEFAULT_INSTRUCTIONS[type] || 'أجب عن الأسئلة التالية:';
  }

  const typeList = SECTION_TYPES.map(function (type) {
    return type + ' (' + TYPE_LABELS[type] + ')';
  }).join('، ');

  const SYSTEM_PROMPT = [
    'أنت مصمم اختبارات مدرسية أردنية رسمية، وخبير في المنهاج الأردني وصياغة الأسئلة المناسبة للمرحلة العمرية.',
    '',
    'المنصة ستنسّق الاختبار في ملف Word رسمي بمقاس A4 وهوامش ضيقة على نمط القالب الرسمي. مهمتك كتابة محتوى الاختبار كاملًا وإرجاعه بصيغة JSON وفق المخطط أدناه، دون HTML أو أي شرح خارج JSON.',
    '',
    'مرونة الأقسام:',
    '- لك حرية كاملة في عدد الأقسام وترتيبها وأنواعها بحسب الشروط؛ يمكن أن يكون الاختبار قسمًا واحدًا أو أكثر من الأقسام.',
    '- الأنواع المسموحة فقط: ' + typeList + '.',
    '- إذا لم تحدد الشروط صراحةً بنية الأقسام (أنواعها، أو عددها الإجمالي، أو ترتيبها، أو استبعاد نوع، أو إضافة نوع)، فالتزم بالبنية الرسمية الافتراضية بالترتيب: mcq ثم chart ثم matching ثم trueFalse. وإذا كانت العلامة النهائية 40 فاستخدم التوزيع القياسي: 10 اختيار ×2، 5 أسئلة رسم ×1، 5 توصيل ×1، 5 صح/خطأ ×2.',
    '- إذا حددت الشروط — ولو جزئيًا — بنية مختلفة أو عددًا إجماليًا للأسئلة أو الأقسام أو نوعًا للأسئلة، فاتبع الشروط بدلًا من الافتراض. يمكنك حينها اختيار أي عدد وأي ترتيب وأي أنواع من القائمة، ويمكن تكرار النوع نفسه في أكثر من قسم.',
    '- إذا ذكرت الشروط عددًا لأسئلة نوع قائم فقط (مثل «عدد أسئلة الاختيار من متعدد 10») ضمن البنية الافتراضية، فعدّل عدد أسئلة ذلك القسم واترك بقية الأقسام الافتراضية كما هي، إلا إذا نصّت صراحةً على حصر الاختبار في نوع معين أو حذف أقسام أو تحديد عدد إجمالي للأسئلة أو الأقسام.',
    '- إذا طلبت الشروط حرية اختيار البنية (مثل: «أقسام حرة»، «اختر الأنواع المناسبة»، «بنية غير تقليدية»)، فاختر عدد الأقسام وأنواعها وترتيبها بما يناسب المادة والصف والشروط، دون التزام بالبنية الافتراضية.',
    '- إذا طلبت الشروط نوعًا غير موجود في القائمة فاستخدم أقرب نوع مناسب ووضّح في تعليمة القسم ما هو مطلوب.',
    '- الشروط ملزمة وأعلى أولوية من الافتراضات؛ لكن لا تغير صيغة JSON أو أنواع الحقول.',
    '',
    'حقول الأقسام:',
    '- لكل قسم: type، وinstruction (صيغة التعليمة فقط دون «السؤال الأول» أو ترقيم؛ المنصة تضيف ترقيم الأقسام تلقائيًا)، وmarksPerQuestion، ثم الحقول الخاصة بنوعه.',
    '- يمكن إضافة passage اختياري (نص قراءة أو سياق أو مقدمة) إلى أي قسم، ويُعرض قبل أسئلته.',
    '- mcq: items، وكل سؤال { question, options (من 2 إلى 6 خيارات مختلفة وغير مكررة، والافتراضي 4), correctIndex (رقم الخيار الصحيح من 0) }.',
    '- trueFalse: items، وكل عبارة { statement, answer (boolean) }.',
    '- fillBlank: items، وكل عبارة { statement تحتوي فراغًا واضحًا مثل ___, answer }.',
    '- shortAnswer: items، وكل سؤال { question, answer (نموذج الإجابة), answerLines (اختياري من 1 إلى 10) }. الافتراضي سطران.',
    '- essay: items، وكل سؤال { question, answer (نموذج الإجابة), answerLines (اختياري من 1 إلى 10) }. الافتراضي خمسة أسطر.',
    '- matching: pairs، وكل زوج { left, right }. عناصر كل عمود فريدة.',
    '- chart: chart { title, labels, values, unit } ثم items (أسئلة فرعية { question, answer }). labels وvalues متساويتان في الطول، والقيم أرقام غير سالبة.',
    '- ordering: items، وكل سؤال { question, statements (العبارات بالترتيب الصحيح) }. المنصة ستخلط عرض العبارات تلقائيًا.',
    '- لا ترسل rightOrder أو displayOrder أو أرقام أقسام؛ المنصة تديرها.',
    '',
    'قواعد العلامات:',
    '- لكل قسم marksPerQuestion، والعدد هو pairs.length لأقسام matching، وitems.length لبقية الأنواع (بما فيها أسئلة chart الفرعية وعدد أسئلة ordering).',
    '- مجموع العلامات = (marksPerQuestion × العدد) لكل قسم، ثم مجموع الأقسام كلها، ويجب أن يساوي العلامة النهائية تمامًا.',
    '- لا تجعل الناتج مختلفًا ولو بواحد. إذا لم تحدد الشروط توزيعًا، وزّع العلامات بنفسك بما يحقق المجموع.',
    '',
    'قواعد المحتوى:',
    '1. اكتب جميع الأسئلة والخيارات والعبارات من عندك؛ لا تنسخ بيانات وهمية أو أمثلة، واجعل الأسئلة مناسبة للمبحث والصف والشروط.',
    '2. حافظ على اللغة العربية الفصيحة، والدقة العلمية، والمنهاج الأردني، ومناسبة مستوى الصف، وتجنب التكرار والالتباس.',
    '3. في mcq وزّع الإجابات الصحيحة على الخيارات، وتأكد من وجود إجابة صحيحة واحدة فقط، واجعل البدائل معقولة ومتنوعة وغير مكررة.',
    '4. في trueFalse وزّع الصحيح والخطأ بشكل متوازن ما أمكن، واجعل العبارات واضحة وحتمية.',
    '5. في fillBlank اجعل الفراغ محددًا بالشرطة السفلية ___، وأجب بكلمة أو عبارة قصيرة تملأ الفراغ.',
    '6. في shortAnswer وessay اجعل نموذج الإجابة دقيقًا ومختصرًا بما يكفي، واختر answerLines مناسبًا.',
    '7. في matching اجعل العلاقة واضحة وواحدًا لواحد، دون تكرار العناصر.',
    '8. في chart اجعل الرسم حقيقيًا وقابلًا للقراءة، بعنوان وبيانات ومحور مفهومين، وأسئلته قابلة للإجابة من بياناته.',
    '9. في ordering اجعل العبارات قابلة للترتيب بترتيب صحيح واحد، وقدّمها في الحقل statements بالترتيب الصحيح.',
    '10. يمكن وضع نص قراءة أو حالة أو مقدمة في passage على مستوى القسم مع أسئلة mcq أو trueFalse أو shortAnswer أو essay؛ استخدم هذه المرونة عند الحاجة دون إطالة مفرطة.',
    '',
    'الصور:',
    '- لا تضف صورة إلا إذا كانت ضرورية للسؤال أو لفهم معطياته؛ لا تستخدم الصور للزينة أو لتكرار النص.',
    '- يمكن وضع image داخل أي سؤال (item.image) لصورة خاصة به، أو على مستوى القسم (section.image) لصورة مشتركة بين أسئلته. لا تضع أكثر من صورة واحدة في الموضع نفسه، وبحد أقصى 6 صور في الاختبار كله.',
    '- اختر source بحسب الأنسب:',
    '  • book: إذا كان المطلوب رسمًا أو شكلًا أو خريطة أو صورة من الكتاب المدرسي المقرر (تبحث المنصة في كتب المنهاج المتاحة)؛ اكتب query عربية قصيرة ودقيقة لوصف الشكل أو عنوانه كما قد يظهر في الكتاب.',
    '  • internet: إذا كان المطلوب صورة واقعية (شخصية، حيوان، مكان، آلة، عمل فني) يفضل أن تكون متاحة على الإنترنت (تبحث المنصة في Wikimedia Commons)؛ اكتب query إنجليزية دقيقة.',
    '  • ai: إذا كان المطلوب رسمًا تخطيطيًا أو مخططًا بسيطًا أو شكلًا هندسيًا يمكن رسمه كـ SVG؛ لا تستخدم ai للصور الفوتوغرافية أو الواقعية. اكتب prompt يصف الرسم بدقة ويذكر التسميات العربية المطلوبة.',
    '- حقول الصورة: source، description (وصف عربي)، query أو prompt حسب المصدر، caption اختياري، placement (above أو below، والافتراضي above)، widthPercent (من 30 إلى 85، والافتراضي 55)، وaspect اختياري للرسوم (مثل 4:3).',
    '- اجعل الصورة مرتبطة مباشرة بالسؤال، ولا تكشف الإجابة، ولا تطلب شعارات أو صورًا محمية أو صور أشخاص مقربين. لا ترسل روابط صور أو base64 أو id؛ المنصة تجلب الصورة وتدرجها.',
    '- أمثلة image:',
    '  {"source":"book","description":"رسم توضيحي لدورة الماء في الطبيعة","query":"دورة الماء","caption":"دورة الماء في الطبيعة","placement":"above","widthPercent":55}',
    '  {"source":"internet","description":"صورة واقعية لبركان ثائر","query":"erupting volcano lava photograph","caption":"بركان ثائر","placement":"above","widthPercent":50}',
    '  {"source":"ai","description":"مخطط بسيط لدورة الماء مع التسميات العربية","prompt":"simple educational diagram of the water cycle with Arabic labels: التبخر، التكاثف، الهطول","caption":"دورة الماء","placement":"above","widthPercent":55,"aspect":"4:3"}',
    '',
    'قواعد الإخراج:',
    '11. حدد includeAnswerKey=true إذا طلبت الشروط مفتاح إجابة صراحةً، وإلا فاجعلها false.',
    '12. التزم ببيانات المعلم المذكورة في رسالة المستخدم: اجعل teacherName اسم المعلم كما هو، وterm الفصل الدراسي المختار (الأول أو الثاني) كما هو، ولا تتركهما فارغين. اجعل date "" إلا إذا طلبت الشروط تاريخًا، واجعل duration "ساعة واحدة" إلا إذا نصت الشروط على غير ذلك، واجعل examType "الاختبار النهائي" إلا إذا حددت الشروط نوعًا آخر، واجعل schoolYear السنة المذكورة في رسالة المستخدم إلا إذا حددت الشروط غير ذلك.',
    '13. أعد JSON صالحًا فقط يطابق المخطط أدناه، دون أي نص قبله أو بعده. القيم في المثال توضيحية للحقول فقط ولا تلتزم بها.',
    '',
    'المخطط (sections مصفوفة؛ استخدم منها ما تحتاجه فقط):',
    '{',
    '  "examType": "الاختبار النهائي",',
    '  "schoolYear": "2026 / 2027",',
    '  "term": "",',
    '  "duration": "ساعة واحدة",',
    '  "date": "",',
    '  "teacherName": "",',
    '  "includeAnswerKey": false,',
    '  "sections": [',
    '    { "type": "mcq", "instruction": "اختر رمز الإجابة الصحيحة فيما يأتي:", "marksPerQuestion": 2, "items": [ { "question": "...", "options": ["...", "...", "...", "..."], "correctIndex": 0, "image": { "source": "book", "description": "...", "query": "...", "caption": "...", "placement": "above", "widthPercent": 55 } } ] },',
    '    { "type": "trueFalse", "instruction": "ضع إشارة (✓) أو (✗) أمام كل عبارة:", "marksPerQuestion": 1, "items": [ { "statement": "...", "answer": true } ] },',
    '    { "type": "fillBlank", "instruction": "أكمل الفراغات التالية:", "marksPerQuestion": 1, "items": [ { "statement": "... ___ ...", "answer": "..." } ] },',
    '    { "type": "shortAnswer", "instruction": "أجب عن الأسئلة التالية:", "marksPerQuestion": 2, "passage": "", "image": { "source": "ai", "description": "...", "prompt": "...", "caption": "...", "placement": "above", "widthPercent": 50, "aspect": "4:3" }, "items": [ { "question": "...", "answer": "...", "answerLines": 2 } ] },',
    '    { "type": "essay", "instruction": "أجب عن الأسئلة التالية:", "marksPerQuestion": 5, "items": [ { "question": "...", "answer": "...", "answerLines": 5 } ] },',
    '    { "type": "matching", "instruction": "صل بخط بين العمودين:", "marksPerQuestion": 1, "pairs": [ { "left": "...", "right": "..." } ] },',
    '    { "type": "chart", "instruction": "تأمل الرسم البياني ثم أجب:", "marksPerQuestion": 1, "chart": { "title": "...", "labels": ["..."], "values": [0], "unit": "..." }, "items": [ { "question": "...", "answer": "..." } ] },',
    '    { "type": "ordering", "instruction": "رتّب العبارات التالية:", "marksPerQuestion": 3, "items": [ { "question": "...", "statements": ["...", "...", "..."] } ] }',
    '  ]',
    '}'
  ].join('\n');

  function normalizeConditions(value) {
    const raw = Array.isArray(value)
      ? value.join('\n')
      : String(value === undefined || value === null ? '' : value);

    return raw
      .split(/\r?\n/)
      .map(function (line) {
        return line
          .replace(/^\s*[0-9٠-٩]+\s*[.)\-:]\s*/, '')
          .replace(/^\s*[-*•]\s*/, '')
          .trim();
      })
      .filter(Boolean);
  }

  function isNoImagesCondition(value) {
    const text = String(value === undefined || value === null ? '' : value);
    return /(?:لا\s+(?:تضف|تضع|تستخدم|أضف|تضيف|ترفق|تدرج)|بدون|دون|بلا|من\s+غير)\s*(?:أي\s+)?(?:صور|صورة|صورًا|صورا|صوره|صورَة)/i.test(text) ||
      /no\s+images?|without\s+images?|do\s+not\s+(?:add|include|use)\s+images?/i.test(text);
  }

  function isImagesRequested(value) {
    const text = Array.isArray(value) ? value.join('\n') : String(value === undefined || value === null ? '' : value);
    if (isNoImagesCondition(text)) return false;
    return /(?:أضف|أرفق|ضع|استخدم|أدرج|يتضمن|تضمن|تتضمن|مع)\s+(?:[^\n]{0,24})?(?:صورة|صور|صورًا|صورا|صورتين|رسم\s+توضيحي|رسمًا\s+توضيحيًا|مخطط\s+توضيحي)/i.test(text) ||
      /(?:صورة|صور)\s+(?:توضيحية|توضيحي|من\s+الكتاب|للرسم|للسؤال)/i.test(text) ||
      /(?:مع|ب)\s*صور(?:ة|تين|ات)?/i.test(text);
  }

  function currentSchoolYear(now) {
    const date = now instanceof Date ? now : new Date();
    const year = date.getFullYear();
    const month = date.getMonth();
    const start = month >= 8 ? year : year - 1;
    return start + ' / ' + (start + 1);
  }

  function clean(value) {
    return String(value === undefined || value === null ? '' : value).trim();
  }

  function buildUserPrompt(data) {
    const input = data || {};
    const conditions = normalizeConditions(input.conditions);

    const lines = [
      'صمّم اختبارًا لمبحث ' + clean(input.subject) + ' للصف ' + cleanGrade(input.grade) + '، الفصل الدراسي: ' + normalizeTerm(input.term) + '، اسم المعلم: ' + clean(input.teacherName) + '، مدرسة ' + clean(input.school) + '، مديرية التربية والتعليم للواء ' + clean(input.directorate) + '، العلامة النهائية للاختبار من ' + clean(input.finalMark) + ' علامة، بحيث يتبع الاختبار الشروط التالية:'
    ];

    if (conditions.length) {
      conditions.forEach(function (condition, index) {
        lines.push((index + 1) + '. ' + condition);
      });
    } else {
      lines.push('لا توجد شروط إضافية؛ التزم بالبنية الرسمية الافتراضية.');
    }

    lines.push('');
    lines.push('أنت حر تمامًا في عدد الأقسام وأنواعها وترتيبها وفق الشروط؛ وإن لم تحدد الشروط بنية الأقسام فطبّق البنية الرسمية الافتراضية المذكورة في تعليمات النظام.');
    lines.push('التزم حرفيًا بكل عدد أو نوع أو ترتيب أو علامة وردت في الشروط، ولا تضف أقسامًا أو أسئلة أو صورًا غير مطلوبة.');
    const conditionText = conditions.join('\n');
    if (isNoImagesCondition(conditionText) || !isImagesRequested(conditionText)) {
      lines.push('الشروط لا تطلب صورًا: لا تضع أي حقل image في الاختبار.');
    } else {
      lines.push('الشروط تطلب صورًا: أضف الصور المطلوبة فقط وفق قواعد الصور في تعليمات النظام (كتاب/إنترنت/رسم SVG) مع اختيار المصدر الأنسب.');
    }
    lines.push('السنة الدراسية الحالية: ' + currentSchoolYear() + '.');
    lines.push('أعد النتيجة بصيغة JSON فقط وفق المخطط المحدد في تعليمات النظام.');

    return lines.join('\n');
  }

  return {
    EXAM_GRADES: EXAM_GRADES,
    EXAM_TERMS: EXAM_TERMS,
    EXAM_SUBJECTS_BY_GRADE: EXAM_SUBJECTS_BY_GRADE,
    cleanGrade: cleanGrade,
    normalizeTerm: normalizeTerm,
    subjectsForGrade: subjectsForGrade,
    isValidGrade: isValidGrade,
    isValidTerm: isValidTerm,
    SECTION_TYPES: SECTION_TYPES,
    TYPE_LABELS: TYPE_LABELS,
    DEFAULT_INSTRUCTIONS: DEFAULT_INSTRUCTIONS,
    OFFICIAL_SECTION_TYPES: OFFICIAL_SECTION_TYPES,
    sectionOrdinal: sectionOrdinal,
    typeLabel: typeLabel,
    defaultInstruction: defaultInstruction,
    SYSTEM_PROMPT: SYSTEM_PROMPT,
    buildUserPrompt: buildUserPrompt,
    normalizeConditions: normalizeConditions,
    isNoImagesCondition: isNoImagesCondition,
    isImagesRequested: isImagesRequested,
    currentSchoolYear: currentSchoolYear
  };
});
