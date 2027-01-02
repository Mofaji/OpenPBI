// Page + visual + what the viewer chose in, rows out. The DAX is built here and never leaves the server.
import fs from 'node:fs';
import { dateToSerial, format as excelFormat } from 'numfmt';
import { tidy } from '../visuals/style.js';
import { isPicture, publicField, subtotals } from './definition.mjs';
import { holding, pause } from './limits.mjs';

const CACHE = 4000, BYTES = 32e6; // how many answers a report keeps in memory, and how much of them; the file of the slow ones has the same limit

export class Unsupported extends Error {}

const text = s => '"' + s.replaceAll('"', '""') + '"';
const measureRef = name => `[${name.replaceAll(']', ']]')}]`;
export const columnRef = f => `'${f.table.replaceAll("'", "''")}'${measureRef(f.column)}`;
const fieldDax = f => f.measure ? measureRef(f.measure) : f.aggregate ? `${f.aggregate}(${columnRef(f)})` : columnRef(f);
const isGroup = f => !f.measure && !f.aggregate;
const sameField = (a, b) => a.measure === b.measure && a.table === b.table && a.column === b.column && a.aggregate === b.aggregate && !a.spark === !b.spark;

// The columns and measures of a model by name, and where its relationships lead. A question asks for many of them, and a model can have a hundred thousand.
const lookups = new WeakMap();
const lookup = ({ model }) => lookups.get(model) ?? lookups.set(model, {
  columns: new Map(model.tables.map(t => [t.name, new Map((t.columns ?? []).map(c => [c.name, c]))])), measures: new Map(model.tables.flatMap(t => t.measures ?? []).map(m => [m.name, m])),
  leads: Map.groupBy((model.relationships ?? []).filter(r => r.isActive !== false), r => r.fromTable),
  own: model.tables.some(t => t.columns?.some(c => /^[psfbnz]\d*$/i.test(c.name))) ? '#' : '', // stands before the names p0, s0 and so on of our values, when a column of the model is called like one of them
}).get(model);
const findColumn = (bim, f) => lookup(bim).columns.get(f.table)?.get(f.column);
const findMeasure = (bim, name) => lookup(bim).measures.get(name);

const UNITS = { 1: ['UTCDate', 7], 0: ['UTCDate', 1], 2: ['UTCMonth', 1], 3: ['UTCFullYear', 1], 5: ['UTCSeconds', 1], 6: ['UTCMinutes', 1], 7: ['UTCHours', 1] };
// { now }, { add, amount, unit }, { startOf, unit } -> a date as text.
function relativeDate(value) {
  if (value === null || typeof value !== 'object') return value;
  const d = value.now ? new Date() : new Date(relativeDate(value.add ?? value.startOf)), unit = UNITS[value.unit];
  if (value.add && unit) d['set' + unit[0]](d['get' + unit[0]]() + value.amount * unit[1]);
  if (value.startOf) { if (value.unit <= 3) d.setUTCHours(0, 0, 0, 0); if (value.unit >= 2 && value.unit <= 3) d.setUTCDate(1); if (value.unit === 3) d.setUTCMonth(0); }
  return d.toISOString();
}

export function daxLiteral(given, dataType) {
  const value = relativeDate(given);
  if (value === null) return 'BLANK()';
  if (dataType === 'dateTime') {
    const d = new Date(typeof value === 'string' && !/(Z|[+-]\d\d:\d\d)$/.test(value) ? value + (value.includes('T') ? 'Z' : 'T00:00:00Z') : value);
    if (Number.isNaN(+d)) throw new Unsupported('A filter value is not a date.');
    return `(DATE(${d.getUTCFullYear()},${d.getUTCMonth() + 1},${d.getUTCDate()}) + TIME(${d.getUTCHours()},${d.getUTCMinutes()},${d.getUTCSeconds()}))`;
  }
  const want = { string: 'string', boolean: 'boolean' }[dataType] ?? 'number';
  if (typeof value !== want || (want === 'number' && !Number.isFinite(value))) throw new Unsupported('A filter value has the wrong type.');
  return want === 'string' ? text(value) : want === 'boolean' ? (value ? 'TRUE()' : 'FALSE()') : String(value);
}

const NO_FILTER = 'This visual has a filter that is not supported yet.';
const leaves = c => c.parts ? c.parts.flatMap(leaves) : c.fields ?? (c.field ? [c.field] : []);
const isMeasureFilter = c => c.op !== 'Top' && leaves(c).some(f => !isGroup(f));

