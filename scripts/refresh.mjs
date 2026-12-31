// Loads new rows into a copy of a report's data. The website starts this in its own process, which can crash or hang without harm.
// In (stdin): { folder, out, extensions, tables: { name: { source, sql } }, sources: { id: { name, kind, config, password } } }, or { test: source, extensions }.
// A new version from GitHub has a model and no rows yet. Then `base` says where rows can be kept from: { folder, data } of the version before, or null.
// Rows from GitHub that decide who sees what need the hash of their change in `approved`, compared with what people see now: live: { folder, data }.
// Out: lines "@percent text", then one line of JSON: { rows } or { problems: [text] }, and `held`: the tables that keep their rows from before until an administrator approves the change.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { rootCertificates } from 'node:tls';
import { DuckDBInstance, StatementType } from '@duckdb/node-api';
import { quote } from '../src/engine/engine.mjs';
import { compare, deciding, label, nameTypes, oneSpelling, plan, recalculate, sqlType } from '../src/engine/recalc.mjs';
import { attach, KINDS, text } from '../src/engine/sources.mjs';

const job = JSON.parse(fs.readFileSync(0, 'utf8')), passwords = Object.values(job.sources ?? { x: job.test }).map(s => s.password).filter(Boolean), held = [];
const clean = e => passwords.reduce((t, p) => t.replaceAll(p, '***'), String(e?.message ?? e).replace(/^(\w+ Error: )+/, '').replace(/ (at|with parameters) "(sslmode=[^"]*)?"/, '').replace(/\s*LINE \d+:[\s\S]*$/, '').trim()).slice(0, 400);
const end = answer => { fs.writeSync(1, JSON.stringify({ ...answer, held }) + '\n'); process.exit(); };
const tell = (percent, what) => fs.writeSync(1, `@${Math.round(percent)} ${what}\n`);
process.on('uncaughtException', e => end({ problems: [clean(e)] }));

// Protects against a slip. What really keeps a database safe is an account that can only read.
const onlyReads = sql => {
  const words = sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|\[(?:[^\]]|\]\])*\]|`(?:[^`]|``)*`|--.*|\/\*[\s\S]*?\*\//g, ' ').trim();
  return /^\(*\s*(select|with)\b/i.test(words) && !/;|\b(insert|update|delete|merge|drop|alter|create|truncate|exec|execute|grant|call|into)\b/i.test(words);
};
async function open(file) {
  fs.mkdirSync(job.extensions, { recursive: true });
  const con = await (await DuckDBInstance.create(file, { extension_directory: job.extensions, threads: '4', memory_limit: '2GB' })).connect();
  await con.run("SET TimeZone = 'UTC'");
  return con;
}
const rows = async (con, sql) => (await con.runAndReadAll(sql)).getRowsJS();
async function connect(con, { kind, config, password }, as) {
  await con.run(kind === 'mssql' ? 'INSTALL mssql FROM community' : `INSTALL ${kind}`);
  await con.run(`LOAD ${kind}`);
  if (kind === 'mssql') await con.run('SET mssql_query_timeout = 1800');
  // The database libraries find no list of trusted authorities on Windows, so they get the one of Node. NODE_EXTRA_CA_CERTS adds a company's own.
  const roots = path.join(job.extensions, 'authorities.pem').replaceAll('\\', '/'), own = process.env.NODE_EXTRA_CA_CERTS;
  if (config.tls === 'verify') fs.writeFileSync(roots, [...rootCertificates, ...(own && fs.existsSync(own) ? [fs.readFileSync(own, 'utf8')] : [])].join('\n'));
  for (const sql of attach(kind, config, password, as, roots)) await con.run(sql);
}
// A query names a file of the folder without the path: 'sales.csv' or 'sales/*.csv'.
const base = place => place.replaceAll('\\', '/').replace(/\/?$/, '/');
const inFolder = (sql, place) => sql.replace(/'((?:[^']|'')*\.(?:csv|tsv|txt|xlsx|parquet|json)(?:\.gz)?)'/gi, (all, name) => /^(\w+:|[\\/])/.test(name) ? all : `'${base(place).replaceAll("'", "''")}${name}'`);
// From here on the database reads files only in this one place, and a query cannot switch that off.
async function lockTo(con, place, excel) {
  const web = /^https:/i.test(place);
  if (excel) { await con.run('INSTALL excel'); await con.run('LOAD excel'); }
  if (web) { await con.run('INSTALL httpfs'); await con.run('LOAD httpfs'); }
  await con.run(`SET allowed_directories = [${text(base(place))}]`);
  await con.run('SET enable_external_access = false');
  await con.run('SET lock_configuration = true');
}

