/* Select the newest edition for each textbook part and write the final catalog. */
const fs = require('node:fs');
const path = require('node:path');

const input = process.argv[2] || path.join(__dirname, 'minhaji-catalog.json');
const output = process.argv[3] || path.join(__dirname, 'minhaji-catalog-selected.json');

function extractYear(text) {
  const matches = String(text || '').match(/\b20\d{2}\b/g);
  return matches ? Math.max(...matches.map(Number)) : null;
}

function baseTitle(title) {
  return String(title || '').replace(/\b20\d{2}\b/g, '').replace(/\s+/g, ' ').trim();
}

function gradeMismatch(file) {
  const map = {
    'الأول': 'الصف الأول',
    'الثاني': 'الصف الثاني',
    'الثالث': 'الصف الثالث',
    'الرابع': 'الصف الرابع',
    'الخامس': 'الصف الخامس',
    'السادس': 'الصف السادس',
    'السابع': 'الصف السابع',
    'الثامن': 'الصف الثامن',
    'التاسع': 'الصف التاسع',
    'العاشر': 'الصف العاشر',
    'الحادي عشر': 'الصف الحادي عشر',
    'الثاني عشر': 'الصف الثاني عشر'
  };
  const re = /(?:للصف|الصف)\s+(الثاني عشر|الحادي عشر|الأول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر)/;
  const m = String(file.title || '').match(re);
  if (!m) return null;
  const titleGrade = map[m[1]];
  return titleGrade && titleGrade !== file.grade ? titleGrade : null;
}

const catalog = JSON.parse(fs.readFileSync(input, 'utf8'));
const groups = new Map();
for (const file of catalog.files) {
  const key = file.subjectPath.join(' / ') + ' || ' +
    file.categoryLabels.join(' > ') + ' || ' + baseTitle(file.title);
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(file);
}

const kept = [];
const dropped = [];
for (const [key, list] of groups) {
  let winners;
  if (list.length === 1) {
    winners = list;
  } else {
    const years = list.map((file) => extractYear(file.title));
    const maxYear = Math.max(...years.filter((year) => year !== null));
    if (!Number.isFinite(maxYear)) {
      winners = list;
    } else {
      winners = list.filter((file) => extractYear(file.title) === maxYear);
    }
  }
  kept.push(...winners);
  for (const file of list) {
    if (!winners.includes(file)) dropped.push({ id: file.id, title: file.title, reason: 'older edition' });
  }
}

for (const file of kept) {
  const mismatch = gradeMismatch(file);
  if (mismatch) {
    file.qualityFlags = Array.isArray(file.qualityFlags) ? file.qualityFlags : [];
    file.qualityFlags.push('title-mentions-grade:' + mismatch);
  }
}

const selected = {
  generatedAt: new Date().toISOString(),
  source: catalog.source,
  country: catalog.country,
  grades: catalog.grades,
  totals: {
    subjects: catalog.subjects.length,
    files: kept.length,
    sizeBytes: kept.reduce((sum, file) => sum + (Number(file.sizeBytes) || 0), 0),
    subjectsWithFiles: new Set(kept.map((file) => file.subjectPath.join(' / '))).size,
    olderEditionsDropped: dropped.length
  },
  selection: {
    policy: 'Newest explicit year within each subject/category/title group; otherwise keep as-is.',
    droppedOlderEditions: dropped
  },
  subjects: catalog.subjects,
  files: kept,
  warnings: catalog.warnings
};

fs.writeFileSync(output, JSON.stringify(selected, null, 2), 'utf8');
console.log('Wrote:', output);
console.log('Files:', selected.totals.files, '| Size GB:', (selected.totals.sizeBytes / 1073741824).toFixed(2), '| Dropped older editions:', dropped.length);
console.log('Quality flags:', kept.filter((file) => file.qualityFlags && file.qualityFlags.length).map((file) => ({ title: file.title, flags: file.qualityFlags })));