function conditionDax(bim, c) {
  const literal = (f, v) => {
    if (!isGroup(f)) return v === null ? 'BLANK()' : typeof v === 'string' ? text(v) : typeof v === 'boolean' ? (v ? 'TRUE()' : 'FALSE()') : String(Number(v));
    const column = findColumn(bim, f);
    if (!column) throw new Unsupported(NO_FILTER);
    return daxLiteral(v, column.dataType);
  };
  const tuple = list => list.length > 1 ? `(${list.join(', ')})` : list[0];
  switch (c.op) {
    case 'And': return `(${c.parts.map(p => conditionDax(bim, p)).join(' && ')})`;
    case 'Or': return `(${c.parts.map(p => conditionDax(bim, p)).join(' || ')})`;
    case 'Not': return `NOT(${conditionDax(bim, c.parts[0])})`;
    case 'In': return `${tuple(c.fields.map(fieldDax))} IN {${c.values.map(row => tuple(row.map((v, i) => literal(c.fields[i], v)))).join(', ')}}`;
    case 'Compare': return c.value === null && c.sign === '=' ? `ISBLANK(${fieldDax(c.field)})` : `${fieldDax(c.field)} ${c.sign} ${literal(c.field, c.value)}`;
    case 'Contains': return `CONTAINSSTRING(${fieldDax(c.field)}, ${text(String(c.value))})`;
    case 'StartsWith': return `LEFT(${fieldDax(c.field)}, ${String(c.value).length}) = ${text(String(c.value))}`;
    default: throw new Unsupported(NO_FILTER);
  }
}

// One condition on columns -> a filter argument for SUMMARIZECOLUMNS. others: the filters a Top N looks through.
export function filterDax(bim, c, others = []) {
  if (c.op === 'Top') {
    if (!c.field || !c.by || !(c.count > 0)) throw new Unsupported(NO_FILTER);
    return `CALCULATETABLE(TOPN(${Math.floor(c.count)}, VALUES(${columnRef(c.field)}), ${c.by.measure ? fieldDax(c.by) : `CALCULATE(${fieldDax(c.by)})`}, ${c.descending ? 'DESC' : 'ASC'})${others.map(o => ', ' + o).join('')})`;
  }
  if (c.op === 'In') {
    for (const row of c.values) if (row.length !== c.fields.length) throw new Unsupported('A filter value has the wrong type.');
    const values = c.values.map(row => { const l = row.map((v, i) => { const col = findColumn(bim, c.fields[i]); if (!col) throw new Unsupported(NO_FILTER); return daxLiteral(v, col.dataType); }); return l.length > 1 ? `(${l.join(', ')})` : l[0]; });
    if (values.length) return `TREATAS({${values.join(', ')}}, ${c.fields.map(columnRef).join(', ')})`;
  }
  const test = conditionDax(bim, c), tables = Map.groupBy([...new Map(leaves(c).map(f => [columnRef(f), f])).values()], f => f.table);
  const all = [...tables.values()].map(fields => `ALL(${fields.map(columnRef).join(', ')})`);
  return `FILTER(${all.length > 1 ? `CROSSJOIN(${all.join(', ')})` : all[0]}, ${test})`;
}

// What the viewer chose in a slicer -> a condition. Rows of values, or { from, to }.
function choiceCondition({ fields }, choice) {
  if (!fields.length || fields.some(f => !f || !isGroup(f))) throw new Unsupported('This slicer is not supported yet.');
  if (Array.isArray(choice)) {
    // In a slicer with levels a short row stands for everything below it: ['Furniture'] and ['Kitchen', 'Drinks'].
    if (choice.some(row => row.length > fields.length)) throw new Unsupported('A filter value has the wrong type.');
    const [first, ...rest] = [...Map.groupBy(choice, row => row.length)].map(([n, values]) => ({ op: 'In', fields: fields.slice(0, n), values }));
    return rest.reduce((a, b) => ({ op: 'Or', parts: [a, b] }), first);
  }
  if (choice.contains !== undefined) return { op: 'Contains', field: fields[0], value: choice.contains };
  const parts = [['>=', choice.from], ['<=', choice.to]].filter(([, v]) => v !== undefined && v !== null).map(([sign, value]) => ({ op: 'Compare', field: fields[0], sign, value }));
  return { op: 'And', parts };
}
const isEmpty = choice => Array.isArray(choice) ? !choice.length : !Object.values(choice).some(v => v !== undefined && v !== null && v !== '');

// Points of a visual: [{ field number: value }] -> a condition on its group fields.
function pointsCondition(query, points) {
  const at = Object.keys(points[0] ?? {}).map(Number);
  if (at.some(i => !query.fields[i] || !isGroup(query.fields[i]))) throw new Unsupported('This data point cannot be used as a filter.');
  if (!at.length) return null;
  return { op: 'In', fields: at.map(i => query.fields[i]), values: points.map(p => at.map(i => p[i] ?? null)) };
}

// What a click in a visual means for the others: the chosen values, and the filters of that visual itself. As in Desktop, one on a measure is not taken along.
const markOf = ({ query, points }) => [pointsCondition(query, points), ...(query.own ?? []).filter(c => !isMeasureFilter(c))].filter(Boolean);

