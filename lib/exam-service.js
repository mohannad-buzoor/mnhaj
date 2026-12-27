/* =========================================================
   منهاج — خدمة توليد الاختبارات
   DeepSeek API + التحقق من بيانات الاختبار.
   ========================================================= */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const examPrompt = require('../assets/js/exam-prompt.js');
const deepseek = require('./deepseek');
const examImages = require('./exam-images');

const SUPPORTED_TYPES = examPrompt.SECTION_TYPES;
const MAX_SECTIONS = 20;
const MAX_IMAGES = 6;

class ExamError extends Error {
  constructor(message, code, status) {
    super(message);
    this.name = 'ExamError';
    this.code = code || 'EXAM_ERROR';
    this.status = status || 400;
  }
}

function cleanText(value, maxLength) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength || 500);
}

function cleanLongText(value, maxLength) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLength || 4000);
}

function displayTitle(examType, meta) {
  const type = cleanText(examType, 120) || 'الاختبار النهائي';
  const grade = String(meta.grade || '').replace(/^الصف\s+/, '').trim();
  return type + ' لمبحث ' + meta.subject + ' — الصف ' + grade;
}

function normalizeDigits(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); })
    .replace(/[۰-۹]/g, function (d) { return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)); });
}

function toFiniteNumber(value) {
  const n = Number(normalizeDigits(value));
  return Number.isFinite(n) ? n : NaN;
}

function toBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1') return true;
  if (value === 0 || value === '0') return false;
  const text = cleanText(value, 20).toLowerCase();
  if (text === 'true' || text === 'yes' || text === 'صح' || text === 'نعم') return true;
  if (text === 'false' || text === 'no' || text === 'خطأ' || text === 'لا') return false;
  return false;
}

function normalizeTerm(value) {
  return examPrompt.normalizeTerm(value);
}

function normalizeInput(input, options) {
  const data = input && typeof input === 'object' ? input : {};
  const opts = options || {};
  const requireIdentity = opts.requireIdentity !== false;
  const subject = cleanText(data.subject, 120);
  const grade = examPrompt.cleanGrade(data.grade);
  const teacherName = cleanText(data.teacherName, 120);
  const term = normalizeTerm(data.term || '');
  const includedContent = cleanLongText(data.includedContent, 2000);
  const school = cleanText(data.school, 160);
  const directorate = cleanText(data.directorate, 160);
  const finalMark = toFiniteNumber(data.finalMark);
  const conditions = cleanLongText(data.conditions, 6000);

  if (!subject) throw new ExamError('يرجى اختيار المبحث.', 'INVALID_INPUT', 400);
  if (!grade) throw new ExamError('يرجى اختيار الصف.', 'INVALID_INPUT', 400);
  if (!examPrompt.isValidGrade(grade)) {
    throw new ExamError('يرجى اختيار الصف من القائمة (من الأول إلى الثاني عشر).', 'INVALID_INPUT', 400);
  }
  if (requireIdentity && !teacherName) throw new ExamError('يرجى إدخال اسم المعلم.', 'INVALID_INPUT', 400);
  if (requireIdentity && !term) throw new ExamError('يرجى اختيار الفصل الدراسي (الأول أو الثاني).', 'INVALID_INPUT', 400);
  if (term && !examPrompt.isValidTerm(term)) {
    throw new ExamError('الفصل الدراسي غير صالح؛ اختر الأول أو الثاني.', 'INVALID_INPUT', 400);
  }
  if (requireIdentity) {
    const allowedSubjects = examPrompt.subjectsForGrade(grade);
    if (allowedSubjects.length && allowedSubjects.indexOf(subject) === -1) {
      throw new ExamError('المبحث المختار لا يتبع الصف «' + grade + '». اختر مبحثًا من قائمة مباحث الصف.', 'INVALID_INPUT', 400);
    }
  }
  if (!school) throw new ExamError('يرجى إدخال اسم المدرسة.', 'INVALID_INPUT', 400);
  if (!directorate) throw new ExamError('يرجى إدخال مديرية التربية والتعليم / اللواء.', 'INVALID_INPUT', 400);
  if (!Number.isFinite(finalMark) || finalMark < 1 || finalMark > 1000) {
    throw new ExamError('العلامة النهائية غير صالحة؛ يجب أن تكون رقمًا بين 1 و1000.', 'INVALID_INPUT', 400);
  }

  return {
    teacherName: teacherName,
    subject: subject,
    grade: grade,
    term: term,
    includedContent: includedContent,
    school: school,
    directorate: directorate,
    finalMark: finalMark,
    conditions: conditions
  };
}

function requireString(value, fieldLabel, maxLength) {
  const text = cleanText(value, maxLength || 500);
  if (!text) throw new ExamError('محتوى ناقص: ' + fieldLabel + '.', 'INVALID_EXAM', 422);
  return text;
}

function requirePositiveMark(value, fieldLabel) {
  const n = toFiniteNumber(value);
  if (!Number.isFinite(n) || n <= 0 || n > 1000) {
    throw new ExamError('توزيع العلامات غير صالح في: ' + fieldLabel + '.', 'INVALID_EXAM', 422);
  }
  return n;
}

function normalizedTextList(value, fieldLabel, minCount, maxCount, maxLength) {
  if (!Array.isArray(value)) throw new ExamError('محتوى ناقص: ' + fieldLabel + '.', 'INVALID_EXAM', 422);
  if (value.length < minCount || value.length > maxCount) {
    throw new ExamError('عدد العناصر غير مناسب في: ' + fieldLabel + '.', 'INVALID_EXAM', 422);
  }
  return value.map(function (item) {
    const text = cleanText(item, maxLength || 200);
    if (!text) throw new ExamError('عنصر فارغ في: ' + fieldLabel + '.', 'INVALID_EXAM', 422);
    return text;
  });
}

function stripChoicePrefix(text) {
  return String(text || '').replace(/^\s*[أ-يA-Da-d]\s*[-.)]\s*/, '').trim() || String(text || '').trim();
}

function numericOptionValue(text) {
  const value = normalizeDigits(String(text || '')).trim();
  const fraction = value.match(/^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)$/);
  if (fraction) {
    const numerator = Number(fraction[1]);
    const denominator = Number(fraction[2]);
    if (Number.isFinite(numerator) && Number.isFinite(denominator) && denominator !== 0) return numerator / denominator;
    return null;
  }
  const plain = value.match(/^([+-]?\d+(?:\.\d+)?)$/);
  if (plain) {
    const number = Number(plain[1]);
    return Number.isFinite(number) ? number : null;
  }
  return null;
}

