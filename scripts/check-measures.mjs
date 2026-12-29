// Runs every measure of an imported report. With a Performance Analyzer export (.json) it also
// runs the queries Desktop ran and compares the row counts Desktop recorded.
//   node scripts/check-measures.mjs data/reports/<id>/<version> [PowerBIPerformanceData.json]
import fs from 'node:fs';
import path from 'node:path';
import { openReport } from '../src/engine/engine.mjs';

const [dir, perf] = process.argv.slice(2);
const report = await openReport(dir);
const engine = report.as({ unrestricted: true });
const out = { measures: [], queries: [] };

async function attempt(dax) {
  const t = performance.now();
  try {
    const all = await engine.queryAll(dax);
    return { ok: true, ms: Math.round(performance.now() - t), rows: all[0].rows, columns: all[0].columns, total: all.reduce((n, r) => n + r.rows.length, 0) };
  } catch (e) {
    return { ok: false, ms: Math.round(performance.now() - t), error: `${e.code ?? e.name}: ${e.message}`.slice(0, 400) };
  }
}
const summary = (title, list) => {
  const ms = list.filter(x => x.ok).map(x => x.ms).sort((a, b) => a - b);
  const at = p => ms[Math.min(ms.length - 1, Math.floor(ms.length * p))];
  console.log(`${title}: ${ms.length}/${list.length} ran. median ${at(0.5)} ms, p95 ${at(0.95)} ms, max ${at(1)} ms`);
  const why = {};
  for (const x of list) if (!x.ok) (why[x.error.slice(0, 150)] ??= []).push(x.name);
  for (const [k, v] of Object.entries(why).sort((a, b) => b[1].length - a[1].length).slice(0, 15)) console.log(`  ${v.length}x ${k}\n     ${v.slice(0, 4).join(', ')}`);
};

for (const t of report.bim.model.tables) for (const m of t.measures ?? [])
  out.measures.push({ name: m.name, ...await attempt(`EVALUATE ROW("v", [${m.name.replace(/]/g, ']]')}])`) });
summary('Measures', out.measures);

if (perf) {
  const log = JSON.parse(fs.readFileSync(perf, 'utf8').replace(/^\uFEFF/, ''));
  const seen = new Map();
  for (const e of log.events) if (e.name === 'Execute DAX Query' && e.metrics?.QueryText) seen.set(e.metrics.QueryText, e.metrics.RowCount);
  let i = 0;
  for (const [dax, expected] of seen) out.queries.push({ name: `q${++i}`, dax, expected, ...await attempt(dax) });
  summary('Desktop queries', out.queries);
  const off = out.queries.filter(q => q.ok && q.total !== q.expected);
  console.log(`Row counts: ${out.queries.filter(q => q.ok).length - off.length} match, ${off.length} differ`);
  for (const q of off.slice(0, 10)) console.log(`  ${q.name}: Desktop ${q.expected}, ours ${q.total}`);
}
fs.writeFileSync(path.join(dir, 'check.json'), JSON.stringify(out, (k, v) => typeof v === 'bigint' ? Number(v) : v, 1));
process.exit(0);
