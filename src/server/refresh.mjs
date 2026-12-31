// Data refresh: connections, the query of each table, the schedule, and the runs. scripts/refresh.mjs does the loading in its own process.
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { NODE, ownEnv, readSources } from '../engine/pool.mjs';
import { KINDS } from '../engine/sources.mjs';
import { build, hold, nextFolder, published, repoSources, tickRepos, waiting } from './github.mjs';
import { reportRole, rolesInUse } from './library.mjs';
import { inTurn } from './limits.mjs';
import { mailReady, sendMail, siteUrl } from './mail.mjs';
import { loadAnswers } from './query.mjs';
import { adoptVersion, desktopRefresh, getReport, move, readInfo, ROOT, useData, UserError, withOldAnswers } from './reports.mjs';
import { all, DATA, log, one, run, seal, unseal } from './store.mjs';

const HERE = /* turbopackIgnore: true */ process.cwd(), LIMIT = 30 * 60e3;
const script = name => path.join(/* turbopackIgnore: true */ HERE, 'scripts', name);

// Slow answers are calculated once, after an import, a refresh or an update of OpenPBI. This can take up to 2 GB of memory, so it happens for one report after the other.
// ponytail: a report that takes an hour holds up the others, and their slow answers are calculated when somebody asks. Let a few run side by side when that shows.
const unprepared = globalThis.__openpbiUnprepared ??= new Set(); // reports whose turn has not come yet
export function prepare(id) {
  if (unprepared.has(id)) return;
  unprepared.add(id);
  return inTurn('slow answers', () => new Promise(done => {
    unprepared.delete(id);
    execFile(process.execPath, [script('warm.mjs'), id], { env: { ...ownEnv(), OPENPBI_WORKERS: '1' }, windowsHide: true, timeout: 3600_000 }, e => {
      if (e) console.error(`Preparing ${id} failed: ${e.code ?? e.signal}`);
      getReport(id).then(report => loadAnswers(report.answers, report.cache)).catch(() => {}).finally(done);
    });
  }));
}

// Runs the loader. It gets passwords through its input, not on the command line.
function load(job, tell = () => {}) {
  return new Promise(done => {
    const child = spawn(process.execPath, [...NODE, script('refresh.mjs')], { env: ownEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let late = false, rest = '', answer = null, said = '';
    const timer = setTimeout(() => { late = true; child.kill(); }, job.test ? 60e3 : LIMIT);
    child.stdout.setEncoding('utf8').on('data', part => {
      const lines = (rest + part).split('\n');
      rest = lines.pop();
      for (const line of lines) { const [, percent, text] = /^@(\d+) (.*)$/.exec(line) ?? []; if (text) tell({ percent: Number(percent), text }); else if (line.startsWith('{')) answer = JSON.parse(line); }
    });
    child.stderr.setEncoding('utf8').on('data', part => { said = (said + part).slice(-2000); });
    child.on('error', e => { said += e.message; });
    child.on('close', () => {
      clearTimeout(timer);
      if (!answer && !late) console.error('The refresh process stopped:', said);
      done(answer ?? { problems: [late ? (job.test ? 'No answer within a minute.' : 'The refresh took longer than 30 minutes and was stopped.') : 'The refresh stopped unexpectedly. The reason is in the log of the server.'] });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ ...job, extensions: path.join(DATA, 'extensions') }));
  });
}

// ---- connections ----
const parsed = row => row && { ...row, config: JSON.parse(row.config) };
export const listSources = () => all('SELECT * FROM source ORDER BY name COLLATE NOCASE').map(row => { const { password, ...source } = parsed(row); return { ...source, saved: !!password }; });
const open = row => { const { password, ...source } = parsed(row); return { ...source, password: password ? unseal(password) : '' }; };

function checkFolder(folder) {
  if (/^https:\/\/[^/@\s]+\/\S*$/i.test(folder)) return folder.replace(/[^/]*$/, '');
  if (!path.isAbsolute(folder)) throw new UserError('Enter the whole path of the folder, such as C:\\Data\\Sales, or a web address that starts with https://.');
  let real;
  try { real = fs.realpathSync(folder); } catch { throw new UserError('This folder is not on the computer that runs OpenPBI.'); }
  if (!fs.statSync(real).isDirectory()) throw new UserError('This is a file. Enter the folder it is in.');
  // The files of OpenPBI itself hold accounts and keys.
  const within = (a, b) => !path.relative(a, b).startsWith('..') && !path.isAbsolute(path.relative(a, b));
  for (const own of [HERE, DATA]) if (within(real, path.resolve(own)) || within(path.resolve(own), real)) throw new UserError('Choose a folder outside the folder of OpenPBI.');
  return real;
}

const Id = z.string().max(80), Line = z.string().trim().max(300), Name = Line.min(1, 'Enter a name.').max(80, 'Use at most 80 characters.');
const Source = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('files'), id: Id.optional(), name: Name, folder: Line.min(1, 'Enter a folder.') }),
  z.object({ kind: z.enum(['postgres', 'mssql', 'mysql']), id: Id.optional(), name: Name, host: Line.regex(/^[\w.:\\-]+$/, 'Enter the server name only, such as db.example.com.'), port: z.coerce.number().int().min(1).max(65535), database: Line.min(1, 'Enter the database.').refine(s => !/[;=]/.test(s), 'This is not a database name.'), user: Line, password: z.string().max(1000), tls: z.enum(['verify', 'trust', 'off']) }),
]);