function uniqueList(values) {
  const seen = new Set();
  for (const value of values) {
    const key = value.toLocaleLowerCase('ar');
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

function buildMetaFromInput(input) {
  return {
    teacherName: input.teacherName,
    subject: input.subject,
    grade: input.grade,
    term: input.term,
    includedContent: input.includedContent,
    school: input.school,
    directorate: input.directorate,
    finalMark: input.finalMark,
    conditions: input.conditions
  };
}

function readMetaFromExam(raw) {
  if (!raw || !raw.meta || typeof raw.meta !== 'object') {
    throw new ExamError('بيانات الاختبار غير مكتملة.', 'INVALID_EXAM', 422);
  }
  const meta = Object.assign({}, raw.meta, {
    teacherName: raw.meta.teacherName || raw.teacherName || '',
    term: raw.meta.term || raw.term || '',
    includedContent: raw.meta.includedContent || raw.includedContent || ''
  });
  return normalizeInput(meta, { requireIdentity: false });
}

/* ---------------------------------------------------------
   أنواع الأقسام المسموحة
--------------------------------------------------------- */

function normalizeSectionType(value) {
  const label = cleanText(value, 40);
  if (!label) throw new ExamError('نوع القسم مفقود.', 'INVALID_EXAM', 422);
  if (SUPPORTED_TYPES.indexOf(label) !== -1) return label;

  const key = label.toLowerCase().replace(/[\s_-]+/g, '');
  const aliases = {
    mcq: 'mcq',
    multiplechoice: 'mcq',
    tf: 'trueFalse',
    truefalse: 'trueFalse',
    trueorfalse: 'trueFalse',
    fillblank: 'fillBlank',
    fillintheblank: 'fillBlank',
    fillinblank: 'fillBlank',
    fill: 'fillBlank',
    shortanswer: 'shortAnswer',
    short: 'shortAnswer',
    essay: 'essay',
    longanswer: 'essay',
    matching: 'matching',
    match: 'matching',
    chart: 'chart',
    graph: 'chart',
    ordering: 'ordering',
    order: 'ordering'
  };
  if (aliases[key]) return aliases[key];
  throw new ExamError('نوع القسم غير مدعوم: ' + label + '.', 'INVALID_EXAM', 422);
}

function cleanInstruction(value, type, index) {
  let text = cleanText(value, 600);
  if (!text) return examPrompt.defaultInstruction(type);
  text = text
    .replace(/^\s*السؤال\s+[^:：\-–—]{1,25}\s*[:：\-–—]\s*/u, '')
    .replace(/^\s*السؤال\s*[:：\-–—]\s*/u, '')
    .replace(/^\s*[0-9٠-٩]+\s*[.)\-:]\s*/u, '')
    .trim();
  if (!text) return examPrompt.defaultInstruction(type);
  return text;
}

function sectionCount(section) {
  if (!section || typeof section !== 'object') return 0;
  if (section.type === 'matching') return Array.isArray(section.pairs) ? section.pairs.length : 0;
  return Array.isArray(section.items) ? section.items.length : 0;
}

function sectionTotal(section) {
  return sectionCount(section) * (Number(section && section.marksPerQuestion) || 0);
}

function computeTotals(exam) {
  const sections = (exam && Array.isArray(exam.sections)) ? exam.sections : [];
  const details = sections.map(function (section) {
    return {
      type: section.type,
      count: sectionCount(section),
      marksPerQuestion: section.marksPerQuestion,
      total: sectionTotal(section)
    };
  });
  return {
    sections: details,
    total: details.reduce(function (sum, item) { return sum + item.total; }, 0)
  };
}

function createShuffledOrder(count) {
  const order = [];
  for (let i = 0; i < count; i += 1) order.push(i);
  if (count > 1) {
    for (let i = count - 1; i > 0; i -= 1) {
      const j = crypto.randomInt(i + 1);
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }
    if (order.every(function (value, index) { return value === index; })) {
      const tmp = order[0];
      order[0] = order[1];
      order[1] = tmp;
    }
  }
  return order;
}

function validateRightOrder(value, count) {
  if (!Array.isArray(value) || value.length !== count) return null;
  const order = value.map(function (item) { return Number(item); });
  const allIntegers = order.every(function (n) { return Number.isInteger(n) && n >= 0 && n < count; });
  if (!allIntegers || new Set(order).size !== count) return null;
  if (count > 1 && order.every(function (n, i) { return n === i; })) return null;
  return order;
}

function stripCodeFence(text) {
  let value = String(text || '').trim();
  value = value.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const start = value.indexOf('{');
  const end = value.lastIndexOf('}');
  if (start !== -1 && end > start) value = value.slice(start, end + 1);
  return value;
}

function isImageId(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
}

function normalizeImageSource(value) {
  const raw = cleanText(value, 30).toLowerCase().replace(/[-\s]+/g, '_');
  if (!raw) throw new ExamError('مصدر الصورة مفقود.', 'INVALID_EXAM', 422);
  if (['ai', 'ai_svg', 'svg', 'generated', 'illustration'].indexOf(raw) !== -1) return 'ai';
  if (['internet', 'web', 'online', 'wikimedia'].indexOf(raw) !== -1) return 'internet';
  if (['book', 'textbook', 'pdf', 'curriculum'].indexOf(raw) !== -1) return 'book';
  throw new ExamError('مصدر الصورة غير مدعوم: ' + raw + '.', 'INVALID_EXAM', 422);
}

function normalizeImageSpec(value, label) {
  if (value === undefined || value === null || value === false || value === '') return null;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new ExamError('بيانات الصورة غير صالحة في ' + label + '.', 'INVALID_EXAM', 422);
  }

  const source = normalizeImageSource(value.source);
  let description = cleanText(value.description || value.alt || value.caption || value.query || value.prompt, 800);
  if (!description) {
    throw new ExamError('لا يوجد وصف للصورة المطلوبة في ' + label + '.', 'INVALID_EXAM', 422);
  }

  const query = cleanText(value.query || value.searchQuery || (source !== 'ai' ? description : ''), 400);
  const prompt = cleanText(value.prompt || (source === 'ai' ? description : ''), 2000);
  if (!query && !prompt) {
    throw new ExamError('لا يوجد وصف بحث أو رسم للصورة المطلوبة في ' + label + '.', 'INVALID_EXAM', 422);
  }
  if (source === 'ai' && !prompt) {
    throw new ExamError('وصف الرسم المطلوب لتوليد صورة الذكاء الاصطناعي مفقود في ' + label + '.', 'INVALID_EXAM', 422);
  }

  const image = {
    source: source,
    goal: cleanText(value.goal || value.purpose || value.objective || description, 400),
    description: description,
    query: query,
    prompt: prompt,
    caption: cleanText(value.caption, 220)
  };

  const placement = cleanText(value.placement, 30).toLowerCase();
  image.placement = ['below', 'under', 'bottom', 'أسفل', 'تحت'].indexOf(placement) !== -1 ? 'below' : 'above';

  let widthPercent = toFiniteNumber(value.widthPercent);
  if (!Number.isFinite(widthPercent)) widthPercent = 55;
  image.widthPercent = Math.min(85, Math.max(30, widthPercent));

  const aspect = cleanText(value.aspect, 16);
  if (/^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(aspect)) image.aspect = aspect;
  if (value.bookTitle !== undefined && value.bookTitle !== null && String(value.bookTitle).trim()) {
    image.bookTitle = cleanText(value.bookTitle, 200);
  }

  if (value.id !== undefined && value.id !== null && isImageId(value.id)) {
    const mime = cleanText(value.mime, 40).toLowerCase();
    const width = toFiniteNumber(value.width);
    const height = toFiniteNumber(value.height);
    if ((mime === 'image/png' || mime === 'image/jpeg') && Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0) {
      image.id = String(value.id);
      image.mime = mime;
      image.width = width;
      image.height = height;
      if (value.sourceUsed !== undefined && value.sourceUsed !== null) image.sourceUsed = cleanText(value.sourceUsed, 40);
      if (value.attribution !== undefined && value.attribution !== null) image.attribution = cleanLongText(value.attribution, 1000);
    }
  }

  return image;
}

function normalizeOptionalImage(value, label) {
  if (value === undefined || value === null || value === false || value === '') return null;
  try {
    return normalizeImageSpec(value, label);
  } catch (err) {
    console.warn('[exam] تم تجاهل صورة غير صالحة في ' + label + ': ' + String(err && err.message ? err.message : err));
    return null;
  }
}

function countExamImages(exam) {
  let count = 0;
  (exam.sections || []).forEach(function (section) {
    if (section.image) count += 1;
    (section.items || []).forEach(function (item) {
      if (item.image) count += 1;
    });
  });
  return count;
}

/* ---------------------------------------------------------
   أنواع الأسئلة
--------------------------------------------------------- */

function refineImageQuestion(text, type) {
  let question = cleanText(text, 900);
  if (!question) return question;
  // Remove a descriptive relative clause attached to the figure reference, e.g.
  // "الشكل المجاور الذي يمثل دائرة مقسمة إلى 4 أجزاء...". The figure itself must convey this.
  question = question.replace(/((?:الشكل|الرسم|الصورة|المخطط)\s+المجاور(?:ة)?)\s+(?:الذي|التي)\s+[^.!؟]*[.!؟]/g, '$1. ');
  const sentences = question.split(/(?<=[.!؟])\s+/).filter(Boolean);
  const questionIndex = sentences.findIndex(function (sentence) { return /[؟]\s*$/.test(sentence); });
  if (questionIndex !== -1 && (type === 'mcq' || type === 'shortAnswer' || type === 'essay' || type === 'chart' || type === 'ordering')) {
    const kept = sentences.filter(function (sentence, index) {
      return index === questionIndex || !/[0-9٠-٩]/.test(sentence);
    });
    question = kept.join(' ');
  }
  question = question.replace(/\s+/g, ' ').trim();
  if (question && !/(?:الشكل|الرسم|الصورة|المخطط)\s+المجاور/.test(question)) {
    question = 'انظر إلى الشكل المجاور. ' + question;
  }
  return question;
}

function applyImageIntent(result, source) {
  if (!result || !source || typeof source !== 'object') return result;
  if (source.needsImage === true || source.needsImage === 'true' || source.needsImage === 1 || source.needsImage === '1') {
    result.needsImage = true;
  }
  const goal = cleanText(source.imageGoal || source.image_goal || '', 300);
  if (goal) result.imageGoal = goal;
  return result;
}

function normalizeMcqItems(items, label) {
  if (!Array.isArray(items) || !items.length) {
    throw new ExamError('لم يُرجع النموذج أسئلة اختيار من متعدد في ' + label + '.', 'INVALID_EXAM', 422);
  }
  if (items.length > 60) {
    throw new ExamError('عدد أسئلة الاختيار من متعدد أكبر من الحد المسموح في ' + label + '.', 'INVALID_EXAM', 422);
  }
  return items.map(function (item, index) {
    if (!item || typeof item !== 'object') {
      throw new ExamError('سؤال اختيار من متعدد غير صالح في ' + label + '.', 'INVALID_EXAM', 422);
    }
    const question = requireString(item.question, 'نص سؤال الاختيار من متعدد في ' + label, 700);
    const rawOptions = normalizedTextList(item.options, 'خيارات الاختيار من متعدد في ' + label, 2, 6, 300).map(stripChoicePrefix);
    const rawCorrectIndex = toFiniteNumber(item.correctIndex);
    if (!Number.isInteger(rawCorrectIndex) || rawCorrectIndex < 0 || rawCorrectIndex >= rawOptions.length) {
      throw new ExamError('الإجابة الصحيحة غير صالحة في سؤال الاختيار من متعدد رقم ' + (index + 1) + ' من ' + label + '.', 'INVALID_EXAM', 422);
    }

    // Deduplicate repeated options while preserving the correct answer's position.
    const options = [];
    const optionIndexMap = [];
    const seenOptions = new Map();
    rawOptions.forEach(function (option, optionIndex) {
      const key = option.toLocaleLowerCase('ar');
      if (seenOptions.has(key)) {
        optionIndexMap[optionIndex] = seenOptions.get(key);
        return;
      }
      const uniqueIndex = options.length;
      seenOptions.set(key, uniqueIndex);
      options.push(option);
      optionIndexMap[optionIndex] = uniqueIndex;
    });
    if (options.length < 2) {
      throw new ExamError('عدد خيارات الاختيار من متعدد غير كافٍ في سؤال رقم ' + (index + 1) + ' من ' + label + '.', 'INVALID_EXAM', 422);
    }
    const numericValues = new Map();
    for (const option of options) {
      const value = numericOptionValue(option);
      if (value === null) continue;
      const key = value.toFixed(8);
      if (numericValues.has(key)) {
        throw new ExamError('الخياران «' + numericValues.get(key) + '» و«' + option + '» متكافئان في سؤال رقم ' + (index + 1) + ' من ' + label + '؛ يجب أن تكون الخيارات مختلفة القيم والإجابة الصحيحة واحدة فقط.', 'INVALID_EXAM', 422);
      }
      numericValues.set(key, option);
    }
    const correctIndex = optionIndexMap[rawCorrectIndex];
    const result = applyImageIntent({ question: question, options: options, correctIndex: correctIndex }, item);
    const image = normalizeOptionalImage(item.image, 'صورة سؤال الاختيار من متعدد رقم ' + (index + 1) + ' في ' + label);
    if (image) result.image = image;
    return result;
  });
}

