/* =========================================================
   منهاج — قوالب HTML للمستندات
   كل دالة تُرجع: { html, title, mode } حيث mode = print | interactive
   ========================================================= */
(function () {
  'use strict';

  /* ---------------------------------------------------------
     أساسيات مشتركة
  --------------------------------------------------------- */
  const BASE_CSS = `
    :root { --ink:#0f172a; --muted:#64748b; --brand:#0f766e; --brand-2:#115e59; --line:#cbd5e1; --line-soft:#e2e8f0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body { font-family: "Segoe UI", Tahoma, "Noto Naskh Arabic", Arial, sans-serif; color: var(--ink); background: #e8eef3; line-height: 1.75; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .sheet { width: 100%; max-width: 195mm; margin: 20px auto; padding: 26px 28px 22px; background: #fff; border-radius: 6px; box-shadow: 0 10px 40px rgba(15,23,42,.14); }
    .sheet.landscape { max-width: 282mm; }
    .doc-head { padding-bottom: 14px; margin-bottom: 16px; border-bottom: 3px solid var(--brand); }
    .doc-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; color: var(--muted); font-size: 9pt; }
    .doc-school strong { display: block; color: var(--ink); font-size: 10.5pt; line-height: 1.6; }
    .doc-school span { font-size: 8.5pt; }
    .doc-meta { text-align: left; font-size: 8.5pt; line-height: 1.9; white-space: nowrap; }
    .doc-title-wrap { margin-top: 14px; text-align: center; }
    .doc-kicker { color: var(--brand); font-size: 9.5pt; font-weight: 700; letter-spacing: .2px; }
    h1.doc-title { margin: 4px 0; font-size: 21pt; line-height: 1.4; }
    .doc-subtitle { color: var(--muted); font-size: 10pt; }
    .info-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 7px; margin-top: 14px; }
    .info-cell { padding: 6px 10px; border: 1px solid var(--line-soft); border-radius: 8px; background: #fbfcfd; }
    .info-cell span { display: block; color: var(--muted); font-size: 7.5pt; }
    .info-cell strong { display: block; margin-top: 1px; font-size: 9.5pt; }
    h2.sec { margin: 18px 0 8px; padding-inline-start: 9px; border-inline-start: 4px solid var(--brand); color: var(--brand-2); font-size: 12pt; line-height: 1.4; }
    .muted { color: var(--muted); }
    .center { text-align: center; }
    .list { margin: 0; padding-inline-start: 20px; }
    .list li { margin-bottom: 4px; }
    .list.tight { margin: 0; padding-inline-start: 18px; }
    .list.tight li { margin-bottom: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
    th, td { padding: 7px 9px; border: 1px solid var(--line); text-align: right; vertical-align: top; }
    th { border-bottom: 2px solid var(--brand); background: #e9f5f3; color: #0f3d38; font-weight: 700; }
    tbody tr:nth-child(even) td { background: #fbfdfd; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    .doc-foot { display: flex; justify-content: space-between; gap: 10px; margin-top: 22px; padding-top: 8px; border-top: 1px solid var(--line-soft); color: var(--muted); font-size: 8pt; }
    .student-bar { display: flex; flex-wrap: wrap; gap: 8px 24px; margin-bottom: 12px; padding: 10px 14px; border: 1px solid var(--line-soft); border-radius: 8px; background: #fbfcfd; font-size: 9.5pt; }
    .fill-line { display: inline-block; min-width: 120px; height: 1.2em; border-bottom: 1px dotted #64748b; vertical-align: middle; }
    .fill-line.short { min-width: 80px; }
    .instructions { margin: 4px 0 16px; color: #334155; font-weight: 700; }
    .q-list { margin-top: 6px; }
    .q { margin-bottom: 16px; page-break-inside: avoid; break-inside: avoid; }
    .q-head { display: flex; gap: 8px; font-size: 10.5pt; font-weight: 700; }
    .q-num { flex: none; color: var(--brand-2); }
    .q-text { flex: 1; }
    .options { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 18px; margin-top: 7px; padding-inline-start: 22px; }
    .opt { display: flex; gap: 6px; }
    .opt b { flex: none; color: var(--brand-2); }
    .tf { display: inline-flex; gap: 26px; margin-top: 6px; padding-inline-start: 22px; font-size: 10pt; }
    .box { display: inline-block; flex: none; width: 14px; height: 14px; margin-inline-end: 7px; border: 1.5px solid #475569; border-radius: 3px; vertical-align: middle; }
    .answer-lines { margin: 7px 22px 0; }
    .answer-lines span { display: block; height: 26px; border-bottom: 1px dotted #94a3b8; }
    .answer-key { margin-top: 18px; padding-top: 10px; border-top: 2px dashed var(--line); }
    .answer-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 4px 16px; font-size: 10pt; }
    .answer-grid b { color: var(--brand-2); }
    .task-box { margin-bottom: 12px; padding: 8px 12px; border: 1px solid var(--line-soft); border-radius: 8px; background: #fbfcfd; font-size: 9.5pt; }
    .task-box strong { color: var(--brand-2); }
    .rubric-table th { text-align: center; }
    .rubric-table td.center { text-align: center; }
    .rubric-crit { font-weight: 700; }
    .weights { font-weight: 700; }
    .check-list { margin: 0; padding: 0; list-style: none; }
    .check-list li { display: flex; align-items: flex-start; padding: 8px 4px; border-bottom: 1px solid var(--line-soft); page-break-inside: avoid; }
    .check-list li:last-child { border-bottom: 0; }
    .check-list .idx { min-width: 24px; color: var(--muted); }
    .yn-table th.cell, .yn-table td.cell { width: 70px; text-align: center; }
    .legend { display: flex; flex-wrap: wrap; gap: 6px 14px; margin: 8px 0 10px; color: var(--muted); font-size: 8.5pt; }
    .legend b { color: var(--brand-2); }
    .perf-table { font-size: 8.5pt; table-layout: fixed; }
    .perf-table th { text-align: center; vertical-align: middle; word-break: break-word; }
    .perf-table td { height: 26px; }
    .perf-table td.name { font-weight: 600; }
    .perf-table td.num { color: var(--muted); text-align: center; }
    .perf-table .num { width: 26px; }
    .perf-table .notes-col { width: 70px; }
    .sign-line { display: flex; justify-content: space-between; gap: 20px; margin-top: 24px; font-size: 9.5pt; }
    .plan-table { font-size: 8.8pt; }
    .plan-table th { font-size: 8.8pt; }
    @media print {
      body { background: #fff; }
      .sheet { width: auto; max-width: none; margin: 0; padding: 0; border-radius: 0; box-shadow: none; }
      .answer-key.page-break { page-break-before: always; break-before: page; }
    }
    @page { size: A4 __ORIENT__; margin: 12mm 13mm; }
  `;

  const LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح', 'ط', 'ي', 'ك', 'ل', 'م', 'ن', 'س', 'ع', 'ف', 'ص', 'ق', 'ر'];

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function lines(value) {
    return String(value === null || value === undefined ? '' : value)
      .split(/\r?\n/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }

  function toLatinDigits(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); })
      .replace(/[۰-۹]/g, function (d) { return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)); });
  }

  function today() {
    try {
      return new Intl.DateTimeFormat('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date());
    } catch (e) {
      return new Date().toLocaleDateString();
    }
  }

  function listHtml(items, cls) {
    if (!items || !items.length) return '<p class="muted">—</p>';
    return '<ul class="list ' + (cls || '') + '">' +
      items.map(function (item) { return '<li>' + esc(item) + '</li>'; }).join('') +
      '</ul>';
  }

  function qTypeLabel(value) {
    return ({
      mcq: 'اختيار من متعدد',
      tf: 'صح وخطأ',
      essay: 'مقالي',
      fill: 'أكمل الفراغ'
    })[value] || 'اختيار من متعدد';
  }

  function docShell(opts) {
    const title = opts.title || 'مستند';
    const settings = opts.settings || {};
    const landscape = !!opts.landscape;
    const info = opts.info || [];
    const school = settings.school ? esc(settings.school) : 'المدرسة: ................';
    const year = settings.year ? 'العام الدراسي: ' + esc(settings.year) : 'العام الدراسي: ................';
    const teacher = settings.teacher ? esc(settings.teacher) : '................';
    const date = today();
    const infoHtml = info.length
      ? '<div class="info-grid">' + info.map(function (pair) {
          return '<div class="info-cell"><span>' + esc(pair[0]) + '</span><strong>' + esc(pair[1] || '—') + '</strong></div>';
        }).join('') + '</div>'
      : '';

    const html =
      '<!DOCTYPE html>\n' +
      '<html lang="ar" dir="rtl">\n' +
      '<head>\n' +
      '  <meta charset="utf-8">\n' +
      '  <meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '  <title>' + esc(title) + '</title>\n' +
      '  <style>\n' + BASE_CSS.replace('__ORIENT__', landscape ? 'landscape' : 'portrait') + '\n' + (opts.extraCss || '') + '</style>\n' +
      '</head>\n' +
      '<body>\n' +
      '  <div class="sheet' + (landscape ? ' landscape' : '') + '">\n' +
      '    <header class="doc-head">\n' +
      '      <div class="doc-top">\n' +
      '        <div class="doc-school"><strong>' + school + '</strong><span>' + year + '</span></div>\n' +
      '        <div class="doc-meta"><div>المعلم: ' + teacher + '</div><div>التاريخ: ' + esc(date) + '</div></div>\n' +
      '      </div>\n' +
      '      <div class="doc-title-wrap">\n' +
      '        <div class="doc-kicker">' + esc(opts.kicker || '') + '</div>\n' +
      '        <h1 class="doc-title">' + esc(title) + '</h1>\n' +
      (opts.subtitle ? '        <div class="doc-subtitle">' + esc(opts.subtitle) + '</div>\n' : '') +
      '      </div>\n' +
      (infoHtml ? '      ' + infoHtml + '\n' : '') +
      '    </header>\n' +
      '    <main>\n' + (opts.body || '') + '\n    </main>\n' +
      '    <footer class="doc-foot"><span>أُعدّ بواسطة منهاج — مساعد المعلم الذكي</span><span>' + esc(date) + '</span></footer>\n' +
      '  </div>\n' +
      '</body>\n' +
      '</html>';

    return html;
  }

  /* ---------------------------------------------------------
     1) خطة درس
  --------------------------------------------------------- */
  function stageTimes(D) {
    const total = Math.max(15, Math.round(Number(D) || 45));
    const a = Math.max(3, Math.round(total * 0.1));
    const b = Math.round(total * 0.35);
    let c = Math.round(total * 0.35);
    let d = total - a - b - c;
    if (d < 3) {
      c = Math.max(3, c - (3 - d));
      d = total - a - b - c;
    }
    if (d < 1) {
      d = 1;
      c = Math.max(1, total - a - b - d);
    }
    return [a, b, c, d];
  }

  function renderLessonPlan(data, settings) {
    const title = data.topic || 'خطة درس';
    const D = Math.max(15, Number(data.duration) || 45);
    const t = stageTimes(D);
    const objs = lines(data.objectives);
    const keyPoints = lines(data.keyPoints);
    const activities = lines(data.activities);
    const assessment = lines(data.assessment);
    const homework = lines(data.homework);

    const info = [
      ['المادة', data.subject],
      ['الصف', data.grade],
      ['مدة الحصة', D + ' دقيقة'],
      ['عدد الأهداف', objs.length ? String(objs.length) : '—']
    ];

    const body =
      '<h2 class="sec">أهداف التعلم</h2>' +
      (objs.length ? listHtml(objs, 'list') : '<p class="muted">لم تُضف أهدافًا بعد.</p>') +
      '<h2 class="sec">المفاهيم والمحتوى الرئيسي</h2>' +
      (keyPoints.length ? listHtml(keyPoints, 'list') : '<p class="muted">لم تُضف مفاهيم بعد.</p>') +
      '<h2 class="sec">مراحل الدرس</h2>' +
      '<table>' +
      '  <thead><tr><th style="width:17%">المرحلة</th><th style="width:12%">الزمن</th><th>الإجراءات</th></tr></thead>' +
      '  <tbody>' +
      '    <tr><td>التهيئة والتمهيد</td><td>' + t[0] + ' دقيقة</td><td>تهيئة الطلاب وإثارة دافعيتهم لموضوع الدرس وربطه بخبراتهم السابقة.</td></tr>' +
      '    <tr><td>العرض والشرح</td><td>' + t[1] + ' دقيقة</td><td>عرض المفاهيم والمحتوى الرئيسي ومناقشته مع الطلاب مع الاستعانة بأمثلة من الحياة اليومية.</td></tr>' +
      '    <tr><td>التطبيق والتدريب</td><td>' + t[2] + ' دقيقة</td><td>' + (activities.length ? listHtml(activities, 'tight') : 'تنفيذ أنشطة وتدريبات متنوعة على مفاهيم الدرس.') + '</td></tr>' +
      '    <tr><td>التقويم والختام</td><td>' + t[3] + ' دقيقة</td><td>' + (assessment.length ? listHtml(assessment, 'tight') : 'تقويم تعلم الطلاب والتحقق من تحقيق الأهداف وتلخيص الدرس.') + '</td></tr>' +
      '  </tbody>' +
      '</table>' +
      '<h2 class="sec">الواجب المنزلي</h2>' +
      (homework.length ? listHtml(homework, 'list') : '<p class="muted">لم يُضف واجب بعد.</p>');

    return {
      title: title,
      mode: 'print',
      html: docShell({
        title: title,
        kicker: 'خطة درس',
        info: info,
        body: body,
        settings: settings
      })
    };
  }

  /* ---------------------------------------------------------
     2) ورقة عمل / اختبار
  --------------------------------------------------------- */
  function stripQuestionNumber(text) {
    return String(text || '').replace(/^\s*[0-9٠-٩]+\s*[.)\-:]\s+/, '');
  }

  function parseQuestions(data) {
    const type = data.qType;
    return lines(data.questions).map(function (raw) {
      const line = stripQuestionNumber(raw);
      const parts = line.split('|').map(function (s) { return s.trim(); });
      if (type === 'mcq') {
        let options = parts.slice(1);
        let answerIndex = null;
        if (options.length >= 3) {
          const last = toLatinDigits(options[options.length - 1]).trim();
          if (/^[1-9]\d*$/.test(last)) {
            const n = Number(last);
            if (n >= 1 && n <= options.length - 1) {
              answerIndex = n;
              options = options.slice(0, -1);
            }
          }
        }
        return { text: parts[0] || line, options: options, answerIndex: answerIndex };
      }
      if (type === 'tf') {
        const a = String(parts[1] || '').replace(/[.٫]/g, '').trim();
        return { text: parts[0] || line, answer: (a === 'صح' || a === 'خطأ') ? a : null };
      }
      if (type === 'fill') {
        return { text: parts[0] || line, answer: parts.slice(1).join(' | ') || null };
      }
      return { text: line };
    });
  }

  function renderQuestion(q, index, type) {
    let inner = '';
    if (type === 'mcq' && q.options.length) {
      inner = '<div class="options">' + q.options.map(function (opt, oi) {
        const letter = LETTERS[oi] || String(oi + 1);
        return '<div class="opt"><b>' + letter + ')</b><span>' + esc(opt) + '</span></div>';
      }).join('') + '</div>';
    } else if (type === 'tf') {
      inner = '<div class="tf"><span><span class="box"></span>صح</span><span><span class="box"></span>خطأ</span></div>';
    } else if (type === 'essay') {
      inner = '<div class="answer-lines"><span></span><span></span><span></span></div>';
    }
    return '<div class="q">' +
      '<div class="q-head"><span class="q-num">' + (index + 1) + '.</span><span class="q-text">' + esc(q.text) + '</span></div>' +
      inner +
      '</div>';
  }

  function renderAnswerKey(items, type) {
    const hasAnswer = items.some(function (q) {
      if (type === 'mcq') return !!q.answerIndex;
      if (type === 'tf' || type === 'fill') return !!q.answer;
      return false;
    });
    if (!hasAnswer) return '';
    const rows = items.map(function (q, i) {
      let ans = '—';
      if (type === 'mcq' && q.answerIndex && q.options[q.answerIndex - 1] !== undefined) {
        ans = (LETTERS[q.answerIndex - 1] || String(q.answerIndex)) + ') ' + q.options[q.answerIndex - 1];
      } else if (type === 'tf' && q.answer) {
        ans = q.answer;
      } else if (type === 'fill' && q.answer) {
        ans = q.answer;
      }
      return '<div><b>' + (i + 1) + '.</b> ' + esc(ans) + '</div>';
    }).join('');
    return '<section class="answer-key page-break">' +
      '<h2 class="sec">مفتاح الإجابة</h2>' +
      '<div class="answer-grid">' + rows + '</div>' +
      '</section>';
  }

  function renderWorksheet(data, settings) {
    const type = ['mcq', 'tf', 'essay', 'fill'].indexOf(data.qType) >= 0 ? data.qType : 'mcq';
    const items = parseQuestions({ qType: type, questions: data.questions });
    const docType = data.docType || 'ورقة عمل';
    const isExam = docType !== 'ورقة عمل';
    const title = data.title || 'ورقة عمل';
    const duration = Number(data.duration) > 0 ? data.duration + ' دقيقة' : '—';

    const info = [
      ['نوع الأسئلة', qTypeLabel(type)],
      ['عدد الأسئلة', String(items.length)],
      ['زمن الحل', duration]
    ];

    const body =
      '<div class="student-bar">' +
      '  <div>اسم الطالب: <span class="fill-line"></span></div>' +
      '  <div>الصف / الشعبة: <span class="fill-line short"></span></div>' +
      '  <div>التاريخ: <span class="fill-line short"></span></div>' +
      (isExam ? '  <div>الدرجة: <span class="fill-line short"></span></div>' : '') +
      '</div>' +
      '<p class="instructions">' + (isExam ? 'أجب عن جميع الأسئلة التالية، ولا تنسَ كتابة اسمك.' : 'اقرأ الأسئلة جيدًا ثم أجب عنها.') + '</p>' +
      (items.length
        ? '<div class="q-list">' + items.map(function (q, i) { return renderQuestion(q, i, type); }).join('') + '</div>'
        : '<p class="muted">لم تُضف أسئلة بعد. أضفها في النموذج أو استخدم التوليد الذكي.</p>') +
      (data.answerKey ? renderAnswerKey(items, type) : '');

    const subtitleParts = [];
    if (data.subject) subtitleParts.push('المادة: ' + data.subject);
    if (data.grade) subtitleParts.push('الصف: ' + data.grade);

    return {
      title: title,
      mode: 'print',
      html: docShell({
        title: title,
        kicker: docType,
        subtitle: subtitleParts.join(' • '),
        info: info,
        body: body,
        settings: settings
      })
    };
  }

  /* ---------------------------------------------------------
     3) خطة فصلية
  --------------------------------------------------------- */
  function renderSeasonalPlan(data, settings) {
    const subject = data.subject || '';
    const weeksCount = Math.max(1, Number(data.weeksCount) || 14);
    let weeks = lines(data.weeks).map(function (line) {
      const parts = line.split('|').map(function (s) { return s.trim(); });
      return {
        topic: parts[0] || '',
        objectives: parts[1] || '',
        activities: parts[2] || '',
        assessment: parts[3] || ''
      };
    });
    const total = Math.max(weeksCount, weeks.length);
    while (weeks.length < total) {
      weeks.push({ topic: '', objectives: '', activities: '', assessment: '' });
    }

    const title = 'الخطة الفصلية لمادة ' + (subject || '—');
    const info = [
      ['المادة', subject],
      ['الصف', data.grade],
      ['عدد الأسابيع', String(total)]
    ];

    const rows = weeks.map(function (row, i) {
      return '<tr>' +
        '<td class="center">' + (i + 1) + '</td>' +
        '<td>' + esc(row.topic) + '</td>' +
        '<td>' + esc(row.objectives) + '</td>' +
        '<td>' + esc(row.activities) + '</td>' +
        '<td>' + esc(row.assessment) + '</td>' +
        '<td></td>' +
        '</tr>';
    }).join('');

    const body =
      '<table class="plan-table">' +
      '<thead><tr>' +
      '<th style="width:7%">الأسبوع</th>' +
      '<th style="width:17%">الموضوع</th>' +
      '<th style="width:27%">الأهداف</th>' +
      '<th style="width:24%">الأنشطة</th>' +
      '<th style="width:17%">أساليب التقويم</th>' +
      '<th style="width:8%">ملاحظات</th>' +
      '</tr></thead>' +
      '<tbody>' + rows + '</tbody>' +
      '</table>' +
      '<div class="sign-line"><span>توقيع المعلم: ................</span><span>توقيع المشرف: ................</span></div>';

    return {
      title: title,
      mode: 'print',
      html: docShell({
        title: title,
        kicker: 'خطة فصلية',
        subtitle: [data.grade, data.term].filter(Boolean).join(' • '),
        info: info,
        body: body,
        settings: settings
      })
    };
  }

  /* ---------------------------------------------------------
     4) درس تفاعلي
  --------------------------------------------------------- */
  function parseInteractiveQuiz(value) {
    return lines(value).map(function (line) {
      const parts = line.split('|').map(function (s) { return s.trim(); });
      if (parts.length < 4) return null;
      const optionsRaw = parts.slice(1);
      const last = toLatinDigits(optionsRaw[optionsRaw.length - 1]).trim();
      if (!/^[1-9]\d*$/.test(last)) return null;
      const n = Number(last);
      if (n < 1 || n > optionsRaw.length - 1) return null;
      const options = optionsRaw.slice(0, -1);
      if (options.length < 2) return null;
      return { question: parts[0] || 'سؤال', options: options, answer: n - 1 };
    }).filter(Boolean);
  }

  function renderInteractiveLesson(data, settings) {
    const points = lines(data.points).map(function (line, i) {
      const parts = line.split('|');
      if (parts.length > 1) {
        return { title: parts[0].trim() || 'الفكرة ' + (i + 1), content: parts.slice(1).join('|').trim() };
      }
      return { title: 'الفكرة ' + (i + 1), content: line };
    });
    const quiz = parseInteractiveQuiz(data.quiz);
    const title = data.title || 'درس تفاعلي';

    const payload = JSON.stringify({
      title: title,
      subject: data.subject || '',
      grade: data.grade || '',
      intro: data.intro || '',
      points: points,
      quiz: quiz
    }).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

    const css = `
      :root { --brand:#0f766e; --brand-dark:#115e59; --ink:#0f172a; --muted:#64748b; --line:#e2e8f0; }
      * { box-sizing: border-box; }
      html, body { height: 100%; }
      body { margin: 0; padding: 20px; font-family: 'Tajawal', 'Segoe UI', Tahoma, Arial, sans-serif; color: var(--ink); background: radial-gradient(circle at 15% 10%, #145c55 0, #0b2f2c 45%, #0f172a 100%); display: flex; align-items: center; justify-content: center; }
      .deck { width: min(920px, 100%); height: min(88vh, 760px); min-height: 520px; background: #fff; border-radius: 24px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 30px 90px rgba(0,0,0,.45); }
      .deck-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 26px; border-bottom: 1px solid var(--line); background: #f8fafc; }
      .deck-brand { display: flex; align-items: center; gap: 7px; color: var(--brand-dark); font-size: 13.5px; font-weight: 800; white-space: nowrap; }
      .deck-brand::before { content: ''; width: 9px; height: 9px; border-radius: 50%; background: var(--brand); display: inline-block; }
      .deck-meta { color: var(--muted); font-size: 12px; text-align: left; }
      .progress { flex: none; height: 5px; background: #e2e8f0; }
      .progress > i { display: block; width: 0; height: 100%; background: linear-gradient(90deg, #0f766e, #f59e0b); transition: width .3s ease; }
      .stage { flex: 1; display: flex; flex-direction: column; padding: 38px 48px; overflow-y: auto; animation: fadeIn .28s ease; }
      .slide { width: 100%; margin: auto 0; }
      .slide.center { text-align: center; }
      @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
      .kicker { margin-bottom: 10px; color: var(--brand); font-size: 13px; font-weight: 700; letter-spacing: .2px; }
      .intro-title { margin: 0 0 12px; font-size: 34px; font-weight: 800; line-height: 1.4; }
      .intro-meta { margin-bottom: 18px; color: var(--muted); font-size: 13.5px; }
      .lead { max-width: 680px; margin: 0; color: #334155; font-size: 17px; line-height: 2; white-space: pre-line; }
      .point-title { margin: 0 0 14px; font-size: 27px; font-weight: 800; line-height: 1.5; }
      .point-content { color: #334155; font-size: 18px; line-height: 2.05; white-space: pre-line; }
      .quiz-count { margin-bottom: 6px; color: var(--muted); font-size: 12.5px; }
      .quiz-q { margin: 0 0 16px; font-size: 21px; font-weight: 800; line-height: 1.8; }
      .options { display: grid; gap: 10px; }
      .opt { display: flex; align-items: center; gap: 10px; width: 100%; padding: 12px 15px; border: 1.5px solid var(--line); border-radius: 12px; background: #fff; color: var(--ink); font: inherit; font-size: 16px; text-align: right; cursor: pointer; transition: .15s; }
      .opt:hover:not(:disabled) { border-color: var(--brand); background: #f0fdfa; }
      .opt:disabled { cursor: default; }
      .opt .letter { width: 28px; height: 28px; flex: none; display: grid; place-items: center; border-radius: 50%; background: #f1f5f9; color: var(--brand-dark); font-size: 13px; font-weight: 700; }
      .opt.correct { border-color: #16a34a; background: #f0fdf4; }
      .opt.correct .letter { background: #16a34a; color: #fff; }
      .opt.wrong { border-color: #dc2626; background: #fef2f2; }
      .opt.wrong .letter { background: #dc2626; color: #fff; }
      .feedback { min-height: 28px; margin-top: 14px; font-size: 15px; font-weight: 700; line-height: 1.8; }
      .feedback.ok { color: #15803d; }
      .feedback.no { color: #b91c1c; }
      .result-score { margin: 6px 0; color: var(--brand); font-size: 58px; font-weight: 800; line-height: 1.2; }
      .result-title { margin: 0 0 8px; font-size: 28px; font-weight: 800; }
      .result-note { margin: 0; color: var(--muted); font-size: 15px; }
      .deck-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 26px; border-top: 1px solid var(--line); background: #f8fafc; }
      .counter { color: var(--muted); font-size: 12.5px; }
      .nav-btn { padding: 9px 24px; border: 0; border-radius: 999px; background: var(--brand); color: #fff; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; transition: .15s; }
      .nav-btn:hover:not(:disabled) { background: var(--brand-dark); }
      .nav-btn.ghost { border: 1.5px solid var(--line); background: #fff; color: var(--brand-dark); }
      .nav-btn:disabled { background: #e2e8f0; color: #94a3b8; cursor: not-allowed; }
      .nav-btn.ghost:disabled { background: #fff; }
      @media (max-width: 600px) {
        body { padding: 10px; }
        .deck { height: 94vh; min-height: 0; border-radius: 18px; }
        .deck-head { padding: 11px 16px; }
        .stage { padding: 26px 20px; }
        .intro-title { font-size: 26px; }
        .point-title { font-size: 22px; }
        .point-content { font-size: 16px; }
        .quiz-q { font-size: 18px; }
        .deck-foot { padding: 11px 16px; }
        .nav-btn { padding: 8px 18px; }
      }
      @media print {
        body { display: block; padding: 0; background: #fff; }
        .deck { height: auto; max-height: none; border-radius: 0; box-shadow: none; }
        .stage { overflow: visible; }
        .deck-foot { display: none; }
      }
    `;

    const script = `
(function () {
  var DATA = __DATA__;
  var quiz = DATA.quiz || [];
  var points = DATA.points || [];
  var slides = [{ type: 'intro' }];
  points.forEach(function (p) { slides.push({ type: 'point', point: p }); });
  quiz.forEach(function (q, qi) { slides.push({ type: 'quiz', q: q, qi: qi }); });
  if (quiz.length) slides.push({ type: 'result' });

  var idx = 0;
  var answers = quiz.map(function () { return null; });
  var stage = document.getElementById('stage');
  var bar = document.getElementById('bar');
  var counter = document.getElementById('counter');
  var prevBtn = document.getElementById('prev');
  var nextBtn = document.getElementById('next');
  var meta = document.getElementById('deckMeta');
  var LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح', 'ط', 'ي'];
  meta.textContent = [DATA.subject, DATA.grade].filter(Boolean).join(' • ');

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function render() {
    stage.innerHTML = '';
    stage.scrollTop = 0;
    stage.style.animation = 'none';
    void stage.offsetWidth;
    stage.style.animation = '';

    var slide = slides[idx];
    var wrap = el('div', 'slide');

    if (slide.type === 'intro') {
      wrap.appendChild(el('div', 'kicker', 'استعد للتعلم'));
      wrap.appendChild(el('h1', 'intro-title', DATA.title || 'درس تفاعلي'));
      var metaLine = [DATA.subject, DATA.grade].filter(Boolean).join(' • ');
      if (metaLine) wrap.appendChild(el('div', 'intro-meta', metaLine));
      if (DATA.intro) wrap.appendChild(el('p', 'lead', DATA.intro));
    } else if (slide.type === 'point') {
      wrap.appendChild(el('div', 'kicker', 'فكرة ' + idx + ' من ' + points.length));
      wrap.appendChild(el('h2', 'point-title', slide.point.title || ''));
      wrap.appendChild(el('div', 'point-content', slide.point.content || ''));
    } else if (slide.type === 'quiz') {
      var q = slide.q;
      wrap.appendChild(el('div', 'kicker', 'تحقق من فهمك'));
      wrap.appendChild(el('div', 'quiz-count', 'السؤال ' + (slide.qi + 1) + ' من ' + quiz.length));
      wrap.appendChild(el('div', 'quiz-q', q.question || ''));
      var opts = el('div', 'options');
      (q.options || []).forEach(function (text, oi) {
        var b = el('button', 'opt');
        b.type = 'button';
        b.appendChild(el('span', 'letter', LETTERS[oi] || String(oi + 1)));
        b.appendChild(el('span', null, text));
        b.addEventListener('click', function () { choose(slide, oi); });
        opts.appendChild(b);
      });
      wrap.appendChild(opts);
      var fb = el('div', 'feedback');
      fb.id = 'feedback';
      wrap.appendChild(fb);
    } else if (slide.type === 'result') {
      wrap.className = 'slide center';
      var score = quiz.reduce(function (total, item, qi) {
        return total + (answers[qi] === item.answer ? 1 : 0);
      }, 0);
      var ratio = quiz.length ? score / quiz.length : 1;
      wrap.appendChild(el('div', 'kicker', 'انتهى الدرس'));
      wrap.appendChild(el('div', 'result-score', score + ' من ' + quiz.length));
      wrap.appendChild(el('h2', 'result-title', ratio >= 0.8 ? 'ممتاز! أتقنت الدرس' : ratio >= 0.5 ? 'جيد، واصل التقدم' : 'راجع الأفكار ثم أعد المحاولة'));
      wrap.appendChild(el('p', 'result-note', ratio >= 0.8 ? 'أداء رائع، حافظ على هذا المستوى.' : ratio >= 0.5 ? 'أجبت عن أكثر من نصف الأسئلة بشكل صحيح.' : 'لا بأس، يمكنك العودة إلى الأفكار وتكرار المحاولة.'));
    }

    stage.appendChild(wrap);
    updateChrome(slide);
  }

  function updateChrome(slide) {
    prevBtn.disabled = idx === 0 || slide.type === 'quiz' || slide.type === 'result';
    if (slide.type === 'result') {
      nextBtn.textContent = 'إعادة المحاولة';
      nextBtn.disabled = false;
    } else if (slide.type === 'quiz') {
      nextBtn.textContent = 'التحقق';
      nextBtn.disabled = answers[slide.qi] === null;
    } else {
      nextBtn.textContent = 'التالي';
      nextBtn.disabled = idx >= slides.length - 1;
    }
    counter.textContent = (idx + 1) + ' من ' + slides.length;
    bar.style.width = (((idx + 1) / slides.length) * 100) + '%';
  }

  function choose(slide, oi) {
    var qi = slide.qi;
    if (answers[qi] !== null) return;
    var q = slide.q;
    answers[qi] = oi;
    var buttons = stage.querySelectorAll('.opt');
    Array.prototype.forEach.call(buttons, function (btn, i) {
      btn.disabled = true;
      if (i === q.answer) btn.classList.add('correct');
      if (i === oi && oi !== q.answer) btn.classList.add('wrong');
    });
    var fb = document.getElementById('feedback');
    if (oi === q.answer) {
      fb.textContent = 'إجابة صحيحة! أحسنت.';
      fb.className = 'feedback ok';
    } else {
      var correctText = (q.options && q.options[q.answer]) || '';
      fb.textContent = 'إجابة غير صحيحة. الإجابة الصحيحة هي: ' + (LETTERS[q.answer] || '') + ') ' + correctText;
      fb.className = 'feedback no';
    }
    nextBtn.disabled = false;
    nextBtn.textContent = 'التالي';
  }

  prevBtn.addEventListener('click', function () {
    if (idx > 0 && slides[idx].type !== 'quiz' && slides[idx].type !== 'result') {
      idx -= 1;
      render();
    }
  });

  nextBtn.addEventListener('click', function () {
    if (slides[idx].type === 'result') {
      answers = quiz.map(function () { return null; });
      idx = 0;
      render();
      return;
    }
    if (slides[idx].type === 'quiz' && answers[slides[idx].qi] === null) return;
    if (idx < slides.length - 1) {
      idx += 1;
      render();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft' && !nextBtn.disabled) nextBtn.click();
    if (e.key === 'ArrowRight' && !prevBtn.disabled) prevBtn.click();
  });

  render();
})();
    `;

    const html =
      '<!DOCTYPE html>\n' +
      '<html lang="ar" dir="rtl">\n' +
      '<head>\n' +
      '  <meta charset="utf-8">\n' +
      '  <meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '  <title>' + esc(title) + ' — درس تفاعلي</title>\n' +
      '  <link rel="preconnect" href="https://fonts.googleapis.com">\n' +
      '  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
      '  <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap" rel="stylesheet">\n' +
      '  <style>\n' + css + '\n  </style>\n' +
      '</head>\n' +
      '<body>\n' +
      '  <div class="deck">\n' +
      '    <header class="deck-head">\n' +
      '      <div class="deck-brand">منهاج • درس تفاعلي</div>\n' +
      '      <div class="deck-meta" id="deckMeta"></div>\n' +
      '    </header>\n' +
      '    <div class="progress"><i id="bar"></i></div>\n' +
      '    <main class="stage" id="stage"></main>\n' +
      '    <footer class="deck-foot">\n' +
      '      <button class="nav-btn ghost" id="prev" type="button">السابق</button>\n' +
      '      <span class="counter" id="counter"></span>\n' +
      '      <button class="nav-btn" id="next" type="button">التالي</button>\n' +
      '    </footer>\n' +
      '  </div>\n' +
      '  <script>\n' + script.replace('__DATA__', payload) + '\n  <\/script>\n' +
      '</body>\n' +
      '</html>';

    return { title: title, mode: 'interactive', html: html };
  }

  /* ---------------------------------------------------------
     5) سلم تقدير
  --------------------------------------------------------- */
  const GENERIC_DESCRIPTORS = {
    4: [
      'أتقن المعيار بشكل كامل ودقيق.',
      'أتقن المعيار مع ملاحظات بسيطة.',
      'أظهر فهمًا جزئيًا ويحتاج إلى تدريب.',
      'لم يتقن المعيار ويحتاج إلى دعم مباشر.'
    ],
    3: [
      'أتقن المعيار بشكل كامل.',
      'أظهر فهمًا جزئيًا ويحتاج إلى تدريب.',
      'لم يتقن المعيار ويحتاج إلى دعم مباشر.'
    ]
  };

  function renderRubric(data, settings) {
    const levels = Number(data.levelsCount) === 3
      ? ['متميز', 'جيد', 'يحتاج إلى تحسين']
      : ['متميز', 'جيد جدًا', 'جيد', 'يحتاج إلى تحسين'];
    const generic = GENERIC_DESCRIPTORS[levels.length];
    const descriptorLines = lines(data.descriptors);

    const criteria = lines(data.criteria).map(function (line, i) {
      const parts = line.split('|').map(function (s) { return s.trim(); });
      const name = parts[0] || 'معيار';
      let weight = 1;
      if (parts[1]) {
        const n = Number(toLatinDigits(parts[1]));
        if (isFinite(n) && n > 0) weight = n;
      }
      const rawDesc = (descriptorLines[i] || '').split('|').map(function (s) { return s.trim(); });
      const descriptors = levels.map(function (_, li) {
        return rawDesc[li] || generic[li];
      });
      return { name: name, weight: weight, descriptors: descriptors };
    });

    const totalWeight = criteria.reduce(function (sum, c) { return sum + c.weight; }, 0);
    const title = data.title || 'سلم تقدير';

    const table = criteria.length
      ? '<table class="rubric-table">' +
        '<thead><tr><th>المعيار</th><th style="width:52px">الوزن</th>' +
        levels.map(function (l) { return '<th>' + esc(l) + '</th>'; }).join('') +
        '</tr></thead>' +
        '<tbody>' +
        criteria.map(function (c) {
          return '<tr><td class="rubric-crit">' + esc(c.name) + '</td><td class="center">' + esc(c.weight) + '</td>' +
            c.descriptors.map(function (d) { return '<td>' + esc(d) + '</td>'; }).join('') + '</tr>';
        }).join('') +
        '</tbody>' +
        '<tfoot><tr><td class="weights">المجموع</td><td class="center weights">' + totalWeight + '</td>' +
        levels.map(function () { return '<td></td>'; }).join('') + '</tr></tfoot>' +
        '</table>'
      : '<p class="muted">لم تُضف معايير بعد.</p>';

    const info = [
      ['عدد المعايير', criteria.length ? String(criteria.length) : '—'],
      ['عدد المستويات', String(levels.length)],
      ['مجموع الأوزان', criteria.length ? String(totalWeight) : '—']
    ];

    const body =
      (data.task ? '<div class="task-box"><strong>المهمة:</strong> ' + esc(data.task) + '</div>' : '') +
      '<div class="student-bar">' +
      '  <div>اسم الطالب: <span class="fill-line"></span></div>' +
      '  <div>التاريخ: <span class="fill-line short"></span></div>' +
      '</div>' +
      table +
      (criteria.length
        ? '<div class="sign-line"><span>الدرجة النهائية: ...... / ' + totalWeight + '</span><span>توقيع المعلم: ................</span></div>'
        : '');

    return {
      title: title,
      mode: 'print',
      html: docShell({
        title: title,
        kicker: 'سلم تقدير (Rubric)',
        info: info,
        body: body,
        settings: settings
      })
    };
  }

  /* ---------------------------------------------------------
     6) قائمة شطب
  --------------------------------------------------------- */
  function renderChecklist(data, settings) {
    const items = lines(data.items);
    const style = data.style === 'yesno' ? 'yesno' : 'checkbox';
    const title = data.title || 'قائمة شطب';

    let list = '';
    if (!items.length) {
      list = '<p class="muted">لم تُضف بنود بعد.</p>';
    } else if (style === 'yesno') {
      list =
        '<table class="yn-table">' +
        '<thead><tr><th>البند</th><th class="cell">نعم</th><th class="cell">لا</th></tr></thead>' +
        '<tbody>' +
        items.map(function (item, i) {
          return '<tr><td>' + (i + 1) + '. ' + esc(item) + '</td>' +
            '<td class="cell"><span class="box"></span></td><td class="cell"><span class="box"></span></td></tr>';
        }).join('') +
        '</tbody></table>';
    } else {
      list = '<ul class="check-list">' +
        items.map(function (item, i) {
          return '<li><span class="idx">' + (i + 1) + '.</span><span class="box"></span><span>' + esc(item) + '</span></li>';
        }).join('') +
        '</ul>';
    }

    const info = [['عدد البنود', items.length ? String(items.length) : '—']];

    const body =
      (data.description ? '<div class="task-box">' + esc(data.description) + '</div>' : '') +
      list +
      '<div class="sign-line"><span>توقيع المعلم: ................</span><span>التاريخ: ................</span></div>';

    return {
      title: title,
      mode: 'print',
      html: docShell({
        title: title,
        kicker: 'قائمة شطب',
        info: info,
        body: body,
        settings: settings
      })
    };
  }

  /* ---------------------------------------------------------
     7) سجل أداء
  --------------------------------------------------------- */
  function renderPerformanceRecord(data, settings) {
    const students = lines(data.students);
    const criteria = lines(data.criteria);
    const levels = Number(data.scaleCount) === 4
      ? ['متميز', 'جيد جدًا', 'جيد', 'يحتاج إلى تحسين']
      : ['متقن', 'جزئي', 'يحتاج إلى دعم'];
    const title = data.title || 'سجل أداء';

    const legend = '<div class="legend">' +
      levels.map(function (l, i) { return '<span><b>' + (i + 1) + '</b> = ' + esc(l) + '</span>'; }).join('') +
      '</div>';

    const studentRows = students.length
      ? students
      : new Array(12).fill('');
    const criteriaHead = criteria.length
      ? criteria.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('')
      : '<th>المؤشرات</th>';
    const criteriaCells = criteria.length
      ? criteria.map(function () { return '<td class="center"></td>'; }).join('')
      : '<td></td>';

    const rows = studentRows.map(function (student, i) {
      return '<tr>' +
        '<td class="num">' + (i + 1) + '</td>' +
        '<td class="name">' + esc(student) + '</td>' +
        criteriaCells +
        '<td></td>' +
        '</tr>';
    }).join('');

    const info = [
      ['المادة', data.subject],
      ['الصف', data.grade],
      ['الفترة', data.period || '—'],
      ['عدد الطلاب', students.length ? String(students.length) : '—']
    ];

    const body =
      legend +
      (criteria.length ? '' : '<p class="muted">لم تُضف مؤشرات أداء بعد.</p>') +
      '<table class="perf-table">' +
      '<thead><tr>' +
      '<th class="num">#</th><th style="width:18%">اسم الطالب</th>' + criteriaHead +
      '<th class="notes-col">ملاحظات</th>' +
      '</tr></thead>' +
      '<tbody>' + rows + '</tbody>' +
      '</table>' +
      '<div class="sign-line"><span>توقيع المعلم: ................</span><span>التاريخ: ................</span></div>';

    return {
      title: title,
      mode: 'print',
      html: docShell({
        title: title,
        kicker: 'سجل أداء',
        subtitle: [data.subject, data.grade].filter(Boolean).join(' • '),
        info: info,
        body: body,
        landscape: true,
        settings: settings
      })
    };
  }

  window.MINHAJ_RENDERERS = {
    'lesson-plan': renderLessonPlan,
    'worksheet': renderWorksheet,
    'seasonal-plan': renderSeasonalPlan,
    'interactive-lesson': renderInteractiveLesson,
    'rubric': renderRubric,
    'checklist': renderChecklist,
    'performance-record': renderPerformanceRecord
  };
})();
