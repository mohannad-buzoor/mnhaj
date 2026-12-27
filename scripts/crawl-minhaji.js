/* Crawl the current Jordanian curriculum book pages from minhaji.net and build a metadata catalog. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const BASE = 'https://app.minhaji.net';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const OUTPUT = path.join(__dirname, 'minhaji-catalog.json');
const GRADE_LIST = [
  { id: 1, name: 'رياض الأطفال' },
  { id: 2, name: 'الصف الأول' },
  { id: 3, name: 'الصف الثاني' },
  { id: 4, name: 'الصف الثالث' },
  { id: 5, name: 'الصف الرابع' },
  { id: 6, name: 'الصف الخامس' },
  { id: 7, name: 'الصف السادس' },
  { id: 8, name: 'الصف السابع' },
  { id: 9, name: 'الصف الثامن' },
  { id: 10, name: 'الصف التاسع' },
  { id: 11, name: 'الصف العاشر' },
  { id: 13, name: 'الصف الحادي عشر' },
  { id: 14, name: 'الصف الثاني عشر' }
];

const cookies = new Map();
const pageCache = new Map();
const subjects = [];
const files = [];
const filesById = new Map();
const warnings = [];
const visitedBranchPages = new Set();
const visitedBookPages = new Set();
const visitedCategories = new Set();
let fetchCount = 0;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function cookieHeader() {
  return Array.from(cookies.entries()).map(([k, v]) => k + '=' + v).join('; ');
}

function storeCookies(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean);
  for (const header of list) {
    const pair = header.split(';')[0];
    const idx = pair.indexOf('=');
    if (idx > 0) cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
  }
}

async function request(url) {
  let current = url;
  for (let hop = 0; hop < 8; hop++) {
    const res = await fetch(current, {
      redirect: 'manual',
      headers: {
        'user-agent': UA,
        'accept': 'text/html,application/xhtml+xml,application/pdf,*/*;q=0.8',
        'accept-language': 'ar,en;q=0.8',
        ...(cookieHeader() ? { cookie: cookieHeader() } : {})
      }
    });
    storeCookies(res);
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) break;
      current = new URL(loc, current).toString();
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects: ' + url);
}