function normalizeTrueFalseItems(items, label) {
  if (!Array.isArray(items) || !items.length) {
    throw new ExamError('لم يُرجع النموذج عبارات صح/خطأ في ' + label + '.', 'INVALID_EXAM', 422);
  }
  if (items.length > 60) {
    throw new ExamError('عدد عبارات صح/خطأ أكبر من الحد المسموح في ' + label + '.', 'INVALID_EXAM', 422);
  }
  return items.map(function (item, index) {
    if (!item || typeof item !== 'object') {
      throw new ExamError('عبارة صح/خطأ غير صالحة في ' + label + '.', 'INVALID_EXAM', 422);
    }
    if (item.answer === undefined || item.answer === null || item.answer === '') {
      throw new ExamError('إجابة عبارة صح/خطأ مفقودة في ' + label + '.', 'INVALID_EXAM', 422);
    }
    const result = applyImageIntent({
      statement: requireString(item.statement, 'نص عبارة صح/خطأ في ' + label, 700),
      answer: toBoolean(item.answer)
    }, item);
    const image = normalizeOptionalImage(item.image, 'صورة عبارة صح/خطأ رقم ' + (index + 1) + ' في ' + label);
    if (image) result.image = image;
    return result;
  });
}

function normalizeFillBlankItems(items, label) {
  if (!Array.isArray(items) || !items.length) {
    throw new ExamError('لم يُرجع النموذج جمل أكمل الفراغ في ' + label + '.', 'INVALID_EXAM', 422);
  }
  if (items.length > 60) {
    throw new ExamError('عدد جمل أكمل الفراغ أكبر من الحد المسموح في ' + label + '.', 'INVALID_EXAM', 422);
  }
  return items.map(function (item, index) {
    if (!item || typeof item !== 'object') {
      throw new ExamError('عبارة أكمل الفراغ غير صالحة في ' + label + '.', 'INVALID_EXAM', 422);
    }
    const statement = requireString(item.statement, 'نص عبارة أكمل الفراغ في ' + label, 700);
    if (!/(?:_{2,}|\.{3,}|…{2,}|\[\s*\])/.test(statement)) {
      throw new ExamError('يجب أن تحتوي عبارة أكمل الفراغ على فراغ واضح مثل ___ في ' + label + '.', 'INVALID_EXAM', 422);
    }
    const result = applyImageIntent({
      statement: statement,
      answer: requireString(item.answer, 'إجابة أكمل الفراغ في ' + label, 400)
    }, item);
    const image = normalizeOptionalImage(item.image, 'صورة عبارة أكمل الفراغ رقم ' + (index + 1) + ' في ' + label);
    if (image) result.image = image;
    return result;
  });
}

function normalizeWrittenItems(items, type, label) {
  if (!Array.isArray(items) || !items.length) {
    throw new ExamError('لم يُرجع النموذج أسئلة في ' + label + '.', 'INVALID_EXAM', 422);
  }
  if (items.length > 40) {
    throw new ExamError('عدد الأسئلة أكبر من الحد المسموح في ' + label + '.', 'INVALID_EXAM', 422);
  }
  return items.map(function (item, index) {
    if (!item || typeof item !== 'object') {
      throw new ExamError('سؤال غير صالح في ' + label + '.', 'INVALID_EXAM', 422);
    }
    let answerLines = type === 'essay' ? 5 : 2;
    if (item.answerLines !== undefined && item.answerLines !== null && item.answerLines !== '') {
      const lines = toFiniteNumber(item.answerLines);
      if (!Number.isInteger(lines) || lines < 1) {
        throw new ExamError('عدد أسطر الإجابة غير صالح في ' + label + '.', 'INVALID_EXAM', 422);
      }
      answerLines = Math.min(10, lines);
    }
    const result = applyImageIntent({
      question: requireString(item.question, 'نص سؤال في ' + label, 900),
      answer: requireString(item.answer, 'نموذج إجابة في ' + label, 3000),
      answerLines: answerLines
    }, item);
    const image = normalizeOptionalImage(item.image, 'صورة سؤال رقم ' + (index + 1) + ' في ' + label);
    if (image) result.image = image;
    return result;
  });
}

function normalizeMatching(source, label) {
  if (!Array.isArray(source.pairs) || source.pairs.length < 2) {
    throw new ExamError('لم يُرجع النموذج أزواج التوصيل المطلوبة في ' + label + '.', 'INVALID_EXAM', 422);
  }
  if (source.pairs.length > 20) {
    throw new ExamError('عدد أزواج التوصيل أكبر من الحد المسموح في ' + label + '.', 'INVALID_EXAM', 422);
  }
  const pairs = source.pairs.map(function (pair) {
    if (!pair || typeof pair !== 'object') {
      throw new ExamError('زوج توصيل غير صالح في ' + label + '.', 'INVALID_EXAM', 422);
    }
    return {
      left: requireString(pair.left, 'عنصر العمود (أ) في ' + label, 300),
      right: requireString(pair.right, 'عنصر العمود (ب) في ' + label, 400)
    };
  });
  if (!uniqueList(pairs.map(function (p) { return p.left; })) || !uniqueList(pairs.map(function (p) { return p.right; }))) {
    throw new ExamError('يوجد تكرار في عناصر التوصيل في ' + label + '.', 'INVALID_EXAM', 422);
  }
  return {
    pairs: pairs,
    rightOrder: validateRightOrder(source.rightOrder, pairs.length) || createShuffledOrder(pairs.length)
  };
}

function normalizeChart(source, label) {
  const chart = (source.chart && typeof source.chart === 'object') ? source.chart : source;
  const labels = normalizedTextList(chart.labels, 'تسميات الرسم البياني في ' + label, 2, 12, 100);
  if (!Array.isArray(chart.values) || chart.values.length !== labels.length) {
    throw new ExamError('قيم الرسم البياني لا تطابق تسمياته في ' + label + '.', 'INVALID_EXAM', 422);
  }
  const values = chart.values.map(function (value) {
    const n = toFiniteNumber(value);
    if (!Number.isFinite(n) || n < 0) {
      throw new ExamError('قيمة غير صالحة في الرسم البياني في ' + label + '.', 'INVALID_EXAM', 422);
    }
    return n;
  });
  if (!Array.isArray(source.items) || !source.items.length) {
    throw new ExamError('لم يُرجع النموذج أسئلة الرسم البياني في ' + label + '.', 'INVALID_EXAM', 422);
  }
  if (source.items.length > 30) {
    throw new ExamError('عدد أسئلة الرسم البياني أكبر من الحد المسموح في ' + label + '.', 'INVALID_EXAM', 422);
  }
  const items = source.items.map(function (item, index) {
    if (!item || typeof item !== 'object') {
      throw new ExamError('سؤال بياني فرعي غير صالح في ' + label + '.', 'INVALID_EXAM', 422);
    }
    const result = applyImageIntent({
      question: requireString(item.question, 'نص سؤال بياني فرعي في ' + label, 700),
      answer: cleanText(item.answer, 700)
    }, item);
    const image = normalizeOptionalImage(item.image, 'صورة سؤال بياني فرعي رقم ' + (index + 1) + ' في ' + label);
    if (image) result.image = image;
    return result;
  });
  return {
    chart: {
      title: cleanText(chart.title, 220) || 'الرسم البياني',
      labels: labels,
      values: values,
      unit: cleanText(chart.unit, 80)
    },
    items: items
  };
}

function normalizeOrdering(source, label) {
  if (!Array.isArray(source.items) || !source.items.length) {
    throw new ExamError('لم يُرجع النموذج أسئلة الترتيب في ' + label + '.', 'INVALID_EXAM', 422);
  }
  if (source.items.length > 20) {
    throw new ExamError('عدد أسئلة الترتيب أكبر من الحد المسموح في ' + label + '.', 'INVALID_EXAM', 422);
  }
  return source.items.map(function (item, index) {
    if (!item || typeof item !== 'object') {
      throw new ExamError('سؤال ترتيب غير صالح في ' + label + '.', 'INVALID_EXAM', 422);
    }
    const statements = normalizedTextList(item.statements, 'عبارات الترتيب في ' + label, 2, 8, 240);
    if (!uniqueList(statements)) {
      throw new ExamError('تكررت العبارات في سؤال الترتيب في ' + label + '.', 'INVALID_EXAM', 422);
    }
    const result = applyImageIntent({
      question: requireString(item.question, 'نص سؤال الترتيب في ' + label, 700),
      statements: statements,
      displayOrder: validateRightOrder(item.displayOrder, statements.length) || createShuffledOrder(statements.length)
    }, item);
    const image = normalizeOptionalImage(item.image, 'صورة سؤال ترتيب رقم ' + (index + 1) + ' في ' + label);
    if (image) result.image = image;
    return result;
  });
}

