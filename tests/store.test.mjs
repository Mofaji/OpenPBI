// A data folder from before the product was renamed keeps working: its database, its settings and its saved passwords.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-store-'));
Object.assign(process.env, { OPENPBI_DATA: DATA, SESSION_SECRET: 'x'.repeat(64) });
const before = new DatabaseSync(path.join(DATA, 'powerbye.db'));
before.exec(`CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO setting VALUES ('signUp', '"invited"');
  CREATE TABLE access (kind TEXT NOT NULL, target TEXT NOT NULL, email TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY (kind, target, email)); INSERT INTO access VALUES ('report', 'gone', 'ana@example.com', 'editor'), ('workspace', 'general', 'eve@example.com', 'viewer')`);
before.close();
const { all, brand, db, signUpRule, unseal } = await import('../src/server/store.mjs');
after(() => { db().close(); fs.rmSync(DATA, { recursive: true, force: true }); });

test('a data folder from before the new name keeps its accounts, settings and saved passwords', () => {
  assert.equal(signUpRule(), 'invited');
  assert.equal(brand().name, 'OpenPBI');
  assert.equal(fs.existsSync(path.join(DATA, 'openpbi.db')), false); // a second database would look like an empty website
  // Sealed by the last version with the old name.
  assert.equal(unseal('b8CF2IofOoPrYw05NwmDOMVbAJhp1HuQRKkzogf6f6XWJ2PsE/EbDY7SDgYNEIXMjQ=='), 'the database password');
});

test('an old share of a report that is gone does not wait for a new report with the same id', () => {
  assert.deepEqual(all('SELECT email FROM access'), [{ email: 'eve@example.com' }]);
});
