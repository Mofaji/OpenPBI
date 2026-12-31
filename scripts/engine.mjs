// Answers DAX for the website and reads what other people wrote, in a process of its own. src/engine/pool.mjs starts it, and stops it when a formula takes too long.
import fs from 'node:fs';
import path from 'node:path';
import { openReport } from '../src/engine/engine.mjs';
import { explain } from '../src/engine/sources.mjs';
import { loadDefinition } from '../src/server/definition.mjs';
import { weigh } from '../src/server/query.mjs';

const open = new Map(); // folder of the rows -> report
async function work({ close, sources, tables, dir, data, who, dax, timeout }) {
  if (close) { const report = open.get(close); open.delete(close); return report?.close(); }
  if (sources) return explain(JSON.parse(fs.readFileSync(sources, 'utf8')), tables);
  if (!open.has(data)) open.set(data, await openReport(dir, data));
  const report = open.get(data), { as, bim, personal } = report;
  if (dax !== undefined) {
    const result = await as(who).query(dax, { timeout });
    // The website would need several times as much memory to hand it on. The largest answer in seven real reports has 1 MB.
    if (weigh(result?.rows) > 100e6) throw Object.assign(new Error('More data than one visual may have'), { code: 'LARGE' });
    return result;
  }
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