function normalizeSection(source, index) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new ExamError('قسم غير صالح في الترتيب ' + (index + 1) + '.', 'INVALID_EXAM', 422);
  }
  const type = normalizeSectionType(source.type);
  const label = 'السؤال ' + examPrompt.sectionOrdinal(index);
  const section = applyImageIntent({
    type: type,
    instruction: cleanInstruction(source.instruction, type, index),
    marksPerQuestion: requirePositiveMark(source.marksPerQuestion, label)
  }, source);
  if (source.passage !== undefined && source.passage !== null) {
    const passage = cleanLongText(source.passage, 3000);
    if (passage) section.passage = passage;
  }
  if (source.image !== undefined && source.image !== null) {
    const image = normalizeOptionalImage(source.image, 'صورة ' + label);
    if (image) section.image = image;
  }

  if (type === 'mcq') {
    section.items = normalizeMcqItems(source.items, label);
  } else if (type === 'trueFalse') {
    section.items = normalizeTrueFalseItems(source.items, label);
  } else if (type === 'fillBlank') {
    section.items = normalizeFillBlankItems(source.items, label);
  } else if (type === 'shortAnswer' || type === 'essay') {
    section.items = normalizeWrittenItems(source.items, type, label);
  } else if (type === 'matching') {
    const matching = normalizeMatching(source, label);
    section.pairs = matching.pairs;
    section.rightOrder = matching.rightOrder;
  } else if (type === 'chart') {
    const chart = normalizeChart(source, label);
    section.chart = chart.chart;
    section.items = chart.items;
  } else if (type === 'ordering') {
    section.items = normalizeOrdering(source, label);
  }
  return section;
}

function legacySections(raw) {
  const sections = [];
  if (raw.mcq && typeof raw.mcq === 'object') {
    sections.push({
      type: 'mcq',
      instruction: '',
      marksPerQuestion: raw.mcq.marksPerQuestion,
      items: raw.mcq.items
    });
  }
  if (raw.chart && typeof raw.chart === 'object') {
    sections.push({
      type: 'chart',
      instruction: '',
      marksPerQuestion: raw.chart.marksPerQuestion,
      chart: {
        title: raw.chart.title,
        labels: raw.chart.labels,
        values: raw.chart.values,
        unit: raw.chart.unit
      },
      items: raw.chart.items
    });
  }
  if (raw.matching && typeof raw.matching === 'object') {
    sections.push({
      type: 'matching',
      instruction: '',
      marksPerQuestion: raw.matching.marksPerQuestion,
      pairs: raw.matching.pairs,
      rightOrder: raw.matching.rightOrder
    });
  }
  if (raw.trueFalse && typeof raw.trueFalse === 'object') {
    sections.push({
      type: 'trueFalse',
      instruction: '',
      marksPerQuestion: raw.trueFalse.marksPerQuestion,
      items: raw.trueFalse.items
    });
  }
  return sections;
}

function normalizeSections(raw) {
  let sourceSections = Array.isArray(raw.sections) && raw.sections.length ? raw.sections : null;
  if (!sourceSections) {
    const legacy = legacySections(raw);
    if (legacy.length) sourceSections = legacy;
  }
  if (!sourceSections || !sourceSections.length) {
    throw new ExamError('لم يُرجع النموذج أي أقسام للاختبار.', 'INVALID_EXAM', 422);
  }
  if (sourceSections.length > MAX_SECTIONS) {
    throw new ExamError('عدد أقسام الاختبار أكبر من الحد المسموح (' + MAX_SECTIONS + ' أقسام).', 'INVALID_EXAM', 422);
  }
  return sourceSections.map(function (section, index) {
    return normalizeSection(section, index);
  });
}

function normalizeExam(raw, metaInput) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ExamError('استجابة النموذج ليست JSON صالحًا.', 'INVALID_EXAM', 422);
  }

  const meta = metaInput || readMetaFromExam(raw);
  const sections = normalizeSections(raw);

  const exam = {
    examType: cleanText(raw.examType, 120) || 'الاختبار النهائي',
    schoolYear: cleanText(raw.schoolYear, 40) || examPrompt.currentSchoolYear(),
    term: normalizeTerm(meta.term || raw.term),
    duration: cleanText(raw.duration, 100) || 'ساعة واحدة',
    date: cleanText(raw.date, 100),
    teacherName: cleanText(meta.teacherName || raw.teacherName, 120),
    includeAnswerKey: toBoolean(raw.includeAnswerKey),
    sections: sections,
    meta: meta
  };
  exam.title = displayTitle(exam.examType, meta);

  const totals = computeTotals(exam);
  if (Math.abs(totals.total - meta.finalMark) > 0.001) {
    throw new ExamError(
      'مجموع علامات الأسئلة (' + totals.total + ') لا يساوي العلامة النهائية المطلوبة (' + meta.finalMark + ').',
      'MARKS_MISMATCH',
      422
    );
  }

  if (countExamImages(exam) > MAX_IMAGES) {
    throw new ExamError('عدد الصور المطلوبة أكبر من الحد المسموح (' + MAX_IMAGES + ' صور).', 'INVALID_EXAM', 422);
  }

  validateDistinctQuestions(exam);

  return exam;
}