// Every condition that applies to a visual: saved filters, slicers, marks chosen in other visuals, and the data point a tooltip or drillthrough page was opened from.
export function conditions(query, { selections = {}, cross = [], highlight, from } = {}) {
  const slicers = query.slicers.flatMap(s => {
    const choice = selections[s.key];
    return choice === undefined ? s.saved : isEmpty(choice) ? [] : [choiceCondition(s, choice)];
  });
  const marks = highlight ? [] : cross.flatMap(markOf);
  const origin = from ? [...conditions(from.query, from), pointsCondition(from.query, from.points)] : [];
  // A drillthrough page keeps the value it was saved with until it is opened for another one.
  const replaced = origin.filter(Boolean).flatMap(leaves).filter(isGroup).map(columnRef);
  const saved = [...query.filters, ...(query.own ?? [])].filter(c => !(c.through && from && leaves(c).every(f => isGroup(f) && replaced.includes(columnRef(f)))));
  return [...saved, ...slicers, ...marks, ...origin].filter(Boolean);
}

export function filtersDax(bim, list) {
  if (list.some(c => c.op === 'Unknown')) throw new Unsupported(NO_FILTER);
  const plain = [...new Set(list.filter(c => c.op !== 'Top' && !isMeasureFilter(c)).map(c => filterDax(bim, c)))];
  return { filters: [...plain, ...list.filter(c => c.op === 'Top').map(c => filterDax(bim, c, plain))], tests: list.filter(isMeasureFilter).map(c => conditionDax(bim, c)) };
}

const summarize = (groups, filters, columns) =>
  `SUMMARIZECOLUMNS(${[...groups, ...filters, ...columns.map(([name, dax]) => `"${name}", ${dax}`)].join(', ')})`;

// The table whose rows connect these tables: from it a many-to-one relationship leads to each of the others.
function between(bim, tables) {
  const walk = (start, reached) => { const next = [start]; reached.add(start); for (const t of next) for (const r of lookup(bim).leads.get(t) ?? []) if (!reached.has(r.toTable)) { reached.add(r.toTable); next.push(r.toTable); } return reached; };
  // A table that another one leads to never leads to more than that one. So only the last start can lead to all, and no table is visited more than twice.
  const seen = new Set();
  let start;
  for (const t of tables) if (!seen.has(t)) walk(start = t, seen);
  const reached = walk(start, new Set());
  return tables.every(t => reached.has(t)) ? start : undefined;
}

// open: numbers of the group fields that split the rows; [] gives the grand total.
// within: a highlight. As in Desktop it counts for the values only: the rows, a Top N and a filter on a measure stay as they are without it.
export function rowsDax(bim, query, { filters, tests, within = [], picked }, open) {
  const marked = dax => within.length ? `CALCULATE(${[dax, ...within.map(w => `KEEPFILTERS(${w})`)].join(', ')})` : dax;
  const { own } = lookup(bim), groups = [], columns = [], keys = []; // keys: result column -> name in the browser
  const group = f => { if (!groups.includes(columnRef(f))) { groups.push(columnRef(f)); return true; } return false; };
  for (const i of open) { if (group(query.fields[i])) keys.push('p' + i); }
  const order = [];
  const sortBy = (f, descending) => {
    const i = query.fields.findIndex(p => sameField(p, f));
    if (!isGroup(f)) {
      if (i < 0) columns.push(['s' + order.length, fieldDax(f)]);
      order.push([i < 0 ? `[${own}s${order.length}]` : `[${own}p${i}]`, descending]);
      return;
    }
    if (!open.includes(i)) return; // sorting by a column that is not shown would change the grouping
    const by = findColumn(bim, f)?.sortByColumn;
    const key = by ? { table: f.table, column: by } : f;
    if (group(key)) keys.push('o' + i); // the order of these values, for legends
    order.push([columnRef(key), descending]);
  };
  // A matrix that is cut shall have whole rows, so its columns come last here. The browser puts both into their saved order.
  const matrix = !!query.bare, saved = f => query.sort.find(s => sameField(s.field, f));
  for (const s of query.sort) if (!matrix || !isGroup(s.field)) sortBy(s.field, s.descending);
  for (const f of (matrix ? open.toSorted((a, b) => (query.fields[b].role === 'Rows') - (query.fields[a].role === 'Rows')) : open).map(i => query.fields[i])) if (matrix || !saved(f)) sortBy(f, !!saved(f)?.descending); // ties, and everything when no order was saved
  if (query.last) for (const o of order) o[1] = !o[1]; // the end of the rows: ask for them from there, answerOf turns them back
  const sorted = columns.splice(0);
  const measures = query.fields.map((f, i) => [f, i]).filter(([f]) => !isGroup(f) && !f.spark);
  for (const [f, i] of measures) columns.push(['p' + i, marked(picked?.get(f.measure) ?? fieldDax(f))]);
  for (const [f, i] of measures) if (f.measure && findMeasure(bim, f.measure)?.formatStringDefinition) columns.push(['f' + i, `IGNORE(${marked(`[_${f.measure.replaceAll(']', ']]')} FormatString]`)})`]);
  query.bindings.forEach((b, i) => { if (b.perRow) columns.push(['b' + i, `IGNORE(${fieldDax(b)})`]); });
  columns.push(...sorted);
  // Columns alone: a filter on a related table reaches them only through a count of the rows, which Power BI adds as well.
  if (!measures.length && !sorted.length && filters.length && groups.length) { const table = between(bim, [...new Set(open.map(i => query.fields[i].table))]); if (table) columns.push(['n', `COUNTROWS('${table.replaceAll("'", "''")}')`]); }
  if (!groups.length && !columns.length) return null;
  // Filters on a measure are worked out per row, under the slicers and filters of the visual.
  if (tests.length) columns.push(['z', `IGNORE(IF(${tests.join(' && ')}, 1, 0))`]);
  let table = summarize(groups, filters, columns.map(([name, dax]) => [own + name, dax]));
  // Without groups one row always comes back, even when every measure gives an empty text.
  if (!groups.length) table = `CALCULATETABLE(ROW(${columns.map(([name, dax]) => `"${name}", ${dax.replace(/^IGNORE\((.*)\)$/s, '$1')}`).join(', ')})${filters.map(f => ', ' + f).join('')})`;
  if (tests.length) table = `FILTER(${table}, [${groups.length ? own : ''}z] = 1)`;
  if (groups.length) table = `TOPN(${query.limit + 1}, ${table}${order.map(([c, d]) => `, ${c}, ${d ? 'DESC' : 'ASC'}`).join('')})`;
  return {
    dax: `EVALUATE ${table}${groups.length && order.length ? ` ORDER BY ${order.map(([c, d]) => `${c} ${d ? 'DESC' : 'ASC'}`).join(', ')}` : ''}`,
    keys: [...keys, ...columns.map(([name]) => name)],
    table, columns: groups, values: columns, order: order.map(([c, d]) => [c[0] === '[' ? c.slice(1 + own.length, -1) : keys[groups.indexOf(c)], d]),
  };
}

