// Answers DAX for the website, in a process of its own. src/engine/pool.mjs starts it, and stops it when a formula takes too long.
import fs from 'node:fs';
import path from 'node:path';
import { openReport } from '../src/engine/engine.mjs';
import { loadDefinition } from '../src/server/definition.mjs';

const open = new Map(); // folder of the rows -> report
async function work({ close, dir, data, who, dax, timeout }) {
  if (close) { const report = open.get(close); open.delete(close); return report?.close(); }
  if (!open.has(data)) open.set(data, await openReport(dir, data));
  const report = open.get(data), { as, bim, personal } = report;
  if (dax !== undefined) return as(who).query(dax, { timeout });
  // The next version gets the folder of one that is refused here, so nothing of it may stay open.
  try { return { bim, personal, definition: design(path.join(dir, 'report'), bim.model) }; } catch (e) { open.delete(data); report.close(); throw e; }
}
// The pages of a report come from a file or a commit too, so they are read here, and only up to a size the website can hold. The largest of 25 real reports has 5.5 MB.
function design(folder, model) {
  if (!fs.existsSync(folder)) return undefined;
  let size = 0;
  for (const f of fs.readdirSync(path.join(folder, 'definition'), { recursive: true, withFileTypes: true })) if (f.isFile() && (size += fs.statSync(path.join(f.parentPath, f.name)).size) > 20e6) throw Object.assign(new Error('The design of its pages is larger than 20 MB.'), { code: 'SEMANTIC' });
  return loadDefinition(folder, model);
}
let last = Promise.resolve(); // one after the other
process.on('message', task => { last = last.then(() => work(task)).then(result => ({ result }), e => ({ error: e.message, code: e.code })).then(answer => { if (!task.close) process.send(answer); }); });
process.on('disconnect', () => process.exit());