async function saveSource({ id, name, kind, password = '', ...config }) {
  const old = id && one('SELECT * FROM source WHERE id = ?', id);
  if (id && !old) throw new UserError('This connection no longer exists.');
  if (kind === 'files') config.folder = checkFolder(config.folder);
  else {
    if (!config.user && kind !== 'mssql') throw new UserError('Enter the user name.');
    if (KINDS[kind].unchecked && config.tls === 'verify') config.tls = 'trust';
    // A password stays with the server and the user it was entered for.
    const before = old && open(old);
    if (!password && before?.kind === kind && ['host', 'port', 'user'].every(k => before.config[k] === config[k])) password = before.password;
  }
  const { problems } = await load({ test: { kind, name, config, password } });
  if (problems) throw new UserError(`No connection. ${problems.join(' ')}`);
  const values = [name, kind, JSON.stringify(config), password ? seal(password) : null];
  if (old) run('UPDATE source SET name = ?, kind = ?, config = ?, password = ? WHERE id = ?', ...values, id);
  else run('INSERT INTO source (name, kind, config, password, id) VALUES (?, ?, ?, ?, ?)', ...values, id = crypto.randomUUID());
  return { id };
}
function removeSource({ id }) {
  const used = all('SELECT f.tables, r.name FROM refresh f JOIN report r ON r.id = f.report WHERE r.deleted IS NULL').filter(f => Object.values(JSON.parse(f.tables)).some(t => t.source === id));
  if (used.length) throw new UserError(`${used.map(u => u.name).join(', ')} ${used.length === 1 ? 'uses' : 'use'} this connection. Choose another one there first.`);
  run('DELETE FROM source WHERE id = ?', id);
}

// ---- the setup of one report ----
const setup = id => { const row = one('SELECT * FROM refresh WHERE report = ?', id); return row && { ...row, tables: JSON.parse(row.tables) }; };
const history = (id, count = 10) => all('SELECT at, ms, by, problem, rows FROM refreshed WHERE report = ? ORDER BY at DESC LIMIT ?', id, count).map(r => ({ ...r, rows: r.rows && JSON.parse(r.rows) }));
// Where the tables come from: in the version that waits for rows, or else in the live one.
const sourcesFile = id => { const next = path.join(nextFolder(id), 'sources.json'), info = readInfo(id), w = waiting(id); return w && (w.row.held !== w.wanted || !info) && fs.existsSync(next) ? next : info && path.join(ROOT, id, info.live, 'sources.json'); };

// Rows from GitHub that decide who sees what, and wait for an administrator.
const waitingRows = id => all("SELECT name, hash, what FROM held WHERE report = ? AND name <> '' AND NOT approved ORDER BY name", id).map(({ what, ...h }) => ({ ...h, ...JSON.parse(what) }));
function approveRows({ id, hashes }, user) {
  const rows = waitingRows(id);
  if (!hashes.every(hash => rows.some(r => r.hash === hash))) throw new UserError('These rows changed again. Load this page again and look at the new ones.');
  for (const hash of hashes) run('UPDATE held SET approved = 1 WHERE report = ? AND hash = ?', id, hash);
  run('UPDATE project SET live = NULL WHERE report = ?', id); // the saved data of Desktop in a commit is only read with a new version
  log(user.email, `Approved the new rows of ${rows.filter(r => hashes.includes(r.hash)).map(r => r.name).join(', ')} in the report "${one('SELECT name FROM report WHERE id = ?', id).name}"`);
  refreshAgain(id, user.email);
}

