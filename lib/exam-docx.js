/* =========================================================
   منهاج — إنشاء اختبار Word (DOCX) رسمي
   A4، هوامش 1.27 سم، تنسيق عربي RTL، وعدم تقسيم الأسئلة.
   ========================================================= */
'use strict';

const {
  Document, Packer, Paragraph, TextRun, Header, Footer, Table, TableRow, TableCell,
  PageNumber, AlignmentType, WidthType, BorderStyle, ShadingType, TableLayoutType,
  VerticalAlignTable, PageBreak, LineRuleType, HeightRule, ImageRun
} = require('docx');
const { ChartRun } = require('docx/charts');
const examPrompt = require('../assets/js/exam-prompt.js');
const examImages = require('./exam-images');

const FONT = 'Arial';
const PAGE_WIDTH = 11906;
const PAGE_HEIGHT = 16838;
const PAGE_MARGIN = 720; // 1.27 cm
const HEADER_DISTANCE = 360;
const FOOTER_DISTANCE = 360;
const CONTENT_WIDTH_PX = Math.round((PAGE_WIDTH - (PAGE_MARGIN * 2)) / 15);
const MAX_IMAGE_HEIGHT_PX = 360;
const TF_IMAGE_WIDTH_PX = Math.round(CONTENT_WIDTH_PX * 0.78);
const FILL_IMAGE_WIDTH_PX = Math.round(CONTENT_WIDTH_PX * 0.92);
const CHART_IMAGE_WIDTH_PX = Math.round(CONTENT_WIDTH_PX * 0.73);

const LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح', 'ط', 'ي', 'ك', 'ل', 'م', 'ن', 'س', 'ع', 'ف', 'ص', 'ق', 'ر'];

const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const BLACK = { style: BorderStyle.SINGLE, size: 6, color: '000000' };
const ALL_BORDERS = { top: BLACK, bottom: BLACK, left: BLACK, right: BLACK, insideHorizontal: BLACK, insideVertical: BLACK };
const DOTTED = { style: BorderStyle.DOTTED, size: 6, color: '808080' };

const SIZES = {
  header: 22,
  title: 28,
  section: 24,
  stem: 24,
  option: 24,
  table: 24,
  footer: 18,
  answerKeyTitle: 30,
  caption: 18,
  source: 15
};

function n(value) {
  return Number(value || 0);
}

function fmt(value) {
  const num = n(value);
  if (Number.isInteger(num)) return String(num);
  return String(Math.round(num * 100) / 100);
}

function markPhrase(value, singularLabel) {
  const num = n(value);
  if (num === 1) return 'علامة واحدة';
  if (num === 2) return 'علامتان';
  if (Number.isInteger(num) && num >= 3 && num <= 10) return fmt(num) + ' علامات';
  return fmt(num) + ' علامة';
}

function run(text, opts) {
  const options = opts || {};
  return new TextRun({
    text: String(text === undefined || text === null ? '' : text),
    rightToLeft: options.rtl !== false,
    font: FONT,
    size: options.size || SIZES.stem,
    bold: !!options.bold,
    italics: !!options.italics,
    color: options.color
  });
}

function fieldRun(pageField, opts) {
  const options = opts || {};
  return new TextRun({
    children: [pageField],
    font: FONT,
    size: options.size || SIZES.footer,
    bold: !!options.bold,
    color: options.color
  });
}

function paragraph(textOrRuns, opts) {
  const options = opts || {};
  const children = Array.isArray(textOrRuns) ? textOrRuns : [run(textOrRuns, options)];
  const p = {
    alignment: options.align || AlignmentType.RIGHT,
    bidirectional: options.bidirectional === undefined ? true : !!options.bidirectional,
    spacing: {
      before: options.before === undefined ? 0 : options.before,
      after: options.after === undefined ? 0 : options.after,
      line: options.line === undefined ? 240 : options.line,
      lineRule: LineRuleType.AUTO
    },
    children: children
  };
  if (options.keepNext) p.keepNext = true;
  if (options.keepLines) p.keepLines = true;
  if (options.pageBreakBefore) p.pageBreakBefore = true;
  if (options.border) p.border = options.border;
  return new Paragraph(p);
}

function spacer(size) {
  return new Paragraph({
    spacing: { before: 0, after: 0, line: 20 },
    children: [new TextRun({ text: ' ', size: size || 2 })]
  });
}

function pageBreakSpacer() {
  return new Paragraph({
    pageBreakBefore: true,
    spacing: { before: 0, after: 0, line: 20 },
    children: [new TextRun({ text: ' ', size: 2 })]
  });
}