const LOST = Symbol('a value that could not be calculated'); // not null, which is a blank
const jsonValue = v => typeof v === 'bigint' ? Number(v) : v instanceof Date ? v.toISOString() : v ?? null;

export function formatValue(value, format) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (typeof value === 'string') return value;
  const number = value instanceof Date ? dateToSerial(value) : Number(value);
  if (!format && typeof value === 'number') format = '#,0.00'; // as in Desktop: decimals without a format, whole numbers arrive as bigint
  if (!format || format === 'General' || format.length > 1000) return value instanceof Date ? excelFormat('m/d/yyyy', number) : String(Math.round(number * 100) / 100);
  try { return tidy(excelFormat(format, number), format); } catch { return String(number); }
}

// A published version never changes, so an answer stays right for ever, unless it depends on the date or the time. Slow answers are also kept on disk.
// An answer is shared only between people who see the same rows: the roles, and the person if a formula asks for them, are part of the key.
// Only answers with all rows go to disk.
const pack = (k, v) => typeof v === 'bigint' ? { $n: String(v) } : v;
const packRow = row => row.map(v => v instanceof Date ? { $d: v.getTime() } : v);
const unpack = (k, v) => v?.$n !== undefined ? BigInt(v.$n) : v?.$d !== undefined ? new Date(v.$d) : v;
const PATIENT = 180_000; // the longest a query may run, during the warm-up after publishing
export function loadAnswers(file, cache = new Map()) {
  if (fs.statSync(file, { throwIfNoEntry: false })?.size > 2 * BYTES) fs.rmSync(file); // from before there was a limit
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    try {
      const { dax, rows } = JSON.parse(line, unpack);
      const answer = rows ? Promise.resolve({ rows }) : Promise.reject(new Error('Interrupted during the warm-up'));
      answer.catch(() => {});
      weights.set(answer, weigh(rows));
      cache.set(dax, answer);
    } catch { /* a line cut off by a crash */ }
  }
  trim(cache);
  return cache;
}
const weights = new WeakMap(); // answer -> its bytes, about as many as it takes in memory
export const weigh = rows => rows?.reduce((n, row) => row.reduce((n, v) => n + 40 + (typeof v === 'string' ? 2 * v.length : 0), n + 100), 0) ?? 0;
// What was not asked for the longest goes first.
function trim(cache) {
  let count = 0, bytes = 0;
  for (const [key, answer] of [...cache].reverse()) { const own = key.length + (weights.get(answer) ?? 0); if (count === CACHE || bytes + own > BYTES) cache.delete(key); else { count++; bytes += own; } }
}
// While a question runs: promise -> who waits for it. It is dropped when the browsers of all of them are gone.
const waiting = new WeakMap();
const ends = new WeakMap(); // an answer that depends on the clock -> when it has to be asked again
function ask({ engine, cache, answers, who, by, signal }, dax, timeout = 60_000) {
  if (!who) throw new Error('A query needs to know who asks');
  if (signal?.aborted) return Promise.reject(new Error('Cancelled: nobody waits for this answer'));
  const shared = who.unrestricted && !engine.personal, key = shared ? dax : JSON.stringify([engine.personal ? who.user : null, who.unrestricted ? null : [...who.roles].sort(), dax]);
  if (ends.get(cache.get(key)) <= Date.now()) cache.delete(key);
  let answer = cache.get(key);
  if (answer) { cache.delete(key); cache.set(key, answer); } // to the end of the list
  else {
    const people = new Set(by ? [by] : []), stop = new AbortController(), started = Date.now(), result = answer = engine.as(who).query(dax, { timeout, by: people, signal: stop.signal });
    waiting.set(result, { people, stop, count: 0 });
    const keep = rows => { if (shared && answers && Date.now() - started > 400 && !(fs.statSync(answers, { throwIfNoEntry: false })?.size > BYTES)) fs.appendFileSync(answers, JSON.stringify({ dax, rows }, pack) + '\n'); };
    cache.set(key, result);
    trim(cache);
    result.finally(() => waiting.delete(result)).catch(() => {});
    result.then(({ rows, lasts }) => { weights.set(result, weigh(rows)); trim(cache); if (lasts) ends.set(result, (Math.floor(started / lasts) + 1) * lasts); else keep(rows.map(packRow)); }, e => { if ((timeout >= PATIENT && /interrupt/i.test(e.message)) || /too large/.test(e.message)) keep(null); else if (cache.get(key) === result) cache.delete(key); });
  }
  const open = waiting.get(answer);
  if (open) {
    open.count++;
    if (by && open.people.size) open.people.add(by);
    signal?.addEventListener('abort', () => { if (!--open.count) open.stop.abort(); }, { once: true });
  }
  return answer;
}

