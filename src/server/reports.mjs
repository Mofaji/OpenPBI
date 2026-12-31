// Report storage on disk: data/reports/<id>/report.json + v1, v2, ... and in a version d<time> with the rows of the last refresh. Who may open a report is decided in library.mjs.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { openReport, ownEnv } from '../engine/pool.mjs';
import { columnRef, loadAnswers } from './query.mjs';
import { DATA } from './store.mjs';

export const ROOT = path.join(DATA, 'reports');
export const PYTHON = path.join(/* turbopackIgnore: true */ process.cwd(), '.venv', ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));
const ID = /^[a-z0-9][a-z0-9-]{0,59}$/;

export class UserError extends Error {}

// On Windows a virus scanner may hold new files for a moment, and then nothing can be renamed.
// ponytail: waits up to 4 seconds and the website waits with it; make it async if that ever shows.
export function move(from, to) {
  for (let i = 1; ; i++) try { return fs.renameSync(from, to); } catch (e) {
    if (i > 12 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * i);
  }
}

export const readInfo = id => {
  try { return { id, ...JSON.parse(fs.readFileSync(path.join(ROOT, id, 'report.json'), 'utf8')) }; } catch { return null; }
};

export const listReports = () => !fs.existsSync(ROOT) ? [] :
  fs.readdirSync(ROOT).filter(id => ID.test(id)).map(readInfo).filter(Boolean);

// The names of the row-level security roles in the live version. Kept in report.json, because every list asks for them.
export function rolesOf(info) {
  if (!info.roles) save({ ...info, roles: info.roles = (JSON.parse(fs.readFileSync(path.join(ROOT, info.id, info.live, 'model.json'), 'utf8')).model.roles ?? []).map(r => r.name) });
  return info.roles;
}
function save({ id, ...info }) {
  const file = path.join(ROOT, id, 'report.json');
  fs.writeFileSync(file + '.tmp', JSON.stringify(info));
  move(file + '.tmp', file);
}

// Not cover.webp: up to 0.2.0 such a picture could hold more than its own report, so those are never shown again.
export const coverFile = ({ id, live }) => path.join(ROOT, id, live, 'picture.webp');
export function readCover(id) {
  const info = ID.test(id) ? readInfo(id) : null;
  return info && fs.existsSync(coverFile(info)) ? fs.readFileSync(coverFile(info)) : null;
}
export function saveCover(id, picture) {
  const info = ID.test(id) ? readInfo(id) : null;
  if (!info || picture.length > 1e6 || picture.toString('latin1', 0, 4) !== 'RIFF' || picture.toString('latin1', 8, 12) !== 'WEBP') return false;
  try { fs.writeFileSync(coverFile(info), picture, { flag: 'wx' }); return true; } catch { return false; }
}

// Slow answers are kept beside the rows. The name of their file says which engine gave them, so that an update never shows a number of the engine before.
const ANSWERS = `answers-${crypto.createHash('sha256').update(['src/engine/engine.mjs', 'src/engine/repairs.mjs', 'node_modules/dax-sql/package.json', 'node_modules/@duckdb/node-api/package.json'].map(f => fs.readFileSync(path.join(/* turbopackIgnore: true */ process.cwd(), f), 'utf8').replaceAll('\r', '')).join()).digest('hex').slice(0, 8)}.jsonl`;
const oldAnswers = folder => fs.existsSync(folder) ? fs.readdirSync(folder).filter(f => /^answers.*\.jsonl$/.test(f) && f !== ANSWERS) : [];
const rowsOf = info => path.join(ROOT, info.id, info.live, info.data ?? '');
export const withOldAnswers = () => listReports().filter(info => oldAnswers(rowsOf(info)).length).map(info => info.id);

// Open reports stay in memory, one entry per version and refresh.
const open = globalThis.__openpbiReports ??= new Map();
export async function getReport(id) {
  const info = ID.test(id) ? readInfo(id) : null;
  return info && load(info);
}
function load(info) {
  const dir = path.join(ROOT, info.id, info.live), data = rowsOf(info), answers = path.join(data, ANSWERS);
  if (!open.has(data)) {
    const loading = openReport(dir, data).then(async ({ definition, ...engine }) => {
      try { await renameChoices(engine, definition); } catch (e) { engine.close(); throw e; }
      for (const f of oldAnswers(data)) fs.rmSync(path.join(data, f), { force: true });
      return { ...info, cover: () => fs.existsSync(coverFile(info)), engine, cache: loadAnswers(answers), answers, ...definition };
    });
    open.set(data, loading);
    loading.catch(() => open.delete(data));
  }
  return open.get(data);
}

// Makes the rows in folder `data` of version `live` the ones people see. Whoever is reading the rows from before can finish.
export async function useData(id, live, data) {
  const next = { ...readInfo(id), live, data, refreshed: new Date().toISOString() }, folder = path.join(ROOT, id, live);
  const close = dir => { const old = open.get(dir); open.delete(dir); if (old) setTimeout(() => old.then(r => r.engine.close()).catch(() => {}), 120e3).unref(); };
  try { await load(next); } catch (e) { close(path.join(folder, data)); throw e; }
  const now = readInfo(id);
  if (now?.live !== live) { close(path.join(folder, data)); throw new UserError('A new version of the report was imported meanwhile. Refresh again.'); }
  save(next);
  close(path.join(folder, now.data ?? ''));
}