function cell(children, opts) {
  const options = opts || {};
  const props = {
    children: Array.isArray(children) ? children : [children],
    verticalAlign: options.valign || VerticalAlignTable.CENTER,
    margins: options.margins || { top: 20, bottom: 20, left: 70, right: 70 }
  };
  if (options.width !== undefined) {
    props.width = { size: options.width, type: options.widthType || WidthType.PERCENTAGE };
  }
  if (options.fill) {
    props.shading = { fill: options.fill, type: ShadingType.CLEAR };
  }
  if (options.borders) props.borders = options.borders;
  if (options.columnSpan) props.columnSpan = options.columnSpan;
  return new TableCell(props);
}

function table(rows, opts) {
  const options = opts || {};
  const t = {
    rows: rows,
    width: { size: options.width === undefined ? 100 : options.width, type: options.widthType || WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    visuallyRightToLeft: true,
    borders: options.borders || NO_BORDERS
  };
  if (options.margins) t.margins = options.margins;
  return new Table(t);
}

function imageNodes(image, availableWidthPx, maxHeightPx, keepNext) {
  if (!image) return [];
  const data = examImages.readStoredImage(image);
  if (!data) return [];
  const naturalWidth = n(image.width);
  const naturalHeight = n(image.height);
  if (!naturalWidth || !naturalHeight) return [];

  const widthPercent = Math.min(85, Math.max(30, Number(image.widthPercent) || 55));
  let width = Math.min(availableWidthPx, Math.round(availableWidthPx * widthPercent / 100));
  let height = Math.round(width * naturalHeight / naturalWidth);
  if (maxHeightPx && height > maxHeightPx) {
    height = maxHeightPx;
    width = Math.round(height * naturalWidth / naturalHeight);
  }
  if (width > availableWidthPx) {
    width = availableWidthPx;
    height = Math.round(width * naturalHeight / naturalWidth);
  }
  if (width < 1 || height < 1) return [];

  const imageRun = new ImageRun({
    type: image.mime === 'image/jpeg' ? 'jpg' : 'png',
    data: data,
    transformation: { width: width, height: height },
    altText: {
      name: 'صورة توضيحية',
      title: image.caption || image.description || '',
      description: image.description || image.caption || ''
    }
  });

  const nodes = [];
  nodes.push(paragraph([imageRun], {
    align: AlignmentType.CENTER,
    before: 50,
    after: 25,
    line: 240,
    keepNext: !!keepNext
  }));
  if (image.caption) {
    nodes.push(paragraph(image.caption, {
      align: AlignmentType.CENTER,
      size: SIZES.caption,
      before: 0,
      after: 15,
      keepNext: !!keepNext
    }));
  }
  if (image.attribution) {
    const hasArabic = /[\u0600-\u06FF]/.test(image.attribution);
    nodes.push(paragraph(image.attribution, {
      align: AlignmentType.CENTER,
      size: SIZES.source,
      color: '555555',
      before: 0,
      after: 50,
      keepNext: !!keepNext,
      rtl: hasArabic,
      bidirectional: hasArabic
    }));
  }
  return nodes;
}

function itemImageNodes(item, availableWidthPx) {
  if (!item || !item.image) return { above: [], below: [] };
  const nodes = imageNodes(item.image, availableWidthPx, MAX_IMAGE_HEIGHT_PX, false);
  if (!nodes.length) return { above: [], below: [] };
  if (item.image.placement === 'below') return { above: [], below: nodes };
  return { above: nodes, below: [] };
}

function gradeText(value) {
  return String(value === undefined || value === null ? '' : value).replace(/^الصف\s+/, '').trim();
}

function titleText(exam, meta) {
  const type = exam.examType || 'الاختبار النهائي';
  return type + ' لمبحث ' + meta.subject + ' — الصف ' + gradeText(meta.grade);
}

function schoolYearText(value) {
  const raw = String(value || '').trim().replace(/\s*م\s*$/, '');
  return raw || '................';
}

function makeRunningHeader(exam, meta) {
  const text = 'اختبار مبحث ' + meta.subject + ' — الصف ' + gradeText(meta.grade) + ' — مدرسة ' + meta.school;
  return new Header({
    children: [
      paragraph(text, {
        align: AlignmentType.CENTER,
        size: SIZES.footer,
        bold: true,
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' } }
      })
    ]
  });
}

function makeFooter(meta) {
  const pageCell = cell([
    paragraph([
      run('الصفحة (', { size: SIZES.footer, bold: true }),
      fieldRun(PageNumber.CURRENT, { size: SIZES.footer, bold: true }),
      run(') من (', { size: SIZES.footer, bold: true }),
      fieldRun(PageNumber.TOTAL_PAGES, { size: SIZES.footer, bold: true }),
      run(')', { size: SIZES.footer, bold: true })
    ], { align: AlignmentType.CENTER, size: SIZES.footer, bold: true })
  ], { width: 42, margins: { top: 60, bottom: 20, left: 40, right: 40 } });

  const subjectCell = cell([
    paragraph('مبحث: ' + meta.subject + ' — الصف: ' + gradeText(meta.grade), {
      size: SIZES.footer,
      bold: true
    })
  ], { width: 58, margins: { top: 60, bottom: 20, left: 40, right: 40 } });

  return new Footer({
    children: [
      table([new TableRow({ cantSplit: true, children: [subjectCell, pageCell] })], {
        borders: {
          top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
          bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE
        }
      }),
      paragraph('اسم المعلم: ' + (meta.teacherName || '................'), {
        align: AlignmentType.CENTER,
        size: SIZES.footer,
        bold: true,
        before: 30
      })
    ]
  });
}

function buildScoreBox(finalMark) {
  const blank = cell([new Paragraph({ children: [], spacing: { before: 0, after: 0 } })], {
    width: 100,
    valign: VerticalAlignTable.CENTER,
    margins: { top: 40, bottom: 40, left: 20, right: 20 }
  });
  const mark = cell([
    paragraph(String(finalMark), { align: AlignmentType.CENTER, size: 28, bold: true })
  ], { width: 100, valign: VerticalAlignTable.CENTER, margins: { top: 40, bottom: 40, left: 20, right: 20 } });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    visuallyRightToLeft: true,
    borders: ALL_BORDERS,
    rows: [
      new TableRow({ height: { value: 420, rule: HeightRule.EXACT }, cantSplit: true, children: [blank] }),
      new TableRow({ height: { value: 420, rule: HeightRule.EXACT }, cantSplit: true, children: [mark] })
    ]
  });
}