// Runs what a viewer sees first on every page, one visual at a time, so that slow answers are ready.
export async function warm(opened, onProblem = () => {}) {
  const report = { ...opened, who: { unrestricted: true } };
  for (const [page, visuals] of Object.entries(report.server)) for (const [id, query] of Object.entries(visuals)) {
    try { await queryVisual(report, query, {}, PATIENT); } catch (e) { onProblem(page, id, query.type, e); }
  }
}

// A field parameter puts the fields the viewer chose in the place of the saved one.
async function withParameters(bim, query, state, run) {
  if (!query.parameters?.length) return { query };
  const fields = query.fields.map((f, i) => ({ f, i })), all = conditions(query, state);
  for (const p of [...query.parameters].sort((a, b) => b.at - a.at)) {
    const table = bim.model.tables.find(t => t.name === p.field?.table), rows = [];
    const target = table?.columns.find(c => c.name !== p.field.column && /Fields$/.test(c.name)) ?? table?.columns[1], sort = table?.columns.find(c => c.name === p.field.column)?.sortByColumn;
    if (!target) continue;
    const names = [p.field.column, target.name, ...(sort ? [sort] : [])].map(column => columnRef({ table: table.name, column }));
    const own = all.filter(c => c.op !== 'Top' && !isMeasureFilter(c) && leaves(c).every(f => f.table === table.name)).map(c => filterDax(bim, c));
    for (const [label, ref] of (await run(`EVALUATE ${summarize(names, own, [])} ORDER BY ${names.at(-1)}`)).rows) {
      const m = /^(?:'((?:[^']|'')+)'|([^'[]+))?\[(.+)\]$/.exec(ref ?? ''), name = (m?.[1] ?? m?.[2])?.replaceAll("''", "'"), member = m?.[3].replaceAll(']]', ']');
      const measure = member && findMeasure(bim, member), column = !measure && name && findColumn(bim, { table: name, column: member });
      if (measure) rows.push({ measure: member, role: p.role, label, format: measure.formatString, image: isPicture(measure) });
      else if (column) rows.push({ table: name, column: member, role: p.role, label, format: column.formatString, type: column.dataType, image: isPicture(column) });
    }
    fields.splice(p.at, p.length, ...rows.map(f => ({ f })));
  }
  const changed = fields.map(x => x.f);
  return { query: { ...query, fields: changed, sort: query.sort.filter(s => changed.some(f => sameField(f, s.field)) || !query.fields.some(f => sameField(f, s.field))) }, fields: changed.map(publicField) };
}

