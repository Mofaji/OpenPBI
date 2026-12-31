// npm run check:measures -- <report> [PowerBIPerformanceData.json]
// Runs every measure of a report from Power BI Desktop, and compares the values that Desktop stored with what OpenPBI calculates.
// Desktop stores the value of a measure in a calculated table. Make one there with "New table", save, and import the report:
//   Check = SUMMARIZECOLUMNS('Date'[Year], Product[Category], "Revenue", [Revenue], "Margin %", [Margin %])
// <report>: the last part of its address in the browser, or the folder of one version. With an export of Desktop's Performance Analyzer,
// the queries in it run as well, and their number of rows is compared.
import fs from 'node:fs';
import path from 'node:path';
import { openReport } from '../src/engine/engine.mjs';

const [id = '', perf] = process.argv.slice(2), home = path.join(process.env.OPENPBI_DATA ?? 'data', 'reports', id), read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const dir = fs.existsSync(path.join(id, 'model.json')) ? id : fs.existsSync(path.join(home, 'report.json')) ? path.join(home, read(path.join(home, 'report.json')).live) : null;
if (!dir) { console.error('Usage: npm run check:measures -- <the last part of the address of a report> [PowerBIPerformanceData.json]'); process.exit(1); }
const report = await openReport(dir), engine = report.as({ unrestricted: true }), sources = read(path.join(dir, 'sources.json'));
const PAIR = /("(?:[^"]|"")*"\s*,\s*)(\[(?:[^\]]|\]\])*\]|CONVERT\s*\(\s*\[(?:[^\]]|\]\])*\]\s*,\s*\w+\s*\))/g; // "name", [measure]

async function attempt(dax) {
  const start = performance.now(), ms = () => Math.round(performance.now() - start);
  try { const all = await engine.queryAll(dax); return { ok: true, rows: all[0].rows, total: all.reduce((n, r) => n + r.rows.length, 0), ms: ms() }; } catch (e) { return { ok: false, error: `${e.code ?? e.name}: ${e.message}`.slice(0, 400), ms: ms() }; }
}
// Four at a time.
async function every(list, work) { const left = [...list.entries()], out = []; await Promise.all([1, 2, 3, 4].map(async () => { for (let next; (next = left.shift());) out[next[0]] = await work(next[1]); })); return out; }
const summary = (title, list) => {
  const ms = list.filter(x => x.ok).map(x => x.ms).sort((a, b) => a - b), at = p => ms[Math.min(ms.length - 1, Math.floor(ms.length * p))], why = {};
  console.log(`${title}: ${ms.length} of ${list.length} ran${ms.length ? `, half of them within ${at(0.5)} ms, the slowest in ${at(1)} ms` : ''}`);
  for (const x of list) if (!x.ok) (why[x.error.slice(0, 150)] ??= []).push(x.name);
  for (const [k, v] of Object.entries(why).sort((a, b) => b[1].length - a[1].length).slice(0, 15)) console.log(`  ${v.length}x ${k}\n     ${v.slice(0, 4).join(', ')}`);
};

const plain = v => typeof v === 'bigint' ? Number(v) : v instanceof Date ? v.getTime() : v ?? null, show = v => v === null ? 'blank' : typeof v === 'string' ? JSON.stringify(v) : v instanceof Date ? v.toISOString().slice(0, 19) : String(v);
// Exactly the same text, day or whole number. A number with decimals may differ in its tenth digit, because the order of adding does.
const same = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= Math.max(1e-12, 1e-9 * Math.max(Math.abs(a), Math.abs(b))));

