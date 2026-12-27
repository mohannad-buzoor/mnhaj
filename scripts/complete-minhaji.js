/* Wait for the downloader to finish, then verify PDFs and build the local index. */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(process.argv[2] || path.join(process.env.USERPROFILE || process.cwd(), 'Downloads', 'منهاجي'));
const catalogPath = path.join(__dirname, 'minhaji-catalog-selected.json');
const reportPath = path.join(root, 'download-report.json');
const completionPath = path.join(root, 'completion-report.json');
const watcherStart = Date.now();
const MAX_WAIT_MS = 8 * 60 * 60 * 1000;

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function readHeaderPdf(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(5);
    const n = fs.readSync(fd, buf, 0, 5, 0);
    return n === 5 && buf.toString('ascii') === '%PDF-';
  } catch (e) {
    return false;
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (e) { /* ignore */ } }
  }
}

function readTrailerPdf(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, 4096);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    return buf.toString('latin1').includes('%%EOF');
  } catch (e) {
    return false;
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (e) { /* ignore */ } }
  }
}

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile()) {
      if (entry.name.toLowerCase().endsWith('.pdf')) out.pdfs.push(full);
      else if (entry.name.toLowerCase().endsWith('.part')) out.parts.push(full);
    }
  }
}

(async () => {
  console.log('Waiting for download report:', reportPath);
  let report = null;
  while (true) {
    if (fs.existsSync(reportPath)) {
      try {
        const candidate = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
        const finished = Date.parse(candidate.finishedAt || '');
        if (!Number.isNaN(finished) && finished >= watcherStart - 5000) {
          report = candidate;
          break;
        }
      } catch (e) { /* report may be mid-write; try again */ }
    }
    if (Date.now() - watcherStart > MAX_WAIT_MS) {
      console.error('Timed out waiting for download report.');
      process.exit(2);
    }
    await sleep(15000);
  }

  console.log('Download report received. Verifying...');
  const selected = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const expected = selected.files.length;
  const inventory = { pdfs: [], parts: [] };
  walk(root, inventory);

  let headerFailed = 0;
  let trailerMissing = 0;
  let totalBytes = 0;
  for (const file of inventory.pdfs) {
    if (!readHeaderPdf(file)) headerFailed++;
    if (!readTrailerPdf(file)) trailerMissing++;
    try { totalBytes += fs.statSync(file).size; } catch (e) { /* ignore */ }
  }

  const copyCatalog = path.join(root, 'catalog.json');
  fs.copyFileSync(catalogPath, copyCatalog);

  const indexPath = path.join(root, 'فهرس الكتب.html');
  const indexRun = spawnSync(process.execPath, [path.join(__dirname, 'index-books.js'), root, catalogPath], { encoding: 'utf8' });
  if (indexRun.stdout) console.log(indexRun.stdout.trim());
  if (indexRun.stderr) console.error(indexRun.stderr.trim());

  const ok = inventory.pdfs.length === expected && headerFailed === 0 && (!report || report.failed === 0) && inventory.parts.length === 0;
  const completion = {
    checkedAt: new Date().toISOString(),
    root,
    expectedFiles: expected,
    actualPdfFiles: inventory.pdfs.length,
    partialFiles: inventory.parts.length,
    pdfHeaderFailures: headerFailed,
    pdfTrailerMissing: trailerMissing,
    totalBytes,
    downloadReport: report,
    indexFile: fs.existsSync(indexPath) ? indexPath : null,
    catalog: copyCatalog,
    indexPath,
    indexExitCode: indexRun.status,
    ok
  };
  fs.writeFileSync(completionPath, JSON.stringify(completion, null, 2), 'utf8');
  console.log('Completion report:', completionPath);
  console.log('Verification:', JSON.stringify(completion));
  process.exit(ok ? 0 : 5);
})().catch((err) => { console.error('COMPLETION FAILED:', err); process.exit(1); });
