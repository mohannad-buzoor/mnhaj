'use strict';

/* =========================================================
   منهاج — توليد PDF من HTML جاهز للطباعة
   يستخدم Microsoft Edge/Chrome المثبت على الجهاز عبر puppeteer-core،
   مع مقاس A4 وهوامش 1.27 سم وتذييل يحمل اسم المعلم والمبحث والصف ورقم الصفحة.
   ========================================================= */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAX_HTML_BYTES = 25 * 1024 * 1024;
const RENDER_TIMEOUT_MS = 90000;

class PdfError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'PdfError';
    this.code = code || 'PDF_FAILED';
  }
}

function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function browserCandidates() {
  const list = [];
  if (process.env.MINHAJ_BROWSER_PATH) list.push(process.env.MINHAJ_BROWSER_PATH);
  if (process.env.EDGE_PATH) list.push(process.env.EDGE_PATH);
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || '';
    if (local) list.push(path.join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    list.push('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
    list.push('C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe');
    if (local) list.push(path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    list.push('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
    list.push('C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe');
  } else if (process.platform === 'darwin') {
    list.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    list.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  } else {
    list.push('/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  return Array.from(new Set(list.filter(Boolean)));
}

function findBrowser() {
  for (const candidate of browserCandidates()) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch (err) { /* تجاهل */ }
  }
  return null;
}

function pageMargins() {
  return { top: '1.27cm', bottom: '1.6cm', left: '1.27cm', right: '1.27cm' };
}

function footerTemplate(meta) {
  const teacher = escapeHtml(meta.teacherName || '................');
  const parts = [];
  if (meta.subject) parts.push('المبحث: ' + meta.subject);
  if (meta.grade) parts.push('الصف: ' + meta.grade);
  const center = escapeHtml(parts.join(' — ') || 'منهاج — ملفات المعلم');
  return '<div style="width:100%;padding:0 1.27cm;direction:rtl;font-family:Arial,Tahoma,sans-serif;font-size:9px;line-height:1.2;color:#111;display:flex;align-items:center;justify-content:space-between;">' +
    '<span>اسم المعلم: ' + teacher + '</span>' +
    '<span>' + center + '</span>' +
    '<span>صفحة <span class="pageNumber"></span> من <span class="totalPages"></span></span>' +
    '</div>';
}

function injectPdfCss(html) {
  const style = '<style id="minhaj-pdf-override">@media print { html, body { width:auto !important; margin:0 !important; padding:0 !important; } .sheet { width:auto !important; max-width:none !important; margin:0 !important; padding:0 !important; } }</style>';
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, style + '</head>');
  return style + html;
}

async function renderPdf(options) {
  const opts = options || {};
  const rawHtml = String(opts.html || '');
  if (!rawHtml.trim()) throw new PdfError('محتوى المستند فارغ.', 'EMPTY_HTML');
  if (Buffer.byteLength(rawHtml, 'utf8') > MAX_HTML_BYTES) {
    throw new PdfError('حجم المستند كبير جدًا لتحويله إلى PDF.', 'HTML_TOO_LARGE');
  }
  const executablePath = findBrowser();
  if (!executablePath) {
    throw new PdfError('لم يتم العثور على Microsoft Edge أو Google Chrome على هذا الجهاز. ثبّت Edge أو اضبط MINHAJ_BROWSER_PATH.', 'BROWSER_MISSING');
  }

  let puppeteer;
  try {
    puppeteer = require('puppeteer-core');
  } catch (err) {
    throw new PdfError('مكوّن توليد PDF غير مثبت. شغّل npm install.', 'PDF_DEPENDENCY_MISSING');
  }

  const html = injectPdfCss(rawHtml);
  const landscape = /@page[^}]*\blandscape\b/i.test(rawHtml) || /class=["'][^"']*\blandscape\b/i.test(rawHtml);
  const meta = opts.meta || {};
  const footer = footerTemplate(meta);
  let browser = null;

  try {
    browser = await puppeteer.launch({
      executablePath: executablePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-component-update',
        '--font-render-hinting=none',
        '--hide-scrollbars'
      ]
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 1240, height: 1754, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: ['load', 'networkidle0'], timeout: RENDER_TIMEOUT_MS });
    await page.emulateMediaType('print');
    const pdf = await page.pdf({
      format: 'A4',
      landscape: landscape,
      printBackground: true,
      preferCSSPageSize: false,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: footer,
      margin: pageMargins(),
      timeout: RENDER_TIMEOUT_MS
    });
    if (!pdf || !pdf.length) throw new PdfError('تعذر إنشاء ملف PDF.', 'EMPTY_PDF');
    return Buffer.from(pdf);
  } catch (err) {
    if (err instanceof PdfError) throw err;
    throw new PdfError('تعذر تحويل المستند إلى PDF: ' + String(err && err.message ? err.message : err).slice(0, 300), 'PDF_RENDER_FAILED');
  } finally {
    if (browser) {
      try { await browser.close(); } catch (err) { /* تجاهل */ }
    }
  }
}

module.exports = {
  PdfError: PdfError,
  renderPdf: renderPdf,
  findBrowser: findBrowser
};