function headerTable(exam, meta) {
  const centerLines = [
    paragraph('المملكة الأردنية الهاشمية', { align: AlignmentType.CENTER, size: SIZES.header, bold: true }),
    paragraph('وزارة التربية والتعليم و تنمية الموارد البشرية', { align: AlignmentType.CENTER, size: SIZES.header, bold: true }),
    paragraph('مديرية التربية والتعليم للواء ' + meta.directorate, { align: AlignmentType.CENTER, size: SIZES.header, bold: true }),
    paragraph('مدرسة ' + meta.school, { align: AlignmentType.CENTER, size: SIZES.header, bold: true }),
    paragraph(titleText(exam, meta), { align: AlignmentType.CENTER, size: SIZES.title, bold: true }),
    paragraph('للعام الدراسي ' + schoolYearText(exam.schoolYear) + ' م', { align: AlignmentType.CENTER, size: SIZES.header, bold: true })
  ];
  if (exam.term) {
    centerLines.push(paragraph('الفصل الدراسي: ' + exam.term, { align: AlignmentType.CENTER, size: SIZES.header, bold: true }));
  }

  const balanceCell = cell([paragraph('', { size: 2 })], {
    width: 12,
    valign: VerticalAlignTable.TOP,
    margins: { top: 0, bottom: 0, left: 0, right: 0 }
  });
  const middleCell = cell(centerLines, {
    width: 76,
    valign: VerticalAlignTable.TOP,
    margins: { top: 0, bottom: 0, left: 30, right: 30 }
  });
  const scoreCell = cell([buildScoreBox(meta.finalMark)], {
    width: 12,
    valign: VerticalAlignTable.TOP,
    margins: { top: 0, bottom: 0, left: 0, right: 0 }
  });

  return table([new TableRow({ cantSplit: true, children: [balanceCell, middleCell, scoreCell] })], {
    borders: NO_BORDERS
  });
}

function metaTable(exam, meta) {
  const dateText = exam.date ? exam.date : '................ / ................ / ................ م';
  const studentCell = cell([
    paragraph('اسم الطالب: ..............................................................', {
      size: SIZES.header,
      bold: true
    })
  ], { width: 58, margins: { top: 40, bottom: 10, left: 20, right: 20 } });

  const classCell = cell([
    paragraph('الصف والشعبة: ' + gradeText(meta.grade) + ' (     )', {
      size: SIZES.header,
      bold: true
    })
  ], { width: 42, margins: { top: 40, bottom: 10, left: 20, right: 20 } });

  const dateCell = cell([
    paragraph('اليوم والتاريخ: ' + dateText, { size: SIZES.header, bold: true })
  ], { width: 58, margins: { top: 10, bottom: 30, left: 20, right: 20 } });

  const durationCell = cell([
    paragraph('مدة الامتحان: ' + (exam.duration || 'ساعة واحدة'), { size: SIZES.header, bold: true })
  ], { width: 42, margins: { top: 10, bottom: 30, left: 20, right: 20 } });

  return table([
    new TableRow({ cantSplit: true, children: [studentCell, classCell] }),
    new TableRow({ cantSplit: true, children: [dateCell, durationCell] })
  ], { borders: NO_BORDERS });
}