if (job.test) {
  const con = await open(':memory:');
  if (job.test.kind === 'files') {
    await lockTo(con, job.test.config.folder);
    if (!/^https:/i.test(job.test.config.folder)) await rows(con, `SELECT count(*) FROM glob(${text(path.join(job.test.config.folder, '*'))})`);
  } else { await connect(con, job.test, 'source'); await rows(con, `SELECT * FROM ${KINDS[job.test.kind].call}('source', 'SELECT 1 AS n')`); }
  end({ rows: {} });
}

const read = (name, folder = job.folder) => JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')), bim = read('model.json'), from = read('sources.json');
const fresh = job.base !== undefined, home = job.base?.folder ?? job.folder, was = !fresh ? { bim, sources: from } : job.base && { bim: read('model.json', home), sources: read('sources.json', home) };
const tables = bim.model.tables, loaded = Object.keys(job.tables).filter(name => from.tables[name] && !from.tables[name].calculated && !tables.find(t => t.name === name).partitions);
if (!loaded.length && !fresh) end({ problems: ['None of the tables has a query yet.'] });
// Which columns of the version before can stay, and what they are called there: only the same column of the same table.
const kept = (t, c) => was?.bim.model.tables.find(x => x.name === t.name)?.columns.find(x => x.name === c.name);
const typed = tables.filter(t => t.columns.some(c => c.dataType && kept(t, c) && kept(t, c).dataType !== c.dataType)).map(t => t.name);
const steps = plan(bim, from, fresh ? [...new Set([...loaded, ...typed])] : loaded, fresh ? was : undefined), stale = new Set(steps.map(label));
const isStale = (t, c) => stale.has(t.name) || stale.has(label({ table: t.name, column: c.name }));
if (fresh) {
  for (const t of tables) for (const c of t.columns) if (!c.dataType && !isStale(t, c)) c.dataType = kept(t, c)?.dataType;
  nameTypes(bim, from);
  // Rows of a table that is not calculated come from a query or from the version before.
  const missing = tables.filter(t => !from.tables[t.name].calculated && !loaded.includes(t.name)).map(t => [t.name, from.tables[t.name].columns.filter(c => !c.expression && !kept(t, c)).map(c => c.name)]).filter(([, columns]) => columns.length);
  const isNew = ([name]) => !was?.bim.model.tables.some(t => t.name === name && t.columns.length), empty = missing.filter(isNew).map(([name]) => name);
  if (missing.length) end({ problems: [...(empty.length ? [`No rows yet for ${empty.join(', ')}. Under Rows, give ${empty.length === 1 ? 'this table' : 'these tables'} a query.`] : []), ...missing.filter(m => !isNew(m)).map(([name, columns]) => `${name} has new columns without rows: ${columns.join(', ')}. Under Rows, give the table a query.`)], missing: true });
}

// 1. Can the formulas be calculated here? The rows in the file come with Desktop's answers, so compare once per version and set of tables.
const checkedFile = path.join(home, 'recalculated.json'), checked = fs.existsSync(checkedFile) ? JSON.parse(fs.readFileSync(checkedFile, 'utf8')) : {};
// A version from GitHub has no values of Desktop to compare with. There the version before is checked, if that one came as a file.
const known = !was || was.sources.git ? [] : !fresh ? steps : plan(was.bim, was.sources, loaded.filter(name => was.sources.tables[name])), checkedKey = known.map(label).sort().join('\n');
if (known.length && !checked[checkedKey]) {
  tell(0, 'Checking the calculated columns against Desktop');
  const con = await open(':memory:');
  await con.run(`ATTACH ${text(path.join(home, 'data.duckdb'))} AS old (READ_ONLY)`);
  const wrong = await compare(con, 'old', was.bim, was.sources, known, (what, n, all) => tell(25 * n / all, `Checking ${what}`));
  if (wrong.length) end({ problems: wrong.slice(0, 8).map(w => `${w.what} cannot be calculated here as in Desktop, so new rows would show wrong numbers. ${clean(w.message)}`) });
  fs.writeFileSync(checkedFile, JSON.stringify({ ...checked, [checkedKey]: true }));
}