function decodeEntities(s) {
  return String(s)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

function cleanText(html) {
  return decodeEntities(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function extractClassText(inner, tag, className) {
  const re = new RegExp('<' + tag + '\\b[^>]*class\\s*=\\s*["\'][^"\']*\\b' + className + '\\b[^"\']*["\'][^>]*>([\\s\\S]*?)<\\/' + tag + '>', 'i');
  const m = inner.match(re);
  return m ? cleanText(m[1]) : '';
}

function extractTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? cleanText(m[1]) : '';
}

function extractAnchors(html, pageUrl) {
  const anchors = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1];
    const inner = m[2];
    const hrefMatch = attrs.match(/href\s*=\s*["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    let href = decodeEntities(hrefMatch[1]).trim();
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) continue;
    try { href = new URL(href, pageUrl).toString(); } catch (e) { continue; }
    const lesson = href.match(/\/lesson\/(\d+)(?:[/?#]|$)/);
    const file = href.match(/\/download_files\/(\d+)(?:[/?#]|$)/);
    if (!lesson && !file) continue;
    anchors.push({
      href,
      lessonId: lesson ? Number(lesson[1]) : null,
      fileId: file ? Number(file[1]) : null,
      attrs,
      inner
    });
  }
  return anchors;
}

function parsePage(html, pageUrl) {
  const anchors = extractAnchors(html, pageUrl);
  const cards = [];
  const children = [];
  const attachments = [];
  for (const a of anchors) {
    if (a.lessonId) {
      const name = extractClassText(a.inner, 'span', 'name');
      const label = extractClassText(a.inner, 'span', 'label');
      if (name) cards.push({ ...a, name });
      if (label) children.push({ ...a, label });
    } else if (a.fileId) {
      attachments.push({
        ...a,
        title: extractClassText(a.inner, 'div', 'side-name') || extractClassText(a.inner, 'span', 'side-name'),
        info: extractClassText(a.inner, 'div', 'side-info') || extractClassText(a.inner, 'span', 'side-info')
      });
    }
  }
  const dates = Array.from(new Set(html.match(/\b\d{1,2}\s*\/\s*\d{1,2}\s*\/\s*\d{4}\b/g) || []));
  return {
    anchors,
    cards,
    children,
    attachments,
    dates,
    hasCollapse: /class\s*=\s*["'][^"']*section-collapse[^"']*["']/i.test(html),
    title: extractTitle(html)
  };
}

async function getPage(url) {
  if (pageCache.has(url)) return pageCache.get(url);
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await request(url);
      if (res.status !== 200) throw new Error('HTTP ' + res.status);
      const html = await res.text();
      fetchCount++;
      if (fetchCount % 25 === 0) console.log('fetched pages:', fetchCount);
      const page = { url, html, status: res.status, parsed: parsePage(html, url) };
      pageCache.set(url, page);
      await sleep(180);
      return page;
    } catch (err) {
      lastErr = err;
      await sleep(800 * attempt);
    }
  }
  throw lastErr;
}

function urlText(url) {
  try { return decodeURIComponent(url); } catch (e) { return url; }
}

function isOld(item) {
  const text = (item.name || item.label || item.title || '') + ' ' + urlText(item.href || item.url || '');
  return /قديم|القديمة|القديم/.test(text);
}

function parseSize(text) {
  const m = String(text || '').match(/(\d+(?:[.,]\d+)?)\s*(KB|MB|GB)/i);
  if (!m) return null;
  return Math.round(Number(m[1].replace(',', '.')) * (m[2].toUpperCase() === 'GB' ? 1099511627776 : m[2].toUpperCase() === 'MB' ? 1048576 : 1024));
}

function parseDownloadCount(text) {
  const m = String(text || '').match(/التنزيل\s*(\d+)/);
  return m ? Number(m[1]) : null;
}

function isTextbookCategory(name) {
  const n = String(name || '').replace(/\s+/g, ' ').trim();
  return /الكتب المقررة/.test(n) ||
    /^كتاب الطالب/.test(n) ||
    /^كتاب التمارين/.test(n) ||
    /^كتاب النشاط/.test(n) ||
    /^كتاب المادة/.test(n);
}

function isResourceIndicator(name) {
  const n = String(name || '').replace(/\s+/g, ' ').trim();
  return /دليل المعلم|أوراق عمل|أوراق العمل|ملخصات|الفاقد التعليمي|دوسيات|اختبار|^كتاب /.test(n);
}

async function exploreBranchPage(url, pathSegments, grade, depth) {
  if (depth > 6) {
    warnings.push({ type: 'max-depth', url, path: pathSegments });
    return;
  }
  if (visitedBranchPages.has(url)) return;
  visitedBranchPages.add(url);
  const page = await getPage(url);
  const parsed = page.parsed;

  const currentTextbookCards = parsed.cards.filter((c) => !isOld(c) && isTextbookCategory(c.name));
  const umbrellaBooksCards = currentTextbookCards.filter((c) => /الكتب المقررة/.test(c.name));
  const selectedCategoryCards = umbrellaBooksCards.length ? umbrellaBooksCards : currentTextbookCards;
  const resourceCards = parsed.cards.filter((c) => isResourceIndicator(c.name));
  const isSubject = selectedCategoryCards.length > 0 || parsed.hasCollapse || resourceCards.length > 0;

  if (isSubject) {
    const entry = {
      gradeId: grade.id,
      grade: grade.name,
      path: pathSegments,
      subjectName: pathSegments[pathSegments.length - 1],
      subjectUrl: url,
      pageTitle: parsed.title,
      categoryLinks: selectedCategoryCards.map((c) => ({ name: c.name, url: c.href })),
      cardNames: parsed.cards.map((c) => c.name),
      hasCollapse: parsed.hasCollapse,
      hasBookChildren: parsed.children.length > 0,
      hasAttachments: parsed.attachments.length > 0
    };
    if (!entry.categoryLinks.length) {
      warnings.push({ type: 'subject-without-current-books-link', url, path: pathSegments, cardNames: entry.cardNames });
    }
    if (umbrellaBooksCards.length > 1) {
      warnings.push({ type: 'multiple-current-books-links', url, path: pathSegments, links: entry.categoryLinks });
    }
    const key = entry.categoryLinks.map((c) => c.url).join('|');
    if (!subjects.some((s) => s.subjectUrl === url && s.categoryLinks.map((c) => c.url).join('|') === key)) {
      subjects.push(entry);
      console.log('SUBJECT', pathSegments.join(' / '), '->', entry.categoryLinks.map((c) => c.url).join(', ') || '(no book category)');
    }
    return;
  }

  if (parsed.children.length || parsed.attachments.length) {
    warnings.push({ type: 'unexpected-book-page-in-branch-crawl', url, path: pathSegments });
    return;
  }

  if (!parsed.cards.length) {
    warnings.push({ type: 'unknown-page-in-branch-crawl', url, path: pathSegments });
    return;
  }

  for (const card of parsed.cards) {
    if (isOld(card)) continue;
    if (card.name === 'كتب رياض أطفال') {
      // Kindergarten books are a single grade-level collection, not a subject page.
      if (!subjects.some((s) => s.subjectUrl === card.href && s.syntheticBookCollection)) {
        const entry = {
          gradeId: grade.id,
          grade: grade.name,
          path: pathSegments.concat(card.name),
          subjectName: card.name,
          subjectUrl: card.href,
          pageTitle: card.name,
          categoryLinks: [{ name: card.name, url: card.href }],
          cardNames: [card.name],
          hasCollapse: false,
          syntheticBookCollection: true
        };
        subjects.push(entry);
        console.log('BOOK-COLLECTION', entry.path.join(' / '), '->', card.href);
      }
      continue;
    }
    await exploreBranchPage(card.href, pathSegments.concat(card.name), grade, depth + 1);
  }
}

function bookFileRecord(subject, file, labels, page, pageUrl) {
  const sizeBytes = parseSize(file.info);
  const record = {
    id: file.fileId,
    title: file.title || cleanText(file.inner),
    sizeText: file.info.split(/\s{2,}|\n/)[0].trim(),
    sizeBytes,
    downloads: parseDownloadCount(file.info),
    downloadUrl: BASE + '/download/' + file.fileId,
    wrapperUrl: BASE + '/download_files/' + file.fileId,
    sourcePageUrl: pageUrl,
    sourcePageTitle: page.title,
    sourceDates: page.dates,
    subjectPath: subject.path,
    subjectName: subject.subjectName,
    grade: subject.grade,
    gradeId: subject.gradeId,
    categoryLabels: labels.slice()
  };
  if (!record.title) record.title = 'book-' + file.fileId;
  return record;
}

async function exploreBookPage(url, subject, labels, depth) {
  if (depth > 6) {
    warnings.push({ type: 'book-max-depth', url, path: subject.path, labels });
    return;
  }
  if (visitedBookPages.has(url)) return;
  visitedBookPages.add(url);
  const page = await getPage(url);
  const parsed = page.parsed;

  for (const file of parsed.attachments) {
    if (file.fileId === undefined) continue;
    if (filesById.has(file.fileId)) continue;
    const record = bookFileRecord(subject, file, labels, parsed, url);
    filesById.set(file.fileId, record);
    files.push(record);
  }

  // A page with attached files is a book page. Its .label links are related
  // resources/sibling books, not a nested hierarchy for this category.
  if (parsed.attachments.length > 0) return;

  for (const child of parsed.children) {
    if (isOld(child)) continue;
    if (/دليل المعلم|دليل معلم/.test(child.label)) continue;
    await exploreBookPage(child.href, subject, labels.concat(child.label), depth + 1);
  }

  if (!parsed.attachments.length && !parsed.children.length && parsed.cards.length) {
    warnings.push({ type: 'book-page-with-only-cards', url, path: subject.path, labels, cardNames: parsed.cards.map((c) => c.name) });
  }
  if (parsed.attachments.length === 0 && parsed.children.length === 0 && parsed.cards.length === 0) {
    warnings.push({ type: 'empty-book-page', url, path: subject.path, labels });
  }
}

async function exploreCategory(categoryUrl, subject) {
  if (visitedCategories.has(categoryUrl)) return;
  visitedCategories.add(categoryUrl);
  const page = await getPage(categoryUrl);
  const parsed = page.parsed;

  for (const file of parsed.attachments) {
    if (filesById.has(file.fileId)) continue;
    const record = bookFileRecord(subject, file, [], parsed, categoryUrl);
    filesById.set(file.fileId, record);
    files.push(record);
  }

  for (const child of parsed.children) {
    if (isOld(child)) continue;
    if (/دليل المعلم|دليل معلم/.test(child.label)) continue;
    await exploreBookPage(child.href, subject, [child.label], 1);
  }

  if (!parsed.children.length && !parsed.attachments.length) {
    warnings.push({ type: 'empty-book-category', url: categoryUrl, path: subject.path, cardNames: parsed.cards.map((c) => c.name) });
  }
}

async function main() {
  const args = process.argv.slice(2);
  const onlyGrade = args.find((a) => a.startsWith('--grade='));
  const gradeId = onlyGrade ? Number(onlyGrade.split('=')[1]) : null;
  console.log('Setting country to JO...');
  await request(BASE + '/country?location=JO');
  await sleep(300);

  const grades = gradeId ? GRADE_LIST.filter((g) => g.id === gradeId) : GRADE_LIST;
  for (const grade of grades) {
    const pathSegments = [grade.name];
    await exploreBranchPage(BASE + '/lesson/' + grade.id, pathSegments, grade, 0);
  }

  // Process each subject's current "الكتب المقررة" category.
  for (const subject of subjects) {
    for (const cat of subject.categoryLinks) {
      await exploreCategory(cat.url, subject);
    }
  }

  const totalBytes = files.reduce((sum, f) => sum + (f.sizeBytes || 0), 0);
  const catalog = {
    generatedAt: new Date().toISOString(),
    source: BASE,
    country: 'JO',
    grades: grades.map((g) => g.name),
    totals: {
      subjects: subjects.length,
      files: files.length,
      sizeBytes: totalBytes,
      subjectsWithFiles: new Set(files.map((f) => f.subjectPath.join(' / '))).size
    },
    subjects,
    files,
    warnings
  };
  fs.writeFileSync(OUTPUT, JSON.stringify(catalog, null, 2), 'utf8');
  console.log('Wrote catalog:', OUTPUT);
  console.log('Totals:', JSON.stringify(catalog.totals));
  console.log('Warnings:', warnings.length);
  const warningCounts = warnings.reduce((acc, w) => { acc[w.type] = (acc[w.type] || 0) + 1; return acc; }, {});
  console.log('Warning types:', JSON.stringify(warningCounts));
  console.log('Subjects without files:', subjects.filter((s) => !files.some((f) => f.subjectPath.join(' / ') === s.path.join(' / '))).map((s) => s.path.join(' / ')));
}

main().catch((err) => { console.error('CRAWL FAILED:', err); process.exit(1); });
