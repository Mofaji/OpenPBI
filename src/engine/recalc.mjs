// Calculated tables and columns. Desktop stores their values in the file; after new rows are loaded they have to be calculated again.
import { createCompiler } from 'dax-sql';
import { tmslToModel } from 'dax-sql/formats/tmsl.js';
import { adapt, IMPORTED, macros, MARK, MULTIPLE, quote, withFunctions } from './engine.mjs';

const SQL = { string: 'VARCHAR', int64: 'BIGINT', double: 'DOUBLE', dateTime: 'TIMESTAMP', decimal: 'DECIMAL(19,4)', boolean: 'BOOLEAN' };
export const sqlType = column => SQL[column.dataType];
// The text files of a project leave out the type of a calculated column. Then the compiler says what it is.
const KIND = { string: 'string', int: 'int64', double: 'double', datetime: 'dateTime', date: 'dateTime', decimal: 'decimal', bool: 'boolean' };
// Power BI sees "ab" and "AB" as one value and keeps the spelling that comes first.
export const oneSpelling = (con, table, column) => con.run(`UPDATE ${quote(table)} SET ${quote(column)} = first.spelling FROM (SELECT lower(${quote(column)}) AS word, arg_min(${quote(column)}, rowid) AS spelling FROM ${quote(table)} GROUP BY 1 HAVING count(DISTINCT ${quote(column)}) > 1) AS first WHERE lower(${quote(column)}) = first.word`);
export const label = ({ table, column }) => column ? `${table}[${column}]` : table;
// DuckDB may calculate LOG10(0) although an IF around it leaves it out, so that gives a blank instead of an error.
// ponytail: without an IF around it Desktop would report the error, and here the blank stays.
const lazy = sql => sql.replace(/error\('(?:DAX: )?An argument of function ''[^']+'' has the wrong data type or the result is too large or too small\.?'\)/g, "NULL");
const low = s => s.toLowerCase(), text = x => [x].flat().join('\n');
// A formula without its texts and comments: what is left names tables, columns and measures.
const bare = dax => dax.replace(/"(?:[^"]|"")*"|\/\/.*|--.*|\/\*[\s\S]*?\*\/|('(?:[^']|'')*'|\[(?:[^\]]|\]\])*\])/g, (_, name) => name ?? ' ');
// The user-defined functions that a formula calls.
export const calls = (model, dax) => (model.functions ?? []).filter(f => new RegExp(`(?<![\\w.])${f.name.replaceAll('.', '\\.')}\\s*\\(`, 'i').test(bare(dax)));
const names = dax => [...dax.matchAll(/\[((?:[^\]]|\]\])+)\]/g)].map(m => low(m[1].replaceAll(']]', ']')));

// Every calculated table and column. raw: its formula and those of the measures it uses, to see whether it changed. text and columns: what it names.
function formulas(bim, sources) {
  const measures = new Map(bim.model.tables.flatMap(t => t.measures ?? []).map(m => [low(m.name), text(m.expression)])), items = [];
  for (const t of bim.model.tables) {
    const from = sources.tables[t.name];
    if (t.partitions) continue; // the engine calculates a field parameter itself
    if (from.calculated) items.push({ table: t.name, dax: from.expression, raw: JSON.stringify(from.columns.filter(c => !c.expression)) });
    for (const c of from.columns) if (c.expression) items.push({ table: t.name, column: c.name, dax: c.expression });
  }
  for (const i of items) {
    const seen = new Set();
    i.columns = new Set();
    const read = given => { const dax = bare(given); for (const f of calls(bim.model, given)) if (!seen.has(f)) { seen.add(f); read(text(f.expression)); } i.raw = (i.raw ?? '') + given.replace(/[ \t]*\r?\n/g, '\n').trim(); i.text = (i.text ?? '') + '\n' + low(dax); for (const n of names(dax)) { i.columns.add(n); if (measures.has(n) && !seen.has(n)) { seen.add(n); read(measures.get(n)); } } };
    read(i.dax);
  }
  return items;
}
const joins = bim => JSON.stringify((bim.model.relationships ?? []).map(r => [r.fromTable, r.fromColumn, r.toTable, r.toColumn, r.isActive, r.fromCardinality, r.toCardinality, r.crossFilteringBehavior]).sort());

