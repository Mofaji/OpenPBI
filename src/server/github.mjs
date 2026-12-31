// Reports from GitHub. OpenPBI looks for new commits itself, so this also works on a computer that nothing on the internet can reach.
// A commit is unpacked into data/repos/<id>/<commit>. refresh.mjs then loads the rows and makes the new version live.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline, Readable } from 'node:stream';
import { promisify } from 'node:util';
import { createGunzip } from 'node:zlib';
import { z } from 'zod';
import { ownEnv, readSources } from '../engine/pool.mjs';
import { place } from './library.mjs';
import { mailReady, sendMail, siteUrl } from './mail.mjs';
import { idle, refresh, refreshAgain, state } from './refresh.mjs';
import { PYTHON, readInfo, ROOT, UserError } from './reports.mjs';
import { all, DATA, log, one, run, seal, unseal } from './store.mjs';

const API = process.env.GITHUB_API ?? 'https://api.github.com', HERE = /* turbopackIgnore: true */ process.cwd(); // another address: a GitHub Enterprise server
const EVERY = 5 * 60e3, MAX_FILE = 100 * 2 ** 20, MAX_KEPT = 2 ** 30, MAX_READ = 4 * 2 ** 30, MAX_FILES = 50_000;
const REPOS = path.join(DATA, 'repos');

// ---- GitHub ----
async function ask(repo, address, { headers, timeout = 30e3 } = {}) {
  const token = repo.token && unseal(repo.token);
  let answer;
  try { answer = await fetch(`${API}/repos/${repo.name}${address}`, { headers: { 'User-Agent': 'OpenPBI', 'X-GitHub-Api-Version': '2022-11-28', ...(token && { Authorization: `Bearer ${token}` }), ...headers }, signal: AbortSignal.timeout(timeout) }); } catch { throw new UserError('GitHub does not answer. OpenPBI tries again in 5 minutes.'); }
  if (answer.ok || answer.status === 304) return answer;
  if (answer.status === 401) throw new UserError('GitHub refuses the token. It may have expired. Make a new one and enter it here.');
  if (answer.status === 429 || (answer.status === 403 && answer.headers.get('x-ratelimit-remaining') === '0')) throw new UserError('GitHub allows no more requests for now. OpenPBI tries again later. With a token the limit is much higher.');
  if (answer.status === 409) throw new UserError('This repository is empty.');
  if ([403, 404, 422].includes(answer.status)) throw new UserError(address.startsWith('/commits/') ? `The branch ${repo.branch} was not found.` : `GitHub shows no repository ${repo.name}. Check the name. For a private repository, enter a token that may read its contents.`);
  throw new UserError(`GitHub answered with error ${answer.status}. OpenPBI tries again in 5 minutes.`);
}

// What we keep of a repository: the projects, and files that can hold rows.
const REPORT = /^((?:[^/]+\/)*?([^/]+)\.Report)\/(definition\.pbir|definition\/.+|(?:StaticResources|CustomVisuals)\/.+)$/, MODEL = /^((?:[^/]+\/)*?[^/]+\.(?:SemanticModel|Dataset))\/(definition\/.+\.tmdl|model\.bim|\.pbi\/cache\.abf)$/, ROWS = /\.(csv|tsv|txt|xlsx|parquet)(\.gz)?$/i;
const safe = name => name.length <= 1000 && name.split('/').length <= 20 && !/[\\:\0]/.test(name) && name.split('/').every(p => p && p !== '.' && p !== '..');