// 2. Load the tables. Every query is tried, so that one run shows all that is wrong.
const con = await open(path.join(job.out, 'data.duckdb')), problems = [], TEMP = '"openpbi load"';
const about = name => job.sources[job.tables[name].source], order = [...loaded].sort((a, b) => (about(a)?.kind === 'files') - (about(b)?.kind === 'files') || String(about(a)?.config.folder).localeCompare(String(about(b)?.config.folder)));
const before = job.base?.data ?? home, shown = !job.live ? null : was && job.live.data === before ? 'old' : 'live'; // one file cannot be attached twice
const keep = (t, columns, from) => con.run(`CREATE OR REPLACE TABLE ${quote(t.name)} AS SELECT ${columns.map(c => `CAST(${quote(c.name)} AS ${sqlType(c)}) AS ${quote(c.name)}`).join(', ')} FROM ${from}.${quote(t.name)}`);
if (was) await con.run(`ATTACH ${text(path.join(before, 'data.duckdb'))} AS old (READ_ONLY)`);
if (shown === 'live') await con.run(`ATTACH ${text(path.join(job.live.data, 'data.duckdb'))} AS live (READ_ONLY)`);
for (const t of tables) if (was && !loaded.includes(t.name) && !stale.has(t.name)) {
  const stay = t.columns.filter(c => !isStale(t, c) && c.type !== 'calculated' && kept(t, c));
  if (!stay.length) continue; // only measures, or a field parameter that is new
  try { await keep(t, stay, 'old'); } catch (e) { problems.push(`${t.name}: the rows from before do not fit the new types. Give the table a query. ${clean(e)}`); }
}
const attached = new Map(), folders = new Set(order.map(about).filter(s => s?.kind === 'files').map(s => s.config.folder));
if (folders.size > 1) end({ problems: ['The tables of one report can come from one folder of files. Put the files in one folder.'] });
for (const [n, name] of order.entries()) {
  tell(25 + 45 * n / order.length, `Loading ${name}`);
  const source = about(name), table = tables.find(t => t.name === name), sql = job.tables[name].sql.trim().replace(/;\s*$/, ''), query = source?.kind === 'files' ? inFolder(sql, source.config.folder) : sql;
  try {
    if (!source) throw new Error('Its connection no longer exists.');
    if (!attached.has(job.tables[name].source)) {
      const as = `source${attached.size}`;
      attached.set(job.tables[name].source, as); // also when it fails, so the message comes once
      try { if (source.kind === 'typed') { /* nothing to connect to */ } else if (source.kind === 'files') await lockTo(con, source.config.folder, order.some(t => /xlsx/i.test(job.tables[t].sql))); else await connect(con, source, as); } catch (e) { attached.set(job.tables[name].source, null); throw new Error(`No connection to ${source.name}. ${clean(e)}`); }
    }
    const as = attached.get(job.tables[name].source);
    if (!as) continue;
    if (source.kind === 'typed') { /* rows that stand in the project itself, written by typed() in sources.mjs */ }
    else if (source.kind === 'files') {
      const parsed = await con.extractStatements(query);
      // Two statements, or one that is no SELECT, are refused.
      if (parsed.count !== 1 || (await parsed.prepare(0)).statementType !== StatementType.SELECT) throw new Error('Enter one SELECT query.');
    }
    else if (!onlyReads(sql)) throw new Error('Enter one SELECT query. A refresh only reads.');
    await con.run(`CREATE OR REPLACE TEMP TABLE ${TEMP} AS FROM ${['files', 'typed'].includes(source.kind) ? `(${query}\n)` : `${KINDS[source.kind].call}('${as}', ${text(sql)})`}`);
    await take(table, from.tables[name].columns.filter(c => !c.expression));
  } catch (e) { problems.push(`${name}: ${clean(e)}`); }
}

