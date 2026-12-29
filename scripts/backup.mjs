// Copies everything that cannot be downloaded or built again to a new folder: npm run backup [-- folder]
// The website may run meanwhile. The backup holds the key for saved passwords, so keep it as safe as the reports.
// ponytail: a full copy every time, and old ones stay. Share unchanged files between backups when they take too much room.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA = path.resolve(process.env.OPENPBI_DATA ?? 'data'), place = path.resolve(process.argv[2] ?? path.join(os.homedir(), 'OpenPBI-backups'));
const inside = (dir, file) => { const way = path.relative(dir, file); return !way || !way.startsWith('..') && !path.isAbsolute(way); };
if (inside(process.cwd(), place) || inside(DATA, place)) { console.error('Choose a folder outside OpenPBI, or the backup is lost together with it.'); process.exit(1); }

const now = new Date(), two = n => String(n).padStart(2, '0');
const name = `openpbi-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
const done = path.join(place, name), part = done + '.part'; // the name without .part is there only when everything is copied
fs.mkdirSync(place, { recursive: true });
fs.mkdirSync(part, { mode: 0o700 });

// A database in use is spread over several files, so SQLite itself makes the copy. The profiles of test browsers are left out.
const database = file => path.dirname(file) === DATA && /\.db(-wal|-shm)?$/.test(file), browser = file => path.dirname(file) === path.join(DATA, 'dev-tools') && /^edge\d+$/.test(path.basename(file));
if (fs.existsSync(DATA)) fs.cpSync(DATA, path.join(part, 'data'), { recursive: true, dereference: true, preserveTimestamps: true, filter: file => !database(file) && !browser(file) });
for (const file of fs.existsSync(DATA) ? fs.readdirSync(DATA).filter(f => f.endsWith('.db')) : []) {
  const from = new DatabaseSync(path.join(DATA, file), { readOnly: true }), to = path.join(part, 'data', file);
  from.exec('PRAGMA busy_timeout = 5000');
  from.prepare('VACUUM INTO ?').run(to);
  from.close();
  const copy = new DatabaseSync(to, { readOnly: true }), { integrity_check: state } = copy.prepare('PRAGMA integrity_check').get();
  copy.close();
  if (state !== 'ok') throw new Error(`The copy of ${file} is damaged: ${state}`);
}
// Beside the data: the settings, the certificates, and what a developer has here that git does not send anywhere.
for (const other of ['.env', '.env.local', 'certs', 'files', '.git', '.beads', '.impeccable', 'tests/local', 'HANDOFF.md', 'SPEC.md', 'PRODUCT.md', 'DESIGN.md']) if (fs.existsSync(other)) fs.cpSync(other, path.join(part, other), { recursive: true, dereference: true, preserveTimestamps: true });
fs.renameSync(part, done);

const files = fs.readdirSync(done, { recursive: true, withFileTypes: true }).filter(f => f.isFile()), size = files.reduce((sum, f) => sum + fs.statSync(path.join(f.parentPath, f.name)).size, 0);
console.log(`${files.length} files, ${Math.round(size / 2 ** 20)} MB: ${done}`);