// Reads a .tar.gz as it comes in. Links and other special entries are left out. -> Map of path -> hash of the content
export async function unpack(stream, folder) {
  const unzip = createGunzip(), chunks = unzip[Symbol.asyncIterator](), found = new Map(), lfs = [], halfway = cause => Object.assign(new UserError('The download from GitHub stopped halfway. OpenPBI tries again in 5 minutes.'), { cause });
  pipeline(stream, unzip, () => {}); // unlike pipe(), this ends when the download breaks off. The error comes out of `chunks`.
  let have = Buffer.alloc(0), read = 0, kept = 0, long = null;
  async function take(size, keep = true) {
    if ((read += size) > MAX_READ) throw new UserError('This repository is too large.');
    const parts = [];
    while (size) {
      if (!have.length) { const { value, done } = await chunks.next().catch(e => { throw /^Z_(?!BUF)/.test(e.code) ? e : halfway(e); }); if (done) throw halfway(); have = value; }
      const part = have.subarray(0, size);
      have = have.subarray(part.length);
      size -= part.length;
      if (keep) parts.push(part);
    }
    return Buffer.concat(parts);
  }
  const line = (block, from, length) => { const part = block.subarray(from, from + length), end = part.indexOf(0); return part.toString('utf8', 0, end < 0 ? length : end); };
  try { for (let head; (head = await take(512))[0];) {
    const given = line(head, 124, 12).trim(), size = parseInt(given || '0', 8), type = String.fromCharCode(head[156]), short = [line(head, 345, 155), line(head, 0, 100)].filter(Boolean).join('/'), full = Math.ceil(size / 512) * 512;
    if (!/^[0-7]*$/.test(given) || (type === 'x' && size > 65_536)) throw new Error('GitHub would not make such an archive.');
    if (type === 'x') { long = /(?:^|\n)\d+ path=(.*)\n/.exec((await take(full)).toString('utf8', 0, size))?.[1] ?? null; continue; }
    const name = (long ?? short).split('/').slice(1).join('/'); // the archive has one folder around everything
    long = null;
    const wanted = (type === '0' || type === '\0') && safe(name) && (REPORT.test(name) || MODEL.test(name) || ROWS.test(name));
    if (wanted && size > MAX_FILE) throw new UserError(`${name} is larger than 100 MB.`);
    const body = await take(full, wanted);
    if (!wanted) continue;
    if ((kept += size) > MAX_KEPT || found.size >= MAX_FILES) throw new UserError('The reports and data files in this repository are too large.');
    const content = body.subarray(0, size);
    if (content.toString('latin1', 0, 40).startsWith('version https://git-lfs.')) { lfs.push(name); continue; }
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), content);
    found.set(name, crypto.createHash('sha1').update(content).digest('hex'));
  } } finally { unzip.destroy(); }
  return { found, lfs };
}

