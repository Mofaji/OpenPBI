// The local database, data/openpbi.db: settings, workspaces, folders, reports and who may open what.
// Better Auth keeps its own tables (user, session, account, verification) in the same file.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, StatementSync } from 'node:sqlite';

export const DATA = process.env.OPENPBI_DATA ?? path.join(/* turbopackIgnore: true */ process.cwd(), 'data');
export const HOME = 'general'; // the workspace that is always there
// Every table with rows about one report, and how they name it.
const ABOUT = [['access', "kind = 'report' AND target"], ...['member', 'opened', 'refresh', 'refreshed', 'project', 'held'].map(table => [table, 'report'])];

// ponytail: Node 22.14 has no columns(), which Better Auth asks for. Remove once "engines" is at least 22.16.
StatementSync.prototype.columns ??= function () { return /^\s*(select|with|pragma|values)\b|\breturning\b/i.test(this.sourceSQL) ? [{}] : []; };

export function db() {
  return globalThis.__openpbiDb ??= (() => {
    fs.mkdirSync(DATA, { recursive: true });
    const old = path.join(DATA, 'powerbye.db'); // from before the product got its name; used as it is, so nothing has to move
    const file = new DatabaseSync(fs.existsSync(old) ? old : path.join(DATA, 'openpbi.db'));
    file.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS workspace (id TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS folder (id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspace ON DELETE CASCADE, name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS report (id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspace, folder TEXT REFERENCES folder ON DELETE SET NULL, name TEXT NOT NULL, deleted INTEGER);
      CREATE TABLE IF NOT EXISTS access (kind TEXT NOT NULL CHECK (kind IN ('workspace', 'report')), target TEXT NOT NULL, email TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('viewer', 'editor')), PRIMARY KEY (kind, target, email));
      CREATE TABLE IF NOT EXISTS member (report TEXT NOT NULL, role TEXT NOT NULL, email TEXT NOT NULL, PRIMARY KEY (report, role, email));
      CREATE TABLE IF NOT EXISTS opened (email TEXT NOT NULL, report TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, report));
      CREATE TABLE IF NOT EXISTS source (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, config TEXT NOT NULL, password TEXT);
      CREATE TABLE IF NOT EXISTS refresh (report TEXT PRIMARY KEY, tables TEXT NOT NULL, every TEXT NOT NULL, at TEXT NOT NULL, by TEXT NOT NULL, since INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS refreshed (report TEXT NOT NULL, at INTEGER NOT NULL, ms INTEGER NOT NULL, by TEXT, problem TEXT, rows TEXT);
      CREATE TABLE IF NOT EXISTS repo (id TEXT PRIMARY KEY, name TEXT NOT NULL, branch TEXT NOT NULL, token TEXT, workspace TEXT NOT NULL, by_ TEXT NOT NULL, commit_ TEXT, etag TEXT, found TEXT, rows_ TEXT, checked INTEGER, problem TEXT);
      CREATE TABLE IF NOT EXISTS project (report TEXT PRIMARY KEY, repo TEXT NOT NULL, path TEXT NOT NULL, live TEXT, commit_ TEXT, tried TEXT, held TEXT, approved TEXT);
      -- What came from GitHub and waits for an administrator. name: a table whose rows decide who sees what, or '' for the design. what: the change, or the reason for the design.
      CREATE TABLE IF NOT EXISTS held (report TEXT NOT NULL, name TEXT NOT NULL, hash TEXT NOT NULL, what TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (report, name));
      CREATE TABLE IF NOT EXISTS log (at INTEGER NOT NULL, by TEXT NOT NULL, what TEXT NOT NULL);
      INSERT OR IGNORE INTO workspace VALUES ('${HOME}', 'General');
      -- Nothing stays behind when a report goes: a later one can get the same id, and nobody may open it because of an old share.
      CREATE TRIGGER IF NOT EXISTS report_gone AFTER DELETE ON report BEGIN ${ABOUT.map(([table, id]) => `DELETE FROM ${table} WHERE ${id} = old.id;`).join(' ')} END;
      ${ABOUT.map(([table, id]) => `DELETE FROM ${table} WHERE ${id} NOT IN (SELECT id FROM report);`).join(' ')} -- left by version 0.2.0 and before`);
    return file;
  })();
}
// Rows become plain objects, because React does not pass SQLite's own kind to the browser.
export const all = (sql, ...values) => db().prepare(sql).all(...values).map(row => ({ ...row }));
export const one = (sql, ...values) => { const row = db().prepare(sql).get(...values); return row && { ...row }; };
export const run = (sql, ...values) => db().prepare(sql).run(...values).changes;

export const setting = key => { const row = one('SELECT value FROM setting WHERE key = ?', key); return row && JSON.parse(row.value); };
export const saveSetting = (key, value) => run('INSERT INTO setting VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));

// Writes down who changed what people may open, see or do. It names people, so it is kept for a year and not for ever.
export const log = (by, what) => { run('INSERT INTO log VALUES (?, ?, ?)', Date.now(), by, what); run('DELETE FROM log WHERE at < ?', Date.now() - 365 * 864e5); };

// Passwords of other services are kept encrypted, so a copy of the database file alone does not reveal them.
// The text in the key is the old name of the product. It must stay: with another text, no saved password can be read.
const key = () => Buffer.from(crypto.hkdfSync('sha256', process.env.SESSION_SECRET, '', 'powerbye settings', 32));
export function seal(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv), body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
export function unseal(sealed) {
  const b = Buffer.from(sealed, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

const DEFAULT_NAME = 'OpenPBI';
export function brand() {
  const { name = DEFAULT_NAME, logo, color = null } = setting('brand') ?? {};
  return { name, own: name !== DEFAULT_NAME, logo: logo ? `/api/brand?${logo.version}` : null, color };
}
export const signUpRule = () => setting('signUp') ?? 'invited'; // or 'anyone'