function validateDistinctQuestions(exam) {
  function keyOf(text) {
    return normalizeDigits(cleanText(text, 1000))
      .replace(/\s+/g, ' ')
      .replace(/[.؟?،,!:;؛"«»()]/g, '')
      .trim();
  }
  (exam.sections || []).forEach(function (section, sectionIndex) {
    const seen = new Map();
    const label = 'القسم ' + (sectionIndex + 1) + ' (' + examPrompt.typeLabel(section.type) + ')';
    (section.items || []).forEach(function (item, itemIndex) {
      const rawText = item && (item.question || item.statement);
      if (!rawText) return;
      const key = keyOf(rawText);
      if (!key) return;
      if (seen.has(key)) {
        throw new ExamError(
          'تكرر نص السؤال في ' + label + ' رقم ' + (itemIndex + 1) + '. يجب أن تكون الأسئلة مختلفة.',
          'DUPLICATE_QUESTIONS',
          422
        );
      }
      seen.set(key, { section: sectionIndex, item: itemIndex });
    });
  });
}

function providerErrorMessage(status, detail) {
  if (status === 404) return 'نموذج DeepSeek المحدد غير متاح في حسابك.';
  if (status === 503) return 'خدمة DeepSeek غير متاحة. تحقق من الإنترنت والمفتاح.';
  if (status === 504) return 'انتهت مهلة انتظار DeepSeek. حاول مرة أخرى.';
  return 'تعذّر إكمال الطلب عبر DeepSeek. أعد المحاولة لاحقًا.';
}

function localExamError(err) {
  if (err instanceof ExamError) return err;
  if (err instanceof deepseek.DeepSeekError) {
    return new ExamError(err.message, err.code || 'DEEPSEEK_ERROR', err.status || 502);
  }
  return new ExamError('تعذّر إنشاء الاختبار عبر DeepSeek. أعد المحاولة بعد قليل.', 'EXAM_FAILED', 502);
}

function debugRejectedExam(rawText, error, raw) {
  if (process.env.EXAM_DEBUG_RAW !== '1') return;
  try {
    fs.mkdirSync(path.join(__dirname, '..', 'data'), { recursive: true });
    fs.writeFileSync(
      path.join(__dirname, '..', 'data', 'exam-last-rejected.json'),
      JSON.stringify({
        at: new Date().toISOString(),
        error: error && error.message ? error.message : String(error),
        code: error && error.code ? error.code : '',
        raw: raw || null,
        rawText: rawText || ''
      }, null, 2),
      'utf8'
    );
  } catch (err) {
    // Diagnostic dump only; never fail the request because of it.
  }
}

function summarizeRawForLog(raw) {
  if (!raw || !Array.isArray(raw.sections)) return 'sections: none';
  return raw.sections.map(function (section) {
    const count = section && section.type === 'matching'
      ? (Array.isArray(section.pairs) ? section.pairs.length : 0)
      : (section && Array.isArray(section.items) ? section.items.length : 0);
    return (section && section.type) + ': count=' + count + ', marks=' + (section && section.marksPerQuestion);
  }).join(' | ').slice(0, 600);
}

function stripImagesFromRaw(raw) {
  if (!raw || typeof raw !== 'object') return;
  if (!Array.isArray(raw.sections)) return;
  raw.sections.forEach(function (section) {
    if (!section || typeof section !== 'object') return;
    delete section.image;
    if (Array.isArray(section.items)) {
      section.items.forEach(function (item) {
        if (item && typeof item === 'object') delete item.image;
      });
    }
  });
}

const PLAN_SYSTEM_PROMPT = [
  'أنت مخطط اختبارات مدرسية أردنية. مهمتك تحديد البنية والأعداد والترتيب فقط؛ لا تكتب أي سؤال أو خيار أو إجابة.',
  'هذا طلب اختبار جديد مستقل تمامًا. خطط له من الصفر، ولا تستخدم أو تكرر أي مخطط أو موضوع من أي طلب سابق.',
  'الشروط المذكورة في رسالة المستخدم عقد إلزامي: نفّذ كل شرط حرفيًا ولا تحذف أو تستبدل أو تفسّر شرطًا بما يخالفه. لا تضف قسمًا أو سؤالًا أو شرطًا غير مطلوب.',
  'أعد JSON صالحًا فقط بهذه الصيغة:',
  '{"examType":"نوع الاختبار الرسمي مثل الاختبار النهائي","topic":"الموضوع الرئيسي للاختبار","includeAnswerKey":true,"sections":[{"type":"mcq","count":5,"marksPerQuestion":4,"instruction":"تعليمة القسم"}]}',
  '- examType اسم نوع الاختبار الرسمي فقط (مثل: الاختبار النهائي، اختبار الشهر الأول)؛ لا تضع اسم دورك أو كلمة «مخطط».',
  '- topic موضوع رئيسي واحد مناسب لمنهاج المبحث والصف، ويجب أن يكون موضوعًا فرعيًا محددًا (مثل: دورة الماء، الجهاز الهضمي، الكهرباء) لا مجرد اسم المبحث. إن حددت الشروط موضوعًا أو أكثر فالتزم به، وإن لم تحدده فاختر موضوعًا مناسبًا لمنهاج الصف والتزم به في جميع الأسئلة.',
  '- الفصل الدراسي ملزم: يجب أن يكون topic من موضوعات الفصل الدراسي المحدد في رسالة المستخدم حصرًا. لا تختر موضوعًا من الفصل الآخر، ولا تخلط بين الفصلين. إذا زودتك المنصة بمحتويات كتاب الفصل المختار فالتزم بها؛ وإذا أشارت الشروط إلى موضوع من الفصل غير المختار فاعتمد الفصل المختار.',
  '- إذا حدد المعلم «المادة المتضمنة» في رسالة المستخدم، فيجب أن يكون topic من تلك المادة حصرًا، ولا تخرج عنها؛ وإذا لم يحددها فاختر topic من كامل مادة الفصل المختار.',
  'الأنواع المسموحة فقط: ' + examPrompt.SECTION_TYPES.map(function (type) { return type + ' (' + examPrompt.typeLabel(type) + ')'; }).join('، ') + '.',
  'الشروط ملزمة وأعلى أولوية:',
  '- إذا لم تحدد الشروط بنية الأقسام، فالتزم بالترتيب الرسمي: mcq ثم chart ثم matching ثم trueFalse. وإذا كانت العلامة النهائية 40 فاجعل الأعداد: 10 اختيار، 5 رسم بياني، 5 توصيل، 5 صح/خطأ.',
  '- إذا حددت الشروط -ولو جزئيًا- أعدادًا أو أنواعًا أو ترتيبًا فاتبعها حرفيًا، ولا تضف قسمًا أو سؤالًا غير مطلوب.',
  '- إذا طلبت الشروط حرية اختيار البنية (مثل «أقسام حرة») فاختر ما يناسب المبحث والصف.',
  '- count هو عدد العناصر: items لجميع الأنواع ما عدا matching فعدد الأزواج pairs.',
  '- marksPerQuestion رقم موجب تقديري؛ سنعيد توزيع العلامات لاحقًا ليطابق العلامة النهائية بدقة.',
  '- instruction تعليمة قصيرة للقسم بصيغة الأمر، دون ترقيم للأقسام.',
  '- اجعل includeAnswerKey=true إذا طلبت الشروط إرفاق مفتاح إجابة أو إجابات صحيحة، وfalse إذا منعته.',
  '- احترم العلامة النهائية عند اختيار الأعداد والبنية.'
].join('\n');

function planUserPrompt(meta, scopeText) {
  const term = meta.term || '';
  const otherTerm = term === 'الأول' ? 'الثاني' : 'الأول';
  const includedContent = String(meta.includedContent || '').trim();
  const lines = [
    'المبحث: ' + meta.subject,
    'الصف: ' + meta.grade,
    'الفصل الدراسي: ' + term,
    'المدرسة: ' + meta.school,
    'مديرية التربية والتعليم / اللواء: ' + meta.directorate,
    'العلامة النهائية: ' + meta.finalMark
  ];
  const conditions = examPrompt.normalizeConditions(meta.conditions);
  if (conditions.length) {
    lines.push('الشروط:');
    conditions.forEach(function (condition, index) { lines.push((index + 1) + '. ' + condition); });
  } else {
    lines.push('الشروط: لا توجد شروط إضافية؛ التزم بالبنية الرسمية الافتراضية.');
  }
  lines.push('');
  lines.push('قيد الفصل الإلزامي: topic والأسئلة للفصل الدراسي ' + term + ' فقط. لا تستخدم موضوعات الفصل ' + otherTerm + ' ولا تخلط بينهما.');
  if (includedContent) {
    lines.push('المادة المتضمنة التي حددها المعلم (يجب أن يكون topic منها حصرًا):');
    lines.push(includedContent);
  } else {
    lines.push('لم يحدد المعلم مادة متضمنة؛ اختر topic من كامل مادة الفصل الدراسي ' + term + '.');
  }
  if (scopeText) {
    lines.push('محتويات كتاب الطالب للفصل ' + term + ' (المرجع الإلزامي):');
    lines.push(String(scopeText).slice(0, 9000));
    lines.push('اختر topic من هذه المحتويات حصرًا.');
  }
  lines.push('هذا طلب اختبار جديد مستقل تمامًا: لا تستخدم أي مخطط أو موضوع من أي طلب سابق، وطبّق الشروط المذكورة حرفيًا.');
  lines.push('أعد مخطط البنية فقط بالصيغة المطلوبة.');
  return lines.join('\n');
}

function normalizePlan(raw, meta, conditionText) {
  const sectionsRaw = raw && Array.isArray(raw.sections) ? raw.sections : [];
  if (!sectionsRaw.length) {
    throw new ExamError('مخطط الاختبار من DeepSeek فارغ. أعد المحاولة.', 'INVALID_PLAN', 502);
  }
  if (sectionsRaw.length > MAX_SECTIONS) {
    throw new ExamError('عدد أقسام المخطط أكبر من الحد المسموح (' + MAX_SECTIONS + ' أقسام).', 'INVALID_PLAN', 502);
  }
  let totalCount = 0;
  const sections = sectionsRaw.map(function (value, index) {
    const type = cleanText(value && value.type, 30);
    if (SUPPORTED_TYPES.indexOf(type) === -1) {
      throw new ExamError('نوع قسم غير مدعوم في المخطط: ' + (type || 'مفقود') + '.', 'INVALID_PLAN', 502);
    }
    const count = toFiniteNumber(value && value.count);
    if (!Number.isInteger(count) || count < 1 || count > 100) {
      throw new ExamError('عدد عناصر غير صالح في مخطط القسم ' + (index + 1) + '.', 'INVALID_PLAN', 502);
    }
    totalCount += count;
    if (totalCount > 300) {
      throw new ExamError('عدد أسئلة المخطط كبير جدًا.', 'INVALID_PLAN', 502);
    }
    let marks = toFiniteNumber(value && value.marksPerQuestion);
    if (!Number.isFinite(marks) || marks <= 0) marks = 1;
    const instruction = cleanText(value && value.instruction, 500) || examPrompt.defaultInstruction(type);
    return { type: type, count: count, marksPerQuestion: marks, instruction: instruction };
  });

  const answerKeyRequest = examPrompt.answerKeyCondition(conditionText);
  const includeAnswerKey = answerKeyRequest === true;
  let examType = cleanText(raw && raw.examType, 100);
  if (!examType || /مخطط|تخطيط|تصميم/.test(examType)) examType = 'الاختبار النهائي';
  if (!examPrompt.conditionsSpecifyExamType(conditionText)) examType = 'الاختبار النهائي';
  const topic = cleanText(raw && raw.topic, 240);
  return {
    examType: examType,
    topic: topic,
    includeAnswerKey: includeAnswerKey,
    sections: sections
  };
}

async function generatePlan(meta, scopeText, variationNote) {
  const baseMessages = [
    { role: 'system', content: PLAN_SYSTEM_PROMPT },
    { role: 'user', content: planUserPrompt(meta, scopeText) + (variationNote ? '\n' + variationNote : '') }
  ];
  let lastError = null;
  let lastRawText = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const messages = baseMessages.slice();
    if (attempt > 0 && lastError) {
      messages.push({ role: 'assistant', content: lastRawText });
      messages.push({
        role: 'user',
        content: 'المخطط السابق غير صالح: ' + lastError.message + '\nأعد مخطط البنية كاملًا بصيغة JSON صالحة وفق الشروط. لا تكتب أي أسئلة.'
      });
    }
    let result;
    try {
      result = await deepseek.chat(deepseek.textModel, messages, {
        format: 'json',
        temperature: attempt > 0 ? 0.15 : 0.3,
        maxOutputTokens: 1600,
        timeoutMs: 900000
      });
    } catch (err) {
      throw localExamError(err);
    }
    lastRawText = result.text;
    try {
      const raw = JSON.parse(stripCodeFence(result.text));
      return normalizePlan(raw, meta, meta.conditions);
    } catch (err) {
      lastError = localExamError(err);
      console.warn('[exam-plan] attempt ' + (attempt + 1) + ' rejected: ' + lastError.message);
    }
  }
  throw lastError || new ExamError('تعذّر إنشاء مخطط الاختبار عبر DeepSeek.', 'INVALID_PLAN', 502);
}

function roundTo(value, decimals) {
  const factor = Math.pow(10, decimals);
  return Math.round(Number(value) * factor) / factor;
}

function balancePlanMarks(sections, finalMark) {
  const counts = sections.map(function (section) { return section.count; });
  const totalCount = counts.reduce(function (sum, count) { return sum + count; }, 0);
  const currentTotal = sections.reduce(function (sum, section) {
    return sum + section.count * section.marksPerQuestion;
  }, 0);
  if (!totalCount) return sections.map(function (section) { return Object.assign({}, section); });
  if (Math.abs(currentTotal - finalMark) <= 0.001) {
    return sections.map(function (section) { return Object.assign({}, section); });
  }

  let marks = null;
  if (currentTotal > 0) {
    marks = sections.map(function (section) {
      return Math.max(1, Math.round(finalMark * section.marksPerQuestion / currentTotal));
    });
    let total = sections.reduce(function (sum, section, index) {
      return sum + section.count * marks[index];
    }, 0);
    let diff = finalMark - total;
    let guard = 0;
    while (Math.abs(diff) > 0.001 && guard < 500) {
      let best = null;
      sections.forEach(function (section, index) {
        [1, -1].forEach(function (delta) {
          if (marks[index] + delta < 1) return;
          const nextDiff = diff - section.count * delta;
          if (Math.abs(nextDiff) < Math.abs(diff)) {
            if (!best || Math.abs(nextDiff) < Math.abs(best.diff)) {
              best = { index: index, delta: delta, diff: nextDiff };
            }
          }
        });
      });
      if (!best) break;
      marks[best.index] += best.delta;
      diff = best.diff;
      guard += 1;
    }
    if (Math.abs(diff) <= 0.001) {
      return sections.map(function (section, index) {
        return Object.assign({}, section, { marksPerQuestion: marks[index] });
      });
    }
  }

  // Fallback: distribute finalMark evenly per question with at most two decimals,
  // then put the tiny remainder on the last section so the total stays exact.
  let base = Math.floor((finalMark / totalCount) * 100) / 100;
  if (base <= 0) base = finalMark / totalCount;
  const marksBySection = sections.map(function () { return base; });
  let total = base * totalCount;
  const lastIndex = sections.length - 1;
  marksBySection[lastIndex] = base + (finalMark - total) / sections[lastIndex].count;
  marksBySection[lastIndex] = roundTo(marksBySection[lastIndex], 4);
  const roundedTotal = sections.reduce(function (sum, section, index) {
    return sum + section.count * marksBySection[index];
  }, 0);
  marksBySection[lastIndex] = roundTo(
    marksBySection[lastIndex] + (finalMark - roundedTotal) / sections[lastIndex].count,
    4
  );
  return sections.map(function (section, index) {
    return Object.assign({}, section, { marksPerQuestion: Math.max(0.0001, marksBySection[index]) });
  });
}

function planNote(plan) {
  return [
    '',
    'البنية المعتمدة الإلزامية (يجب أن يطابق الاختبار هذه البنية بالضبط من حيث الأنواع والترتيب وعدد الأسئلة والعلامات):',
    JSON.stringify({
      examType: plan.examType,
      topic: plan.topic,
      includeAnswerKey: plan.includeAnswerKey,
      sections: plan.sections.map(function (section) {
        return {
          type: section.type,
          count: section.count,
          marksPerQuestion: section.marksPerQuestion,
          instruction: section.instruction
        };
      })
    }, null, 2),
    'قائمة تحقق إلزامية قبل الإخراج: ' + plan.sections.map(function (section) {
      return examPrompt.typeLabel(section.type) + ' = ' + section.count + ' ' + (section.type === 'matching' ? 'أزواج' : 'أسئلة');
    }).join('، ') + '.',
    'التزم بعدد count لكل قسم حرفيًا؛ لا تضف أو تحذف أسئلة أو أقسامًا. استخدم instruction المعطى إن لم يكن هناك سبب لتعديله.'
  ].join('\n');
}

function applyPlanToRaw(raw, plan) {
  if (!raw || !Array.isArray(raw.sections)) return;
  if (plan.examType) raw.examType = plan.examType;
  raw.includeAnswerKey = !!plan.includeAnswerKey;
  if (raw.sections.length !== plan.sections.length) {
    throw new ExamError('عدد أقسام الاختبار (' + raw.sections.length + ') لا يطابق المخطط (' + plan.sections.length + ').', 'PLAN_MISMATCH', 422);
  }
  plan.sections.forEach(function (planned, index) {
    const section = raw.sections[index];
    if (!section || section.type !== planned.type) {
      throw new ExamError('ترتيب أو نوع القسم ' + (index + 1) + ' لا يطابق المخطط.', 'PLAN_MISMATCH', 422);
    }
    const actualCount = sectionCount(section);
    if (actualCount < planned.count) {
      throw new ExamError(
        'عدد أسئلة القسم ' + (index + 1) + ' (' + actualCount + ') أقل من المخطط (' + planned.count + ').',
        'PLAN_MISMATCH',
        422
      );
    }
    if (actualCount > planned.count) {
      if (section.type === 'matching' && Array.isArray(section.pairs)) {
        section.pairs = section.pairs.slice(0, planned.count);
      } else if (Array.isArray(section.items)) {
        section.items = section.items.slice(0, planned.count);
      }
    }
    section.marksPerQuestion = planned.marksPerQuestion;
    if (!section.instruction) section.instruction = planned.instruction;
  });
}

async function reviewExam(raw, meta, plan, scopeText) {
  if (!deepseek.reviewModel) return null;
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sections)) return null;

  const reviewCopy = JSON.parse(JSON.stringify(raw));
  if (!examPrompt.isImagesRequested(meta.conditions)) stripImagesFromRaw(reviewCopy);
  const otherTerm = meta.term === 'الأول' ? 'الثاني' : 'الأول';

  const systemParts = [
    'أنت مراجع اختبارات مدرسية أردني خبير لمنهاج المرحلة الأساسية، ومهمتك تصحيح المحتوى لا إعادة تصميمه.',
    'راجع الاختبار التالي بدقة، وأعد JSON صالحًا فقط بنفس بنيته ومفاتيحه.',
    'هذا اختبار جديد مستقل؛ راجع هذا الاختبار الحالي فقط ولا تعتمد على أي اختبار سابق.',
    'الشروط الأصلية التي حددها المعلم ملزمة حرفيًا؛ تحقق من أن كل سؤال ونوع وعدد وترتيب وعلامة ومفتاح إجابة يطابقها، وأصلح أي مخالفة دون تغيير البنية المتفق عليها.',
    'حافظ على حقلي needsImage وimageGoal، ولا تحذفهما ولا تضف needsImage لسؤال لا يعتمد فعليًا على الصورة. الأسئلة ذات needsImage يجب أن يبقى نصها معتمدًا على الصورة.',
    'افحص كل سؤال needsImage بدقة: يجب أن تكون الصورة ضرورية، وأن يطابق imageGoal الإجابة الصحيحة والخيارات، وألا تكون الخيارات متكافئة أو جميعها صحيحة، وأن تكون الإجابة الصحيحة واحدة فقط ويمكن استنتاجها من الصورة. صحّح أي تعارض في imageGoal أو السؤال أو الخيارات أو الإجابة الصحيحة.',
    'صحح كل الأخطاء العلمية والمعرفية واللغوية وصياغة الأسئلة والخيارات، واستبدل أي كلمات غير عربية بألفاظ عربية فصيحة مناسبة للمنهاج.',
    'تحقق من أن correctIndex يشير إلى الإجابة الصحيحة فعلًا، وأن answer في صح/خطأ والأسئلة القصيرة صحيح.',
    'تأكد من أن كل سؤال يناسب مبحث «' + meta.subject + '» للصف «' + meta.grade + '»، وأن الإجابات صحيحة ودقيقة علميًا.',
    'الاختبار للفصل الدراسي «' + meta.term + '» حصرًا. احذف أو استبدل أي سؤال أو خيار أو فقرة تتعلق بموضوع من الفصل «' + otherTerm + '». لا تسمح بأي خلط بين الفصلين.',
    meta.includedContent
      ? 'المادة المتضمنة التي حددها المعلم: ' + meta.includedContent + '\nاحذف أو استبدل أي سؤال يخرج عن هذه المادة المحددة، والتزم بها في الاختبار المصحح.'
      : 'لم يحدد المعلم مادة متضمنة؛ اجعل الاختبار من كامل مادة الفصل المختار.',
    'إذا وجدت سؤالًا أو عبارة أو إجابة خاطئة فاستبدلها بسؤال أو عبارة صحيحة مناسبة لمنهاج «' + meta.subject + '» للصف «' + meta.grade + '» وللفصل «' + meta.term + '»، ولا تُبقِ الخطأ.',
    'لا تغيّر نوع الأقسام ولا ترتيبها ولا عدد الأسئلة ولا marksPerQuestion ولا includeAnswerKey ولا examType.',
    examPrompt.isImagesRequested(meta.conditions)
      ? 'حافظ على حقول image الموجودة كما هي ولا تضف صورًا جديدة.'
      : 'لا تضف أي صور أو حقول image.'
  ];
  if (scopeText) {
    systemParts.push('محتوى كتاب الطالب للفصل «' + meta.term + '» (المرجع الإلزامي):\n' + String(scopeText).slice(0, 9000));
  }
  systemParts.push('أعد الاختبار المصحح كاملًا بصيغة JSON فقط، دون أي شرح خارج JSON.');
  const system = systemParts.join('\n');

  const user = [
    'المبحث: ' + meta.subject,
    'الصف: ' + meta.grade,
    'الفصل الدراسي: ' + meta.term,
    meta.includedContent ? 'المادة المتضمنة: ' + meta.includedContent : '',
    'الشروط الأصلية:',
    String(meta.conditions || ''),
    plan && plan.topic ? 'الموضوع: ' + plan.topic : '',
    'الاختبار المطلوب مراجعته:',
    JSON.stringify(reviewCopy, null, 2)
  ].filter(Boolean).join('\n');

  try {
    const startedAt = Date.now();
    const result = await deepseek.chat(deepseek.reviewModel, [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ], {
      format: 'json',
      temperature: 0.1,
      maxOutputTokens: 6000,
      numCtx: 8192,
      timeoutMs: 3600000
    });
    const reviewed = JSON.parse(stripCodeFence(result.text));
    if (!reviewed || !Array.isArray(reviewed.sections)) return null;
    console.log('[exam-review] reviewed in ' + Math.round((Date.now() - startedAt) / 1000) + 's with ' + deepseek.reviewModel);
    return reviewed;
  } catch (err) {
    console.warn('[exam-review] skipped: ' + (err && err.message ? err.message : err));
    return null;
  }
}