function makeBarRow(leftText, rightText, fill) {
  const leftCell = cell([
    paragraph(leftText, { size: SIZES.section, bold: true, keepNext: true })
  ], {
    width: 74,
    fill: fill,
    borders: ALL_BORDERS,
    margins: { top: 40, bottom: 40, left: 60, right: 60 }
  });

  const rightCell = cell([
    paragraph(rightText, { align: AlignmentType.CENTER, size: SIZES.table, bold: true, keepNext: true })
  ], {
    width: 26,
    fill: fill,
    borders: ALL_BORDERS,
    margins: { top: 40, bottom: 40, left: 40, right: 40 }
  });

  return new TableRow({ keepNext: true, cantSplit: true, children: [leftCell, rightCell] });
}

function barTable(leftText, rightText, fill) {
  return table([makeBarRow(leftText, rightText, fill)], {
    borders: ALL_BORDERS
  });
}

function keepNextSpacer(size) {
  return new Paragraph({
    keepNext: true,
    spacing: { before: 0, after: 0, line: 20 },
    children: [new TextRun({ text: ' ', size: size || 2 })]
  });
}

function markRowText(total, perQuestion, perLabel) {
  return '(' + markPhrase(total) + ' / ' + markPhrase(perQuestion) + ' لكل ' + perLabel + ')';
}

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

function sectionCount(section) {
  if (section.type === 'matching') return section.pairs.length;
  return section.items.length;
}

function sectionMarksTotal(section) {
  return sectionCount(section) * (Number(section.marksPerQuestion) || 0);
}

function isOfficialDefaultShape(sections) {
  const official = examPrompt.OFFICIAL_SECTION_TYPES;
  return Array.isArray(sections) &&
    sections.length === official.length &&
    official.every(function (type, index) { return sections[index].type === type; });
}

function sectionHeading(section, index) {
  return 'السؤال ' + examPrompt.sectionOrdinal(index) + ': ' + section.instruction;
}

function answerHeading(section, index) {
  return 'السؤال ' + examPrompt.sectionOrdinal(index) + ': إجابات ' + examPrompt.typeLabel(section.type);
}

function buildMcqTable(items) {
  const rows = items.map(function (item, index) {
    const optionColumns = Math.min(4, item.options.length);
    const optionRows = [];

    for (let start = 0; start < item.options.length; start += optionColumns) {
      const optionCells = item.options.slice(start, start + optionColumns).map(function (option, offset) {
        const optionIndex = start + offset;
        const letter = LETTERS[optionIndex] || String(optionIndex + 1);
        return cell([
          paragraph([
            run(letter + '. ', { size: SIZES.option, bold: true }),
            run(option, { size: SIZES.option })
          ], { after: 0, line: 240 })
        ], {
          width: 100 / optionColumns,
          valign: VerticalAlignTable.TOP,
          margins: { top: 20, bottom: 20, left: 30, right: 30 }
        });
      });

      while (optionCells.length < optionColumns) {
        optionCells.push(cell([
          paragraph('', { size: SIZES.option })
        ], {
          width: 100 / optionColumns,
          valign: VerticalAlignTable.TOP,
          margins: { top: 20, bottom: 20, left: 30, right: 30 }
        }));
      }

      optionRows.push(new TableRow({ cantSplit: true, children: optionCells }));
    }

    const optionsTable = table(optionRows, { borders: NO_BORDERS });
    const images = itemImageNodes(item, CONTENT_WIDTH_PX);

    return new TableRow({
      cantSplit: true,
      children: [
        cell([
          ...images.above,
          paragraph(String(index + 1) + '. ' + item.question, {
            size: SIZES.stem,
            bold: true,
            after: 30,
            keepLines: true
          }),
          ...images.below,
          optionsTable
        ], {
          margins: { top: 50, bottom: 50, left: 0, right: 0 }
        })
      ]
    });
  });

  return table(rows, { borders: NO_BORDERS });
}