// The columns of the model out of what the query gave, each in the type of the model.
async function take(table, wanted) {
  const given = new Map((await rows(con, `SELECT column_name, data_type FROM duckdb_columns() WHERE table_name = 'openpbi load'`)).map(([name, type]) => [name.toLowerCase(), { name, type }]));
  const find = c => given.get(c.source.toLowerCase()) ?? given.get(c.name.toLowerCase()), missing = wanted.filter(c => !find(c));
  if (missing.length) throw new Error(`The query gives no column ${missing.map(c => c.source).join(', ')}. It gives ${[...given.values()].map(g => g.name).join(', ')}.`);
  const value = c => {
    const { name, type } = find(c), column = table.columns.find(x => x.name === c.name), to = sqlType(column);
    // Power BI drops spaces at the end of a text. An empty text is no number and no date.
    return { c, to, from: to === 'VARCHAR' ? `rtrim(CAST(${quote(name)} AS VARCHAR), ' ')` : type === 'VARCHAR' ? `nullif(trim(${quote(name)}), '')` : quote(name) };
  };
  const values = wanted.map(value), checks = await rows(con, `SELECT ${values.map(v => `count(*) FILTER (${v.from} IS NOT NULL AND TRY_CAST(${v.from} AS ${v.to}) IS NULL), CAST(any_value(${v.from}) FILTER (${v.from} IS NOT NULL AND TRY_CAST(${v.from} AS ${v.to}) IS NULL) AS VARCHAR)`).join(', ')} FROM ${TEMP}`);
  const bad = values.map((v, i) => [v, Number(checks[0][2 * i]), checks[0][2 * i + 1]]).filter(([, n]) => n);
  if (bad.length) throw new Error(bad.slice(0, 5).map(([v, n, example]) => `Column ${v.c.source} has ${n} ${n === 1 ? 'value that is' : 'values that are'} not ${{ BIGINT: 'a whole number', DOUBLE: 'a number', 'DECIMAL(19,4)': 'a number', TIMESTAMP: 'a date', BOOLEAN: 'true or false' }[v.to]}, such as "${String(example).slice(0, 40)}".`).join(' '));
  await con.run(`CREATE TABLE ${quote(table.name)} AS SELECT ${values.map(v => `CAST(${v.from} AS ${v.to}) AS ${quote(v.c.name)}`).join(', ')} FROM ${TEMP}`);
  for (const c of table.columns) if (c.dataType === 'string' && wanted.some(w => w.name === c.name)) await oneSpelling(con, table.name, c.name);
}
await con.run(`DROP TABLE IF EXISTS ${TEMP}`);
if (problems.length) end({ problems });

// 3. Whoever can push to the repository has no say in who sees which rows. So the rows from there that decide it stay as they are until an administrator approves the change.
if (shown && bim.model.roles?.length) {
  const now = new Map(read('model.json', job.live.folder).model.tables.map(t => [t.name, t.columns.map(c => c.name)])), saved = fresh && job.base?.folder !== job.live.folder;
  for (const [name, decide] of deciding(bim, from)) {
    // A table or column that is new came with a commit that an administrator approved.
    const t = tables.find(t => t.name === name), there = now.get(name) ?? [], columns = t.columns.map(c => c.name).filter(c => decide.has(c) && there.includes(c));
    if (!columns.length || !(loaded.includes(name) ? about(name).repo : saved)) continue;
    const some = columns.map(c => `CAST(${quote(c)} AS VARCHAR)`).join(', '), c = columns.map((_, i) => 'c' + i);
    const change = await rows(con, `SELECT ${c.map(c => `min(${c})`).join(', ')}, CAST(sum(n) AS INTEGER) FROM (SELECT ${some}, 1 FROM ${quote(name)} UNION ALL SELECT ${some}, -1 FROM ${shown}.${quote(name)}) AS x(${c.join(', ')}, n) GROUP BY ${c.map(c => `lower(${c})`).join(', ')} HAVING sum(n) <> 0 ORDER BY ALL`);
    const hash = createHash('sha256').update(JSON.stringify([name, columns, change])).digest('hex'), total = sign => change.reduce((n, row) => n + Math.max(0, sign * row.at(-1)), 0);
    if (!change.length || job.approved?.includes(hash)) continue;
    held.push({ name, hash, columns, added: total(1), removed: total(-1), rows: change.slice(0, 200) });
    const own = t.columns.filter(c => !from.tables[name].columns.find(x => x.name === c.name).expression);
    if (own.every(c => there.includes(c.name))) await keep(t, own, shown);
    else problems.push(`${name} has new columns, and its rows that decide who sees what changed too. An administrator has to approve these rows first.`);
  }
}
if (was) await con.run('DETACH old');
if (shown === 'live') await con.run('DETACH live');
if (problems.length) end({ problems });