function buildImagePlanTargets(exam, plan) {
  const targets = [];
  (exam.sections || []).forEach(function (section, sectionIndex) {
    const sectionNo = sectionIndex + 1;
    // A chart section already draws its own chart; adding AI/book/internet images to its
    // questions produces repeated charts and duplicates the same visual.
    if (section.type === 'chart' || section.chart) return;
    if (section.needsImage === true) {
      targets.push({
        section: sectionNo,
        item: null,
        type: section.type,
        instruction: section.instruction || '',
        passage: String(section.passage || '').slice(0, 900),
        imageGoal: section.imageGoal || ''
      });
    }
    (section.items || []).forEach(function (item, itemIndex) {
      let question = '';
      if (item.question) question = item.question;
      else if (item.statement) question = item.statement;
      const target = {
        section: sectionNo,
        item: itemIndex + 1,
        type: section.type,
        question: String(question || '').slice(0, 900),
        suggested: item.needsImage === true,
        imageGoal: item.imageGoal || ''
      };
      if (Array.isArray(item.options)) target.options = item.options.map(function (option) { return String(option).slice(0, 240); });
      if (Array.isArray(item.pairs)) target.pairs = item.pairs.map(function (pair) { return { left: pair.left, right: pair.right }; });
      if (Array.isArray(item.statements)) target.statements = item.statements.map(function (statement) { return String(statement).slice(0, 240); });
      if (item.correctIndex !== undefined) target.correctIndex = item.correctIndex;
      if (item.correctIndex !== undefined && Array.isArray(item.options) && item.options[item.correctIndex] !== undefined) {
        target.correctOption = item.options[item.correctIndex];
      }
      if (item.answer !== undefined) target.answer = item.answer;
      targets.push(target);
    });
  });
  return targets;
}