function buildChartBlock(section) {
  const chart = section.chart;
  const chartOptions = {
    type: 'column',
    title: chart.title || 'الرسم البياني',
    categories: chart.labels,
    series: [{
      name: 'القيم',
      values: chart.values,
      color: '4B5563'
    }],
    legend: false,
    dataLabels: { value: true },
    transformation: { width: 520, height: 210 }
  };
  if (chart.unit) {
    chartOptions.valueAxis = { title: chart.unit };
  }

  const chartParagraph = paragraph([new ChartRun(chartOptions)], {
    align: AlignmentType.CENTER,
    before: 40,
    after: 70,
    keepNext: true
  });

  const questionRows = section.items.map(function (item, index) {
    const images = itemImageNodes(item, CHART_IMAGE_WIDTH_PX);
    return new TableRow({
      cantSplit: true,
      children: [
        cell([
          ...images.above,
          paragraph(String(index + 1) + '. ' + item.question, {
            size: SIZES.table,
            keepLines: true,
            after: 0
          }),
          ...images.below
        ], { width: 73, valign: VerticalAlignTable.TOP, margins: { top: 30, bottom: 30, left: 0, right: 80 } }),
        cell([
          new Paragraph({
            children: [new TextRun({ text: ' ', rightToLeft: true, font: FONT, size: SIZES.table })],
            spacing: { before: 100, after: 0 },
            border: { bottom: DOTTED }
          })
        ], { width: 27, valign: VerticalAlignTable.BOTTOM, margins: { top: 30, bottom: 30, left: 20, right: 0 } })
      ]
    });
  });

  return [chartParagraph, table(questionRows, { borders: NO_BORDERS })];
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

function buildMatchingTable(section) {
  const order = rightOrderFor(section);
  const headerRow = new TableRow({
    tableHeader: true,
    keepNext: true,
    cantSplit: true,
    children: [
      cell([paragraph('العمود (أ)', { align: AlignmentType.CENTER, size: SIZES.table, bold: true })], { width: 38, fill: 'F0F0F0' }),
      cell([paragraph('الإجابة', { align: AlignmentType.CENTER, size: SIZES.table, bold: true })], { width: 12, fill: 'F0F0F0' }),
      cell([paragraph('العمود (ب)', { align: AlignmentType.CENTER, size: SIZES.table, bold: true })], { width: 50, fill: 'F0F0F0' })
    ]
  });

  const rows = [headerRow];
  section.pairs.forEach(function (pair, leftIndex) {
    const displayPosition = order.indexOf(leftIndex);
    const letter = LETTERS[displayPosition] || String(displayPosition + 1);
    rows.push(new TableRow({
      cantSplit: true,
      children: [
        cell([paragraph(String(leftIndex + 1) + '. ' + pair.left, { size: SIZES.table })], { width: 38, valign: VerticalAlignTable.TOP }),
        cell([paragraph('', { size: SIZES.table })], { width: 12, valign: VerticalAlignTable.CENTER }),
        cell([paragraph(letter + ') ' + pair.right, { size: SIZES.table })], { width: 50, valign: VerticalAlignTable.TOP })
      ]
    }));
  });

  return table(rows, { borders: ALL_BORDERS });
}

function buildTrueFalseTable(items) {
  const headerRow = new TableRow({
    tableHeader: true,
    keepNext: true,
    cantSplit: true,
    children: [
      cell([paragraph('الرقم', { align: AlignmentType.CENTER, size: SIZES.table, bold: true })], { width: 8, fill: 'F0F0F0' }),
      cell([paragraph('العبارة', { align: AlignmentType.CENTER, size: SIZES.table, bold: true })], { width: 78, fill: 'F0F0F0' }),
      cell([paragraph('الإشارة', { align: AlignmentType.CENTER, size: SIZES.table, bold: true })], { width: 14, fill: 'F0F0F0' })
    ]
  });

  const rows = [headerRow];
  items.forEach(function (item, index) {
    const images = itemImageNodes(item, TF_IMAGE_WIDTH_PX);
    rows.push(new TableRow({
      cantSplit: true,
      children: [
        cell([paragraph(String(index + 1), { align: AlignmentType.CENTER, size: SIZES.table })], { width: 8 }),
        cell([
          ...images.above,
          paragraph(item.statement, { size: SIZES.table }),
          ...images.below
        ], { width: 78, valign: VerticalAlignTable.TOP }),
        cell([paragraph('', { size: SIZES.table })], { width: 14 })
      ]
    }));
  });

  return table(rows, { borders: ALL_BORDERS });
}

function buildFillBlankTable(items) {
  const headerRow = new TableRow({
    tableHeader: true,
    keepNext: true,
    cantSplit: true,
    children: [
      cell([paragraph('الرقم', { align: AlignmentType.CENTER, size: SIZES.table, bold: true })], { width: 8, fill: 'F0F0F0' }),
      cell([paragraph('العبارة', { align: AlignmentType.CENTER, size: SIZES.table, bold: true })], { width: 92, fill: 'F0F0F0' })
    ]
  });

  const rows = [headerRow];
  items.forEach(function (item, index) {
    const images = itemImageNodes(item, FILL_IMAGE_WIDTH_PX);
    rows.push(new TableRow({
      cantSplit: true,
      children: [
        cell([paragraph(String(index + 1), { align: AlignmentType.CENTER, size: SIZES.table })], { width: 8 }),
        cell([
          ...images.above,
          paragraph(item.statement, { size: SIZES.table }),
          ...images.below
        ], { width: 92, valign: VerticalAlignTable.TOP })
      ]
    }));
  });

  return table(rows, { borders: ALL_BORDERS });
}

function answerLineParagraph() {
  return new Paragraph({
    children: [new TextRun({ text: ' ', rightToLeft: true, font: FONT, size: SIZES.table })],
    spacing: { before: 110, after: 0 },
    border: { bottom: DOTTED }
  });
}

function answerLineSpacer() {
  return new Paragraph({
    spacing: { before: 0, after: 0, line: 20 },
    children: [new TextRun({ text: ' ', size: 2 })]
  });
}

function buildWrittenTable(items) {
  const rows = items.map(function (item, index) {
    const images = itemImageNodes(item, CONTENT_WIDTH_PX);
    const children = [
      ...images.above,
      paragraph(String(index + 1) + '. ' + item.question, {
        size: SIZES.stem,
        bold: true,
        after: 30,
        keepLines: true,
        keepNext: true
      }),
      ...images.below
    ];
    const lineCount = Math.max(1, Number(item.answerLines) || 2);
    for (let i = 0; i < lineCount; i += 1) {
      children.push(answerLineParagraph());
      if (i < lineCount - 1) children.push(answerLineSpacer());
    }

    return new TableRow({
      cantSplit: true,
      children: [
        cell(children, { margins: { top: 50, bottom: 50, left: 0, right: 0 } })
      ]
    });
  });

  return table(rows, { borders: NO_BORDERS });
}

function buildOrderingTable(section) {
  const rows = section.items.map(function (item, index) {
    const order = Array.isArray(item.displayOrder) && item.displayOrder.length === item.statements.length
      ? item.displayOrder
      : item.statements.map(function (_, statementIndex) { return statementIndex; });

    const innerRows = [
      new TableRow({
        tableHeader: true,
        keepNext: true,
        cantSplit: true,
        children: [
          cell([paragraph('الترتيب', { align: AlignmentType.CENTER, size: SIZES.table, bold: true })], { width: 12, fill: 'F0F0F0' }),
          cell([paragraph('العبارة', { align: AlignmentType.CENTER, size: SIZES.table, bold: true })], { width: 88, fill: 'F0F0F0' })
        ]
      })
    ];

    order.forEach(function (statementIndex) {
      innerRows.push(new TableRow({
        cantSplit: true,
        children: [
          cell([paragraph('', { size: SIZES.table })], { width: 12 }),
          cell([paragraph(item.statements[statementIndex] || '', { size: SIZES.table })], { width: 88, valign: VerticalAlignTable.TOP })
        ]
      }));
    });

    const images = itemImageNodes(item, CONTENT_WIDTH_PX);
    return new TableRow({
      cantSplit: true,
      children: [
        cell([
          ...images.above,
          paragraph(String(index + 1) + '. ' + item.question, {
            size: SIZES.stem,
            bold: true,
            after: 30,
            keepLines: true,
            keepNext: true
          }),
          ...images.below,
          table(innerRows, { borders: ALL_BORDERS })
        ], { margins: { top: 50, bottom: 50, left: 0, right: 0 } })
      ]
    });
  });

  return table(rows, { borders: NO_BORDERS });
}

function buildPassageBlock(passage) {
  const lines = String(passage || '').split(/\r?\n/);
  const paragraphs = lines.map(function (line) {
    return paragraph(line, { size: SIZES.table, after: 20 });
  });
  if (paragraphs.length) {
    paragraphs[paragraphs.length - 1] = paragraph(lines[lines.length - 1], {
      size: SIZES.table,
      after: 20,
      keepNext: true
    });
  }
  return table([
    new TableRow({
      cantSplit: true,
      children: [
        cell(paragraphs, {
          fill: 'F7F7F7',
          valign: VerticalAlignTable.TOP,
          margins: { top: 60, bottom: 60, left: 80, right: 80 }
        })
      ]
    })
  ], { borders: ALL_BORDERS });
}

function buildSectionNodes(section, index) {
  const content = [spacer(4)];
  const sectionImages = imageNodes(section.image, CONTENT_WIDTH_PX, MAX_IMAGE_HEIGHT_PX, true);
  const sectionImageBelow = section.image && section.image.placement === 'below';

  if (sectionImages.length && !sectionImageBelow) content.push(...sectionImages);

  if (section.passage) {
    content.push(buildPassageBlock(section.passage));
    content.push(spacer(4));
  }

  if (sectionImages.length && sectionImageBelow) content.push(...sectionImages);

  if (section.type === 'mcq') {
    content.push(buildMcqTable(section.items));
  } else if (section.type === 'trueFalse') {
    content.push(buildTrueFalseTable(section.items));
  } else if (section.type === 'fillBlank') {
    content.push(buildFillBlankTable(section.items));
  } else if (section.type === 'shortAnswer' || section.type === 'essay') {
    content.push(buildWrittenTable(section.items));
  } else if (section.type === 'matching') {
    content.push(buildMatchingTable(section));
  } else if (section.type === 'chart') {
    buildChartBlock(section).forEach(function (node) { content.push(node); });
  } else if (section.type === 'ordering') {
    content.push(buildOrderingTable(section));
  }

  const barRow = makeBarRow(
    sectionHeading(section, index),
    markRowText(sectionMarksTotal(section), section.marksPerQuestion, SECTION_PER_LABELS[section.type] || 'سؤال'),
    'E5E5E5'
  );
  const compactSection = (section.type === 'matching' && section.pairs.length <= 8) ||
    ((section.type === 'trueFalse' || section.type === 'fillBlank') && section.items.length <= 8);
  const contentRow = new TableRow({
    cantSplit: compactSection,
    children: [
      cell(content, {
        columnSpan: 2,
        valign: VerticalAlignTable.TOP,
        margins: { top: 0, bottom: 0, left: 0, right: 0 }
      })
    ]
  });

  return [
    table([barRow, contentRow], { borders: NO_BORDERS }),
    spacer(6)
  ];
}

function answerKeyTable(headers, rows, widths, allowSplit) {
  const headerRow = new TableRow({
    tableHeader: true,
    keepNext: true,
    cantSplit: true,
    children: headers.map(function (text, index) {
      return cell([paragraph(text, { align: AlignmentType.CENTER, size: SIZES.table, bold: true })], {
        width: widths[index],
        fill: 'F0F0F0'
      });
    })
  });

  const bodyRows = rows.map(function (values) {
    return new TableRow({
      cantSplit: !allowSplit,
      children: values.map(function (text, index) {
        return cell([paragraph(text, { size: SIZES.table })], {
          width: widths[index],
          valign: VerticalAlignTable.TOP
        });
      })
    });
  });

  return table([headerRow].concat(bodyRows), { borders: ALL_BORDERS });
}

function buildAnswerKey(exam) {
  const out = [];

  exam.sections.forEach(function (section, index) {
    if (index > 0) out.push(spacer(4));
    out.push(barTable(answerHeading(section, index), markPhrase(sectionMarksTotal(section)), 'E5E5E5'));

    if (section.type === 'mcq') {
      const rows = section.items.map(function (item, itemIndex) {
        const letter = LETTERS[item.correctIndex] || String(item.correctIndex + 1);
        return [String(itemIndex + 1), letter + ') ' + item.options[item.correctIndex]];
      });
      out.push(answerKeyTable(['رقم السؤال', 'الإجابة الصحيحة'], rows, [18, 82]));
    } else if (section.type === 'trueFalse') {
      const rows = section.items.map(function (item, itemIndex) {
        return [String(itemIndex + 1), item.answer ? '✓' : '✗'];
      });
      out.push(answerKeyTable(['رقم العبارة', 'الإجابة'], rows, [18, 82]));
    } else if (section.type === 'fillBlank') {
      const rows = section.items.map(function (item, itemIndex) {
        return [String(itemIndex + 1), item.answer];
      });
      out.push(answerKeyTable(['رقم الفقرة', 'الإجابة'], rows, [18, 82]));
    } else if (section.type === 'shortAnswer' || section.type === 'essay') {
      const rows = section.items.map(function (item, itemIndex) {
        return [String(itemIndex + 1), item.answer];
      });
      out.push(answerKeyTable(['رقم السؤال', 'الإجابة'], rows, [14, 86], true));
    } else if (section.type === 'matching') {
      const order = rightOrderFor(section);
      const rows = section.pairs.map(function (pair, leftIndex) {
        const position = order.indexOf(leftIndex);
        const letter = LETTERS[position] || String(position + 1);
        return [String(leftIndex + 1), letter + ') ' + pair.right];
      });
      out.push(answerKeyTable(['رقم الفقرة', 'الإجابة الصحيحة'], rows, [18, 82]));
    } else if (section.type === 'chart') {
      const rows = section.items.map(function (item, itemIndex) {
        return [String(itemIndex + 1), item.answer || '—'];
      });
      out.push(answerKeyTable(['رقم السؤال', 'الإجابة'], rows, [18, 82]));
    } else if (section.type === 'ordering') {
      const rows = section.items.map(function (item, itemIndex) {
        const sequence = item.statements.map(function (statement, statementIndex) {
          return (statementIndex + 1) + ') ' + statement;
        }).join('  —  ');
        return [String(itemIndex + 1), sequence];
      });
      out.push(answerKeyTable(['رقم السؤال', 'الترتيب الصحيح'], rows, [14, 86], true));
    }
  });

  return out;
}

function buildExamDocument(exam) {
  const meta = exam.meta;
  const sections = exam.sections || [];
  const children = [];

  children.push(headerTable(exam, meta));
  children.push(metaTable(exam, meta));
  children.push(table([new TableRow({
    cantSplit: true,
    children: [
      cell([
        paragraph('ملحوظة: أجب عن جميع الأسئلة.', {
          size: SIZES.section,
          bold: true
        })
      ], { width: 70, fill: 'F2F2F2' }),
      cell([
        paragraph('العلامة النهائية: (' + fmt(meta.finalMark) + ' علامة)', {
          align: AlignmentType.CENTER,
          size: SIZES.table,
          bold: true
        })
      ], { width: 30, fill: 'F2F2F2' })
    ]
  })], { borders: ALL_BORDERS }));
  children.push(spacer(4));

  sections.forEach(function (section, index) {
    // Preserve the two-page look of the official four-section template. Custom
    // section structures flow naturally so the document stays flexible.
    if (index === 1 && isOfficialDefaultShape(sections)) children.push(pageBreakSpacer());
    buildSectionNodes(section, index).forEach(function (node) { children.push(node); });
  });

  children.push(paragraph('انتهت الأسئلة — مع تمنياتنا لكم بالتوفيق والنجاح', {
    align: AlignmentType.CENTER,
    size: SIZES.section,
    bold: true,
    before: 40,
    after: 30
  }));
  children.push(paragraph('معلم المادة: ' + (exam.teacherName || '................'), {
    align: AlignmentType.CENTER,
    size: SIZES.table,
    bold: true
  }));

  if (exam.includeAnswerKey) {
    children.push(paragraph('مفتاح الإجابة', {
      align: AlignmentType.CENTER,
      size: SIZES.answerKeyTitle,
      bold: true,
      pageBreakBefore: true,
      after: 60
    }));
    children.push(paragraph('نموذج إجابة — لا يعرض للطلاب', {
      align: AlignmentType.CENTER,
      size: SIZES.table,
      bold: true,
      after: 80
    }));
    buildAnswerKey(exam).forEach(function (node) { children.push(node); });
  }

  const docTitle = titleText(exam, meta);
  const styles = {
    default: {
      document: {
        run: { font: FONT, size: SIZES.stem },
        paragraph: { spacing: { after: 0, line: 240 } }
      }
    }
  };

  return new Document({
    creator: 'منهاج',
    title: docTitle,
    description: 'اختبار رسمي جاهز للطباعة',
    styles: styles,
    sections: [{
      properties: {
        titlePage: true,
        visuallyRightToLeft: true,
        page: {
          size: { width: PAGE_WIDTH, height: PAGE_HEIGHT },
          margin: {
            top: PAGE_MARGIN,
            right: PAGE_MARGIN,
            bottom: PAGE_MARGIN + 180,
            left: PAGE_MARGIN,
            header: HEADER_DISTANCE,
            footer: FOOTER_DISTANCE,
            gutter: 0
          }
        }
      },
      headers: {
        default: makeRunningHeader(exam, meta),
        first: new Header({ children: [new Paragraph('')] })
      },
      footers: {
        default: makeFooter(meta),
        first: makeFooter(meta)
      },
      children: children
    }]
  });
}

async function buildExamDocx(exam) {
  const document = buildExamDocument(exam);
  return Packer.toBuffer(document);
}

function examDisplayTitle(exam) {
  return titleText(exam, exam.meta);
}

module.exports = {
  buildExamDocx: buildExamDocx,
  buildExamDocument: buildExamDocument,
  examDisplayTitle: examDisplayTitle
};