// Each measure is asked alone, in the formula of the table it is stored in: the others are blank then.
async function compare([table, { expression, columns }]) {
  const stored = await attempt(`EVALUATE '${table.replaceAll("'", "''")}'`), pairs = [...expression.matchAll(PAIR)].map(m => m[1]), title = pair => JSON.parse(pair.replace(/\s*,\s*$/, '').replaceAll('""', '\\"')), names = pairs.map(title);
  if (!stored.ok) return names.map(name => ({ name, table, ok: false, error: stored.error }));
  const at = names.map(n => columns.findIndex(c => c.source === `[${n}]` || c.name === n)), keys = columns.map((_, i) => i).filter(i => !at.includes(i)), key = row => JSON.stringify(keys.map(i => plain(row[i]))).toLowerCase();
  return Promise.all(pairs.map(async (pair, n) => {
    const answer = await attempt(`EVALUATE ${expression.replace(PAIR, (all, p) => p === pair ? all : `${p}BLANK()`)}`), rows = new Map(), wrong = [];
    if (!answer.ok) return { name: names[n], table, ...answer };
    for (const r of stored.rows) rows.set(key(r), [r, r[at[n]], null]);
    for (const r of answer.rows) { const row = rows.get(key(r)) ?? [r, null, null]; row[2] = r[at[n]]; rows.set(key(r), row); }
    const filled = [...rows.values()].filter(([, a, b]) => plain(a) !== null || plain(b) !== null);
    for (const [r, desktop, ours] of filled) if (!same(plain(desktop), plain(ours))) wrong.push({ at: keys.map(i => `${columns[i].name} ${show(r[i])}`).join(', '), desktop: show(desktop), openpbi: show(ours) });
    return { name: names[n], table, ok: true, ms: answer.ms, values: filled.length, wrong };
  }));
}

const out = { measures: await every(report.bim.model.tables.flatMap(t => t.measures ?? []), async m => { const { rows, ...a } = await attempt(`EVALUATE ROW("v", [${m.name.replaceAll(']', ']]')}])`); return { name: m.name, value: rows && show(rows[0]?.[0] ?? null), ...a }; }) };
summary('Measures', out.measures);

const tables = Object.entries(sources.tables).filter(([, t]) => t.calculated && t.expression.search(PAIR) >= 0);
if (sources.git && tables.length) console.log('This version came from GitHub without saved data, so it holds no values of Desktop. Import the file itself to compare.');
else if (tables.length) {
  out.compared = [];
  for (const t of tables) out.compared.push(...await compare(t));
  const of = new Map(); for (const c of out.compared) of.set(c.name, [...of.get(c.name) ?? [], c]);
  const failed = [...of].filter(([, list]) => list.some(c => !c.ok)), differ = [...of].filter(([, list]) => list.some(c => c.wrong?.length)), sum = (list, count) => list.reduce((n, c) => n + (count(c) ?? 0), 0);
  console.log(`Compared with Power BI Desktop: ${of.size} measures in ${tables.length} tables, ${sum(out.compared, c => c.values)} values, ${sum(out.compared, c => c.wrong?.length)} differ`);
  console.log(`  ${of.size - new Set([...failed, ...differ].map(([name]) => name)).size} measures have the same value everywhere`);
  for (const [name, list] of differ) { const { table, wrong: [w] } = list.find(c => c.wrong?.length); console.log(`  DIFFERS ${name}: ${sum(list, c => c.wrong?.length)} of ${sum(list, c => c.values)} values, for example in ${table}${w.at && ` (${w.at})`}: Desktop ${w.desktop}, OpenPBI ${w.openpbi}`); }
  for (const [name, list] of failed) console.log(`  FAILS ${name}: ${list.find(c => !c.ok).error}`);
  if (failed.length || differ.length) process.exitCode = 1;
} else console.log('No calculated table of this report holds values of measures, so nothing was compared with Desktop. The first lines of this script say how to make one.');

if (perf) {
  const seen = new Map();
  for (const e of read(perf).events) if (e.name === 'Execute DAX Query' && e.metrics?.QueryText) seen.set(e.metrics.QueryText, e.metrics.RowCount);
  out.queries = await every([...seen], async ([dax, expected]) => { const { rows, ...a } = await attempt(dax); return { dax, expected, ...a }; });
  out.queries.forEach((q, i) => { q.name = `q${i + 1}`; });
  summary('Queries of Desktop', out.queries);
  const off = out.queries.filter(q => q.ok && q.total !== q.expected);
  console.log(`Number of rows: ${out.queries.filter(q => q.ok).length - off.length} the same, ${off.length} differ`);
  for (const q of off.slice(0, 10)) console.log(`  ${q.name}: Desktop ${q.expected}, OpenPBI ${q.total}`);
}
fs.writeFileSync(path.join(dir, 'check.json'), JSON.stringify(out, null, 1));
process.exit();