async function planExamImages(exam, meta, scopeText, topic) {
  if (!exam || !Array.isArray(exam.sections) || !exam.sections.length) return exam;
  if (examPrompt.isNoImagesCondition(meta.conditions)) return exam;

  const targets = buildImagePlanTargets(exam, topic);
  if (!targets.length) return exam;

  const systemPrompt = [
    'أنت مخطط الصور والرسوم التعليمية لاختبارات المنهاج الأردني. الأسئلة المدرجة أدناه كُتبت بحيث تعتمد فعليًا على صورة أو شكل؛ ومهمتك اختيار المصدر الأنسب وتحديد مواصفات الصورة التي تجعل السؤال قابلًا للحل.',
    'الصورة هنا جزء لا يتجزأ من السؤال: يجب أن تحتوي على المعطيات والمعلومات اللازمة لحل السؤال الذي أشار إليها، ولا تكن صورة زخرفية أو إضافة عابرة.',
    'لكل سؤال مدرج تجد الإجابة الصحيحة (correctOption/correctIndex أو answer). يجب أن تعرض الصورة المعطيات التي تجعل هذه الإجابة الصحيحة هي الصحيحة، وأن تكون متسقة معها تمامًا. imageGoal اقتراح من كاتب السؤال؛ إذا تعارض مع الإجابة الصحيحة فاتبع الإجابة الصحيحة في تصميم الصورة.',
    'لا تكشف الإجابة في الصورة أو التسميات أو التعليق؛ الصورة تعرض المعطيات التي يحتاجها الطالب للحل، لا الخيار الصحيح مباشرة.',
    'راجع جميع الأسئلة المدرجة واختر منها فقط ما يحتاج فعليًا إلى صورة أو رسم؛ الأسئلة التي تحمل suggested:true اقترحها كاتب السؤال كأسئلة تعتمد على الصورة ويجب إضافتها جميعًا. يمكنك أيضًا اختيار سؤال غير موسوم إذا كانت الصورة ضرورية له. إذا لم تطلب الشروط صورًا فلا تضف صورة إلا إذا كانت ضرورية حقًا.',
    'تحقق من نص كل سؤال تختاره: إذا كان يذكر القيمة أو المعطى الذي يجب أن تعرضه الصورة (مثل «إذا كان الجزء المظلل يمثل 2/3» أو «دائرة مقسمة إلى 4 أجزاء») أو يمكن حله دون الصورة، فأعد صياغة نص السؤال/العبارة في الحقل question بحيث يعتمد فعليًا على الصورة وتكون الصورة ضرورية للحل.',
    'قاعدة صارمة لنص السؤال المصوّر: لا تذكر في question أي أرقام أو عدد أجزاء أو ألوان أو تظليل أو قياسات أو وصف لمحتوى الصورة؛ اجعل الصورة وحدها تعرض هذه المعطيات، لكن يجب أن يحدد السؤال المطلوب بدقة من الصورة. اكتب نصًا قصيرًا مثل: «انظر إلى الشكل المجاور. ما الكسر الذي يمثل الجزء المظلل؟» أو «انظر إلى الشكل المجاور. ما الكسر المكافئ للجزء المظلل؟»؛ ولا تكتفِ بعبارة «اختر الإجابة الصحيحة» وحدها، ولا تحوّل وصف الصورة إلى نص. لا تغيّر الخيارات ولا الإجابة الصحيحة ولا نوع السؤال، وأعد النص الجديد في question.',
    'قواعد اختيار المصدر:',
    '1) internet: للصور الواقعية (شخص، حيوان، مكان، آلة، ظاهرة، عمل فني) التي يفضل أن تكون صورة حقيقية من الإنترنت. اكتب query إنجليزية دقيقة جدًا (5-15 كلمة) للبحث.',
    '2) book: إذا كان الأنسب رسمًا أو شكلًا أو خريطة أو صورة من كتاب الطالب المقرر للمبحث والصف والفصل. اكتب query عربية قصيرة ودقيقة.',
    '3) ai: للرسوم التوضيحية والمخططات والأشكال الهندسية والرسوم البيانية التي يمكن رسمها بدقة بصيغة SVG. اكتب prompt عربيًا دقيقًا يصف العناصر والألوان والمواضع والتسميات العربية حرفيًا.',
    'اختر المصدر الأنسب للسؤال؛ لا تستخدم ai لصورة واقعية، ولا تستخدم صورة إنترنت لمخطط علمي بسيط إذا كان الرسم بالكود أوضح.',
    'لكل سؤال تختاره أضف صورة واحدة على الأقل تناسبه، ولا تضف أكثر من صورة واحدة للهدف نفسه. إذا منعت الشروط الصور فاترك images فارغة.',
    'لا تضف أكثر من 6 صور للاختبار كله.',
    'أعد JSON صالحًا فقط دون أي شرح خارج JSON.',
    'الشكل:',
    '{"images":[{"section":1,"item":1,"question":"نص السؤال/العبارة النهائي المعتمد على الصورة","goal":"الهدف التعليمي من الصورة","source":"internet|book|ai","description":"وصف عربي مختصر","query":"عبارة بحث (إنجليزية للإنترنت أو عربية للكتاب)","prompt":"وصف الرسم للذكاء الاصطناعي","caption":"","placement":"above|below","widthPercent":55,"aspect":"4:3"}]}',
    'اترك caption فارغًا في الأسئلة المعتمدة على الصورة، ولا تضع فيه أو في question أي معطيات تعرضها الصورة.',
    'لا تضف أي صورة لقسم نوعه chart؛ الرسم البياني المرسوم في القسم هو الصورة، ولا تكرره. ولا تضف صورتين لنفس السؤال أو لنفس الفكرة، ولا تجمع صورة على مستوى القسم مع صور أسئلته لنفس الفكرة؛ صورة واحدة تكفي.',
    'لا تستخدم الرسم البياني أو المخطط البياني كصورة إلا إذا كان السؤال يتطلب قراءة بيانات فعلًا ولم يكن في القسم رسم بياني؛ ولا تكرر هذا النوع من الصور في أكثر من سؤال.',
    'إذا لم تحتج أي صورة فأعد {"images":[]}.'
  ].join('\n');

  const userPrompt = [
    'المبحث: ' + (meta.subject || ''),
    'الصف: ' + (meta.grade || ''),
    'الفصل الدراسي: ' + (meta.term || ''),
    'المادة المتضمنة: ' + (meta.includedContent || 'كامل الفصل'),
    'الموضوع الرئيسي: ' + (topic || '—'),
    'شروط المعلم: ' + (meta.conditions || 'لا توجد'),
    scopeText ? 'نطاق محتويات الفصل: ' + String(scopeText).slice(0, 2600) : '',
    '',
    'قائمة الأسئلة (section/item أرقام تبدأ من 1؛ suggested:true تعني أن كاتب السؤال يراها بحاجة صورة؛ item=null يعني صورة على مستوى القسم):',
    JSON.stringify(targets, null, 2),
    '',
    'لكل سؤال مدرج اختر المصدر الأنسب وحدد هدف الصورة ووصفها وموضعها ومواصفاتها بما يجعل السؤال قابلًا للحل من الصورة، وأعد نص السؤال النهائي في question إذا احتاج إلى إعادة صياغة ليعتمد على الصورة. أعد JSON فقط.'
  ].join('\n');

  let result;
  try {
    result = await deepseek.chat(deepseek.textModel, [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ], {
      format: 'json',
      temperature: 0.2,
      maxOutputTokens: 4500,
      timeoutMs: 900000
    });
  } catch (err) {
    console.warn('[exam-image-plan] skipped: ' + String(err && err.message ? err.message : err).slice(0, 300));
    return exam;
  }

  let imagePlan;
  try {
    imagePlan = JSON.parse(stripCodeFence(result.text));
  } catch (err) {
    console.warn('[exam-image-plan] invalid JSON; no images added');
    return exam;
  }

  const planned = Array.isArray(imagePlan && imagePlan.images) ? imagePlan.images : [];
  let added = 0;
  for (const item of planned) {
    if (added >= MAX_IMAGES) break;
    if (!item || typeof item !== 'object') continue;
    const sectionNo = toFiniteNumber(item.section);
    const section = Number.isInteger(sectionNo) ? exam.sections[sectionNo - 1] : null;
    if (!section) continue;
    let holder = null;
    if (item.item === null || item.item === 0 || item.item === undefined || item.item === '') {
      holder = section;
    } else {
      const itemNo = toFiniteNumber(item.item);
      holder = Number.isInteger(itemNo) && section.items && section.items[itemNo - 1] ? section.items[itemNo - 1] : null;
    }
    if (!holder) continue;
    try {
      const spec = normalizeImageSpec(item, 'صورة السؤال ' + sectionNo + (holder === section ? '' : ' — ' + item.item));
      if (!spec) continue;
      if (holder !== section && typeof item.question === 'string') {
        const revised = refineImageQuestion(item.question, section.type);
        if (revised && /(?:الشكل|الرسم|الصورة|المخطط|المجاور)/.test(revised)) {
          if (section.type === 'trueFalse' || section.type === 'fillBlank') holder.statement = revised;
          else holder.question = revised;
        }
      }
      // Any caption under an image-dependent question must not restate the data that
      // the student is supposed to read from the figure itself.
      spec.caption = '';
      holder.image = spec;
      added += 1;
    } catch (err) {
      console.warn('[exam-image-plan] image skipped: ' + String(err && err.message ? err.message : err).slice(0, 240));
    }
  }
  // Guarantee that every question explicitly written around an image gets one even if the
  // image planner omits it: fall back to a code-drawn illustration from its imageGoal.
  for (const target of targets) {
    if (added >= MAX_IMAGES) break;
    if (target.suggested !== true) continue;
    const sectionNo = toFiniteNumber(target.section);
    const section = Number.isInteger(sectionNo) ? exam.sections[sectionNo - 1] : null;
    if (!section) continue;
    let holder = null;
    if (target.item === null || target.item === 0 || target.item === undefined) holder = section;
    else holder = section.items && section.items[target.item - 1] ? section.items[target.item - 1] : null;
    if (!holder || holder.image) continue;
    const goal = cleanText(holder.imageGoal || target.imageGoal || '', 300) ||
      ('رسم توضيحي يساعد على حل السؤال: ' + String(target.question || '').slice(0, 160));
    try {
      const spec = normalizeImageSpec({
        source: 'ai',
        goal: goal,
        description: goal,
        prompt: 'رسم تعليمي واضح ومبسط يعرض المعطيات اللازمة للسؤال: ' + String(target.question || '').slice(0, 500),
        caption: '',
        placement: 'above',
        widthPercent: 55,
        aspect: '4:3'
      }, 'صورة السؤال ' + sectionNo + (holder === section ? '' : ' — ' + target.item));
      if (!spec) continue;
      holder.image = spec;
      added += 1;
    } catch (err) {
      console.warn('[exam-image-plan] fallback image skipped: ' + String(err && err.message ? err.message : err).slice(0, 240));
    }
  }
  // Final deduplication guards:
  // 1) A chart section never gets an extra illustration; its chart is the visual.
  // 2) Do not combine a shared section image with per-question images in the same section.
  (exam.sections || []).forEach(function (section) {
    if (section.type === 'chart' || section.chart) {
      delete section.image;
      (section.items || []).forEach(function (item) { delete item.image; });
      return;
    }
    const itemHasImage = (section.items || []).some(function (item) { return !!item.image; });
    if (section.image && itemHasImage) {
      delete section.image;
      console.log('[exam-image-plan] removed duplicate section image in favour of question images');
    }
  });
  if (added) console.log('[exam-image-plan] planned ' + added + ' image(s)');
  return exam;
}