// What has to be calculated again when the tables in `loaded` get new rows, simple things first.
// The order only keeps the SQL small: whatever is not calculated yet is worked out inside the formula that needs it.
// before: { bim, sources } of the version whose values are there, when this is a new version, or null when nothing is there.
export function plan(bim, sources, loaded, before) {
  const items = formulas(bim, sources), known = before && new Map(joins(bim) === joins(before.bim) ? formulas(before.bim, before.sources).map(i => [label(i), i.raw]) : []);
  // New rows can also reach a formula through a relationship it does not name.
  const near = new Map(bim.model.tables.map(t => [t.name, new Set([t.name])]));
  for (const r of bim.model.relationships ?? []) { const all = new Set([...near.get(r.fromTable), ...near.get(r.toTable)]); for (const t of all) near.set(t, all); }
  const changed = new Set(loaded.flatMap(t => [...near.get(t)])), about = (i, table) => i.table === table || i.text.includes(low(table));
  const stale = new Set(items.filter(i => (before !== undefined && known?.get(label(i)) !== i.raw) || loaded.includes(i.table) || /\b(today|now|utcnow|utctoday|rand|randbetween)\s*\(/.test(i.text) || [...changed].some(t => about(i, t) && (i.column || t !== i.table))));
  // A table that is made again loses its calculated columns, and everything that reads it is stale too.
  for (let size = -1; size !== stale.size;) { size = stale.size; for (const i of items) if ([...stale].some(s => s.table === i.table ? !s.column || i.columns.has(low(s.column)) : [...near.get(s.table)].some(t => i.text.includes(low(t))))) stale.add(i); }

  const needs = (a, b) => a !== b && (b.column ? a.columns.has(low(b.column)) : about(a, b.table)), steps = [];
  for (let left = [...stale]; left.length;) {
    let ready = left.filter(a => !left.some(b => needs(a, b)));
    if (!ready.length) ready = [left[0]];
    steps.push(...ready);
    left = left.filter(i => !ready.includes(i));
  }
  return steps;
}

// The columns that decide which rows of other tables a role shows: Map of table -> Set of columns. The SQL that counts each table in each role says which they are.
// A row of the counted table itself does not count: a sale says itself in which region it was. What is calculated stands for all that its formula reads.
// When a formula cannot be compiled, every column counts.
export function deciding(bim, sources) {
  const model = tmslToModel(bim), full = withFunctions(bim), items = new Map(formulas(bim, sources).map(i => [label(i), i])), read = new Map(), found = new Map(), ref = table => `'${table.replaceAll("'", "''")}'`;
  const reads = (dax, more) => {
    const used = new Set(), { sql } = createCompiler(model, { tableSource: t => { used.add(t.name); return quote(t.name); }, columnNames: 'dax', user: 'nobody@example.com', ...more }).compileAll(full(`EVALUATE ${dax}`))[0];
    const scans = [...sql.matchAll(/FROM ("(?:[^"]|"")*") AS (t\d+)/g)], columns = [...sql.matchAll(/\b(t\d+)\.("(?:[^"]|"")*")/g)];
    return bim.model.tables.filter(t => used.has(t.name)).flatMap(t => {
      const as = scans.filter(s => s[1] === quote(t.name)).map(s => s[2]), some = t.columns.filter(c => columns.some(x => as.includes(x[1]) && x[2] === quote(c.name)));
      return (some.length ? some : t.columns).map(c => [t.name, c.name]);
    });
  };
  const behind = i => read.get(i) ?? read.set(i, reads(i.column ? `SELECTCOLUMNS(${ref(i.table)}, "v", ${i.dax}\n)` : i.dax)).get(i);
  try {
    for (const { name: role } of bim.model.roles ?? []) for (const { name: counted } of bim.model.tables.filter(t => t.columns.length)) {
      const todo = reads(`ROW("n", COUNTROWS(${ref(counted)}))`, { roles: [role] }), seen = new Set();
      for (const [table, column] of todo) { // grows on the way
        const name = label({ table, column }), item = items.get(name) ?? (table !== counted && items.get(table));
        if (seen.has(name)) continue;
        seen.add(name);
        if (item) todo.push(...behind(item));
        else if (table !== counted) found.set(table, (found.get(table) ?? new Set()).add(column));
      }
    }
    return found;
  } catch { return new Map(bim.model.tables.map(t => [t.name, new Set(t.columns.map(c => c.name))])); }
}

// con: a connection to the new data. Every table and column that is not in `steps` is there already.
// ponytail: each step writes its whole table, which costs seconds per million rows. Write several columns at once when tables get larger.
// limit: seconds one step may take. The first step that takes longer ends the run.
export async function recalculate(con, bim, sources, steps, tell = () => {}, limit) {
  await macros(con);
  const full = withFunctions(bim);
  // Until its turn comes, a calculated column or table is known by its formula.
  const waiting = structuredClone(bim), tables = new Map(waiting.model.tables.map(t => [t.name, t])), problems = [];
  for (const s of steps) {
    const t = tables.get(s.table);
    if (s.column) Object.assign(t.columns.find(c => c.name === s.column), { type: 'calculated', expression: s.dax });
    else t.partitions = [{ name: t.name, source: { type: 'calculated', expression: s.dax } }];
  }
  const keys = new Set((bim.model.relationships ?? []).flatMap(r => [r.fromTable, r.toTable, `${r.fromTable}[${r.fromColumn}]`, `${r.toTable}[${r.toColumn}]`]));
  let facts, checked = false; // which relationships have rows without a match
  for (const [n, step] of steps.entries()) {
    tell(label(step), n, steps.length);
    const t = tables.get(step.table), from = new Map(sources.tables[step.table].columns.map(c => [c.name, c]));
    let late = false;
    const timer = limit && setTimeout(() => { late = true; con.interrupt(); }, limit * 1000);
    try {
      const model = tmslToModel(waiting);
      // The formula runs over the rows of its table and not as a column of it, because it may read the table it is in.
      // For the same reason everything else that waits is left out, except what it names.
      const itself = (t, c) => t === step.table && c === step.column, hidden = new Set(waiting.model.tables.flatMap(t => t.columns.filter(c => itself(t.name, c.name) || (c.type === 'calculated' && !t.partitions && !step.columns.has(low(c.name)) && !keys.has(label({ table: t.name, column: c.name })))).map(c => label({ table: t.name, column: c.name }))));
      for (const x of model.tables) x.columns = x.columns.filter(c => !hidden.has(label({ table: x.name, column: c.name })));
      model.tables = model.tables.filter(x => x.name === step.table || !tables.get(x.name).partitions || !steps.some(s => !s.column && s.table === x.name) || step.text.includes(low(x.name)));
      const there = new Set(model.tables.flatMap(x => x.columns.map(c => label({ table: x.name, column: c.name }))));
      model.relationships = (model.relationships ?? []).filter(r => there.has(label(r.from)) && there.has(label(r.to)));
      if (!checked) {
        const check = createCompiler(model, IMPORTED).factsCheck();
        facts = check.sql ? check.read((await con.runAndReadAll(check.sql)).getRowsJS()[0]) : undefined;
      }
      checked = !keys.has(label(step));
      // The other waiting columns of the table are left out of the answer. They would only make the SQL longer.
      const keep = t.columns.filter(c => step.column ? c.type !== 'calculated' || c.name === step.column : !from.get(c.name).expression);
      const self = `'${step.table.replaceAll("'", "''")}'`, [{ sql, columns }] = createCompiler(model, { ...IMPORTED, ...(facts && { facts }) })
        .compileAll(full(step.column ? `EVALUATE SELECTCOLUMNS(${self}, ${keep.map((c, i) => `"c${i}", ${c.name === step.column ? `(${step.dax}\n)` : `${self}[${c.name.replaceAll(']', ']]')}]`}`).join(', ')})` : `EVALUATE ${step.dax}`));
      if (sql.length > 3e6) throw new Error('the formula is too large');
      // A calculated table names its columns itself, and the file says which of them is which.
      const given = columns.map(c => low(c.name)), short = s => s.replace(/^[^[]*\[|\]$/g, ''), at = step.column ? keep.map((_, i) => i) : keep.map(c => {
        const wanted = low(from.get(c.name).source), i = given.indexOf(wanted);
        return i >= 0 ? i : given.findIndex(g => short(g) === short(wanted));
      });
      // DISTINCT(SELECTCOLUMNS(...)) keeps the first name of a column here and the new name in Desktop. Then the order decides.
      if (at.includes(-1)) { if (keep.length !== columns.length) throw new Error('its columns have other names than in the file'); keep.forEach((_, i) => { at[i] = i; }); }
      for (const [i, c] of keep.entries()) if (!c.dataType) {
        c.dataType = KIND[columns[at[i]].type] ?? 'string'; // BLANK() alone has no type
        bim.model.tables.find(x => x.name === step.table).columns.find(x => x.name === c.name).dataType = c.dataType;
      }
      await con.run(`CREATE OR REPLACE TABLE "openpbi next" AS SELECT ${keep.map((c, i) => `${c.dataType === 'string' ? `rtrim(CAST(c${at[i]} AS VARCHAR), ' ')` : `CAST(c${at[i]} AS ${sqlType(c)})`} AS ${quote(c.name)}`).join(', ')} FROM (${lazy(adapt(sql))}) AS x(${columns.map((_, i) => 'c' + i).join(', ')})`);
      const texts = keep.filter(c => c.dataType === 'string' && (!step.column || c.name === step.column));
      if (texts.length && (await con.runAndReadAll(`SELECT count(*) FROM "openpbi next" WHERE ${texts.map(c => `contains(${quote(c.name)}, '${MARK}')`).join(' OR ')}`)).getRowsJS()[0][0]) throw new Error(MULTIPLE);
      for (const c of texts) await oneSpelling(con, 'openpbi next', c.name);
      await con.run(`DROP TABLE IF EXISTS ${quote(step.table)}`);
      await con.run(`ALTER TABLE "openpbi next" RENAME TO ${quote(step.table)}`);
      if (!step.column) delete t.partitions;
      else { const c = t.columns.find(c => c.name === step.column); delete c.type; delete c.expression; }
    } catch (e) { problems.push({ step, late, message: late ? `It takes longer than ${limit} seconds.` : e.message }); } finally { clearTimeout(timer); }
    if (late) break;
  }
  return problems;
}

// The columns of a field parameter, which the engine calculates itself, need their types as well.
export function nameTypes(bim, sources) {
  for (const t of bim.model.tables) if (t.partitions && t.columns.some(c => !c.dataType)) {
    const types = dax => createCompiler(tmslToModel(bim), { tableSource: x => quote(x.name), columnNames: 'dax' }).compileAll(withFunctions(bim)(`EVALUATE ${dax}`))[0].columns.map(c => KIND[c.type]), own = t.columns.filter(c => c.type !== 'calculated');
    types(text(t.partitions[0].source.expression)).forEach((type, i) => { if (own[i]) own[i].dataType ??= type; });
    for (const c of t.columns) if (!c.dataType) c.dataType = types(`SELECTCOLUMNS('${t.name.replaceAll("'", "''")}', "v", ${c.expression}\n)`)[0];
  }
}

// Calculates everything in `steps` from the file's own data, in a new database, and compares with what Desktop stored in `old`.
// The answer lists what comes out differently. A refresh of those would give wrong numbers.
export async function compare(con, old, bim, sources, steps, tell, limit = 120) {
  const stale = new Set(steps.map(label)), wrong = [];
  for (const t of bim.model.tables) if (!stale.has(t.name) && t.columns.length) {
    const kept = t.columns.filter(c => !stale.has(label({ table: t.name, column: c.name })));
    await con.run(`CREATE TABLE ${quote(t.name)} AS SELECT ${kept.map(c => quote(c.name)).join(', ')} FROM ${old}.${quote(t.name)}`);
  }
  const problems = await recalculate(con, bim, sources, steps, tell, limit);
  for (const { step, message } of problems) wrong.push({ what: label(step), message });
  if (problems.some(p => p.late)) return wrong; // the steps after it did not run
  const failed = new Set(wrong.map(w => w.what));
  for (const s of steps) if (!failed.has(label(s)) && !failed.has(s.table)) {
    const columns = bim.model.tables.find(t => t.name === s.table).columns, plain = columns.filter(c => !sources.tables[s.table].columns.find(x => x.name === c.name).expression);
    const seen = c => c.dataType === 'double' ? `CASE WHEN abs(${quote(c.name)}) < 1e-12 THEN '0' ELSE printf('%.9e', ${quote(c.name)}) END` : c.dataType === 'string' ? `lower(${quote(c.name)})` : quote(c.name), row = `hash(${plain.map(seen).join(', ')})`;
    const pick = `SELECT ${row}${s.column ? `, ${seen(columns.find(c => c.name === s.column))}` : ''} FROM`;
    const [[n]] = (await con.runAndReadAll(`SELECT (SELECT count(*) FROM (${pick} ${quote(s.table)} EXCEPT ALL ${pick} ${old}.${quote(s.table)})) + (SELECT count(*) FROM (${pick} ${old}.${quote(s.table)} EXCEPT ALL ${pick} ${quote(s.table)}))`)).getRowsJS();
    if (Number(n)) wrong.push({ what: label(s), message: `${n} rows differ from Desktop` });
  }
  return wrong;
}