export function describe(id) {
  const file = sourcesFile(id), name = one('SELECT name FROM report WHERE id = ? AND deleted IS NULL', id)?.name;
  if (!file || !name) return null;
  const saved = setup(id), base = { id, name, every: saved?.every ?? 'never', at: saved?.at ?? '06:00', history: history(id), run: state(id), next: file.startsWith(nextFolder(id)), first: !readInfo(id), held: waitingRows(id) };
  if (!fs.existsSync(file)) return { ...base, old: true, tables: [] }; // imported before refresh was built
  const from = JSON.parse(fs.readFileSync(file, 'utf8')), names = Object.keys(from.tables);
  return { ...base, tables: names.filter(n => !from.tables[n].calculated && from.tables[n].columns.some(c => !c.expression)).map(n => {
    const t = from.tables[n];
    return { name: n, columns: t.columns.filter(c => !c.expression).map(c => c.source), parts: t.partitions, ...(saved?.tables[n] && { source: saved.tables[n].source, sql: saved.tables[n].sql }) };
  }) };
}
// The same with what the Power Query texts tell. When they are too long to read they tell nothing, and an administrator writes the queries.
export async function explained(id) {
  const report = describe(id), told = report && await readSources(sourcesFile(id), report.tables.map(t => t.name)).catch(e => { console.error(`The Power Query of ${id} could not be read: ${e.message}`); return new Map(); });
  return report && { ...report, tables: report.tables.map(t => { const { found = null, typed = false, reads = [] } = told.get(t.name) ?? {}; return { ...t, found, typed, reads }; }) };
}
const Setup = z.object({ id: Id, every: z.enum(['never', 'hour', 'day']), at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time.'), tables: z.record(z.string().max(300), z.object({ source: Id, sql: z.string().trim().min(1).max(50_000) })) });
function saveSetup({ id, every, at, tables }, user) {
  for (const [name, t] of Object.entries(tables)) if (!one('SELECT 1 AS yes FROM source WHERE id = ?', t.source) && !repoSources().some(s => s.id === t.source)) throw new UserError(`${name}: choose a connection.`);
  if (every !== 'never' && !Object.keys(tables).length) throw new UserError('Give at least one table a query before you set a schedule.');
  run('INSERT INTO refresh VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (report) DO UPDATE SET tables = excluded.tables, every = excluded.every, at = excluded.at, by = excluded.by, since = excluded.since', id, JSON.stringify(tables), every, at, user.email, Date.now());
}

// ---- runs ----
// ponytail: one refresh at a time for the whole website, the others wait. Run several side by side when a queue shows up.
const running = globalThis.__openpbiRefresh ??= { reports: new Map(), last: Promise.resolve() };
export const state = id => running.reports.get(id) ?? null;
export const idle = () => running.last;

// Starts a refresh, or joins the one that is on its way. by: an email address, 'GitHub' for a new commit, or null for the schedule.
// A report from GitHub with a new version gets that version first. One that failed or waits for approval does not keep the live version from getting new rows.
const turn = (id, nobody) => { const next = waiting(id), { tried, held, approved } = next?.row ?? {}; return next && (!readInfo(id) || approved === next.repo.commit_ || tried !== next.wanted || (!nobody && held !== next.wanted)) ? next : null; };
export function refresh(id, by) {
  const saved = setup(id), nobody = !by || by === 'GitHub', next = turn(id, nobody);
  if (!next && !Object.keys(saved?.tables ?? {}).length) throw new UserError('An administrator has to set up the data refresh of this report first.');
  if (running.reports.has(id)) return running.reports.get(id).done;
  const tell = step => Object.assign(running.reports.get(id), step), now = { text: 'Waiting for another refresh', percent: 0 };
  running.reports.set(id, now);
  now.done = running.last = running.last.then(() => work(id, nobody, tell)).catch(e => { console.error(e); return { problem: 'The refresh stopped unexpectedly. The reason is in the log of the server.' }; }).then(async result => {
    running.reports.delete(id);
    const failedBefore = !!one('SELECT problem FROM refreshed WHERE report = ? ORDER BY at DESC LIMIT 1', id)?.problem;
    run('INSERT INTO refreshed VALUES (?, ?, ?, ?, ?, ?)', id, Date.now(), result.ms ?? 0, by, result.problem ?? null, result.rows ? JSON.stringify(result.rows) : null);
    run('DELETE FROM refreshed WHERE report = ? AND at NOT IN (SELECT at FROM refreshed WHERE report = ? ORDER BY at DESC LIMIT 20)', id, id);
    const news = keepHeld(id, result), mail = async (title, text) => mailReady() && sendMail(next?.repo.by_ ?? saved.by, `${title}: ${one('SELECT name FROM report WHERE id = ?', id)?.name}`, `${text}\n\n${siteUrl()}/settings/refresh/${id}`).catch(e => console.error('No email about a refresh:', e.message));
    if (result.problem && nobody && !failedBefore) await mail('Data refresh failed', `${result.problem}\n\nThe report still shows the data from before.`);
    if (news.length) await mail('Rows wait for your approval', `New rows from GitHub change who sees what in this report. Until you approve them, ${news.join(' and ')} ${news.length === 1 ? 'keeps' : 'keep'} the rows from before.`);
    return result;
  });
  return now.done;
}
// After an approval. A run that is on its way does not know of it yet.
export function refreshAgain(id, by) {
  const now = running.reports.get(id)?.done;
  if (now) now.then(() => refresh(id, by)).catch(() => {}); else refresh(id, by);
}
// Notes which tables wait now -> the names of those with a change that nobody was told about yet. An approval counts until a refresh worked.
function keepHeld(id, { held = [], rows, problem, whole }) {
  const known = new Map(all('SELECT hash, approved FROM held WHERE report = ?', id).map(h => [h.hash, h.approved]));
  if (!problem) for (const { name } of all("SELECT name FROM held WHERE report = ? AND name <> ''", id)) if (whole || Object.hasOwn(rows, name)) run('DELETE FROM held WHERE report = ? AND name = ?', id, name);
  for (const { name, hash, ...what } of held) run('INSERT OR REPLACE INTO held VALUES (?, ?, ?, ?, ?)', id, name, hash, JSON.stringify(what), known.get(hash) ?? 0);
  return held.filter(h => !known.has(h.hash)).map(h => h.name);
}
// What the loader needs to find such rows.
const guard = (id, info) => ({ live: info && { folder: path.join(ROOT, id, info.live), data: path.join(ROOT, id, info.live, info.data ?? '') }, approved: all('SELECT hash FROM held WHERE report = ? AND approved', id).map(h => h.hash) });
async function work(id, nobody, tell) {
  const started = Date.now(), info = readInfo(id), saved = setup(id), next = turn(id, nobody), end = result => ({ ms: Date.now() - started, ...result });
  if (next && one('SELECT 1 AS yes FROM report WHERE id = ? AND deleted IS NULL', id)) return end(await publishNext(id, next, saved, tell).catch(e => { if (!(e instanceof UserError)) throw e; return { problem: e.message }; }));
  if (!info || !saved || !one('SELECT 1 AS yes FROM report WHERE id = ? AND deleted IS NULL', id)) return end({ problem: 'The report no longer exists.' });
  if (!fs.existsSync(sourcesFile(id))) return end({ problem: 'Import the file of this report again first. It was imported before data refresh was built.' });
  const folder = path.join(ROOT, id, info.live), data = `d${started}`, out = path.join(folder, `${data}.part`), drop = dir => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still open; the next refresh removes it */ } };
  for (const f of fs.readdirSync(folder)) if (/^d\d+(\.part)?$/.test(f) && f !== info.data) drop(path.join(folder, f));
  tell({ text: 'Starting', percent: 0 });
  fs.mkdirSync(out);
  const { rows, problems, held } = await load({ folder, out, tables: saved.tables, sources: sourcesOf(saved.tables), ...guard(id, info) }, tell);
  if (problems) { drop(out); return end({ problem: problems.join('\n'), held }); }
  move(out, path.join(folder, data));
  tell({ text: 'Opening the report', percent: 98 });
  try { await useData(id, info.live, data); } catch (e) {
    drop(path.join(folder, data));
    if (!(e instanceof UserError)) console.error(e);
    return end({ problem: e instanceof UserError ? e.message : 'The report does not open with the new data. The reason is in the log of the server.' });
  }
  prepare(id);
  return end({ rows, held });
}

