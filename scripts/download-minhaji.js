/* Download the catalogued minhaji.net books to a local folder with resume, verification, and disk-space checks. */
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const DEFAULT_CATALOG = path.join(__dirname, 'minhaji-catalog-selected.json');
const DEFAULT_OUT = path.join(process.env.USERPROFILE || process.cwd(), 'Downloads', 'منهاجي');
const MIN_FREE_BYTES = 1024 * 1024 * 1024; // keep at least 1 GB free on the target drive
const DELAY_MS = 350;
const MAX_RETRIES = 3;

function parseArgs(argv) {
  const args = { out: DEFAULT_OUT, catalog: DEFAULT_CATALOG, dryRun: false, concurrency: 1 };
  for (const arg of argv) {
    if (arg === '--dry-run') args.dryRun = true;
    else if (arg.startsWith('--out=')) args.out = path.resolve(arg.slice(6));
    else if (arg.startsWith('--catalog=')) args.catalog = path.resolve(arg.slice(10));
    else if (arg.startsWith('--grade=')) args.grade = arg.slice(8);
    else if (arg.startsWith('--subject=')) args.subject = arg.slice(10);
    else if (arg.startsWith('--concurrency=')) args.concurrency = Number(arg.slice(14));
    else if (arg === '--help') {
      console.log('Usage: node scripts/download-minhaji.js [--dry-run] [--out=FOLDER] [--catalog=FILE] [--grade=GRADE] [--subject=SUBJECT] [--concurrency=N]');
      process.exit(0);
    }
  }
  return args;
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function sanitizeSegment(value) {
  let s = String(value || '')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim();
  if (!s) s = 'book';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(s)) s = '_' + s;
  return s.slice(0, 80);
}

function sanitizeFileStem(value) {
  let s = String(value || '')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim();
  s = s.replace(/\.pdf$/i, '');
  if (!s) s = 'book';
  return s;
}

function getFreeBytes(dir) {
  const probe = fs.existsSync(dir) ? dir : path.dirname(dir);
  const s = fs.statfsSync(probe);
  return Number(s.bsize) * Number(s.bavail);
}

function readPdfHeader(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(5);
    const n = fs.readSync(fd, buf, 0, 5, 0);
    return n === 5 && buf.toString('ascii') === '%PDF-';
  } catch (e) {
    return false;
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (e) { /* ignore */ } }
  }
}

function buildTargets(files, outRoot) {
  const used = new Set();
  return files.map((record) => {
    const segments = (record.subjectPath || []).map(sanitizeSegment);
    const stem = sanitizeFileStem(record.title || ('book-' + record.id));
    let folder = path.join(outRoot, ...segments);
    let target = path.join(folder, (stem + '.pdf').slice(0, 180));
    // Keep the absolute path safely below the Windows path limit.
    if (target.length > 245) {
      const maxStem = Math.max(20, 245 - folder.length - 1 - 4);
      target = path.join(folder, stem.slice(0, maxStem) + '.pdf');
    }
    let key = target.toLowerCase();
    let n = 2;
    while (used.has(key)) {
      const suffix = ' (' + record.id + ')';
      target = path.join(folder, (stem.slice(0, Math.max(20, 185 - suffix.length - 4)) + suffix + '.pdf'));
      key = target.toLowerCase();
      n++;
    }
    used.add(key);
    return { record, target, relative: path.relative(outRoot, target) };
  });
}