// The browser gets a field parameter's choice by the name on screen, never as the model's own column names.
async function renameChoices(engine, { browser, renamed }) {
  for (const [key, { shown, hidden }] of Object.entries(renamed)) {
    const { rows } = await engine.as({ unrestricted: true }).query(`EVALUATE SUMMARIZECOLUMNS(${columnRef(shown)}, ${columnRef(hidden)})`), names = new Map(rows.map(([name, field]) => [field, name]));
    const rename = choice => Array.isArray(choice) ? choice.map(([x]) => [names.get(x)]).filter(([x]) => x !== undefined) : choice;
    for (const v of browser.pages.flatMap(p => p.visuals)) if (v.slicerKey === key) v.selected = rename(v.selected);
    for (const b of browser.bookmarks) if (b.set[key]) b.set[key] = rename(b.set[key]);
  }
}

const nextVersion = home => 'v' + (1 + Math.max(0, ...fs.readdirSync(home).map(d => Number(/^v(\d+)$/.exec(d)?.[1] ?? 0))));

// When Desktop last refreshed the rows that were read into this folder, if the file says so: { refreshed }
export const desktopRefresh = folder => { const { refreshed } = JSON.parse(fs.readFileSync(path.join(folder, 'sources.json'), 'utf8')); return refreshed && { refreshed }; };

// Work with the same key runs one after the other, also when the one before it failed.
const turns = globalThis.__openpbiTurns ??= new Map();
export function inTurn(key, work) {
  const turn = (turns.get(key) ?? Promise.resolve()).then(work, work), done = () => { if (turns.get(key) === turn) turns.delete(key); };
  turns.set(key, turn);
  turn.then(done, done);
  return turn;
}

// The reader works in a folder like this, and leaves it behind when it is stopped halfway.
const sweep = home => Promise.all(fs.readdirSync(home).filter(f => f.startsWith('.import-')).map(f => fs.promises.rm(path.join(home, f), { recursive: true, force: true, maxRetries: 3 })));

// PBIX, .pbip or project folder on disk -> next version of report `id`, made live.
// needs(): roles that people are in, which the new version must have too. tell({ text, percent }) hears how far it is.
export const importReport = (file, name, id, { needs = () => [], tell = () => {} } = {}) => inTurn(id, async () => {
  const home = path.join(ROOT, id);
  fs.mkdirSync(home, { recursive: true });
  await sweep(home);
  const live = nextVersion(home);
  try {
    const work = promisify(execFile)(PYTHON, [path.join(/* turbopackIgnore: true */ process.cwd(), 'extractor', 'extract.py'), file, path.join(home, live)], { env: ownEnv(), timeout: 120_000, windowsHide: true, maxBuffer: 1e7 });
    work.child.stdout.on('data', text => { const [, n, all] = /@(\d+) (\d+)\s*$/.exec(text) ?? []; if (n) tell({ text: `Reading table ${n} of ${all}`, percent: 90 * (n - 1) / all }); });
    await work;
  } catch (e) {
    await sweep(home);
    if (!fs.readdirSync(home).length) fs.rmdirSync(home);
    if (e.code === 2) throw new UserError(e.stderr.trim().replace(/^Refused: /, ''));
    throw e.killed ? new UserError('Reading this file took longer than 2 minutes.') : e;
  }
  tell({ text: 'Opening the report', percent: 92 });
  return makeLive({ id, name, live, ...desktopRefresh(path.join(home, live)), published: new Date().toISOString() }, needs);
});
// The finished folder of a version that came from GitHub becomes the next version. info: { id, name, refreshed }
export const adoptVersion = (folder, info, needs) => inTurn(info.id, () => {
  const home = path.join(ROOT, info.id), live = nextVersion(home);
  move(folder, path.join(home, live));
  return makeLive({ ...info, live, published: new Date().toISOString() }, needs);
});
async function makeLive(info, needs) {
  const { id, live } = info, home = path.join(ROOT, id);
  // A version that does not open, or that would show people more than before, never goes live. The one before it stays.
  try {
    const roles = (await load(info)).engine.bim.model.roles?.map(r => r.name) ?? [], gone = needs().filter(r => !roles.includes(r));
    if (gone.length) throw new UserError(`This file no longer has the role ${gone.join(', ')}, and there are people in it. Take them out of the role first, or add the role to the file again.`);
    info.roles = roles;
  } catch (e) {
    // The next version gets the same folder name, so no process may keep this one open.
    await open.get(path.join(home, live))?.then(r => r.engine.close(), () => {});
    open.delete(path.join(home, live));
    await fs.promises.rm(path.join(home, live), { recursive: true, force: true, maxRetries: 3 });
    if (!fs.readdirSync(home).length) fs.rmdirSync(home);
    if (e instanceof UserError) throw e;
    console.error(e);
    throw new UserError(`OpenPBI cannot open this report yet. ${e.code === 'SEMANTIC' ? e.message : 'The reason is in the log of the server.'}`);
  }
  save(info);
  return info;
}