// A measure that only picks another one by a choice on the page: SWITCH(SELECTEDVALUE('Metric'[No], 1), 1, [Sales], 2, [Cost]).
// The engine works out every branch, so ask which one it is first. That is right only while nothing but the filters of the query reaches the table of the choice.
// ponytail: only this plain form, and only for the values of a visual; a SWITCH(TRUE(), ...) still calculates all its branches.
const PICK = /^\s*SWITCH\s*\(\s*(SELECTEDVALUE\s*\(\s*('(?:[^']|'')+'|\w+)\s*\[[^\]]+\]\s*(?:,\s*(?:"(?:[^"]|"")*"|-?[\d.]+)\s*)?\))\s*,([^]*)\)\s*$/i;
const PART = /\s*("(?:[^"]|"")*"|-?\d+(?:\.\d+)?|(?:'(?:[^']|'')+'|\w+)?\[(?:[^\]]|\]\])+\])\s*(,|$)/y;
export function pickOf(bim, name) {
  const expression = findMeasure(bim, name)?.expression, m = PICK.exec(Array.isArray(expression) ? expression.join('\n') : expression ?? ''), list = m?.[3].replace(/,\s*BLANK\s*\(\s*\)\s*$/i, ''), parts = [];
  if (!m) return null;
  // One part after the other, up to the first that does not fit. A search through the whole text would take minutes for a long one.
  for (let at = 0, more = ','; more; at = PART.lastIndex) { PART.lastIndex = at; const found = PART.exec(list); if (!found) return null; parts.push(found[1]); more = found[2]; }
  const picks = i => i % 2 === 1 || i === parts.length - 1, branch = parts.filter((_, i) => picks(i)), table = m[2].replace(/^'|'$/g, '').replaceAll("''", "'");
  if (parts.some((p, i) => p.endsWith(']') !== picks(i)) || branch.some(b => !findMeasure(bim, b.slice(b.indexOf('[') + 1, -1).replaceAll(']]', ']')))) return null;
  if (!bim.model.tables.some(t => t.name === table) || (bim.model.relationships ?? []).some(r => r.fromTable === table || r.toTable === table)) return null;
  let n = 0;
  return { table, branch, dax: `SWITCH(${m[1]}, ${parts.map(p => p.endsWith(']') ? n++ : p).join(', ')})` };
}
async function picksOf(bim, query, all, run) {
  const picked = new Map();
  for (const name of new Set(query.fields.flatMap(f => f.measure ? [f.measure] : []))) {
    const pick = pickOf(bim, name), here = f => f?.table === pick.table;
    if (!pick || query.fields.some(f => here(f) || here(f.spark))) continue;
    const own = all.filter(c => leaves(c).some(here));
    if (own.some(c => c.op === 'Top' || isMeasureFilter(c) || !leaves(c).every(here))) continue;
    const at = (await run(`EVALUATE CALCULATETABLE(ROW("v", ${pick.dax})${own.map(c => ', ' + filterDax(bim, c)).join('')})`)).rows[0]?.[0];
    picked.set(name, at === null || at === undefined ? 'BLANK()' : pick.branch[Number(at)]);
  }
  return picked;
}

// report.who: { unrestricted: true, user } or { user, roles }, from openFor in library.mjs. report.by: the signed-in person. report.signal: their browser went away.
// state: { selections, cross: [{ query, points }], highlight: cross marks a share of the values and filters nothing, from: { query, points, ...state }, view: { open: [field numbers], point }, sort: { field: number, descending } }
export const queryVisual = (report, ...rest) => holding(report.by ?? {}, async add => {
  const stop = new AbortController();
  let full; // why everything that still waits is dropped
  const room = bytes => { try { add(bytes); } catch (e) { full ??= e; stop.abort(); throw e; } };
  try { return await answerOf({ ...report, room, signal: AbortSignal.any([report.signal, stop.signal].filter(Boolean)) }, ...rest); } catch (e) { throw full ?? e; } finally { stop.abort(); }
});
async function answerOf(report, saved, state = {}, timeout) {
  const { bim } = report.engine, { own } = lookup(bim);
  const asked = [], run = async dax => { report.room(2 * dax.length); await pause(report.by); const answer = ask(report, dax, timeout); asked.push(answer); const result = await answer; report.room(weights.get(answer) ?? 0); return result; };
  // Tells the browser how many milliseconds an answer lasts that depends on the clock. At least a minute, so that a slow one is not asked again and again.
  const lasts = () => { const end = Math.min(...asked.map(a => ends.get(a) ?? Infinity)); return end < Infinity && { lasts: Math.max(60_000, end - Date.now()) }; };
  const { query: found, fields } = await withParameters(bim, saved, state, run);
  // A click on the header of a table. A field parameter can take the column away again: then the order of the report counts.
  const by = found.fields[state.sort?.field], sort = by && !by.spark ? state.sort : undefined, query = sort ? { ...found, sort: [{ field: by, descending: sort.descending }] } : found;
  const view = state.view, open = view?.open ?? query.fields.flatMap((f, i) => isGroup(f) && !f.closed && f.role !== 'ExplainBy' ? [i] : []);
  if (open.some(i => !query.fields[i] || !isGroup(query.fields[i]))) throw new Unsupported('This level does not exist.');
  const applied = filtersDax(bim, [...conditions(query, state), ...(view?.point ? [pointsCondition(query, [view.point])] : [])].filter(Boolean));

  if (state.highlight) applied.within = state.cross.flatMap(markOf).map(c => filterDax(bim, c));

  applied.picked = await picksOf(bim, query, [...conditions(query, { ...state, highlight: false }), ...(view?.point ? [pointsCondition(query, [view.point])] : [])].filter(Boolean), run);

  if (query.range) {
    const c = columnRef(query.fields[0]), { rows: [reach] } = await run(`EVALUATE CALCULATETABLE(ROW("a", MIN(${c}), "b", MAX(${c}))${applied.filters.map(f => ', ' + f).join('')})`);
    return { ...lasts(), props: {}, rows: reach.filter(v => v !== null).map(v => ({ p0: jsonValue(v), t0: formatValue(v, query.fields[0].format) })) };
  }

  // Formatting that cannot be calculated must not take the visual with it.
  const once = query.bindings.map(async (b, i) => {
    if (b.perRow) return [];
    // One measure per query: several complex measures together make one very slow query.
    const value = (await run(`EVALUATE ${summarize([], applied.filters, [['v', `IGNORE(${fieldDax(b)})`]])}`)).rows[0]?.[0];
    const format = b.measure ? findMeasure(bim, b.measure)?.formatString : findColumn(bim, b)?.formatString;
    return [['b' + i, jsonValue(value)], ...(value === null || value === undefined || typeof value === 'string' ? [] : [['x' + i, formatValue(value, format)]])];
  }).map(p => p.catch(e => { if (e.code === 'BUSY' || query.type === 'image') throw e; return []; })); // a picture has nothing else to show, so it says what went wrong

  // Some measures are quick for one row and never finish for many at once: ask for the rows first, then for every value by itself.
  const piecemeal = async wanted => {
    const test = wanted.values.find(([name]) => name === 'z'), keys = summarize(wanted.columns, applied.filters, test ? [[own + 'z', test[1]]] : []);
    const { rows } = await run(`EVALUATE ${test ? `FILTER(${keys}, [${own}z] = 1)` : keys}`);
    if (rows.length * wanted.values.length > 400) throw new Error('Interrupted: too many values to calculate one by one');
    const literal = (v, k) => v === null || v === undefined ? 'BLANK()' : v instanceof Date ? daxLiteral(v.toISOString(), 'dateTime') : typeof v === 'string' ? text(v) : typeof v === 'boolean' ? (v ? 'TRUE()' : 'FALSE()') : String(v);
    const tooLarge = new Set(), missing = name => name[0] === 'b' ? null : LOST; // what is too large for the first row is not tried for the others
    const may = query.last ? /^b/ : /^[pfb]/; // a value (p), its format (f) or the look (b) may be missing; not what sorts or filters the rows, nor the last value of a KPI
    let why;
    const complete = async r => [...r.slice(0, wanted.columns.length), ...await Promise.all(wanted.values.map(([name, dax]) => name === 'z' ? 1 : tooLarge.has(name) ? missing(name) :
      run(`EVALUATE ROW("v", CALCULATE(${dax.replace(/^IGNORE\((.*)\)$/s, '$1')}, ${[...applied.filters, ...wanted.columns.map((c, k) => `TREATAS({${literal(r[k])}}, ${c})`)].join(', ')}))`).then(x => x.rows[0]?.[0] ?? null, e => { if (e.code === 'BUSY' || !may.test(name)) throw e; if (/too large/.test(e.message)) tooLarge.add(name); if (name[0] !== 'b') why = e; return missing(name); })))];
    const full = rows.length ? [await complete(rows[0]), ...await Promise.all(rows.slice(1).map(complete))] : [];
    const shown = full.filter(r => !wanted.values.some(([n]) => n[0] === 'p') || wanted.values.some(([n], k) => n[0] === 'p' && r[wanted.columns.length + k] !== null));
    if (why && !shown.some(r => wanted.values.some(([n], k) => n[0] === 'p' && r[wanted.columns.length + k] !== LOST))) throw why; // nothing to show
    const by = wanted.order.map(([name, down]) => [wanted.keys.indexOf(name), down]).filter(([at]) => at >= 0), plain = v => v === LOST ? null : v, rank = (a, b) => a === b ? 0 : a === null ? -1 : b === null ? 1 : a < b ? -1 : 1;
    shown.sort((a, b) => { for (const [at, down] of by) { const c = rank(plain(a[at]), plain(b[at])); if (c) return down ? -c : c; } return 0; });
    return { rows: shown };
  };
  // The small lines in the cells of a table: for every row the values along one more column, as [place, value].
  // ponytail: 20,000 points for the whole visual. When there are more, the first rows get whole lines and the others say that theirs is missing.
  const POINTS = 20_000;
  const line = async ({ spark, ...value }, i, groups, given) => {
    const by = new Map();
    if (groups.some(g => sameField(query.fields[g], spark))) return [i, by];
    const points = async (groups, filters) => { // rows of [...the values of the groups, the value of the other column, the number]
      const fields = [...groups.map(g => query.fields[g]), spark, value], { dax, keys } = rowsDax(bim, { fields, bindings: [], sort: [{ field: spark }], limit: POINTS }, { filters, tests: [] }, fields.slice(0, -1).map((_, k) => k));
      return (await run(dax)).rows.map(r => fields.map((_, k) => jsonValue(r[keys.indexOf('p' + k)])));
    };
    let rows = await points(groups, applied.filters), whole = Infinity; // how many rows of the table have their line
    if (rows.length > POINTS) {
      whole = Math.floor(POINTS / (await points([], applied.filters)).length);
      rows = whole ? await points(groups, [...applied.filters, rowsDax(bim, { ...query, limit: whole - 1 }, given, groups).table]) : [];
    }
    const places = new Map([...new Set(rows.map(r => r.at(-2)))].map((v, k) => [v, k]));
    for (const r of rows) { await pause(report.by); const key = JSON.stringify(r.slice(0, -2)); if (!by.has(key)) by.set(key, []); by.get(key).push([places.get(r.at(-2)), r.at(-1)]); }
    return [i, by, whole];
  };
  const sparks = (groups, given) => Promise.all(query.fields.flatMap((f, i) => f.spark ? [line(f, i, groups, given).catch(e => { if (e.code === 'BUSY') throw e; return [i, new Map(), 0]; })] : [])); // a table without its small lines is still a table
  // A filter on a measure tests the rows that are shown. A total is that of the rows that pass, whatever the measure says of the total itself.
  const passed = applied.tests.length && open.length && { ...applied, tests: [], filters: [...applied.filters, `FILTER(${summarize([...new Set(open.map(i => columnRef(query.fields[i])))], applied.filters, [[own + 'z', `IF(${applied.tests.join(' && ')}, 1, 0)`]])}, [${own}z] = 1)`] };
  let lost = false;
  const level = async groups => {
    const given = passed && open.some(i => !groups.includes(i)) ? passed : applied, wanted = rowsDax(bim, query, given, groups);
    if (!wanted) return { rows: [] };
    const [result, drawn] = await Promise.all([run(wanted.dax).catch(e => { if (/interrupt/i.test(e.message) && groups.length) return piecemeal(wanted); throw e; }),
      sparks(groups, given)]);
    const rows = [], shown = result.rows.slice(0, query.limit);
    if (query.last) shown.reverse();
    for (const r of shown) {
      const raw = Object.fromEntries(wanted.keys.map((k, i) => [k, r[i]])), row = {};
      // The same column can sit in two roles; both get its value.
      for (const [i, f] of query.fields.entries()) {
        await pause(report.by); // a text takes about 0.01 ms, and there can be a million of them
        const from = 'p' + i in raw ? i : groups.find(g => sameField(query.fields[g], f));
        if (from === undefined || !('p' + from in raw)) continue;
        const gone = raw['p' + from] === LOST || raw['f' + i] === LOST;
        lost ||= gone;
        Object.assign(row, gone ? { ['p' + i]: null, ['t' + i]: '…' } : { ['p' + i]: jsonValue(raw['p' + from]), ['t' + i]: formatValue(raw['p' + from], raw['f' + i] ?? f.format) });
      }
      for (const [i, by, whole] of drawn) { row['p' + i] = by.get(JSON.stringify(groups.map(g => row['p' + g]))) ?? null; if (rows.length >= whole) row['t' + i] = '…'; }
      for (const k in raw) if (k[0] === 'f' && raw[k] !== null && raw[k] !== LOST) row[k] = raw[k]; // the format this row's value brings along
      for (const i of groups) if ('o' + i in raw) row['o' + i] = jsonValue(raw['o' + i]);
      for (const [i, b] of query.bindings.entries()) if (b.perRow) { await pause(report.by); const v = raw['b' + i]; row['b' + i] = jsonValue(v); if (v !== null && v !== undefined && typeof v !== 'string') row['x' + i] = formatValue(v, b.measure && findMeasure(bim, b.measure)?.formatString); }
      rows.push(row);
    }
    return {
      more: result.rows.length > query.limit,
      ...(query.type === 'custom' && { decimals: query.fields.flatMap((f, i) => { const at = wanted.keys.indexOf('p' + i); return !isGroup(f) && result.rows.some(r => typeof r[at] === 'number') ? [i] : []; }) }), // 2.0 and 2 are the same number in JSON, not in Power BI
      rows,
    };
  };
  const levels = !view ? query.levels ?? [] : query.bare ? subtotals(query.fields, open, query.bare) : [];
  const [props, main, ...rest] = await Promise.all([Promise.all(once), query.fields.length ? level(open) : { rows: [] }, ...levels.map(level)]);
  return { ...lasts(), ...(sort && { sort }), ...(lost && { lost }), props: Object.fromEntries(props.flat()), ...main, ...(rest.length && { levels: rest.map((r, i) => ({ open: levels[i], rows: r.rows, ...(r.more && { more: true }) })) }), ...(fields && { fields }),
    ...(query.bare && query.sort.some(s => !isGroup(s.field)) && { scattered: true }) }; // a matrix by value: the cells that are left out can be anywhere
}