async function generateExam(input) {
  const meta = normalizeInput(input);
  const generationNonce = crypto.randomUUID();
  const variationNote = 'بصمة هذا الاختبار الجديد: ' + generationNonce +
    '. نوّع زوايا الأسئلة والأمثلة والأعداد والتمثيلات والصياغات، وابتعد عن الأنماط المكررة أو المألوفة، مع الالتزام الكامل ببيانات المعلم وشروطه. هذا الطلب مستقل تمامًا ولا يعتمد على أي اختبار سابق.';
  await deepseek.ensureRunning();
  let termScope = '';
  try {
    termScope = await examImages.getTermScope(meta);
  } catch (err) {
    console.warn('[exam-scope] skipped: ' + (err && err.message ? err.message : err));
  }
  const rawPlan = await generatePlan(meta, termScope, variationNote);
  const plan = {
    examType: rawPlan.examType,
    topic: rawPlan.topic,
    includeAnswerKey: rawPlan.includeAnswerKey,
    sections: balancePlanMarks(rawPlan.sections, meta.finalMark)
  };
  console.log('[exam-plan] ' + plan.sections.map(function (section) {
    return section.type + ':' + section.count + 'x' + section.marksPerQuestion;
  }).join(' | ') + ' | total=' + plan.sections.reduce(function (sum, section) {
    return sum + section.count * section.marksPerQuestion;
  }, 0) + ' | answerKey=' + plan.includeAnswerKey + ' | topic=' + (plan.topic || '—'));
  const baseMessages = [
    { role: 'system', content: examPrompt.SYSTEM_PROMPT },
    { role: 'user', content: examPrompt.buildUserPrompt(meta, termScope) + planNote(plan) + '\n' + variationNote }
  ];
  const retriesEnv = Number(process.env.DEEPSEEK_EXAM_RETRIES);
  const maxAttempts = 1 + (Number.isInteger(retriesEnv) && retriesEnv >= 0 ? Math.min(3, retriesEnv) : 1);
  let lastError = null;
  let lastRawText = '';

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const messages = baseMessages.slice();
    // Attach the failed response and the validation error so the model can correct itself.
    if (attempt > 0 && lastError) {
      messages.push({ role: 'assistant', content: lastRawText });
      messages.push({
        role: 'user',
        content: 'الاستجابة السابقة غير صالحة: ' + lastError.message +
          '\nأعد كتابة الاختبار كاملًا بصيغة JSON صالحة ومطابقة للمخطط والشروط، مع تصحيح الخطأ المذكور. لا تضف أي نص خارج JSON.'
      });
    }

    let result;
    try {
      result = await deepseek.chat(deepseek.textModel, messages, {
        format: 'json',
        temperature: attempt > 0 ? 0.3 : 0.55
      });
    } catch (err) {
      throw localExamError(err);
    }

    lastRawText = result.text;
    let raw;
    try {
      raw = JSON.parse(stripCodeFence(result.text));
    } catch (e) {
      lastError = new ExamError('استجابة DeepSeek ليست JSON صالحًا.', 'INVALID_JSON', 502);
      debugRejectedExam(result.text, lastError, null);
      if (attempt + 1 < maxAttempts) continue;
      throw lastError;
    }

    try {
      const reviewed = await reviewExam(raw, meta, plan, termScope);
      const candidate = reviewed || raw;
      applyPlanToRaw(candidate, plan);
      stripImagesFromRaw(candidate);
      const exam = normalizeExam(candidate, meta);
      const finalExam = await planExamImages(exam, meta, termScope, plan.topic);
      return {
        exam: finalExam,
        modelUsed: result.model || deepseek.textModel,
        usedFallback: false,
        finishReason: result.finishReason,
        reviewed: !!reviewed
      };
    } catch (err) {
      lastError = localExamError(err);
      debugRejectedExam(lastRawText, lastError, raw);
      console.warn('[exam] attempt ' + (attempt + 1) + ' rejected: ' + lastError.message + ' | ' + summarizeRawForLog(raw));
      if (attempt + 1 < maxAttempts) continue;
      throw lastError;
    }
  }

  throw lastError || new ExamError('تعذّر إنشاء الاختبار عبر DeepSeek. أعد المحاولة بعد قليل.', 'EXAM_FAILED', 502);
}

module.exports = {
  ExamError: ExamError,
  generateExam: generateExam,
  normalizeExam: normalizeExam,
  normalizeInput: normalizeInput,
  computeTotals: computeTotals,
  MAX_IMAGES: MAX_IMAGES,
  normalizeImageSpec: normalizeImageSpec,
  countExamImages: countExamImages,
  sectionCount: sectionCount,
  sectionTotal: sectionTotal,
  displayTitle: displayTitle,
  cleanText: cleanText,
  normalizeDigits: normalizeDigits,
  toFiniteNumber: toFiniteNumber,
  requirePositiveMark: requirePositiveMark,
  createShuffledOrder: createShuffledOrder,
  providerErrorMessage: providerErrorMessage
};
