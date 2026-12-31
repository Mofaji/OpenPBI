// Accounts and who may open what, on an empty database in a temporary folder.
import test, { after, mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-')), salt = crypto.randomBytes(16), OLD = `${salt.toString('hex')}:${crypto.scryptSync('the old password', salt, 64).toString('hex')}`;
Object.assign(process.env, { OPENPBI_DATA: DATA, PUBLIC_URL: 'http://127.0.0.1:3000', SESSION_SECRET: 'x'.repeat(64), ADMIN_EMAIL: 'Boss@example.com', ADMIN_PASSWORD_HASH: OLD });
const { getAuth, OPEN_PATHS, sameOrigin } = await import('../src/server/auth.mjs');
const { act, openFor, place, recent, reportRole, rolesInUse, sharedWith, workspace, workspaces, publish } = await import('../src/server/library.mjs');
const { count } = await import('../src/server/limits.mjs');
const { codes } = await import('../src/server/mail.mjs');
const { all, db, log, one, run, saveSetting, seal, unseal } = await import('../src/server/store.mjs');
after(() => { db().close(); fs.rmSync(DATA, { recursive: true, force: true }); });

const auth = await getAuth(), PASSWORD = 'a long password';
let from = 1; // every person has an own address, so the limit for one address does not mix the tests
async function call(route, body, cookie, ip = `10.0.0.${from++}`) {
  const response = await auth.handler(new Request('http://127.0.0.1:3000/api/auth/' + route, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:3000', 'X-Forwarded-For': ip, ...(cookie && { Cookie: cookie }) } }));
  return { ...await response.json().catch(() => ({})), status: response.status, cookie: response.headers.getSetCookie().find(c => c.includes('session_token=')), device: response.headers.getSetCookie().find(c => c.startsWith('openpbi.device=')) };
}
const signIn = (email, password, cookie, ip) => call('sign-in/email', { email, password }, cookie, ip);
const later = () => mock.timers.tick(11_000); // the library itself allows 3 sign-ins in 10 seconds from one place
const lastMail = () => { const box = path.join(DATA, 'outbox'); return fs.readFileSync(path.join(box, fs.readdirSync(box).sort().at(-1)), 'utf8'); };
const code = () => /code is (\d{8})\n/.exec(lastMail())[1];
const person = email => { const u = one('SELECT id, name, email, role FROM user WHERE email = ?', email); return { ...u, admin: u.role === 'admin' }; };
async function join(email) { await call('sign-up/email', { name: email[0].toUpperCase(), email, password: PASSWORD }); await call('email-otp/verify-email', { email, otp: code(), password: PASSWORD }); return person(email); }

test('the administrator of the first version signs in with the same password', async () => {
  assert.equal((await signIn('boss@example.com', 'the old password')).status, 200);
  assert.equal(person('boss@example.com').role, 'admin');
});

test('a new website takes only invited people, and does not say who was invited', async () => {
  assert.equal((await call('sign-up/email', { name: 'Ana', email: 'ana@example.com', password: PASSWORD })).status, 200);
  assert.equal(one("SELECT 1 AS yes FROM user WHERE email = 'ana@example.com'"), undefined);
  assert.equal(fs.existsSync(path.join(DATA, 'outbox')), false, 'no code either');
  saveSetting('signUp', 'anyone'); // for the tests below
});

test('sign-up needs the code from the email, and nobody can make themselves administrator', async () => {
  const up = await call('sign-up/email', { name: 'Ana', email: 'Ana@example.com', password: PASSWORD, role: 'admin', blocked: false });
  assert.ok(!up.cookie);
  assert.equal((await signIn('ana@example.com', PASSWORD)).status, 403);
  const right = code(), wrong = right === '00000000' ? '00000001' : '00000000';
  assert.equal((await call('email-otp/verify-email', { email: 'ana@example.com', otp: wrong, password: PASSWORD })).status, 400);
  const { cookie } = await call('email-otp/verify-email', { email: 'ana@example.com', otp: right, password: PASSWORD });
  assert.match(cookie, /HttpOnly/i); assert.match(cookie, /SameSite=Lax/i);
  assert.equal(person('ana@example.com').role, 'member');
  assert.equal((await call('email-otp/verify-email', { email: 'ana@example.com', otp: right, password: PASSWORD })).status, 400, 'a code works once');
});

test('a password typed by someone else does not survive when the owner of the address signs up', async () => {
  await call('sign-up/email', { name: 'X', email: 'eve@example.com', password: 'the attacker password' });
  await join('eve@example.com');
  assert.equal((await signIn('eve@example.com', 'the attacker password')).status, 401);
  assert.equal((await signIn('eve@example.com', PASSWORD)).status, 200);
});

test('someone who signs up right after the owner of the address does not get the account', async () => {
  const email = 'ivy@example.com', theirs = 'the attacker password', verify = (otp, password) => call('email-otp/verify-email', { email, otp, password });
  await call('sign-up/email', { name: 'Ivy', email, password: PASSWORD });
  const first = code();
  await call('sign-up/email', { name: 'Ivy', email, password: theirs });
  const newest = code();
  for (const [otp, password] of [[first, PASSWORD], [first, theirs], [newest, PASSWORD], [newest, undefined], [newest, { a: 1 }]]) { const said = await verify(otp, password); assert.deepEqual([said.status, said.code, said.cookie], [400, 'INVALID_OTP', undefined]); }
  assert.equal(one('SELECT emailVerified FROM user WHERE email = ?', email).emailVerified, 0);
  assert.equal((await signIn(email, theirs)).status, 403);
  // The owner signs up again, and it works.
  await join(email);
  assert.deepEqual([(await signIn(email, PASSWORD)).status, (await signIn(email, theirs)).status], [200, 401]);
  // A confirmed account is never opened with a code.
  await call('email-otp/send-verification-otp', { email, type: 'email-verification' });
  assert.equal((await verify(code(), PASSWORD)).status, 400);
});

test('a new password ends every session', async () => {
  const { id } = await join('ben@example.com');
  assert.ok(one('SELECT 1 AS yes FROM session WHERE userId = ?', id));
  await call('email-otp/request-password-reset', { email: 'ben@example.com' });
  assert.equal((await call('email-otp/reset-password', { email: 'ben@example.com', otp: code(), password: 'another long password' })).status, 200);
  assert.equal(one('SELECT 1 AS yes FROM session WHERE userId = ?', id), undefined);
  assert.equal((await signIn('ben@example.com', 'another long password')).status, 200);
});

test('wrong passwords close sign-in for whoever types them, and the owner still gets in', async t => {
  const email = 'cat@example.com', thief = '10.9.9.9', closed = /failed attempts/;
  await join(email);
  const { device } = await signIn(email, PASSWORD), known = device.split(';')[0];
  assert.match(device, /HttpOnly/i); assert.match(device, /SameSite=Lax/i);
  mock.timers.enable({ apis: ['Date'], now: Date.now() }); t.after(() => mock.timers.reset());
  for (let i = 0; i < 5; i++) { later(); assert.equal((await signIn(email, 'wrong', undefined, thief)).status, 401); }
  later();
  const stopped = await signIn(email, PASSWORD, undefined, thief);
  assert.equal(stopped.status, 429); assert.match(stopped.message, closed);
  assert.equal((await signIn(email, PASSWORD)).status, 200, 'from another place');
  // Many places at once: closed for everybody, except for a browser that signed in to this account before.
  for (let i = 0; i < 50; i++) count('sign-in ' + email);
  const { device: other } = await signIn('eve@example.com', PASSWORD);
  for (const cookie of [undefined, other.split(';')[0], known.slice(0, -4) + 'AAAA', 'openpbi.device=x']) { const said = await signIn(email, PASSWORD, cookie); assert.equal(said.status, 429, cookie); assert.match(said.message, closed); }
  assert.equal((await signIn(email, PASSWORD, known)).status, 200);
  // That browser has five attempts of its own.
  for (let i = 0; i < 5; i++) assert.equal((await signIn(email, 'wrong', known)).status, 401);
  assert.match((await signIn(email, PASSWORD, known)).message, closed);
});

test('signing in to an account that is not confirmed cannot send code after code', async t => {
  const email = 'una@example.com', place = '10.9.9.8', mails = () => fs.readdirSync(path.join(DATA, 'outbox')).length;
  mock.timers.enable({ apis: ['Date'], now: Date.now() }); t.after(() => mock.timers.reset());
  await call('sign-up/email', { name: 'Una', email, password: PASSWORD }, undefined, place); // the first code
  for (let i = 0; i < 4; i++) { later(); assert.equal((await signIn(email, PASSWORD, undefined, place)).status, 403); }
  later();
  const before = mails(), said = await signIn(email, PASSWORD, undefined, place);
  assert.deepEqual([said.status, mails()], [429, before]);
  assert.match(said.message, /Too many codes/);
  later();
  assert.equal((await signIn(email, 'wrong', undefined, place)).status, 401, 'a wrong password learns nothing');
  assert.equal((await call('email-otp/verify-email', { email, otp: code(), password: PASSWORD })).status, 200, 'the last code still works');
  for (const f of fs.readdirSync(path.join(DATA, 'outbox'))) fs.rmSync(path.join(DATA, 'outbox', f)); // their names are from the future
});

test('one place gets a limited number of codes for all addresses together', async t => {
  const place = '10.9.9.7', ask = (email, ip) => call('email-otp/request-password-reset', { email }, undefined, ip);
  mock.timers.enable({ apis: ['Date'], now: Date.now() }); t.after(() => mock.timers.reset());
  for (let i = 0; i < 30; i++) { assert.equal((await ask(`nobody${i}@example.com`, place)).status, 200, `code ${i + 1}`); if (i % 3 === 2) mock.timers.tick(61_000); } // the library itself allows 3 in a minute
  const said = await ask('nobody30@example.com', place);
  assert.equal(said.status, 429); assert.match(said.message, /Too many codes/);
  assert.equal((await ask('nobody30@example.com', '10.9.9.6')).status, 200, 'from another place');
  mock.timers.tick(15 * 60_000);
  assert.equal((await ask('nobody30@example.com', place)).status, 200, 'after 15 minutes');
});

test('an account that was switched off before it was confirmed stays off when its address signs up again', async () => {
  const email = 'gil@example.com', row = () => one('SELECT id, blocked FROM user WHERE email = ?', email), sign = password => call('sign-up/email', { name: 'Gil', email, password });
  const first = await sign(PASSWORD), { id } = row();
  run('UPDATE user SET blocked = 1 WHERE id = ?', id);
  const again = await sign('the second password');
  assert.deepEqual([again.status, Object.keys(again).sort()], [first.status, Object.keys(first).sort()], 'the answer does not tell');
  assert.deepEqual({ ...row() }, { id, blocked: 1 });
  for (const password of ['the second password', PASSWORD]) assert.notEqual((await call('email-otp/verify-email', { email, otp: code(), password })).status, 200);
  assert.deepEqual([(await signIn(email, PASSWORD)).status, (await signIn(email, 'the second password')).status], [403, 401]);
});

test('switched off, by invitation, short password', async () => {
  const { id } = await join('dan@example.com');
  run('UPDATE user SET blocked = 1 WHERE id = ?', id);
  assert.equal((await signIn('dan@example.com', PASSWORD)).status, 403);
  assert.equal((await call('sign-up/email', { name: 'S', email: 's@example.com', password: 'short' })).status, 400);
  saveSetting('signUp', 'invited');
  await call('sign-up/email', { name: 'F', email: 'fay@example.com', password: PASSWORD });
  assert.equal(one("SELECT 1 AS yes FROM user WHERE email = 'fay@example.com'"), undefined);
  await act(person('boss@example.com'), { action: 'share', kind: 'workspace', id: 'general', email: 'fay@example.com', role: 'viewer' });
  assert.equal((await join('fay@example.com')).email, 'fay@example.com');
  saveSetting('signUp', 'anyone');
});

test('who may do what', async () => {
  const boss = person('boss@example.com'), ana = person('ana@example.com'), eve = person('eve@example.com'), refused = /permission/;
  run("INSERT INTO report VALUES ('r1', 'general', NULL, 'Sales', NULL)");
  fs.mkdirSync(path.join(DATA, 'reports', 'r1'), { recursive: true });
  fs.writeFileSync(path.join(DATA, 'reports', 'r1', 'report.json'), JSON.stringify({ name: 'Sales', live: 'v1', published: '2026-01-01T00:00:00Z', roles: [] }));
  const share = (who, input) => act(who, { action: 'share', id: 'r1', kind: 'report', ...input });

  assert.deepEqual([reportRole(boss, 'r1'), reportRole(ana, 'r1'), workspaces(ana).length], ['editor', null, 0]);
  assert.equal(await openFor(ana, 'r1'), null);
  await assert.rejects(share(ana, { email: ana.email, role: 'editor' }), refused);

  await share(boss, { email: 'ANA@example.com', role: 'viewer' }); // one report: that report only, and no changes
  assert.equal(reportRole(ana, 'r1'), 'viewer');
  assert.equal(sharedWith(ana)[0].id, 'r1');
  for (const input of [{ action: 'renameReport', id: 'r1', name: 'X' }, { action: 'removeReport', id: 'r1' }, { action: 'people', kind: 'report', id: 'r1' }, { action: 'addFolder', id: 'general', name: 'X' }, { action: 'addWorkspace', name: 'X' }]) await assert.rejects(act(ana, input), refused, input.action);

  await share(boss, { email: ana.email, role: 'editor' }); // may change this report, but not take it away from the workspace
  // The next upload with that name would become a version of this report.
  await assert.rejects(act(ana, { action: 'renameReport', id: 'r1', name: 'Budget' }), refused);
  await act(boss, { action: 'renameReport', id: 'r1', name: 'Sales 2' });
  await assert.rejects(act(ana, { action: 'removeReport', id: 'r1' }), refused);
  await assert.rejects(publish(ana, 'x.pbix', 'x', { workspace: 'general' }), refused);

  const { id: team } = await act(boss, { action: 'addWorkspace', name: 'Team' }), { id: folder } = await act(boss, { action: 'addFolder', id: team, name: 'North' });
  await act(boss, { action: 'share', kind: 'workspace', id: team, email: eve.email, role: 'editor' });
  await assert.rejects(act(eve, { action: 'moveReport', id: 'r1', workspace: team, folder: null }), refused, 'cannot pull a report out of a workspace they cannot see');
  await assert.rejects(act(boss, { action: 'moveReport', id: 'r1', workspace: 'general', folder }), /no longer exists/);
  await act(boss, { action: 'moveReport', id: 'r1', workspace: team, folder });
  assert.equal(workspace(eve, team).reports[0].folder, folder);
  await assert.rejects(act(eve, { action: 'moveReport', id: 'r1', workspace: 'general', folder: null }), refused);
  await assert.rejects(act(boss, { action: 'removeWorkspace', id: team }), /first/);

  await act(eve, { action: 'removeFolder', id: folder }); // its reports stay
  assert.equal(workspace(eve, team).reports[0].folder, null);
  assert.deepEqual([boss, eve, ana].map(u => recent(u).find(r => r.id === 'r1')?.removable), [true, true, false], 'Delete is offered only to those who may');
  assert.equal((await act(ana, { action: 'people', kind: 'report', id: 'r1' })).above.manage, false);
  await act(eve, { action: 'removeReport', id: 'r1' });
  assert.deepEqual([reportRole(boss, 'r1'), reportRole(ana, 'r1'), workspace(eve, team).deleted.length, workspace(ana, team)], [null, null, 1, undefined]);
  await act(eve, { action: 'restoreReport', id: 'r1' });
  await act(eve, { action: 'unshare', kind: 'report', id: 'r1', email: ana.email });
  assert.equal(reportRole(ana, 'r1'), null);
  await assert.rejects(act(boss, { action: 'constructor' }), /Bad request/);

  // All that changed who may open something is written down. What was refused is not.
  await act(boss, { action: 'share', kind: 'workspace', id: team, email: eve.email, role: 'editor' }); // as it was
  assert.deepEqual(all("SELECT by, what FROM log WHERE what LIKE '%Sales%' OR what LIKE '%Team%' OR by LIKE 'npm%'").map(l => `${l.by}: ${l.what}`), [
    'npm run admin:create: Made boss@example.com an administrator',
    'boss@example.com: Shared the report "Sales" with ana@example.com as viewer',
    'boss@example.com: Shared the report "Sales" with ana@example.com as editor',
    'boss@example.com: Shared the workspace "Team" with eve@example.com as editor',
    'boss@example.com: Moved the report "Sales 2" from the workspace "General" to the workspace "Team"',
    'eve@example.com: Stopped sharing the report "Sales 2" with ana@example.com']);
  run("INSERT INTO log VALUES (?, 'x', 'More than a year ago')", Date.now() - 366 * 864e5);
  log('boss@example.com', 'Something new');
  assert.equal(one("SELECT 1 AS yes FROM log WHERE by = 'x'"), undefined);
});

test('one workspace never has two reports with the same name, because an upload goes to the report with its name', async () => {
  const boss = person('boss@example.com'), taken = /already a report with this name/;
  run("INSERT INTO report VALUES ('n1', 'general', NULL, 'Budget', NULL), ('n2', 'general', NULL, 'Costs', NULL)");
  await assert.rejects(act(boss, { action: 'renameReport', id: 'n2', name: 'BUDGET' }), taken);
  await act(boss, { action: 'renameReport', id: 'n1', name: 'budget' }); // its own name, in other letters
  const { id: other } = await act(boss, { action: 'addWorkspace', name: 'Other' });
  await act(boss, { action: 'moveReport', id: 'n1', workspace: other, folder: null });
  await act(boss, { action: 'renameReport', id: 'n2', name: 'Budget' });
  await assert.rejects(act(boss, { action: 'moveReport', id: 'n1', workspace: 'general', folder: null }), taken);
  await act(boss, { action: 'removeReport', id: 'n2' });
  await act(boss, { action: 'moveReport', id: 'n1', workspace: 'general', folder: null });
  await assert.rejects(act(boss, { action: 'restoreReport', id: 'n2' }), taken);
  assert.equal(place(boss, 'BUDGET', { workspace: 'general' }).id, 'n1');
  run("INSERT INTO report VALUES ('n3', 'general', NULL, 'Budget', NULL)"); // two from the time before this rule
  assert.throws(() => place(boss, 'budget', { workspace: 'general' }), /two reports with this name/);
  run("DELETE FROM report WHERE id IN ('n1', 'n2', 'n3')");
});

test('uploads of one report wait for each other', async () => {
  const { inTurn } = await import('../src/server/reports.mjs');
  const seen = [], work = (name, ms, fails) => async () => { seen.push('+' + name); await new Promise(r => setTimeout(r, ms)); seen.push('-' + name); if (fails) throw new Error(name); return name; };
  const [a, b, c] = await Promise.allSettled([inTurn('x', work('a', 60, true)), inTurn('x', work('b', 1)), inTurn('y', work('c', 1))]);
  assert.deepEqual([a.reason.message, b.value, c.value], ['a', 'b', 'c']);
  assert.deepEqual(seen, ['+a', '+c', '-c', '-a', '+b', '-b']);
});

test('a first upload that fails gives its place back, unless a project from GitHub took it meanwhile', async () => {
  const boss = person('boss@example.com'), rows = name => all('SELECT id FROM report WHERE name = ?', name).length, upload = name => assert.rejects(publish(boss, path.join(DATA, 'none.pbix'), name, { workspace: 'general' }));
  await upload('Fresh');
  assert.equal(rows('Fresh'), 0);
  const failed = upload('Shared');
  await new Promise(r => setImmediate(r));
  run("INSERT INTO project (report, repo, path) VALUES ('shared', 'x', 'Shared')");
  await failed;
  assert.equal(rows('Shared'), 1);
  run("DELETE FROM report WHERE id = 'shared'"); run("DELETE FROM project WHERE report = 'shared'");
  // Without a place it would turn up in the workspace that every report without one goes to.
  assert.throws(() => rolesInUse('shared'), /was removed/);
});

test('a report that never went live leaves nothing behind for a later one with the same id', async () => {
  const boss = person('boss@example.com'), ana = person('ana@example.com'), home = { workspace: 'general' }, tables = ['member', 'opened', 'refresh', 'refreshed', 'project', 'held'];
  const failed = assert.rejects(publish(boss, path.join(DATA, 'none.pbix'), 'Wages', home));
  await new Promise(r => setImmediate(r));
  await act(boss, { action: 'share', kind: 'report', id: 'wages', email: ana.email, role: 'editor' });
  run("INSERT INTO member VALUES ('wages', 'North', ?)", ana.email);
  await failed;
  const { id } = place(boss, 'Wages', home);
  assert.deepEqual([id, reportRole(ana, id), one("SELECT 1 AS yes FROM member WHERE report = 'wages'")], ['wages', null, undefined]);
  run("INSERT INTO opened VALUES ('x', 'wages', 1)"); run("INSERT INTO refresh VALUES ('wages', '{}', 'day', '06:00', 'x', 1)"); run("INSERT INTO refreshed VALUES ('wages', 1, 1, 'x', NULL, NULL)"); run("INSERT INTO project (report, repo, path) VALUES ('wages', 'x', 'x')"); run("INSERT INTO held VALUES ('wages', '', 'x', 'x', 0)");
  run("DELETE FROM report WHERE id = 'wages'");
  assert.deepEqual(tables.filter(t => one(`SELECT 1 AS yes FROM ${t} WHERE report = 'wages'`)), []);
});

test('what a stopped import left behind goes away', async () => {
  const { importReport, ROOT } = await import('../src/server/reports.mjs'), home = path.join(ROOT, 'halfway'), left = name => { fs.mkdirSync(path.join(home, name), { recursive: true }); fs.writeFileSync(path.join(home, name, 'data.duckdb'), 'x'); };
  left('v1'); left('.import-before');
  const failed = importReport(path.join(DATA, 'none.pbix'), 'Halfway', 'halfway');
  setTimeout(left, 200, '.import-after'); // the reader is stopped at its limit, and then it cannot tidy up
  await assert.rejects(failed);
  assert.deepEqual(fs.readdirSync(home), ['v1']);
  fs.rmSync(home, { recursive: true });
});

test('who loses a report because it moved has no role in it when they get it again', async () => {
  const boss = person('boss@example.com'), ana = person('ana@example.com'), eve = person('eve@example.com'), left = () => all("SELECT email, role FROM member WHERE report = 'm1' ORDER BY email").map(m => `${m.email} ${m.role}`);
  const { id: from } = await act(boss, { action: 'addWorkspace', name: 'From' }), { id: to } = await act(boss, { action: 'addWorkspace', name: 'To' });
  run("INSERT INTO report VALUES ('m1', ?, NULL, 'Moves', NULL)", from);
  for (const [kind, id, email] of [['workspace', from, ana.email], ['workspace', from, eve.email], ['report', 'm1', eve.email]]) await act(boss, { action: 'share', kind, id, email, role: 'viewer' });
  run("INSERT INTO member VALUES ('m1', 'North', ?), ('m1', 'South', ?)", ana.email, eve.email);
  await act(boss, { action: 'moveReport', id: 'm1', workspace: to, folder: null });
  assert.deepEqual(left(), [`${eve.email} South`], 'Eve can still open it, because it is shared with her by itself');
  await act(boss, { action: 'share', kind: 'workspace', id: to, email: ana.email, role: 'viewer' });
  run("INSERT INTO member VALUES ('m1', 'North', ?)", ana.email);
  await act(boss, { action: 'removeReport', id: 'm1' });
  await act(boss, { action: 'removeWorkspace', id: to }); // what is deleted in it moves to the first workspace
  assert.deepEqual(left(), [`${eve.email} South`]);
  run("DELETE FROM report WHERE id = 'm1'"); run("DELETE FROM member WHERE report = 'm1'"); run("DELETE FROM access WHERE target = 'm1'");
});

test('a report with row-level roles opens only for people who can edit it', async () => {
  const boss = person('boss@example.com'), ana = person('ana@example.com');
  globalThis.__openpbiReports.set(path.join(DATA, 'reports', 'r1', 'v1'), Promise.resolve({ engine: { bim: { model: { roles: [{ name: 'North' }] } } } }));
  await act(boss, { action: 'share', kind: 'report', id: 'r1', email: ana.email, role: 'viewer' });
  assert.deepEqual(await openFor(ana, 'r1'), { locked: true });
  assert.equal((await openFor(boss, 'r1')).role, 'editor');
});

test('without an email server, administrators see the codes that still work', async () => {
  const seen = email => codes().filter(c => c.to === email);
  await call('sign-up/email', { name: 'Hal', email: 'hal@example.com', password: PASSWORD });
  assert.deepEqual(seen('hal@example.com').map(c => [c.code, c.reset]), [[code(), false]]);
  await call('email-otp/verify-email', { email: 'hal@example.com', otp: code(), password: PASSWORD });
  assert.deepEqual(seen('hal@example.com'), [], 'a used code is gone');
  await call('email-otp/request-password-reset', { email: 'hal@example.com' });
  assert.deepEqual(seen('hal@example.com').map(c => [c.code, c.reset]), [[code(), true]]);
  const box = path.join(DATA, 'outbox'), late = new Date(Date.now() - 601_000);
  for (const f of fs.readdirSync(box)) fs.utimesSync(path.join(box, f), late, late);
  assert.deepEqual(codes(), [], 'a code older than 10 minutes is gone');
});

test('with an email server, the code goes there and not into a file', async () => {
  const got = [], server = net.createServer(socket => {
    let body = false;
    socket.write('220 test\r\n');
    socket.on('data', data => { for (const line of data.toString().split('\r\n').slice(0, -1)) {
      got.push(line);
      if (body) { if (line === '.') { body = false; socket.write('250 ok\r\n'); } } else if (line === 'DATA') { body = true; socket.write('354 go\r\n'); } else if (line === 'QUIT') socket.end('221 bye\r\n'); else socket.write('250 ok\r\n');
    } });
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  saveSetting('smtp', { host: '127.0.0.1', port: server.address().port, user: '', from: 'reports@example.com' });
  const files = fs.readdirSync(path.join(DATA, 'outbox')).length;
  await call('sign-up/email', { name: 'Gus', email: 'gus@example.com', password: PASSWORD });
  for (let i = 0; i < 50 && !got.includes('.'); i++) await new Promise(ok => setTimeout(ok, 50));
  const mail = got.join('\n'), sent = /code is (\d{8})$/m.exec(mail)?.[1];
  assert.match(mail, /RCPT TO:<gus@example.com>/);
  assert.equal(fs.readdirSync(path.join(DATA, 'outbox')).length, files);
  assert.equal((await call('email-otp/verify-email', { email: 'gus@example.com', otp: sent, password: PASSWORD })).status, 200);
  // One person cannot use this server to send email after email.
  const boss = person('boss@example.com'), eve = person('eve@example.com'), share = (who, i) => act(who, { action: 'share', kind: 'report', id: 'r1', email: `guest${i}@example.com`, role: 'viewer' });
  await act(boss, { action: 'share', kind: 'report', id: 'r1', email: eve.email, role: 'editor' });
  for (let i = 0; i < 50; i++) assert.deepEqual(await share(eve, i), { mailed: true });
  const { mailed, problem } = await share(eve, 50);
  assert.equal(mailed, false); assert.match(problem, /access is saved.*50 emails/);
  assert.equal(reportRole({ email: 'guest50@example.com' }, 'r1'), 'viewer');
  assert.deepEqual(await share(boss, 51), { mailed: true });
  saveSetting('smtp', {}); server.close();
});

test('settings keep passwords encrypted; only our own pages may change things', () => {
  const sealed = seal('mail password');
  assert.ok(!Buffer.from(sealed, 'base64').includes('mail'));
  assert.equal(unseal(sealed), 'mail password');
  const from = origin => ({ headers: new Map([['host', '127.0.0.1:3000'], ['origin', origin]]) });
  assert.deepEqual(['http://127.0.0.1:3000', 'http://evil.example', 'null', undefined].map(o => sameOrigin(from(o))), [true, false, false, false]);
  assert.ok(!OPEN_PATHS.has('list-sessions') && !OPEN_PATHS.has('update-user'));
});