const sourcesOf = tables => { const used = new Set(Object.values(tables).map(t => t.source)); return Object.fromEntries([...all('SELECT * FROM source').filter(s => used.has(s.id)).map(s => [s.id, open(s)]), ...repoSources().filter(s => used.has(s.id)).map(s => [s.id, s])]); };

// The measures that these formulas use, also through other measures: [[name in small letters, formula]].
// Every [ is tried, because one can also stand in a text or a comment in front of a name. No name in a model is longer than 512 letters.
// The formulas come from a commit, and the website reads them itself. When that is more work than any real model asks for, the answer is never the same as another one, so the commit waits for an administrator.
const squeeze = s => (s ?? '').replace(/(?<![ \t])[ \t]+(?=\r?\n)|\r(?=\n)/g, '').trim(), WORK = 5e7; // letters
export function measuresBehind(model, texts) {
  const all = new Map(model.tables.flatMap(t => t.measures ?? []).map(m => [m.name.toLowerCase(), squeeze([m.expression].flat().join('\n'))])), used = new Map(), todo = texts.filter(Boolean), named = /((?:[^\]]|\]\]){1,512})\]/y;
  let left = WORK;
  while (todo.length) for (let text = todo.pop(), at = text.indexOf('['); at >= 0; at = text.indexOf('[', at + 1)) {
    named.lastIndex = at + 1;
    const name = named.exec(text)?.[1];
    if ((left -= 32 + (name?.length ?? Math.min(1024, text.length - at))) < 0) return [crypto.randomUUID()];
    if (!name) continue;
    const key = name.replaceAll(']]', ']').toLowerCase();
    if (all.has(key) && !used.has(key)) { used.set(key, all.get(key)); todo.push(all.get(key)); }
  }
  return [...used].sort();
}

