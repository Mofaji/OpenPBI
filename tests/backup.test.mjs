import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const script = path.resolve('scripts/backup.mjs');

test('a backup made while the website runs holds the accounts, the reports and the settings', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-backup-')), from = path.join(root, 'site'), to = path.join(root, 'copies'), { OPENPBI_DATA, ...env } = process.env;
  const back = place => spawnSync(process.execPath, ['--no-warnings', script, place], { cwd: from, env, encoding: 'utf8' });
  for (const dir of ['data/reports/sales/v1', 'data/dev-tools/edge9000']) fs.mkdirSync(path.join(from, dir), { recursive: true });
  fs.writeFileSync(path.join(from, '.env.local'), 'SESSION_SECRET=x');
  fs.writeFileSync(path.join(from, 'data/reports/sales/v1/model.json'), '{}');
  const db = new DatabaseSync(path.join(from, 'data/openpbi.db')); // stays open, so its rows are still in the file beside it
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE user (email TEXT); INSERT INTO user VALUES ('ana@example.com')");
  try {
    assert.equal(back(path.join(from, 'data', 'copies')).status, 1, 'not inside OpenPBI itself');
    const { status, stderr } = back(to);
    assert.equal(status, 0, stderr);
    const [name, ...others] = fs.readdirSync(to), copy = path.join(to, name);
    assert.deepEqual([others, /^openpbi-[\d-]+$/.test(name)], [[], true]);
    assert.deepEqual(fs.readdirSync(copy, { recursive: true }).map(f => f.replaceAll('\\', '/')).filter(f => /\./.test(f)).sort(), ['.env.local', 'data/openpbi.db', 'data/reports/sales/v1/model.json']);
    assert.equal(fs.existsSync(path.join(copy, 'data/dev-tools/edge9000')), false);
    const read = new DatabaseSync(path.join(copy, 'data/openpbi.db'), { readOnly: true });
    assert.equal(read.prepare('SELECT email FROM user').get().email, 'ana@example.com');
    read.close();
  } finally { db.close(); fs.rmSync(root, { recursive: true, force: true }); }
});