// 4. Relationships need what Power BI needs: a key that is there once, and the same spelling on both sides.
const relationships = bim.model.relationships ?? [], isReady = (table, column) => !stale.has(table) && !stale.has(label({ table, column }));
async function keys(ready) {
  const found = [], seen = new Set();
  for (const r of relationships) for (const [side, table, column] of [['fromCardinality', r.fromTable, r.fromColumn], ['toCardinality', r.toTable, r.toColumn]]) {
    const name = label({ table, column });
    if ((r[side] ?? (side === 'toCardinality' ? 'one' : 'many')) !== 'one' || seen.has(name) || !ready(table, column)) continue;
    seen.add(name);
    const c = quote(column), [[blank, twice, example]] = await rows(con, `SELECT count(*) FILTER (${c} IS NULL), count(${c}) - count(DISTINCT ${c}), (SELECT CAST(${c} AS VARCHAR) FROM ${quote(table)} WHERE ${c} IS NOT NULL GROUP BY ${c} HAVING count(*) > 1 LIMIT 1) FROM ${quote(table)}`);
    if (Number(twice)) found.push(`${name} is the "one" side of a relationship, but "${example}" is in more than one row.`);
    if (Number(blank)) found.push(`${name} is the "one" side of a relationship, but ${blank} ${Number(blank) === 1 ? 'row has' : 'rows have'} no value there.`);
  }
  return found;
}
async function spelling(ready) {
  for (const r of relationships) {
    const type = (t, c) => tables.find(x => x.name === t).columns.find(x => x.name === c).dataType;
    if (type(r.fromTable, r.fromColumn) !== 'string' || type(r.toTable, r.toColumn) !== 'string' || !ready(r.fromTable, r.fromColumn) || !ready(r.toTable, r.toColumn)) continue;
    const a = quote(r.fromColumn), b = quote(r.toColumn);
    await con.run(`UPDATE ${quote(r.fromTable)} SET ${a} = other.${b} FROM (SELECT DISTINCT ${b} FROM ${quote(r.toTable)}) AS other WHERE lower(${quote(r.fromTable)}.${a}) = lower(other.${b}) AND ${quote(r.fromTable)}.${a} <> other.${b}`);
  }
}
await spelling(isReady);
problems.push(...await keys(isReady));
if (problems.length) end({ problems });

// 5. Everything that is calculated.
const failed = await recalculate(con, bim, from, steps, (what, n, all) => tell(70 + 25 * n / all, `Calculating ${what}`));
if (failed.length) end({ problems: failed.slice(0, 8).map(f => `${label(f.step)} could not be calculated. ${clean(f.message)}`) });
await spelling(() => true);
problems.push(...await keys((t, c) => !isReady(t, c)));
for (const [table, column] of from.dateJoins) {
  const [[n]] = await rows(con, `SELECT count(*) FROM ${quote(table)} WHERE ${quote(column)} <> date_trunc('day', ${quote(column)})`);
  if (Number(n)) problems.push(`${label({ table, column })} has times, and its relationship is on dates. Give only the date in the query.`);
}
if (problems.length) end({ problems });
const counts = {};
for (const name of loaded) counts[name] = Number((await rows(con, `SELECT count(*) FROM ${quote(name)}`))[0][0]);
tell(97, 'Saving');
if (fresh) fs.writeFileSync(path.join(job.folder, 'model.json'), JSON.stringify(bim, null, 1)); // now with every type
await con.run('CHECKPOINT');
con.closeSync();
end({ rows: counts });
