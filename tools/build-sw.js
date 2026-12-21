// Writes the file list and a version (hash of the contents) into sw.js.
// node tools/build-sw.js          update sw.js
// node tools/build-sw.js --check  fail if sw.js is out of date (players would keep the old game)
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const ROOT = path.join(__dirname, '..');
const list = d => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))
  .flatMap(f => (f.isDirectory() ? list(`${d}/${f.name}`) : [`${d}/${f.name}`])).filter(f => !f.endsWith('.txt'));
const files = ['index.html', 'style.css', 'manifest.webmanifest', ...list('css'), ...list('js'), ...list('icons')];
const h = crypto.createHash('sha256');
for (const f of files) {
  let b = fs.readFileSync(path.join(ROOT, f));
  if (!f.endsWith('.png')) b = Buffer.from(b.toString('utf8').replace(/\r\n/g, '\n'));
  h.update(f + '\0' + b.length + '\0').update(b);
}
const sw = path.join(ROOT, 'sw.js'), old = fs.readFileSync(sw, 'utf8');
const names = ['./', ...files.slice(1)];
const now = old.replace(/^const VERSION = .*;$/m, `const VERSION = '${h.digest('hex').slice(0, 12)}';`)
  .replace(/^const FILES = \[[^\]]*\];$/m, `const FILES = [\n${names.map(n => `  '${n}',`).join('\n')}\n];`);
if (process.argv[2] === '--check') {
  if (now !== old) { console.error('sw.js is out of date: run node tools/build-sw.js'); process.exit(1); }
  console.log('sw.js is up to date');
} else if (now !== old) { fs.writeFileSync(sw, now); console.log('sw.js updated'); }