// The new design of a report from GitHub, with rows from its queries, from the project itself or from the version before.
async function publishNext(id, next, saved, tell) {
  tell({ text: 'Reading the project', percent: 0 });
  const { folder, base, chosen, tables, lfs } = await build(id, next, saved?.tables, listSources()), read = (from, name) => JSON.parse(fs.readFileSync(path.join(from, name), 'utf8')).model;
  // Who may push to the branch is decided on GitHub. Who sees which rows, and what is asked of a saved connection, is decided here.
  const info = readInfo(id), waits = [];
  // With roles, tables and calculated columns count too: a new table could copy the rows that a role hides. Measures stay inside the roles, except the ones that these formulas or the filters of the roles use. Those can also call the functions of the model, so all of them count.
  const loadedFrom = from => { const file = path.join(from, 'sources.json'); return fs.existsSync(file) ? Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')).tables) : []; };
  const contents = tables => tables.map(([name, t]) => JSON.stringify([name, !!t.calculated, squeeze(t.expression), t.columns.map(c => JSON.stringify([c.name, c.source, squeeze(c.expression)])).sort()])).sort();
  const behind = (m, tables) => measuresBehind(m, [...m.roles.flatMap(r => r.tablePermissions.map(p => [p.filterExpression].flat().join('\n'))), ...tables.flatMap(([, t]) => [t.calculated ? t.expression : '', ...t.columns.map(c => c.expression)]), ...(m.functions ?? []).map(f => f.expression)]);
  // The types that the project names. That of a calculated column can come with its rows.
  const types = m => new Map(m.tables.flatMap(t => t.columns.map(c => [JSON.stringify([t.name, c.name]), c.dataType]))), named = [...types(read(folder, 'model.json'))].filter(([, type]) => type).map(([column]) => column), typesIn = m => { const all = types(m); return named.map(column => all.get(column)); };
  const rules = from => { const m = read(from, 'model.json'), tables = loadedFrom(from); return JSON.stringify([(m.roles ?? []).map(r => JSON.stringify([r.name, r.tablePermissions.map(p => [p.name, squeeze([p.filterExpression].flat().join('\n'))]).sort()])).sort(),
    m.roles?.length ? [m.relationships.map(({ name, ...r }) => JSON.stringify(Object.entries(r).sort())).sort(), contents(tables), behind(m, tables), m.culture, typesIn(m), ...(m.functions?.length ? [m.functions.map(f => JSON.stringify([f.name, squeeze(f.expression)])).sort()] : [])] : []]); };
  if (info && rules(folder) !== rules(path.join(ROOT, id, info.live))) waits.push('This commit changes the row-level security of the report, or a table, a calculated column or a measure behind them that could show hidden rows. The first rows of a new table come with it.');
  const asks = Object.entries(chosen).filter(([name, t]) => !Object.hasOwn(saved?.tables ?? {}, name) && !t.source.startsWith('repo:'));
  if (asks.length) waits.push(['This commit brings a new query for a saved connection:', ...asks.map(([name, t]) => `${name}, from ${listSources().find(s => s.id === t.source)?.name}: ${t.sql}`)].join('\n'));
  if (waits.length && next.row.approved !== next.repo.commit_) {
    const why = waits.join('\n');
    hold(id, next.wanted, why);
    return { problem: `${why}\nIt waits until an administrator approves it under Settings, GitHub.` };
  }
  run('UPDATE project SET held = NULL, approved = NULL WHERE report = ?', id); // an approval counts for one attempt
  // Queries that were found are saved, so that an administrator can see and change them, and the next refresh uses them.
  if (Object.keys(chosen).length > Object.keys(saved?.tables ?? {}).length) saveSetup({ id, every: saved?.every ?? 'never', at: saved?.at ?? '06:00', tables: chosen }, { email: saved?.by ?? next.repo.by_ });
  const { rows, problems, missing, held } = await load({ folder, out: folder, base, tables, sources: { ...sourcesOf(tables), typed: { name: 'the project', kind: 'typed', config: {} } }, ...guard(id, info) }, tell);
  if (problems) return { held, problem: [...problems, ...(missing && lfs.length ? [`These files are stored with Git LFS, and GitHub left them out: ${lfs.slice(0, 5).join(', ')}. Turn on "Include Git LFS objects in archives" in the settings of the repository.`] : [])].join('\n') };
  const queried = Object.keys(chosen).length > 0, committed = !queried && next.project.saved && desktopRefresh(path.join(folder, 'saved'));
  fs.rmSync(path.join(folder, 'saved'), { recursive: true, force: true, maxRetries: 3 });
  tell({ text: 'Opening the report', percent: 98 });
  const name = one('SELECT name FROM report WHERE id = ?', id).name;
  await adoptVersion(folder, { id, name, ...(queried ? { refreshed: new Date().toISOString() } : committed || (info?.refreshed && { refreshed: info.refreshed })) }, () => rolesInUse(id));
  published(id, next.wanted, next.repo.commit_);
  prepare(id);
  return { rows, held, whole: true };
}

// ---- schedule ----
// Due since the last run, or since the schedule was saved. A time that passed while the website was off is made up for once.
export function due({ every, at, since }, last, now = new Date()) {
  const from = Math.max(since, last ?? 0);
  if (every === 'hour') return now - from >= 3600e3;
  if (every !== 'day') return false;
  const [h, m] = at.split(':').map(Number), today = new Date(now);
  today.setHours(h, m, 0, 0);
  if (today > now) today.setDate(today.getDate() - 1);
  return from < today.getTime();
}
export function tick(now = new Date()) {
  for (const f of all('SELECT f.* FROM refresh f JOIN report r ON r.id = f.report WHERE r.deleted IS NULL')) if (!running.reports.has(f.report) && due(f, one('SELECT max(at) AS at FROM refreshed WHERE report = ?', f.report)?.at, now)) try { refresh(f.report, null); } catch { /* nothing set up */ }
}
export function startSchedule() {
  for (const id of withOldAnswers()) prepare(id);
  clearInterval(globalThis.__openpbiSchedule);
  globalThis.__openpbiSchedule = setInterval(() => { try { tick(); tickRepos(); } catch (e) { console.error('Schedule:', e); } }, 60e3);
  globalThis.__openpbiSchedule.unref();
}

// ---- what the browser may ask for ----
const One = z.object({ id: Id }), admin = user => user.admin, editor = (user, { id }) => reportRole(user, id) === 'editor';
const ACTIONS = {
  saveSource: [Source, admin, saveSource],
  removeSource: [One, admin, removeSource],
  saveSetup: [Setup, (user, input) => user.admin && editor(user, input), saveSetup],
  approveRows: [z.object({ id: Id, hashes: z.array(z.string().max(64)).min(1).max(300) }), (user, input) => user.admin && editor(user, input), approveRows],
  refresh: [One, editor, ({ id }, user) => { refresh(id, user.email); }],
  state: [One, editor, ({ id }) => {
    const now = state(id), [last] = history(id, 1);
    // Only an administrator sees details: a message can name servers and values.
    return now ? { text: now.text, percent: now.percent } : { last: last && { at: last.at, failed: !!last.problem } };
  }],
};
export async function act(user, { action, ...input }) {
  if (!Object.hasOwn(ACTIONS, action)) throw new UserError('Bad request.');
  const [shape, allowed, work] = ACTIONS[action], body = shape.safeParse(input);
  if (!body.success) throw new UserError(body.error.issues[0].message);
  if (!allowed(user, body.data)) throw new UserError('You do not have permission to do this.');
  return (await work(body.data, user)) ?? {};
}