async function downloadOne(record, target, tempTarget) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15 * 60 * 1000);
  try {
    const res = await fetch(record.downloadUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': UA,
        'accept': 'application/pdf,*/*;q=0.8',
        'referer': record.sourcePageUrl || 'https://app.minhaji.net/'
      }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const type = (res.headers.get('content-type') || '').toLowerCase();
    if (type && !type.includes('pdf') && !type.includes('octet-stream')) {
      throw new Error('Unexpected content type: ' + type);
    }
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tempTarget));
    if (!readPdfHeader(tempTarget)) throw new Error('Downloaded file is not a PDF');
    const size = fs.statSync(tempTarget).size;
    if (size < 1000) throw new Error('Downloaded file is too small');
    fs.renameSync(tempTarget, target);
    return size;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(args.catalog)) throw new Error('Catalog not found: ' + args.catalog);
  const catalog = JSON.parse(fs.readFileSync(args.catalog, 'utf8'));
  let files = catalog.files || [];
  if (args.grade) files = files.filter((f) => String(f.grade) === args.grade);
  if (args.subject) files = files.filter((f) => String(f.subjectName) === args.subject);

  fs.mkdirSync(args.out, { recursive: true });
  const targets = buildTargets(files, args.out);
  const knownBytes = targets.reduce((sum, t) => sum + (Number(t.record.sizeBytes) || 0), 0);
  const unknownSizes = targets.filter((t) => !t.record.sizeBytes).length;
  const freeBytes = getFreeBytes(args.out);

  console.log('Catalog:', args.catalog);
  console.log('Output:', args.out);
  console.log('Files:', targets.length, '| Known size GB:', (knownBytes / 1073741824).toFixed(2), '| Unknown sizes:', unknownSizes);
  console.log('Free GB:', (freeBytes / 1073741824).toFixed(2), '| Required + 1 GB margin:', ((knownBytes + MIN_FREE_BYTES) / 1073741824).toFixed(2));

  if (args.dryRun) {
    for (const t of targets.slice(0, 20)) console.log(t.record.grade, '|', t.record.subjectName, '|', t.target);
    console.log('Dry run only; no files downloaded.');
    return;
  }

  if (freeBytes < knownBytes + MIN_FREE_BYTES || unknownSizes > 0) {
    console.error('Not enough free space (or some file sizes are unknown). Free at least ' + (((knownBytes + MIN_FREE_BYTES) - freeBytes) / 1073741824).toFixed(2) + ' GB more and retry.');
    process.exit(2);
  }

  const concurrency = Math.max(1, Math.min(8, Number(args.concurrency) || 1));
  console.log('Concurrency:', concurrency);
  let downloaded = 0;
  let skipped = 0;
  let failed = 0;
  const failures = [];
  const startedAt = Date.now();
  let next = 0;
  let completed = 0;

  async function runWorker() {
    while (true) {
      const i = next++;
      if (i >= targets.length) return;
      const { record, target, relative } = targets[i];
      const freeNow = getFreeBytes(args.out);
      if (freeNow < MIN_FREE_BYTES) {
        console.error('Stopping: less than 1 GB free on the output drive.');
        process.exit(3);
      }
      if (fs.existsSync(target) && readPdfHeader(target)) {
        const size = fs.statSync(target).size;
        if (record.sizeBytes && Math.abs(size - record.sizeBytes) > Math.max(1024 * 1024, record.sizeBytes * 0.1)) {
          console.log('WARN existing file size differs from catalog:', relative, size, 'vs', record.sizeBytes);
        }
        skipped++;
        completed++;
        if (completed % 10 === 0) console.log('Progress:', completed, '/', targets.length);
        continue;
      }
      if (fs.existsSync(target)) {
        try { fs.unlinkSync(target); } catch (e) { /* ignore */ }
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const tempTarget = target + '.part';
      let attempt = 0;
      let ok = false;
      while (attempt < MAX_RETRIES && !ok) {
        attempt++;
        try {
          if (fs.existsSync(tempTarget)) {
            try { fs.unlinkSync(tempTarget); } catch (e) { /* ignore */ }
          }
          const size = await downloadOne(record, target, tempTarget);
          downloaded++;
          completed++;
          ok = true;
          console.log('[' + completed + '/' + targets.length + '] downloaded', (size / 1048576).toFixed(1) + ' MB', '->', relative);
          await sleep(DELAY_MS);
        } catch (err) {
          console.error('attempt', attempt, 'failed for', record.title, ':', err.message);
          if (fs.existsSync(tempTarget)) { try { fs.unlinkSync(tempTarget); } catch (e) { /* ignore */ } }
          if (attempt < MAX_RETRIES) await sleep(1000 * attempt);
        }
      }
      if (!ok) {
        failed++;
        completed++;
        failures.push({ id: record.id, title: record.title, url: record.downloadUrl, relative, error: 'failed after retries' });
        console.error('FAILED:', record.title);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => runWorker()));

  const result = {
    finishedAt: new Date().toISOString(),
    elapsedSeconds: Math.round((Date.now() - startedAt) / 1000),
    outRoot: args.out,
    total: targets.length,
    downloaded,
    skipped,
    failed,
    concurrency,
    failures
  };
  fs.writeFileSync(path.join(args.out, 'download-report.json'), JSON.stringify(result, null, 2), 'utf8');
  console.log('DONE:', JSON.stringify(result));
  if (failed) process.exit(4);
}

main().catch((err) => { console.error('DOWNLOAD FAILED:', err); process.exit(1); });