// The projects in an unpacked commit. design: changes with every change of the report, its model or its saved rows.
const MOST = 5e5; // files that are looked at for all projects together. A model counts once for each of its reports.
export function projects(folder, found) {
  const digest = files => crypto.createHash('sha1').update(JSON.stringify(files.sort())).digest('hex'), list = [], inside = new Map(); // the folder of a report or a model -> its files
  for (const file of found) for (let at = file[0].indexOf('/'); at > 0; at = file[0].indexOf('/', at + 1)) { const place = file[0].slice(0, at); if (['.Report', '.SemanticModel', '.Dataset'].some(end => place.endsWith(end))) inside.has(place) ? inside.get(place).push(file) : inside.set(place, [file]); }
  let left = MOST;
  const models = new Map([...found.keys()].map(n => MODEL.exec(n)?.[1]).filter(Boolean).map(m => [m.toLowerCase(), m])); // Windows does not mind capitals in a path
  for (const name of found.keys()) {
    const [, report, title, file] = REPORT.exec(name) ?? [];
    if (file !== 'definition.pbir') continue;
    let model = null, problem;
    try { const by = JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8').replace(/^\uFEFF/, '')).datasetReference?.byPath?.path; model = by ? path.posix.join(report, by) : null; model = models.get(model?.toLowerCase()) ?? model; } catch { problem = 'Its definition.pbir file cannot be read.'; }
    const own = inside.get(report), behind = inside.get(model);
    if (!problem && !model) problem = 'Its model is in the Power BI service, not in the repository.';
    else if (!problem && !behind) problem = 'Its model is not in the repository.';
    else if (!problem && !own.some(([n]) => n.startsWith(`${report}/definition/pages/`))) problem = 'It uses the old report layout. Save it in Desktop in the new PBIR format.';
    if (!problem && (left -= own.length + behind.length) < 0) throw new UserError('This repository has too many projects.');
    list.push({ path: report, name: title, ...(problem ? { problem } : { model, saved: found.has(`${model}/.pbi/cache.abf`), design: digest([...new Set([...own, ...behind])]) }) });
  }
  return { list: list.sort((a, b) => a.path.localeCompare(b.path)), rows: digest([...found].filter(([n]) => ROWS.test(n))), files: [...found.keys()].filter(n => ROWS.test(n)) };
}

// ---- looking for commits ----
const open = row => row && { ...row, found: JSON.parse(row.found ?? 'null') };
const repository = id => open(one('SELECT * FROM repo WHERE id = ?', id));
const folderOf = repo => path.join(REPOS, repo.id, repo.commit_);
const busy = globalThis.__openpbiRepos ??= new Map();
const followed = repo => all('SELECT p.*, r.name FROM project p JOIN report r ON r.id = p.report WHERE p.repo = ? AND r.deleted IS NULL', repo);

// Looks for a new commit and publishes what changed. by: who asked, or null for the schedule.
export function sync(id, by = null) {
  if (!busy.has(id)) busy.set(id, pull(id, by).finally(() => busy.delete(id)));
  return busy.get(id);
}
async function pull(id, by) {
  const repo = repository(id);
  if (!repo) return;
  try {
    // The text of this answer is only the number of the commit. With the ETag an unchanged one does not count against GitHub's limit.
    const answer = await ask(repo, `/commits/${repo.branch.split('/').map(encodeURIComponent).join('/')}`, { headers: { Accept: 'application/vnd.github.sha', ...(repo.etag && repo.found && fs.existsSync(folderOf(repo)) && { 'If-None-Match': repo.etag }) } });
    const commit = answer.status === 304 ? repo.commit_ : (await answer.text()).trim();
    if (!/^[0-9a-f]{40,64}$/.test(commit)) throw new UserError('GitHub gave an answer that OpenPBI does not understand.');
    if (commit !== repo.commit_ || !repo.found || !fs.existsSync(folderOf(repo))) {
      const folder = path.join(REPOS, id, commit);
      fs.rmSync(folder, { recursive: true, force: true });
      fs.mkdirSync(folder, { recursive: true });
      try {
        const pack = await ask(repo, `/tarball/${commit}`, { timeout: 15 * 60e3 }), { found, lfs } = await unpack(Readable.fromWeb(pack.body), folder);
        repo.found = { ...projects(folder, found), lfs };
      } catch (e) { fs.rmSync(folder, { recursive: true, force: true }); throw e instanceof UserError ? e : Object.assign(new UserError('The download from GitHub could not be read. OpenPBI tries again in 5 minutes.'), { cause: e }); }
      repo.commit_ = commit;
    }
    if (!run('UPDATE repo SET commit_ = ?, etag = ?, found = ?, checked = ?, problem = NULL WHERE id = ?', repo.commit_, answer.headers.get('etag') ?? repo.etag, JSON.stringify(repo.found), Date.now(), id)) return; // disconnected meanwhile
  } catch (e) {
    if (e.cause ?? !(e instanceof UserError)) console.error('GitHub:', e.cause ?? e);
    const problem = e instanceof UserError ? e.message : 'The reason is in the log of the server.';
    run('UPDATE repo SET checked = ?, problem = ? WHERE id = ?', Date.now(), problem, id);
    if (!by && !repo.problem && /token/.test(problem) && mailReady()) await sendMail(repo.by_, `GitHub: ${repo.name}`, `${problem}\n\nThe reports stay as they are.\n\n${siteUrl()}/settings/github`).catch(() => {});
    if (by) throw e instanceof UserError ? e : new UserError(problem);
    return;
  }
  const who = by ?? 'GitHub';
  for (const p of followed(id)) {
    const project = repo.found.list.find(x => x.path === p.path), wanted = project?.design ?? null;
    // A version that failed is tried once per commit, and again whenever somebody asks.
    if (wanted && wanted !== p.live && (by ? wanted !== p.held : wanted !== p.tried)) refresh(p.report, who);
  }
  // New data files: every report that reads them, also one that came in as a PBIX.
  if (repo.found.rows !== repo.rows_) {
    for (const f of all('SELECT f.report, f.tables FROM refresh f JOIN report r ON r.id = f.report WHERE r.deleted IS NULL')) if (Object.values(JSON.parse(f.tables)).some(t => t.source === `repo:${id}`)) refresh(f.report, who);
    run('UPDATE repo SET rows_ = ? WHERE id = ?', repo.found.rows, id);
  }
  // Only the newest commit stays on the disk, once nobody reads the one before.
  idle().then(() => { const now = repository(id); if (now && !busy.has(id)) for (const old of fs.readdirSync(path.join(REPOS, id))) if (old !== now.commit_) fs.rmSync(path.join(REPOS, id, old), { recursive: true, force: true, maxRetries: 3 }); }).catch(() => {});
}
export function tickRepos(now = Date.now()) {
  for (const { id } of all('SELECT id FROM repo WHERE coalesce(checked, 0) <= ?', now - EVERY)) sync(id).catch(e => console.error('GitHub:', e));
}

// ---- a new version of one report ----
export const repoSources = () => all('SELECT * FROM repo WHERE commit_ IS NOT NULL ORDER BY name').map(r => ({ id: `repo:${r.id}`, repo: true, kind: 'files', name: `GitHub ${r.name}`, config: { folder: path.join(REPOS, r.id, r.commit_) } }));

// The commit that waits for this report, or null: { repo, project, wanted }.
export function waiting(id) {
  const row = one('SELECT * FROM project WHERE report = ?', id), repo = row && repository(row.repo), project = repo?.found?.list.find(p => p.path === row.path);
  return project?.design && project.design !== row.live ? { repo, project, row, wanted: project.design } : null;
}
export const nextFolder = id => path.join(ROOT, id, 'next');

// Makes the folder of the new version, without its rows. tables: the saved queries, or undefined when nobody set up a refresh yet.
export async function build(id, { repo, project, wanted }, tables, sources) {
  const next = nextFolder(id), folder = folderOf(repo), info = readInfo(id), from = info && path.join(ROOT, id, info.live), before = from && fs.existsSync(path.join(from, 'sources.json')) ? { folder: from, data: path.join(from, info.data ?? '') } : null;
  run('UPDATE project SET tried = ? WHERE report = ?', wanted, id);
  fs.rmSync(next, { recursive: true, force: true, maxRetries: 3 });
  fs.mkdirSync(next, { recursive: true });
  const read = async work => { try { return await work; } catch (e) { fs.rmSync(next, { recursive: true, force: true }); if (e.code === 2) throw new UserError(e.stderr.trim().replace(/^Refused: /, '')); if (e.code === 'SEMANTIC') throw new UserError(e.message); console.error(e); throw new UserError('This project could not be read. The reason is in the log of the server.'); } };
  const start = (program, args) => read(promisify(execFile)(program, args, { env: ownEnv(), timeout: 180e3, windowsHide: true, maxBuffer: 1e7 }));
  await start(process.execPath, ['--no-warnings', path.join(HERE, 'scripts', 'project.mjs'), path.join(folder, project.path), path.join(folder, project.model), next]);
  const model = JSON.parse(fs.readFileSync(path.join(next, 'sources.json'), 'utf8')), chosen = { ...tables }, own = {}, known = new Set(before ? Object.keys(JSON.parse(fs.readFileSync(path.join(from, 'sources.json'), 'utf8')).tables) : []);
  // Rows that were saved in Desktop and committed (.pbi/cache.abf) win over those of the version before.
  let base = before;
  if (project.saved) {
    const rows = path.join(next, 'saved');
    fs.mkdirSync(rows);
    await start(PYTHON, [path.join(HERE, 'extractor', 'extract.py'), '--rows', path.join(folder, project.model, '.pbi', 'cache.abf'), rows]);
    base = { folder: rows, data: rows };
  }
  const without = Object.keys(model.tables).filter(name => !model.tables[name].calculated && model.tables[name].columns.some(c => !c.expression) && !chosen[name] && !project.saved);
  for (const [name, { rows, found }] of await read(readSources(path.join(next, 'sources.json'), without))) {
    await new Promise(setImmediate); // other people's requests go between two tables
    if (rows) own[name] = { source: 'typed', sql: rows };
    // A table without a saved choice gets its query from Power Query, when that is simple enough and the place is known.
    else if ((!tables || !known.has(name)) && found?.sql && !found.more.length) {
      if (found.kind === 'files') { const file = inRepo(repo.found.files, found.place + found.file); if (file) chosen[name] = { source: `repo:${repo.id}`, sql: found.sql.replace(quoted(found.file), () => quoted(file)) }; }
      else { const low = s => (s ?? '').toLowerCase(), same = sources.find(s => s.kind === found.kind && low(s.config.host) === low(found.host).split(/[,:]/)[0] && low(s.config.database) === low(found.database)); if (same) chosen[name] = { source: same.id, sql: found.sql }; }
    }
  }
  return { folder: next, base, chosen, tables: { ...chosen, ...own }, lfs: repo.found.lfs };
}
const quoted = s => `'${s.replaceAll("'", "''")}'`;
// C:\Work\Shop\data\sales.csv -> data/sales.csv in the repository: the file whose path ends the same for the longest part. Two that fit equally well are no answer.
export function inRepo(files, place) {
  const parts = s => s.toLowerCase().split(/[\\/]+/).reverse(), plain = s => { try { return decodeURIComponent(s); } catch { return s; } }, wanted = parts(plain(place));
  const score = f => { const have = parts(f); let n = 0; while (n < have.length && have[n] === wanted[n]) n++; return n; };
  const best = files.map(f => [score(f), f]).filter(([n]) => n).sort((a, b) => b[0] - a[0]);
  return best.length && best[0][0] !== best[1]?.[0] ? best[0][1] : null;
}
export const published = (id, wanted, commit) => run('UPDATE project SET live = ?, commit_ = ?, held = NULL, approved = NULL WHERE report = ?', wanted, commit, id);
export const hold = (id, wanted, why) => { run('UPDATE project SET held = ? WHERE report = ?', wanted, id); run("INSERT OR REPLACE INTO held VALUES (?, '', ?, ?, 0)", id, wanted, why); };

// ---- the settings page ----
export const listRepos = () => all('SELECT * FROM repo ORDER BY name COLLATE NOCASE').map(open).map(({ token, etag, rows_, found, by_, commit_, ...r }) => {
  const reports = followed(r.id);
  return { ...r, commit: commit_, private: !!token, busy: busy.has(r.id), workspaceName: one('SELECT name FROM workspace WHERE id = ?', r.workspace)?.name, lfs: found?.lfs ?? [], projects: [
    ...(found?.list ?? []).map(({ path: place, name, problem, design }) => { const p = reports.find(x => x.path === place), last = p && one('SELECT at, problem FROM refreshed WHERE report = ? ORDER BY at DESC LIMIT 1', p.report); return { path: place, name, problem, ...(p && { report: p.report, live: !!readInfo(p.report), current: p.live === design, commit: p.commit_, held: p.held === design && (one("SELECT what FROM held WHERE report = ? AND name = ''", p.report)?.what ?? 'It waits for your approval.'), rows: one("SELECT count(*) AS n FROM held WHERE report = ? AND name <> '' AND NOT approved", p.report).n, run: state(p.report)?.text, last }) }; }),
    ...reports.filter(p => !found?.list.some(x => x.path === p.path)).map(p => ({ path: p.path, name: p.name, report: p.report, live: !!readInfo(p.report), current: true, commit: p.commit_, problem: 'It is no longer in the repository. The report stays as it is.' }))] };
});

const Id = z.string().max(80), Token = z.string().trim().max(400).regex(/^[\x21-\x7e]*$/, 'This is not a token.');
const Name = z.string().trim().transform(s => s.replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/(\.git)?\/*$/, '')).pipe(z.string().regex(/^[\w-]+\/[\w.-]+$/, 'Enter the repository as owner/name.').max(200));
const Branch = z.string().trim().max(200).refine(b => !/[\s~^:?*[\\]|\.\.|\/\/|^\/|\/$/.test(b), 'This is not a branch name.');
const project = ({ id, path: place }) => { const repo = repository(id), found = repo?.found?.list.find(p => p.path === place); if (!found) throw new UserError('This project is not in the repository.'); return { repo, found }; };
const ACTIONS = {
  connect: [{ name: Name, branch: Branch, token: Token, workspace: Id }, async ({ name, branch, token, workspace }, user) => {
    if (!one('SELECT 1 AS yes FROM workspace WHERE id = ?', workspace)) throw new UserError('Choose a workspace.');
    const repo = { name, branch, token: token ? seal(token) : null }, about = await (await ask(repo, '')).json(), id = crypto.randomUUID();
    branch ||= about.default_branch;
    if (one('SELECT 1 AS yes FROM repo WHERE name = ? COLLATE NOCASE AND branch = ?', name, branch)) throw new UserError('This branch is connected already.');
    run('INSERT INTO repo (id, name, branch, token, workspace, by_) VALUES (?, ?, ?, ?, ?, ?)', id, about.full_name ?? name, branch, repo.token, workspace, user.email);
    try { await sync(id, user.email); } catch (e) { run('DELETE FROM repo WHERE id = ?', id); throw e; }
  }],
  token: [{ id: Id, token: Token.min(1, 'Enter the new token.') }, async ({ id, token }, user) => { const repo = repository(id); if (!repo) throw new UserError('This repository is not connected.'); await ask({ ...repo, token: seal(token) }, ''); run('UPDATE repo SET token = ?, etag = NULL WHERE id = ?', seal(token), id); await sync(id, user.email); }],
  fetch: [{ id: Id }, ({ id }, user) => sync(id, user.email)],
  // The reports stay, with the rows they have.
  disconnect: [{ id: Id }, async ({ id }) => {
    for (const f of all('SELECT report, tables FROM refresh')) { const tables = Object.entries(JSON.parse(f.tables)), left = tables.filter(([, t]) => t.source !== `repo:${id}`); if (left.length < tables.length) { run("UPDATE refresh SET tables = ?, every = CASE WHEN ? THEN every ELSE 'never' END WHERE report = ?", JSON.stringify(Object.fromEntries(left)), left.length ? 1 : 0, f.report); run('DELETE FROM held WHERE report = ?', f.report); } }
    run('DELETE FROM held WHERE report IN (SELECT report FROM project WHERE repo = ?)', id);
    run('DELETE FROM project WHERE repo = ?', id); run('DELETE FROM repo WHERE id = ?', id);
    await busy.get(id)?.catch(() => {});
    fs.rmSync(path.join(REPOS, z.uuid().parse(id)), { recursive: true, force: true, maxRetries: 3 });
  }],
  publish: [{ id: Id, path: z.string().max(1000) }, (input, user) => {
    const { repo, found } = project(input);
    if (found.problem) throw new UserError(found.problem);
    const report = place(user, found.name, { workspace: repo.workspace }).id, other = one('SELECT repo, path FROM project WHERE report = ?', report);
    if (other && (other.repo !== repo.id || other.path !== found.path)) throw new UserError(`Another project already publishes as ${found.name} in this workspace.`);
    run('INSERT OR IGNORE INTO project (report, repo, path) VALUES (?, ?, ?)', report, repo.id, found.path);
    refresh(report, user.email);
  }],
  unfollow: [{ id: Id, report: Id }, ({ id, report }) => { run('DELETE FROM project WHERE repo = ? AND report = ?', id, report); if (!readInfo(report)) run('DELETE FROM report WHERE id = ?', report); }],
  approve: [{ report: Id, commit: z.string().max(80) }, ({ report, commit }, user) => {
    const next = waiting(report);
    if (!next || next.row.held !== next.wanted || next.repo.commit_ !== commit) throw new UserError('There is a newer commit. Look at that one first.');
    run('UPDATE project SET approved = ? WHERE report = ?', commit, report); // this commit only: the first rows of a new table come with it
    log(user.email, `Approved commit ${commit.slice(0, 7)} for the report "${one('SELECT name FROM report WHERE id = ?', report).name}"`);
    refreshAgain(report, user.email);
  }],
};
export async function act(user, { action, ...input }) {
  if (!Object.hasOwn(ACTIONS, action)) throw new UserError('Bad request.');
  const [shape, work] = ACTIONS[action], body = z.object(shape).safeParse(input);
  if (!body.success) throw new UserError(body.error.issues[0].message);
  return (await work(body.data, user)) ?? {};
}
