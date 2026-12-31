// Runs the DAX of all reports in a few processes of their own (scripts/engine.mjs), never in the website itself.
// Turning one formula into SQL can take half a minute, and DuckDB does not always stop when it is told to. A process can be stopped at any time.
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import path from 'node:path';

export const SIZE = Number(process.env.OPENPBI_WORKERS) || Math.max(2, Math.min(4, availableParallelism() - 1));
// One person never gets all processes, and one report only when somebody would have to wait for another person. A process holds a few reports open and closes the one it used least recently.
const EACH = Math.max(1, SIZE - 1), OPEN = 3, WAITING = 2000, IDLE = 10 * 60e3; // a process without work ends and gives its memory back
const pool = globalThis.__openpbiPool ??= (() => {
  const made = { workers: new Set(), queue: [], served: new Map(), turn: 0 };
  process.on('exit', () => { for (const w of made.workers) w.child.kill('SIGKILL'); });
  return made;
})();

// What a process of our own gets of the environment: everything but the secrets of the website. Most of them read files that somebody else made.
export function ownEnv() { const { SESSION_SECRET, ADMIN_PASSWORD_HASH, ADMIN_EMAIL, ...env } = process.env; return env; }
// How a process that turns formulas into SQL starts. A formula that draws a picture can be one text of several hundred parts, and Node's own limit of 1 MB for the stack is too small to read that. Windows and Linux give 8 MB.
export const NODE = ['--no-warnings', '--stack-size=4000'];

function start() {
  const child = fork(path.join(/* turbopackIgnore: true */ process.cwd(), 'scripts', 'engine.mjs'), [], { env: ownEnv(), execArgv: NODE, serialization: 'advanced', windowsHide: true });
  const worker = { child, job: null, open: new Set() };
  child.on('message', ({ error, code, result }) => {
    const { job } = worker;
    rest(worker);
    if (error === undefined) job.resolve(result); else job.reject(Object.assign(new Error(error), { code }));
    next();
  });
  const gone = () => {
    if (!pool.workers.delete(worker)) return;
    clearTimeout(worker.timer);
    worker.job?.reject(new Error(worker.late ? 'Interrupted: it took too long' : 'The calculation stopped unexpectedly'));
    next();
  };
  child.on('exit', gone);
  child.on('error', gone);
  pool.workers.add(worker);
  return worker;
}
// A waiting process does not keep a script from ending.
function rest(worker) {
  clearTimeout(worker.timer);
  worker.job = null;
  worker.child.unref(); worker.child.channel?.unref();
  worker.timer = setTimeout(() => { pool.workers.delete(worker); worker.child.kill('SIGKILL'); }, IDLE).unref();
}
function give(worker, job) {
  clearTimeout(worker.timer);
  worker.job = job;
  for (const person of job.by) pool.served.set(person, ++pool.turn);
  if (job.task.data) { worker.open.delete(job.task.data); worker.open.add(job.task.data); }
  if (worker.open.size > OPEN) { const [oldest] = worker.open; worker.open.delete(oldest); worker.child.send({ close: oldest }, () => {}); }
  worker.child.ref(); worker.child.channel?.ref();
  worker.timer = setTimeout(() => { worker.late = true; worker.child.kill('SIGKILL'); }, job.task.timeout);
  worker.child.send(job.task, e => { if (e) worker.child.kill('SIGKILL'); });
}
// Whoever has the least running goes first, then whoever was served longest ago, then the oldest question. So a hundred questions of one person do not stand before the one of another.
function next() {
  while (pool.queue.length) {
    const all = [...pool.workers], busy = all.filter(w => w.job), free = all.filter(w => !w.job && !w.late);
    if (!free.length && all.length >= SIZE) return;
    const least = (people, of) => people.size ? Math.min(...[...people].map(of)) : 0, running = person => busy.filter(w => w.job.by.has(person)).length;
    let best = null;
    for (const job of pool.queue) {
      const rank = [least(job.by, running), least(job.by, person => pool.served.get(person) ?? 0)];
      // Somebody with nothing running does not wait for the slow questions of another person about the same report.
      if ((rank[0] || !job.by.size) && busy.filter(w => w.job.task.data === job.task.data).length >= EACH) continue;
      if (rank[0] < EACH && (!best || rank[0] < best.rank[0] || (rank[0] === best.rank[0] && rank[1] < best.rank[1]))) best = { job, rank };
    }
    if (!best) return;
    pool.queue.splice(pool.queue.indexOf(best.job), 1);
    give(free.find(w => w.open.has(best.job.task.data)) ?? free[0] ?? start(), best.job);
  }
}
// by: the people who wait for the answer, empty for work of the website itself. signal: nobody waits any more. What already runs goes on, what still waits is dropped.
const run = (task, { by = new Set(), signal } = {}) => new Promise((resolve, reject) => {
  const cancelled = () => new Error('Cancelled: nobody waits for this answer'); // not the word that makes query.mjs try again in pieces
  if (signal?.aborted) return reject(cancelled());
  for (const person of by) if (pool.queue.filter(j => j.by.has(person)).length >= WAITING) return reject(Object.assign(new Error('Too many questions at once'), { code: 'BUSY' }));
  const job = { task, by, resolve, reject };
  signal?.addEventListener('abort', () => { const at = pool.queue.indexOf(job); if (at >= 0) { pool.queue.splice(at, 1); reject(cancelled()); } }, { once: true });
  pool.queue.push(job);
  next();
});

// What the Power Query texts of these tables tell, for a sources.json: see explain in sources.mjs.
export const readSources = async (file, tables) => tables.length ? run({ sources: file, tables, timeout: 60_000 }) : new Map();

// The same as openReport in engine.mjs, with the design of the pages. The time limit counts from the moment a process begins, not the waiting before.
export async function openReport(dir, data = dir) {
  const { bim, personal, definition } = await run({ dir, data, timeout: 60_000 });
  return {
    bim, personal, definition, // definition: what loadDefinition in definition.mjs gives
    as: who => ({ query: (dax, { timeout = 60_000, by, signal } = {}) => run({ dir, data, who, dax, timeout }, { by, signal }) }),
    close: () => { for (const w of pool.workers) if (w.open.delete(data) && w.child.connected) w.child.send({ close: data }, () => {}); },
  };
}
