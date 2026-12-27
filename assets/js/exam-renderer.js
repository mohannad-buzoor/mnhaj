/* =========================================================
   منهاج — معاينة أداة الاختبارات (HTML مستقل)
   الملف النهائي القابل للطباعة يُصدَّر بصيغة PDF من الخادم.
   ========================================================= */
(function () {
  'use strict';

  const RENDERERS = window.MINHAJ_RENDERERS;
  if (!RENDERERS) return;

  const PROMPT = window.MINHAJ_EXAM_PROMPT || {};
  const LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح', 'ط', 'ي', 'ك', 'ل', 'م', 'ن', 'س', 'ع', 'ف', 'ص', 'ق', 'ر'];
  const SECTION_PER_LABELS = {
    mcq: 'سؤال',
    trueFalse: 'عبارة',
    fillBlank: 'فقرة',
    shortAnswer: 'سؤال',
    essay: 'سؤال',
    matching: 'زوج',
    chart: 'سؤال فرعي',
    ordering: 'سؤال'
  };

  function esc(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function fmt(value) {
    const n = num(value);
    if (Number.isInteger(n)) return String(n);
    return String(Math.round(n * 100) / 100);
  }

  function markPhrase(value) {
    const n = num(value);
    if (n === 1) return 'علامة واحدة';
    if (n === 2) return 'علامتان';
    if (Number.isInteger(n) && n >= 3 && n <= 10) return fmt(n) + ' علامات';
    return fmt(n) + ' علامة';
  }

  function markRowText(total, each, eachLabel) {
    return '(' + markPhrase(total) + ' / ' + markPhrase(each) + ' لكل ' + eachLabel + ')';
  }

  function gradeText(value) {
    return String(value === undefined || value === null ? '' : value).replace(/^الصف\s+/, '').trim();
  }

  function schoolYearText(value) {
    return String(value || '').trim().replace(/\s*م\s*$/, '') || '................';
  }

  function sectionOrdinal(index) {
    if (typeof PROMPT.sectionOrdinal === 'function') return PROMPT.sectionOrdinal(index);
    return String(index + 1);
  }

  function typeLabel(type) {
    if (typeof PROMPT.typeLabel === 'function') return PROMPT.typeLabel(type);
    return 'سؤال';
  }

  function sectionCount(section) {
    if (section.type === 'matching') return Array.isArray(section.pairs) ? section.pairs.length : 0;
    return Array.isArray(section.items) ? section.items.length : 0;
  }

  function sectionMarksTotal(section) {
    return sectionCount(section) * num(section.marksPerQuestion);
  }

  function isOfficialDefaultShape(sections) {
    const official = PROMPT.OFFICIAL_SECTION_TYPES || ['mcq', 'chart', 'matching', 'trueFalse'];
    return Array.isArray(sections) &&
      sections.length === official.length &&
      official.every(function (type, index) { return sections[index].type === type; });
  }

  function rightOrderFor(section) {
    const count = section.pairs.length;
    if (Array.isArray(section.rightOrder) && section.rightOrder.length === count) {
      return section.rightOrder;
    }
    const order = [];
    for (let i = 0; i < count; i += 1) order.push(i);
    return order;
  }

  function chartSvg(chart) {
    const labels = Array.isArray(chart.labels) ? chart.labels : [];
    const values = Array.isArray(chart.values) ? chart.values.map(num) : [];
    const count = labels.length;
    const maxValue = Math.max.apply(null, values.concat([1]));
    const magnitude = Math.pow(10, Math.floor(Math.log10(maxValue || 1)));
    const rough = maxValue / magnitude;
    const niceFactor = rough <= 1 ? 1 : rough <= 2 ? 2 : rough <= 5 ? 5 : 10;
    const niceMax = niceFactor * magnitude;

    const x0 = 54;
    const yTop = 18;
    const plotWidth = 560;
    const plotHeight = 122;
    const bottom = yTop + plotHeight;
    const slot = plotWidth / Math.max(count, 1);
    const barWidth = Math.min(46, slot * 0.56);

    const parts = [];
    parts.push('<rect x="' + x0 + '" y="' + yTop + '" width="' + plotWidth + '" height="' + plotHeight + '" fill="#ffffff" stroke="#d4d4d4" stroke-width="1"/>');

    for (let tick = 0; tick <= 5; tick += 1) {
      const value = (niceMax / 5) * tick;
      const y = bottom - (value / niceMax) * plotHeight;
      parts.push('<line x1="' + x0 + '" y1="' + y.toFixed(1) + '" x2="' + (x0 + plotWidth) + '" y2="' + y.toFixed(1) + '" stroke="#d9d9d9" stroke-width="1"/>');
      parts.push('<text x="' + (x0 - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="10" font-family="Arial, Tahoma, sans-serif" fill="#333">' + esc(fmt(Math.round(value * 100) / 100)) + '</text>');
    }

    values.forEach(function (value, index) {
      const h = Math.max(0, (value / niceMax) * plotHeight);
      const x = x0 + slot * index + (slot - barWidth) / 2;
      const y = bottom - h;
      const label = labels[index] || '';
      parts.push('<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barWidth.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="#555555"/>');
      parts.push('<text x="' + (x + barWidth / 2).toFixed(1) + '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-family="Arial, Tahoma, sans-serif" fill="#111">' + esc(fmt(value)) + '</text>');
      const maxChars = 18;
      const text = String(label).length > maxChars ? String(label).slice(0, maxChars - 1) + '…' : String(label);
      parts.push('<text x="' + (x0 + slot * index + slot / 2).toFixed(1) + '" y="' + (bottom + 22) + '" text-anchor="middle" font-size="10.5" font-family="Arial, Tahoma, sans-serif" fill="#111">' + esc(text) + '</text>');
    });

    parts.push('<line x1="' + x0 + '" y1="' + bottom + '" x2="' + (x0 + plotWidth) + '" y2="' + bottom + '" stroke="#555" stroke-width="1"/>');
    if (chart.unit) {
      parts.push('<text x="' + x0 + '" y="' + (yTop - 7) + '" text-anchor="start" font-size="10.5" font-family="Arial, Tahoma, sans-serif" fill="#333">' + esc('الوحدة: ' + chart.unit) + '</text>');
    }
    return '<svg class="chart-svg" viewBox="0 0 640 172" role="img" aria-label="' + esc(chart.title || 'رسم بياني') + '">' + parts.join('') + '</svg>';
  }

  function examCss() {
    return `
      :root { --ink:#000; --line:#000; --soft:#e5e5e5; --lighter:#f5f5f5; --muted:#555; }
      *, *::before, *::after { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; }
      body { background: #e5e5e5; color: var(--ink); font-family: Arial, "Segoe UI", Tahoma, sans-serif; font-size: 12pt; line-height: 1.24; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .sheet { width: 210mm; max-width: 100%; margin: 18px auto; padding: 1.27cm; background: #fff; box-shadow: 0 10px 40px rgba(0,0,0,.14); overflow-wrap: anywhere; word-break: break-word; }
      .score-box { position: absolute; left: 0; top: 0; width: 82px; height: 68px; border: 2px solid #000; display: flex; flex-direction: column; background: #fff; }
      .score-box-top { flex: 1; border-bottom: 2px solid #000; }
      .score-box-bottom { flex: 1; display: flex; align-items: center; justify-content: center; font-size: 14pt; font-weight: 700; font-variant-numeric: tabular-nums; }
      .exam-header { position: relative; margin-bottom: 7px; }
      .header-center { text-align: center; font-size: 11pt; font-weight: 700; line-height: 1.22; padding: 0 95px; min-height: 96px; }
      .header-center .exam-title { font-size: 14pt; line-height: 1.35; margin: 1px 0; }
      .header-meta { margin-top: 7px; padding-bottom: 3px; border-bottom: 3px solid #000; font-size: 10.5pt; font-weight: 700; }
      .meta-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
      .meta-row + .meta-row { margin-top: 2px; }
      .instructions-bar, .section-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; border: 1px solid #000; padding: 3px 8px; margin: 6px 0; font-size: 12pt; font-weight: 700; }
      .instructions-bar { background: var(--lighter); }
      .section-bar { background: var(--soft); page-break-after: avoid; break-after: avoid; }
      .shrink-0 { flex: 0 0 auto; }
      .passage-box { border: 1.5px solid #000; background: #f7f7f7; padding: 7px 10px; margin-bottom: 7px; font-size: 12pt; line-height: 1.55; page-break-inside: avoid; break-inside: avoid; }
      .question-figure { margin: 5px auto 6px; text-align: center; page-break-inside: avoid; break-inside: avoid; }
      .question-figure img { display: block; width: auto; max-width: 100%; max-height: 360px; height: auto; margin: 0 auto; }
      .question-figure figcaption { margin-top: 2px; color: #333; font-size: 9pt; font-weight: 400; line-height: 1.25; }
      .figure-caption { display: block; }
      .figure-source { display: block; margin-top: 2px; color: #555; font-size: 7.6pt; line-height: 1.2; }
      .passage-line { margin: 0 0 2px; }
      .mcq-item { padding-bottom: 4px; margin-bottom: 3px; border-bottom: 1px dotted #bdbdbd; page-break-inside: avoid; break-inside: avoid; }
      .mcq-item:last-child { border-bottom: 0; }
      .mcq-stem { font-size: 12pt; font-weight: 700; margin-bottom: 2px; line-height: 1.3; }
      .mcq-grid { display: grid; gap: 2px 10px; padding-right: 18px; font-size: 12pt; }
      .opt { display: flex; align-items: flex-start; gap: 4px; }
      .opt b { flex: 0 0 auto; }
      .chart-box { border: 1.5px solid #000; background: #fafafa; padding: 5px 9px; margin-bottom: 7px; page-break-inside: avoid; break-inside: avoid; }
      .chart-title { text-align: center; font-size: 12pt; font-weight: 700; margin-bottom: 2px; text-decoration: underline; }
      .chart-svg { width: 100%; height: auto; display: block; }
      .chart-questions { display: flex; flex-direction: column; gap: 4px; margin-bottom: 6px; }
      .chart-q { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; page-break-inside: avoid; break-inside: avoid; font-size: 12pt; }
      .chart-q .q-text { flex: 1; }
      .chart-q .answer-line { flex: 0 0 29%; min-width: 180px; border-bottom: 1.4px dotted #555; height: 1.1em; }
      .written-item { margin-bottom: 8px; page-break-inside: avoid; break-inside: avoid; }
      .written-q { font-size: 12pt; font-weight: 700; line-height: 1.35; margin-bottom: 2px; }
      .answer-lines { margin: 2px 0 0; }
      .answer-line-blank { height: 1.25em; border-bottom: 1.4px dotted #555; margin-top: 5px; }
      .ordering-item { margin-bottom: 8px; page-break-inside: avoid; break-inside: avoid; }
      .ordering-item .exam-table { margin-top: 3px; }
      .exam-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 12pt; margin-bottom: 4px; }
      .exam-table th, .exam-table td { border: 1.2px solid #000; padding: 3px 5px; text-align: right; vertical-align: middle; }
      .exam-table thead th { background: var(--lighter); text-align: center; font-weight: 700; }
      .exam-table tr { page-break-inside: avoid; break-inside: avoid; }
      .exam-table td.center, .exam-table th.center { text-align: center; }
      .exam-table .num { width: 34px; text-align: center; }
      .match-table .answer-col { text-align: center; }
      .tf-table .box { width: 76px; text-align: center; }
      .exam-end { text-align: center; font-size: 11pt; font-weight: 700; margin: 10px 0 3px; }
      .teacher-line { text-align: center; font-size: 10.5pt; font-weight: 700; }
      .page-break { height: 14px; margin: 16px 0; border-top: 1px dashed #c7c7c7; page-break-before: always; break-before: page; }
      .cont-header { display: flex; align-items: center; justify-content: space-between; gap: 14px; font-size: 10pt; font-weight: 700; padding-bottom: 3px; border-bottom: 2px solid #000; margin-bottom: 7px; }
      .answer-title { text-align: center; font-size: 17pt; font-weight: 700; margin: 0 0 2px; }
      .answer-subtitle { text-align: center; font-size: 10.5pt; font-weight: 700; margin-bottom: 7px; }
      .answer-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 12pt; margin-bottom: 7px; }
      .answer-table th, .answer-table td { border: 1px solid #000; padding: 3px 6px; text-align: right; vertical-align: middle; }
      .answer-table thead th { background: var(--lighter); text-align: center; }
      .answer-table td:first-child { text-align: center; }
      .answer-table.long-answers tr { page-break-inside: auto; break-inside: auto; }
      @media screen and (max-width: 700px) {
        .sheet { padding: 0.7cm; }
        .mcq-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
      }
      @page { size: A4 portrait; margin: 1.27cm; }
      @media print {
        html, body { width: 210mm !important; margin: 0 !important; padding: 0 !important; background: #fff !important; }
        .sheet { width: 210mm !important; max-width: none !important; margin: 0 !important; padding: 0 !important; box-shadow: none !important; }
        .page-break { height: 0 !important; margin: 0 !important; border: 0 !important; break-before: page; page-break-before: always; }
        .section-bar { page-break-after: avoid; break-after: avoid; }
        .exam-table thead { display: table-header-group; }
        .mcq-item, .chart-box, .chart-q, .exam-table tr, .written-item, .ordering-item, .passage-box { page-break-inside: avoid; break-inside: avoid; }
        .answer-table.long-answers tr { page-break-inside: auto; break-inside: auto; }
      }
    `;
  }

  function sectionBar(left, right) {
    return '<div class="section-bar"><span>' + esc(left) + '</span><span class="shrink-0">' + esc(right) + '</span></div>';
  }

  function answerTable(headers, rows, widths, className, allowSplit) {
    const head = '<thead><tr>' + headers.map(function (header, index) {
      return '<th' + (widths && widths[index] ? ' style="width:' + widths[index] + '"' : '') + '>' + esc(header) + '</th>';
    }).join('') + '</tr></thead>';
    const body = '<tbody>' + rows.map(function (row) {
      return '<tr>' + row.map(function (cell) {
        return '<td>' + esc(cell) + '</td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody>';
    return '<table class="answer-table' + (className ? ' ' + className : '') + '">' + head + body + '</table>';
  }

  function passageHtml(passage) {
    const lines = String(passage || '').split(/\r?\n/).map(function (line) {
      return '<div class="passage-line">' + esc(line) + '</div>';
    }).join('');
    return '<div class="passage-box">' + lines + '</div>';
  }

  function answerLineBlankHtml() {
    return '<div class="answer-line-blank"></div>';
  }

  function questionFigureHtml(image, images) {
    if (!image || !images) return '';
    const src = images[image.id];
    if (!src) return '';
    const width = Math.min(85, Math.max(30, num(image.widthPercent) || 55));
    const caption = String(image.caption || '').trim();
    const source = String(image.attribution || '').trim();
    const alt = String(image.description || caption || 'صورة توضيحية');
    const captionHtml = (caption || source)
      ? '<figcaption>' +
        (caption ? '<span class="figure-caption">' + esc(caption) + '</span>' : '') +
        (source ? '<span class="figure-source" dir="auto">' + esc(source) + '</span>' : '') +
        '</figcaption>'
      : '';
    return '<figure class="question-figure" style="width:' + width + '%">' +
      '<img src="' + esc(src) + '" alt="' + esc(alt) + '">' +
      captionHtml +
      '</figure>';
  }

  function questionImageHtml(item, images) {
    return item && item.image ? questionFigureHtml(item.image, images) : '';
  }

  function statementWithImageHtml(item, images) {
    const figure = questionImageHtml(item, images);
    const figureBelow = item.image && item.image.placement === 'below';
    return (figure && !figureBelow ? figure : '') + esc(item.statement) + (figure && figureBelow ? figure : '');
  }

  function writtenHtml(section, images) {
    return section.items.map(function (item, index) {
      const lineCount = Math.max(1, Number(item.answerLines) || (section.type === 'essay' ? 5 : 2));
      let lines = '';
      for (let i = 0; i < lineCount; i += 1) lines += answerLineBlankHtml();
      const figure = questionImageHtml(item, images);
      const figureBelow = item.image && item.image.placement === 'below';
      return '<div class="written-item">' +
        (figure && !figureBelow ? figure : '') +
        '<div class="written-q">' + (index + 1) + '. ' + esc(item.question) + '</div>' +
        (figure && figureBelow ? figure : '') +
        '<div class="answer-lines">' + lines + '</div>' +
        '</div>';
    }).join('');
  }

  function sectionContentHtml(section, images) {
    let html = '';
    const sectionFigure = questionFigureHtml(section.image, images);
    const sectionFigureBelow = section.image && section.image.placement === 'below';

    if (sectionFigure && !sectionFigureBelow) html += sectionFigure;
    if (section.passage) html += passageHtml(section.passage);
    if (sectionFigure && sectionFigureBelow) html += sectionFigure;

    if (section.type === 'mcq') {
      html += section.items.map(function (item, index) {
        const columns = Math.min(4, item.options.length);
        const figure = questionImageHtml(item, images);
        const figureBelow = item.image && item.image.placement === 'below';
        return '<div class="mcq-item">' +
          (figure && !figureBelow ? figure : '') +
          '<div class="mcq-stem">' + (index + 1) + '. ' + esc(item.question) + '</div>' +
          (figure && figureBelow ? figure : '') +
          '<div class="mcq-grid" style="grid-template-columns:repeat(' + columns + ',minmax(0,1fr))">' +
          item.options.map(function (option, optionIndex) {
            return '<div class="opt"><b>' + esc(LETTERS[optionIndex] || String(optionIndex + 1)) + '.</b><span>' + esc(option) + '</span></div>';
          }).join('') +
          '</div>' +
          '</div>';
      }).join('');
    } else if (section.type === 'trueFalse') {
      html += '<table class="exam-table tf-table">' +
        '<thead><tr><th class="num">الرقم</th><th>العبارة</th><th class="box">الإشارة</th></tr></thead>' +
        '<tbody>' + section.items.map(function (item, index) {
          return '<tr><td class="num">' + (index + 1) + '</td><td>' + statementWithImageHtml(item, images) + '</td><td class="box"></td></tr>';
        }).join('') + '</tbody>' +
        '</table>';
    } else if (section.type === 'fillBlank') {
      html += '<table class="exam-table fill-table">' +
        '<thead><tr><th class="num">الرقم</th><th>العبارة</th></tr></thead>' +
        '<tbody>' + section.items.map(function (item, index) {
          return '<tr><td class="num">' + (index + 1) + '</td><td>' + statementWithImageHtml(item, images) + '</td></tr>';
        }).join('') + '</tbody>' +
        '</table>';
    } else if (section.type === 'shortAnswer' || section.type === 'essay') {
      html += writtenHtml(section, images);
    } else if (section.type === 'matching') {
      const order = rightOrderFor(section);
      html += '<table class="exam-table match-table">' +
        '<thead><tr><th style="width:38%">العمود (أ)</th><th class="answer-col" style="width:12%">الإجابة</th><th style="width:50%">العمود (ب)</th></tr></thead>' +
        '<tbody>' + section.pairs.map(function (pair, leftIndex) {
          const displayPosition = order.indexOf(leftIndex);
          const letter = LETTERS[displayPosition] || String(displayPosition + 1);
          return '<tr>' +
            '<td>' + (leftIndex + 1) + '. ' + esc(pair.left) + '</td>' +
            '<td class="answer-col"></td>' +
            '<td>' + esc(letter) + ') ' + esc(pair.right) + '</td>' +
            '</tr>';
        }).join('') + '</tbody>' +
        '</table>';
    } else if (section.type === 'chart') {
      html += '<div class="chart-box">' +
        '<div class="chart-title">' + esc(section.chart.title || 'الرسم البياني') + (section.chart.unit ? ' (' + esc(section.chart.unit) + ')' : '') + '</div>' +
        chartSvg(section.chart) +
        '</div>' +
        '<div class="chart-questions">' + section.items.map(function (item, index) {
          const figure = questionImageHtml(item, images);
          const figureBelow = item.image && item.image.placement === 'below';
          return '<div class="chart-q"><div class="q-text">' +
            (figure && !figureBelow ? figure : '') +
            (index + 1) + '. ' + esc(item.question) +
            (figure && figureBelow ? figure : '') +
            '</div><span class="answer-line"></span></div>';
        }).join('') + '</div>';
    } else if (section.type === 'ordering') {
      html += section.items.map(function (item, index) {
        const order = Array.isArray(item.displayOrder) && item.displayOrder.length === item.statements.length
          ? item.displayOrder
          : item.statements.map(function (_, statementIndex) { return statementIndex; });
        const figure = questionImageHtml(item, images);
        const figureBelow = item.image && item.image.placement === 'below';
        return '<div class="ordering-item">' +
          (figure && !figureBelow ? figure : '') +
          '<div class="written-q">' + (index + 1) + '. ' + esc(item.question) + '</div>' +
          (figure && figureBelow ? figure : '') +
          '<table class="exam-table ordering-table">' +
          '<thead><tr><th style="width:12%">الترتيب</th><th>العبارة</th></tr></thead>' +
          '<tbody>' + order.map(function (statementIndex) {
            return '<tr><td></td><td>' + esc(item.statements[statementIndex] || '') + '</td></tr>';
          }).join('') + '</tbody>' +
          '</table>' +
          '</div>';
      }).join('');
    }

    return html;
  }

  function sectionHtml(section, index, images) {
    return sectionBar(
      'السؤال ' + sectionOrdinal(index) + ': ' + section.instruction,
      markRowText(sectionMarksTotal(section), section.marksPerQuestion, SECTION_PER_LABELS[section.type] || 'سؤال')
    ) + sectionContentHtml(section, images);
  }

  function answerSectionHtml(section, index) {
    let html = sectionBar(
      'السؤال ' + sectionOrdinal(index) + ': إجابات ' + typeLabel(section.type),
      markPhrase(sectionMarksTotal(section))
    );

    if (section.type === 'mcq') {
      const rows = section.items.map(function (item, itemIndex) {
        return [String(itemIndex + 1), (LETTERS[item.correctIndex] || String(item.correctIndex + 1)) + ') ' + item.options[item.correctIndex]];
      });
      html += answerTable(['رقم السؤال', 'الإجابة الصحيحة'], rows, ['18%', '82%']);
    } else if (section.type === 'trueFalse') {
      const rows = section.items.map(function (item, itemIndex) {
        return [String(itemIndex + 1), item.answer ? '✓' : '✗'];
      });
      html += answerTable(['رقم العبارة', 'الإجابة'], rows, ['18%', '82%']);
    } else if (section.type === 'fillBlank') {
      const rows = section.items.map(function (item, itemIndex) {
        return [String(itemIndex + 1), item.answer];
      });
      html += answerTable(['رقم الفقرة', 'الإجابة'], rows, ['18%', '82%']);
    } else if (section.type === 'shortAnswer' || section.type === 'essay') {
      const rows = section.items.map(function (item, itemIndex) {
        return [String(itemIndex + 1), item.answer];
      });
      html += answerTable(['رقم السؤال', 'الإجابة'], rows, ['14%', '86%'], 'long-answers', true);
    } else if (section.type === 'matching') {
      const order = rightOrderFor(section);
      const rows = section.pairs.map(function (pair, leftIndex) {
        const displayPosition = order.indexOf(leftIndex);
        const letter = LETTERS[displayPosition] || String(displayPosition + 1);
        return [String(leftIndex + 1), letter + ') ' + pair.right];
      });
      html += answerTable(['رقم الفقرة', 'الإجابة الصحيحة'], rows, ['18%', '82%']);
    } else if (section.type === 'chart') {
      const rows = section.items.map(function (item, itemIndex) {
        return [String(itemIndex + 1), item.answer || '—'];
      });
      html += answerTable(['رقم السؤال', 'الإجابة'], rows, ['18%', '82%']);
    } else if (section.type === 'ordering') {
      const rows = section.items.map(function (item, itemIndex) {
        const sequence = item.statements.map(function (statement, statementIndex) {
          return (statementIndex + 1) + ') ' + statement;
        }).join('  —  ');
        return [String(itemIndex + 1), sequence];
      });
      html += answerTable(['رقم السؤال', 'الترتيب الصحيح'], rows, ['14%', '86%'], 'long-answers', true);
    }

    return html;
  }

  function renderExam(data) {
    if (!data || !data.examData) {
      throw new Error('لم يُولَّد محتوى الاختبار بعد.');
    }

    let exam;
    try {
      exam = typeof data.examData === 'string' ? JSON.parse(data.examData) : data.examData;
    } catch (e) {
      throw new Error('تعذر قراءة بيانات الاختبار المولّد.');
    }

    const meta = exam.meta || {};
    const grade = gradeText(meta.grade);
    const type = exam.examType || 'الاختبار النهائي';
    const title = exam.title || (type + ' لمبحث ' + meta.subject + ' — الصف ' + grade);
    const finalMark = meta.finalMark;
    const year = schoolYearText(exam.schoolYear);
    const dateText = exam.date || '................ / ................ / ................ م';
    const duration = exam.duration || 'ساعة واحدة';
    const schoolLine = 'مدرسة ' + String(meta.school || '');
    const sections = Array.isArray(exam.sections) ? exam.sections : [];
    const examImages = data.examImages && typeof data.examImages === 'object' ? data.examImages : {};
    const officialShape = isOfficialDefaultShape(sections);

    const continuationHeader = '<div class="cont-header"><span>اختبار ' + esc(meta.subject) + ' — الصف ' + esc(grade) + '</span><span>' + esc(schoolLine) + '</span></div>';

    let sectionsHtml = '';
    sections.forEach(function (section, index) {
      if (index === 1 && officialShape) sectionsHtml += '<div class="page-break"></div>' + continuationHeader;
      sectionsHtml += sectionHtml(section, index, examImages);
    });

    let answerKeyHtml = '';
    if (exam.includeAnswerKey) {
      answerKeyHtml =
        '<div class="page-break"></div>' +
        continuationHeader +
        '<h1 class="answer-title">مفتاح الإجابة</h1>' +
        '<div class="answer-subtitle">نموذج إجابة — لا يعرض للطلاب</div>' +
        sections.map(function (section, index) { return answerSectionHtml(section, index); }).join('');
    }

    const html = '<!DOCTYPE html>' +
      '<html lang="ar" dir="rtl">' +
      '<head>' +
      '<meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">' +
      '<title>' + esc(title) + '</title>' +
      '<style>' + examCss() + '</style>' +
      '</head>' +
      '<body>' +
      '<div class="sheet">' +
      '<header class="exam-header">' +
      '<div class="score-box"><div class="score-box-top"></div><div class="score-box-bottom">' + esc(finalMark) + '</div></div>' +
      '<div class="header-center">' +
      '<div>المملكة الأردنية الهاشمية</div>' +
      '<div>وزارة التربية والتعليم و تنمية الموارد البشرية</div>' +
      '<div>مديرية التربية والتعليم للواء ' + esc(meta.directorate) + '</div>' +
      '<div>' + esc(schoolLine) + '</div>' +
      '<div class="exam-title">' + esc(title) + '</div>' +
      '<div>للعام الدراسي ' + esc(year) + ' م</div>' +
      (exam.term ? '<div>الفصل الدراسي: ' + esc(exam.term) + '</div>' : '') +
      '</div>' +
      '<div class="header-meta">' +
      '<div class="meta-row"><div>اسم الطالب: ..............................................................</div><div>الصف والشعبة: ' + esc(grade) + ' (     )</div></div>' +
      '<div class="meta-row"><div>اليوم والتاريخ: ' + esc(dateText) + '</div><div>مدة الامتحان: ' + esc(duration) + '</div></div>' +
      '</div>' +
      '</header>' +
      '<div class="instructions-bar"><span>ملحوظة: أجب عن جميع الأسئلة.</span><span class="shrink-0">العلامة النهائية: (' + esc(finalMark) + ' علامة)</span></div>' +
      sectionsHtml +
      '<div class="exam-end">انتهت الأسئلة — مع تمنياتنا لكم بالتوفيق والنجاح</div>' +
      '<div class="teacher-line">معلم المادة: ' + esc(exam.teacherName || '................') + '</div>' +
      answerKeyHtml +
      '</div>' +
      '</body>' +
      '</html>';

    return {
      title: title,
      mode: 'print',
      html: html
    };
  }

  RENDERERS.exams = renderExam;
})();
