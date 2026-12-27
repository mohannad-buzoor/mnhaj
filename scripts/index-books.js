/* Build a local HTML index of the downloaded textbook PDFs. */
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(process.argv[2] || path.join(process.env.USERPROFILE || process.cwd(), 'Downloads', 'منهاجي'));
const catalogPath = process.argv[3] ? path.resolve(process.argv[3]) : path.join(__dirname, 'minhaji-catalog-selected.json');
const outFile = path.join(root, 'فهرس الكتب.html');
const gradesOrder = (() => {
  try { return JSON.parse(fs.readFileSync(catalogPath, 'utf8')).grades || []; } catch (e) { return []; }
})();

const tree = { name: '', dirs: new Map(), files: [] };
function insert(parts, fullPath) {
  let node = tree;
  for (const part of parts.slice(0, -1)) {
    if (!node.dirs.has(part)) node.dirs.set(part, { name: part, dirs: new Map(), files: [] });
    node = node.dirs.get(part);
  }
  const stat = fs.statSync(fullPath);
  node.files.push({ name: parts[parts.length - 1], fullPath, size: stat.size });
}

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'فهرس الكتب.html' || entry.name === 'download-report.json') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.pdf')) {
      const rel = path.relative(root, full).split(path.sep);
      insert(rel, full);
    }
  }
}
walk(root);

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function fmtSize(bytes) {
  if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(2) + ' GB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}
function hrefFor(fullPath) {
  const rel = path.relative(root, fullPath).split(path.sep).map(encodeURIComponent).join('/');
  return rel;
}
const collator = new Intl.Collator('ar');
function sortDirNames(node) {
  const names = Array.from(node.dirs.keys());
  const gradeIndex = new Map(gradesOrder.map((g, i) => [g, i]));
  names.sort((a, b) => {
    const ai = gradeIndex.has(a) ? gradeIndex.get(a) : Infinity;
    const bi = gradeIndex.has(b) ? gradeIndex.get(b) : Infinity;
    if (ai !== bi) return ai - bi;
    return collator.compare(a, b);
  });
  return names;
}
function renderNode(node, depth) {
  const parts = [];
  for (const file of node.files.sort((a, b) => collator.compare(a.name, b.name))) {
    parts.push('<li><a href="' + esc(hrefFor(file.fullPath)) + '">' + esc(file.name) + '</a><span class="size">' + fmtSize(file.size) + '</span></li>');
  }
  for (const name of sortDirNames(node)) {
    const child = node.dirs.get(name);
    const level = depth === 0 ? 'grade' : (depth === 1 ? 'subject' : 'sub');
    parts.push('<li class="folder"><details class="' + level + '" open><summary>' + esc(name) + '</summary><ul>');
    parts.push(renderNode(child, depth + 1));
    parts.push('</ul></details></li>');
  }
  return parts.join('');
}

// handle file <ul> for the root: renderNode assumes its caller opened a <ul> around directories.
// Build a custom root because root has only directories for the grades.
const gradeParts = [];
for (const name of sortDirNames(tree)) {
  const child = tree.dirs.get(name);
  gradeParts.push('<details class="grade" open><summary>' + esc(name) + '</summary><ul>');
  gradeParts.push(renderNode(child, 1));
  gradeParts.push('</ul></details>');
}
const totalFiles = (function count(node) {
  let n = node.files.length;
  for (const child of node.dirs.values()) n += count(child);
  return n;
})(tree);
const totalBytes = (function sum(node) {
  let b = node.files.reduce((s, f) => s + f.size, 0);
  for (const child of node.dirs.values()) b += sum(child);
  return b;
})(tree);

const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>فهرس كتب منهاجي — المنهاج الأردني</title>
<style>
  :root { color-scheme: light; --ink:#163b34; --muted:#5a756d; --line:#d9e5e0; --bg:#f4f9f7; --card:#fff; --accent:#0f766e; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font-family:"Tajawal","Segoe UI",Tahoma,sans-serif; }
  header { background:#0f3f37; color:#ecfff9; padding:24px 20px; }
  header h1 { margin:0 0 6px; font-size:24px; }
  header p { margin:0; color:#bfe3d8; font-size:14px; }
  main { max-width:1100px; margin:0 auto; padding:18px; }
  .summary { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:12px 16px; margin-bottom:16px; }
  details { border:1px solid var(--line); border-radius:10px; background:var(--card); margin:8px 0; }
  summary { cursor:pointer; padding:10px 14px; font-weight:700; background:#edf7f3; border-radius:10px; }
  details.grade > summary { font-size:18px; background:#dff1ea; }
  details.subject > summary { background:#f4faf7; }
  details.sub > summary { background:#fbfdfc; font-weight:600; }
  ul { list-style:none; margin:0; padding:0 16px 8px 0; }
  li { padding:5px 0; border-bottom:1px dashed #e5efeb; display:flex; gap:12px; align-items:baseline; flex-wrap:wrap; }
  li:last-child { border-bottom:0; }
  a { color:#0b6b62; text-decoration:none; }
  a:hover { text-decoration:underline; }
  .size { color:var(--muted); font-size:12px; }
  details > ul { padding-top:4px; }
</style>
</head>
<body>
<header>
  <h1>فهرس كتب منهاجي — المنهاج الأردني</h1>
  <p>ملفات PDF محلية للاستخدام الشخصي، مرتبة حسب الصف ثم المبحث. المصدر: app.minhaji.net</p>
</header>
<main>
  <div class="summary">إجمالي الملفات: <strong>${totalFiles}</strong> — الحجم: <strong>${fmtSize(totalBytes)}</strong> — تم إنشاء الفهرس: ${new Date().toLocaleString('ar-EG')}</div>
  ${gradeParts.join('\n')}
</main>
</body>
</html>`;
fs.writeFileSync(outFile, html, 'utf8');
console.log('Wrote index:', outFile);
console.log('PDF files:', totalFiles, '| GB:', (totalBytes / 1073741824).toFixed(2));
