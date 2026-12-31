// Data refresh with a small shop: CSV files -> a new copy of the data, with calculated columns and tables. No database and no network needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { DuckDBInstance } from '@duckdb/node-api';

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-refresh-'))), files = path.join(home, 'files'), DATA = path.join(home, 'data');
Object.assign(process.env, { OPENPBI_DATA: DATA, SESSION_SECRET: 'test secret that is long enough for it' });
const ID = 'shop', dir = path.join(DATA, 'reports', ID, 'v1');
fs.mkdirSync(path.join(dir, 'report', 'definition', 'pages', 'p'), { recursive: true });
fs.mkdirSync(files);
const put = (name, text) => fs.writeFileSync(path.join(files, name), text), json = (file, value) => fs.writeFileSync(path.join(dir, file), JSON.stringify(value));

const column = (name, dataType) => ({ name, dataType, sourceColumn: name }), M = file => `let\n    Source = Csv.Document(File.Contents(Folder & "${file}"), [Delimiter = ",", Encoding = 65001]),\n    Promoted = Table.PromoteHeaders(Source),\n    Typed = Table.TransformColumnTypes(Promoted, {{"Price", type number}})\nin\n    Typed`;
json('model.json', { model: { culture: 'en-US', roles: [], tables: [
  { name: 'Sales', columns: [column('Product', 'string'), column('Day', 'dateTime'), column('Units', 'int64'), column('Amount', 'double'), column('Group', 'string')], measures: [{ name: 'Total', expression: 'SUM(Sales[Amount])' }] },
  { name: 'Product', columns: [column('Name', 'string'), column('Price', 'double'), column('Sold', 'double')], measures: [] },
  { name: 'Best', columns: [column('Name', 'string'), column('Total', 'double')], measures: [] },
], relationships: [{ name: 'r', fromTable: 'Sales', fromColumn: 'Product', toTable: 'Product', toColumn: 'Name', isActive: true, fromCardinality: 'many', toCardinality: 'one', crossFilteringBehavior: 'oneDirection', securityFilteringBehavior: 'oneDirection' }] } });
const of = (...names) => names.map(n => Array.isArray(n) ? { name: n[0], source: n[0], expression: n[1] } : { name: n, source: n });
const sources = { parameters: { Folder: '"C:\\Shop\\" meta [IsParameterQuery=true]' }, dateJoins: [], tables: {
  Sales: { calculated: false, expression: M('sales.csv'), partitions: 1, columns: of('Product', 'Day', 'Units', ['Amount', '// price times units\nSales[Units] * RELATED(Product[Price])'], ['Group', 'IF([Amount] >= 10, "Large", "Small")']) },
  Product: { calculated: false, expression: M('product.csv'), partitions: 1, columns: of('Name', 'Price', ['Sold', '[Total]']) },
  Best: { calculated: true, expression: 'TOPN(1, SELECTCOLUMNS(Product, "Name", Product[Name], "Total", Product[Sold]), [Total], DESC)', partitions: 1, columns: [{ name: 'Name', source: '[Name]' }, { name: 'Total', source: '[Total]' }] },
} };
json('sources.json', sources);
fs.writeFileSync(path.join(dir, 'report', 'definition', 'report.json'), '{}');
fs.writeFileSync(path.join(dir, 'report', 'definition', 'pages', 'pages.json'), JSON.stringify({ pageOrder: ['p'], activePageName: 'p' }));
fs.writeFileSync(path.join(dir, 'report', 'definition', 'pages', 'p', 'page.json'), JSON.stringify({ name: 'p', displayName: 'P', width: 1280, height: 720 }));
fs.writeFileSync(path.join(DATA, 'reports', ID, 'report.json'), JSON.stringify({ name: 'Shop', live: 'v1', published: '2026-01-01T00:00:00.000Z', roles: [] }));
{
  const con = await (await DuckDBInstance.create(path.join(dir, 'data.duckdb'))).connect();
  await con.run(`CREATE TABLE "Sales" AS SELECT * FROM (VALUES ('Mug', TIMESTAMP '2026-01-01', 2::BIGINT, 8::DOUBLE, 'Small'), ('Lamp', TIMESTAMP '2026-01-02', 1::BIGINT, 20::DOUBLE, 'Large')) t("Product", "Day", "Units", "Amount", "Group")`);
  await con.run(`CREATE TABLE "Product" AS SELECT * FROM (VALUES ('Mug', 4::DOUBLE, 8::DOUBLE), ('Lamp', 20::DOUBLE, 20::DOUBLE)) t("Name", "Price", "Sold")`);
  await con.run(`CREATE TABLE "Best" AS SELECT 'Lamp' AS "Name", 20::DOUBLE AS "Total"`);
  await con.run('CHECKPOINT');
  con.closeSync();
}

const { act, describe, due, explained, listSources, refresh } = await import('../src/server/refresh.mjs');
const { recent } = await import('../src/server/library.mjs');
const { getReport, readInfo } = await import('../src/server/reports.mjs');
const { all, one, run } = await import('../src/server/store.mjs');
const boss = { email: 'boss@example.com', name: 'Boss', admin: true }, eva = { email: 'eva@example.com', name: 'Eva', admin: false }, vic = { email: 'vic@example.com', name: 'Vic', admin: false };
recent(boss);
run("INSERT INTO access VALUES ('report', ?, ?, 'editor'), ('report', ?, ?, 'viewer')", ID, eva.email, ID, vic.email);
after(async () => { try { (await getReport(ID)).engine.close(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Windows may still hold a file */ } });

const rows = async table => (await (await getReport(ID)).engine.as({ unrestricted: true }).query(`EVALUATE ${table}`)).rows.map(r => r.map(v => typeof v === 'bigint' ? Number(v) : v instanceof Date ? v.toISOString().slice(0, 10) : v)).sort();
const SQL = { Sales: "SELECT * FROM read_csv('sales.csv', all_varchar = true)", Product: "SELECT * FROM read_csv('product.csv', all_varchar = true)" };
let source;
const plan = (tables, more) => act(boss, { action: 'saveSetup', id: ID, every: 'never', at: '06:00', tables: Object.fromEntries(Object.entries(tables).map(([n, sql]) => [n, { source, sql }])), ...more });

test('a connection is tested, its folder stays outside OpenPBI, and only administrators touch it', async () => {
  await assert.rejects(act(eva, { action: 'saveSource', kind: 'files', name: 'Files', folder: files }), /permission/);
  for (const [folder, says] of [[path.join(home, 'nowhere'), /not on the computer/], ['files', /whole path/], [DATA, /outside/], [home, /outside/], [process.cwd(), /outside/], ['http://example.com/', /whole path/]]) await assert.rejects(act(boss, { action: 'saveSource', kind: 'files', name: 'Files', folder }), says);
  source = (await act(boss, { action: 'saveSource', kind: 'files', name: 'Files', folder: files })).id;
  assert.equal(listSources()[0].config.folder, files);
});

test('the file says where its tables come from', async () => {
  const { tables } = await explained(ID);
  assert.deepEqual(tables.map(t => t.name), ['Sales', 'Product']);
  assert.equal(tables[0].found.place, 'C:\\Shop\\');
  assert.match(tables[0].found.sql, /read_csv\('sales\.csv'/);
  assert.deepEqual(tables[0].found.more, []);
});

test('the tables behind a table are found, also among very many', async () => {
  const { explain } = await import('../src/engine/sources.mjs'), many = Array.from({ length: 600 }, (_, i) => `T${i}`), names = ['Sales table', 'Umsätze', 'Plain', 'Mixed', ...many];
  const tables = Object.fromEntries(names.map(n => [n, { expression: n === 'Mixed' ? 'let a = #"Sales table", b = Umsätze, c = Plain.X, d = "Plain T1", e = Mixed in T2' : `Table.Combine({${many.join(', ')}})` }]));
  const start = Date.now(), told = explain({ parameters: {}, tables }, names), took = Date.now() - start;
  assert.deepEqual(told.get('Mixed').reads, ['Sales table', 'Umsätze', 'T2']);
  assert.equal(told.get('T5').reads.length, 599);
  assert.ok(took < 2000, `${took} ms`);
});

test('Power Query texts are read outside the website, and a report with too much in them can still be set up', async () => {
  const packed = rows => `let\n    Source = Table.FromRows(Json.Document(Binary.Decompress(Binary.FromText("${deflateRawSync(`[${'[1],'.repeat(rows - 1)}[1]]`).toString('base64')}", BinaryEncoding.Base64), Compression.Deflate)), let _t = ((type nullable text) meta [Serialized.Text = true]) in type table [A = _t])\nin\n    Source`;
  const save = texts => json('sources.json', { ...sources, tables: Object.fromEntries(Object.entries(texts).map(([n, expression]) => [n, { calculated: false, partitions: 1, columns: of('A'), expression }])) }), said = async () => (await explained(ID)).tables.map(t => [t.name, t.typed, t.found?.kind ?? null, t.reads]);
  let last = performance.now(), longest = 0;
  const clock = setInterval(() => { longest = Math.max(longest, performance.now() - last); last = performance.now(); }, 10);
  try {
    save({ Few: packed(3), Many: packed(1.5e6), File: M('sales.csv'), Both: 'Table.Combine({Few, File})' });
    assert.deepEqual(await said(), [['Few', true, null, []], ['Many', true, null, []], ['File', false, 'files', []], ['Both', false, null, ['Few', 'File']]]);
    save({ Many: packed(1.5e6), More: packed(1.5e6), File: M('sales.csv') });
    assert.deepEqual(await said(), [['Many', false, null, []], ['More', false, null, []], ['File', false, null, []]]);
    assert.ok(longest < 500, `the website stood still for ${longest.toFixed()} ms`);
  } finally { clearInterval(clock); json('sources.json', sources); }
});

test('new rows arrive with everything calculated again', async () => {
  // Capitals and a space at the end are the same text for Power BI. "Mug" is spelled as in the table of products.
  put('sales.csv', 'Units,Product,Day,Extra\n3,MUG,2026-02-01,x\n1,Mug ,2026-02-02,\n1,lamp,2026-02-03,\n,Vase,2026-02-04,\n'); put('product.csv', 'Name,Price\nMug,5\nLamp,12.5\n');
  await plan(SQL);
  await assert.rejects(act(vic, { action: 'refresh', id: ID }), /permission/);
  const before = await getReport(ID), result = await refresh(ID, eva.email);
  assert.equal(result.problem, undefined);
  assert.deepEqual(result.rows, { Sales: 4, Product: 2 });
  assert.deepEqual(await rows('Sales'), [['Lamp', '2026-02-03', 1, 12.5, 'Large'], ['Mug', '2026-02-01', 3, 15, 'Large'], ['Mug', '2026-02-02', 1, 5, 'Small'], ['Vase', '2026-02-04', null, null, 'Small']]);
  assert.deepEqual(await rows('Product'), [['Lamp', 12.5, 12.5], ['Mug', 5, 20]]);
  assert.deepEqual(await rows('Best'), [['Mug', 20]]);
  assert.equal((await before.engine.as({ unrestricted: true }).query('EVALUATE Best')).rows[0][0], 'Lamp'); // whoever was reading can finish
  assert.ok(readInfo(ID).refreshed);
});

test('a refresh that cannot be right changes nothing and says why', async () => {
  const live = readInfo(ID).data, good = fs.readFileSync(path.join(files, 'product.csv'), 'utf8');
  for (const [text, says] of [
    ['Name,Price\nMug,5\nmug,6\n', /"Mug" is in more than one row/i], ['Name,Price\nMug,5\n,6\n', /no value there|1 row has/], ['Name,Price\nMug,five\n', /Price has 1 value that is not a number, such as "five"/], ['Name,Cost\nMug,5\n', /no column Price\. It gives Name, Cost/],
  ]) { put('product.csv', text); assert.match((await refresh(ID, null)).problem, says); }
  put('product.csv', good);
  assert.equal(readInfo(ID).data, live);
  assert.deepEqual(await rows('Best'), [['Mug', 20]]);
  assert.equal(describe(ID).history[0].problem.includes('no column Price'), true);
  assert.deepEqual(fs.readdirSync(dir).filter(f => /^d\d/.test(f)), [live]); // nothing half done stays on the disk
});

test('a query reads its own folder only, and only reads', async () => {
  fs.writeFileSync(path.join(home, 'secret.csv'), 'Name,Price\nSecret,1\n');
  const at = path.join(home, 'secret.csv').replaceAll('\\', '/');
  for (const sql of [`SELECT * FROM read_csv('${at}')`, `SELECT * FROM '${at}'`, "SELECT * FROM read_csv('../secret.csv')", `SELECT content AS Name, 1 AS Price FROM read_text('${at}')`, "SELECT * FROM read_csv('https://example.com/a.csv')", `SELECT 1; COPY (SELECT 1) TO '${files.replaceAll('\\', '/')}/x.csv'`, `COPY (SELECT 1) TO '${files.replaceAll('\\', '/')}/x.csv'`, `ATTACH '${at}' AS a`, "SET enable_external_access = true"]) {
    await plan({ ...SQL, Product: sql });
    const { problem } = await refresh(ID, null);
    assert.match(problem, /^Product: /, sql);
    assert.doesNotMatch(problem, /Secret/, sql);
  }
  assert.equal(fs.existsSync(path.join(files, 'x.csv')), false);
});

test('a formula that comes out differently than in Desktop stops the refresh', async () => {
  fs.rmSync(path.join(dir, 'recalculated.json'));
  const other = structuredClone(sources);
  other.tables.Product.columns[2].expression = '[Total] + 1';
  json('sources.json', other);
  await plan(SQL);
  assert.match((await refresh(ID, null)).problem, /Product\[Sold\] cannot be calculated here as in Desktop/);
  json('sources.json', sources);
  assert.equal((await refresh(ID, null)).problem, undefined);
});

test('passwords stay on the server', async () => {
  const { seal } = await import('../src/server/store.mjs');
  run("INSERT INTO source VALUES ('db', 'Db', 'postgres', ?, ?)", JSON.stringify({ host: '127.0.0.1', port: 9, database: 'x', user: 'reader', tls: 'off' }), seal('very-secret-password'));
  assert.doesNotMatch(JSON.stringify([listSources(), describe(ID), all('SELECT * FROM source')]), /very-secret/);
  // The saved password is not sent to another server.
  const { saved } = listSources().find(s => s.id === 'db');
  assert.equal(saved, true);
  await assert.rejects(act(boss, { action: 'removeSource', id: source }), /Shop uses this connection/);
  run("DELETE FROM source WHERE id = 'db'");
});

test('the schedule', () => {
  const at = text => new Date(`2026-03-10T${text}:00`), daily = { every: 'day', at: '06:00', since: at('05:00').getTime() };
  assert.equal(due(daily, null, at('05:59')), false);
  assert.equal(due(daily, null, at('06:00')), true);
  assert.equal(due(daily, at('06:01').getTime(), at('23:00')), false);
  assert.equal(due(daily, at('06:01').getTime(), new Date('2026-03-11T06:00:00')), true);
  assert.equal(due(daily, at('06:01').getTime(), new Date('2026-03-14T03:00:00')), true); // was off for days: once
  assert.equal(due({ ...daily, since: at('15:00').getTime() }, null, at('15:01')), false); // saved after today's time
  assert.equal(due({ every: 'hour', since: 0 }, at('05:00').getTime(), at('05:59')), false);
  assert.equal(due({ every: 'hour', since: 0 }, at('05:00').getTime(), at('06:00')), true);
  assert.equal(due({ every: 'never', since: 0 }, null, at('06:00')), false);
  assert.equal(one('SELECT count(*) AS n FROM refreshed').n > 5, true);
});

test('a formula that takes too long ends the check', async () => {
  const { recalculate } = await import('../src/engine/recalc.mjs'), con = await (await DuckDBInstance.create(':memory:')).connect();
  const slow = 'ROW("n", SUMX(CROSSJOIN(SELECTCOLUMNS(GENERATESERIES(1, 1000000), "a", [Value]), SELECTCOLUMNS(GENERATESERIES(1, 1000000), "b", [Value])), SQRT([a] * [b])))';
  const bim = { model: { tables: ['Slow', 'Next'].map(name => ({ name, columns: [column('n', 'double')], measures: [] })), relationships: [] } };
  const from = { tables: { Slow: { calculated: true, expression: slow, columns: of('n') }, Next: { calculated: true, expression: slow, columns: of('n') } } };
  const steps = ['Slow', 'Next'].map(table => ({ table, dax: slow, text: '', columns: new Set() })), found = await recalculate(con, bim, from, steps, undefined, 1);
  assert.deepEqual(found.map(p => [p.step.table, p.late, p.message]), [['Slow', true, 'It takes longer than 1 seconds.']]);
});

test('an unused VALUES() with several numbers does not stop a formula, a used one does', async () => {
  const { openReport } = await import('../src/engine/engine.mjs'), engine = await openReport(dir), ask = dax => engine.as({ unrestricted: true }).query(`EVALUATE ROW("v", ${dax})`);
  assert.deepEqual((await ask('IF(HASONEVALUE(Product[Price]), VALUES(Product[Price]), -1)')).rows, [[-1]]);
  await assert.rejects(ask('IF(HASONEVALUE(Product[Name]), 0, VALUES(Product[Price]) + 1)'), /multiple values/);
  await assert.rejects(ask('IF(VALUES(Sales[Units]) > 5, "many", "few")'), /multiple values/);
  engine.close();
});

// Region <- Shop <- Sales, and Shop also over a second, inactive relationship.
test('a table has a blank row when a key is missing, also over an inactive relationship and one table further up, as in Import mode', async () => {
  const { openReport } = await import('../src/engine/engine.mjs'), join = (name, fromTable, fromColumn, toTable, toColumn, isActive = true) => ({ name, fromTable, fromColumn, toTable, toColumn, isActive });
  const blank = async (name, sales) => {
    const at = path.join(home, name);
    fs.mkdirSync(at);
    fs.writeFileSync(path.join(at, 'model.json'), JSON.stringify({ model: { culture: 'en-US', tables: [{ name: 'Region', columns: [column('Region', 'string')] }, { name: 'Shop', columns: [column('Shop', 'string'), column('Region', 'string')] }, { name: 'Sales', columns: [column('Shop', 'string'), column('From', 'string')] }], relationships: [join('a', 'Shop', 'Region', 'Region', 'Region'), join('b', 'Sales', 'Shop', 'Shop', 'Shop'), join('c', 'Sales', 'From', 'Shop', 'Shop', false)] } }));
    const made = await DuckDBInstance.create(path.join(at, 'data.duckdb')), con = await made.connect();
    for (const [table, rows] of [['Region', "('North')"], ['Shop', "('One', 'North')"], ['Sales', sales]]) await con.run(`CREATE TABLE "${table}" AS SELECT * FROM (VALUES ${rows}) t(${{ Region: '"Region"', Shop: '"Shop", "Region"', Sales: '"Shop", "From"' }[table]})`);
    con.closeSync(); made.closeSync();
    const engine = await openReport(at), { rows } = await engine.as({ unrestricted: true }).query('EVALUATE ROW("shops", COUNTROWS(VALUES(Shop[Shop])), "regions", COUNTROWS(VALUES(Region[Region])))');
    // Our texts have no spaces at the end and one spelling, so no query has to see to that. If this fails, dax-sql reads a table in another way: see Lowerer in repairs.mjs.
    const [{ sql }] = engine.as({ unrestricted: true }).compile('EVALUATE SUMMARIZECOLUMNS(Shop[Shop], "n", COUNTROWS(Sales))');
    assert.ok(!/rtrim\(|GROUP BY CASE/.test(sql), sql);
    engine.close();
    return rows[0].map(Number);
  };
  assert.deepEqual(await blank('whole', "('One', 'One')"), [1, 1]);
  assert.deepEqual(await blank('missing', "('One', 'One'), ('Two', 'One')"), [2, 2]);
  assert.deepEqual(await blank('inactive', "('One', 'One'), ('One', 'Two')"), [2, 2]);
});

// VALUES() in a page would show two rows where Desktop has one.
test('a calculated text has one spelling and no spaces at the end, and other capitals are no difference to Desktop', async () => {
  const { compare, recalculate } = await import('../src/engine/recalc.mjs'), con = await (await DuckDBInstance.create(':memory:')).connect(), dax = 'IF([Units] > 1, "Large ", "LARGE")', step = { table: 'S', column: 'Size', dax, text: dax.toLowerCase(), columns: new Set(['units']) };
  const bim = { model: { tables: [{ name: 'S', columns: [column('Units', 'int64'), column('Size', 'string')] }] } }, sources = { tables: { S: { calculated: false, columns: of('Units', ['Size', dax]) } } };
  await con.run('CREATE SCHEMA old'); await con.run(`CREATE TABLE old."S" AS SELECT * FROM (VALUES (2::BIGINT, 'large'), (1::BIGINT, 'large')) t("Units", "Size")`);
  assert.deepEqual(await compare(con, 'old', bim, sources, [step], () => {}), []);
  assert.deepEqual((await con.runAndReadAll('SELECT "Size" FROM "S"')).getRowsJS(), [['Large'], ['Large']]);
  await con.run('UPDATE old."S" SET "Size" = \'small\' WHERE "Units" = 1'); await con.run('DROP TABLE "S"');
  assert.match((await compare(con, 'old', bim, sources, [step], () => {}))[0].message, /2 rows differ/);
  assert.deepEqual(await recalculate(con, bim, sources, [step]), []);
  con.closeSync();
});

test('dates count as day numbers in a calculation', async () => {
  const { openReport } = await import('../src/engine/engine.mjs'), engine = await openReport(dir), a = 'DATE(2026, 1, 1)', b = 'DATE(2026, 1, 11)';
  const ask = async dax => Number((await engine.as({ unrestricted: true }).query(`EVALUATE ROW("v", ${dax})`)).rows[0][0]);
  assert.equal(await ask(`(${a} + ${b}) / 2 - ${a}`), 5);
  assert.equal(await ask(`DIVIDE(DATE(2026, 1, 6) - ${a}, ${b} - ${a})`), 0.5);
  assert.equal(await ask(`50000 - ${a}`), 3977);
  assert.equal(await ask(`-${a}`), -46023);
  assert.equal(await ask(`INT(${b} - ${a})`), 10);
  assert.equal(await ask('DIVIDE(MAX(Sales[Day]) - MIN(Sales[Day]), BLANK(), 7)'), 7);
  engine.close();
});

test('the last month of a calendar that ends early moves as a whole month, as in Desktop', async () => {
  const { openReport } = await import('../src/engine/engine.mjs'), other = path.join(home, 'calendar');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'model.json'), JSON.stringify({ model: { culture: 'en-US', roles: [], relationships: [], tables: [{ name: 'Calendar', dataCategory: 'Time', columns: [{ ...column('Date', 'dateTime'), isKey: true }, column('Month', 'int64')], measures: [] }] } }));
  const made = await DuckDBInstance.create(path.join(other, 'data.duckdb')), con = await made.connect();
  await con.run(`CREATE TABLE "Calendar" AS SELECT d::TIMESTAMP AS "Date", month(d)::BIGINT AS "Month" FROM range(DATE '2023-01-01', DATE '2024-05-08', INTERVAL 1 DAY) t(d)`);
  con.closeSync(); made.closeSync();
  const engine = await openReport(other), days = async (filter, moved) => Number((await engine.as({ unrestricted: true }).query(`EVALUATE ROW("v", CALCULATE(COUNTROWS(${moved}), ${filter}))`)).rows[0][0]);
  for (const moved of ['DATEADD(Calendar[Date], -1, YEAR)', 'SAMEPERIODLASTYEAR(Calendar[Date])']) {
    assert.equal(await days('Calendar[Month] = 5', moved), 31, moved); // May 2023 and May 1 to 7 of 2024
    assert.equal(await days('Calendar[Month] = 4', moved), 30, moved);
    assert.equal(await days('Calendar[Date] = DATE(2024, 5, 7)', moved), 1, moved);
  }
  // dax-sql writes XIRR with lambdas that this DuckDB does not run. By hand: 100 on 1 January, 50 on 1 July, and 170 back after a year.
  const flows = '{(DATE(2025, 1, 1), -100), (DATE(2025, 7, 1), -50), (DATE(2026, 1, 1), 170)}', [[rate]] = (await engine.as({ unrestricted: true }).query(`EVALUATE ROW("v", XIRR(${flows}, [Value2], [Value1]))`)).rows;
  assert.ok(Math.abs(rate - 0.16093585) < 1e-7, String(rate));
  engine.close();
});

test('user-defined functions of a model are read, calculated and noticed', async () => {
  const { openReport } = await import('../src/engine/engine.mjs'), { readModel } = await import('../src/engine/tmdl.mjs'), { calls } = await import('../src/engine/recalc.mjs');
  const root = path.join(home, 'functions', 'definition'), other = path.join(home, 'functions', 'data');
  fs.mkdirSync(path.join(root, 'tables'), { recursive: true }); fs.mkdirSync(other);
  fs.writeFileSync(path.join(root, 'model.tmdl'), 'model Model\n\tculture: en-US\n');
  fs.writeFileSync(path.join(root, 'functions.tmdl'), '/// Twice a value.\nfunction Twice = (x : Scalar Numeric) => x * 2\n\tlineageTag: a\n\nfunction Shop.Label =\n\t\t(amount : Scalar Numeric Expr) =>\n\t\t\tVAR t = Twice(amount)\n\t\t\tRETURN "Sum " & t // a comment at the end\n\tlineageTag: b\n\nfunction Broken = (x) => NOPE(((\n');
  fs.writeFileSync(path.join(root, 'tables', 'Sales.tmdl'), "table Sales\n\n\tmeasure Total = SUM(Sales[Amount])\n\n\tmeasure Shown = Shop.Label([Total])\n\n\tcolumn Amount\n\t\tdataType: double\n\t\tsourceColumn: Amount\n\n\tpartition Sales = m\n\t\tmode: import\n\t\tsource = 1\n");
  const { bim } = readModel(path.dirname(root));
  assert.deepEqual(bim.model.functions.map(f => f.name), ['Twice', 'Shop.Label', 'Broken']);
  assert.deepEqual(calls(bim.model, 'shop.label (1) & "Twice(" // Broken(').map(f => f.name), ['Shop.Label']);
  fs.writeFileSync(path.join(other, 'model.json'), JSON.stringify(bim));
  const made = await DuckDBInstance.create(path.join(other, 'data.duckdb')), con = await made.connect();
  await con.run('CREATE TABLE "Sales" AS SELECT 21::DOUBLE AS "Amount"'); con.closeSync(); made.closeSync();
  const engine = await openReport(other), ask = async dax => (await engine.as({ unrestricted: true }).query(dax)).rows;
  assert.deepEqual(await ask('EVALUATE ROW("v", [Shown])'), [['Sum 42']]); // the broken one stops nothing else
  assert.deepEqual(await ask('DEFINE MEASURE Sales[More] = Twice([Total]) + 1 EVALUATE ROW("v", [More])'), [[43]]);
  engine.close();
});

test('a running total over dates gives values', async () => {
  const { openReport } = await import('../src/engine/engine.mjs'), engine = await openReport(dir);
  const { rows } = await engine.as({ unrestricted: true }).query('EVALUATE VAR w = GROUPBY(Sales, Sales[Day], "@g", SUMX(CURRENTGROUP(), Sales[Amount])) RETURN ADDCOLUMNS(w, "@c", VAR d = Sales[Day] RETURN SUMX(FILTER(w, Sales[Day] <= d), [@g])) ORDER BY Sales[Day]');
  assert.deepEqual(rows.map(r => [r[0].toISOString().slice(0, 10), r[1], r[2]]), [['2026-01-01', 8, 8], ['2026-01-02', 20, 28]]);
  engine.close();
});

test('a formula that takes too long is stopped, and other reports do not wait for it', async () => {
  const { openReport, SIZE } = await import('../src/engine/pool.mjs'), other = path.join(home, 'other');
  fs.cpSync(dir, other, { recursive: true });
  const slow = 'EVALUATE ROW("n", SUMX(CROSSJOIN(SELECTCOLUMNS(GENERATESERIES(1, 1000000), "a", [Value]), SELECTCOLUMNS(GENERATESERIES(1, 1000000), "b", [Value])), SQRT([a] * [b])))';
  const [one, two] = [await openReport(dir), await openReport(other)], ask = (engine, dax, timeout) => engine.as({ unrestricted: true }).query(dax, { timeout });
  let stopped = 0;
  const heavy = Array.from({ length: SIZE }, () => ask(one, slow, 4000).catch(e => { stopped++; return e.message; }));
  assert.deepEqual((await ask(two, 'EVALUATE ROW("v", COUNTROWS(Product))')).rows, [[2n]]);
  assert.equal(stopped, 0);
  for (const message of await Promise.all(heavy)) assert.match(message, /Interrupted/); // query.mjs looks for this word
  assert.deepEqual((await ask(one, 'EVALUATE ROW("d", MAX(Sales[Day]))')).rows, [[new Date('2026-01-02')]]); // a new process took over, and dates arrive as dates
  await assert.rejects(ask(one, 'EVALUATE Nonsense'), e => !/Interrupted/.test(e.message));
  one.close(); two.close();
});

test('someone who asks a lot does not make others wait, and an answer nobody waits for is not calculated', async () => {
  const { openReport, SIZE } = await import('../src/engine/pool.mjs'), other = path.join(home, 'busy');
  fs.cpSync(dir, other, { recursive: true });
  const slow = n => `EVALUATE ROW("n", SUMX(CROSSJOIN(SELECTCOLUMNS(GENERATESERIES(1, 1000000), "a", [Value]), SELECTCOLUMNS(GENERATESERIES(1, 1000000), "b", [Value])), SQRT([a] * [b] + ${n})))`, quick = 'EVALUATE ROW("v", COUNTROWS(Product))';
  const reports = [await openReport(dir), await openReport(other)], ask = (at, dax, by, signal, timeout) => reports[at].as({ unrestricted: true }).query(dax, { timeout, by: new Set([by]), signal });
  const leave = new AbortController(), ends = [];
  const heavy = Array.from({ length: SIZE * 4 }, (_, i) => ask(0, slow(i), 'busy', leave.signal, 6000).catch(e => { ends.push(e.message); }));
  assert.deepEqual((await Promise.all([0, 1].map(at => ask(at, quick, 'ana')))).map(r => r.rows), [[[2n]], [[2n]]]);
  assert.equal(ends.length, 0, 'the short questions did not wait for a slow one');
  // A crowd of questions is refused at some point, for this person only.
  const crowd = Promise.allSettled(Array.from({ length: 2000 }, () => ask(0, quick, 'busy', leave.signal)));
  await assert.rejects(ask(0, quick, 'busy', leave.signal), e => e.code === 'BUSY' && !/interrupt/i.test(e.message));
  assert.deepEqual((await ask(1, quick, 'ben')).rows, [[2n]]);
  leave.abort();
  await assert.rejects(ask(0, quick, 'busy', leave.signal), /Cancelled/);
  await Promise.all(heavy);
  assert.ok((await crowd).some(r => r.reason && /Cancelled/.test(r.reason.message)));
  assert.ok(ends.filter(m => /Cancelled/.test(m)).length >= SIZE * 4 - 2 * SIZE, 'the waiting ones never began');
  assert.ok(ends.filter(m => /Cancelled/.test(m)).every(m => !/interrupt/i.test(m)));
  for (const r of reports) r.close();
});

test('an answer with more data than anybody can look at never reaches the website', async () => {
  const { openReport } = await import('../src/engine/pool.mjs'), report = await openReport(dir), ask = rows => report.as({ unrestricted: true }).query(`EVALUATE SELECTCOLUMNS(GENERATESERIES(1, ${rows}), "t", REPT("x", 1000000))`);
  assert.equal((await ask(3)).rows.length, 3);
  await assert.rejects(ask(60), e => e.code === 'LARGE' && !/interrupt|too large/i.test(e.message)); // query.mjs looks for these words
  assert.equal((await ask(3)).rows.length, 3);
  report.close();
});

test('slow answers are prepared for one report after the other, and once for each that waits', async () => {
  const { prepare } = await import('../src/server/refresh.mjs'), { ROOT } = await import('../src/server/reports.mjs'), ids = ['warm-a', 'warm-b'], seen = new Set();
  for (const id of ids) { fs.cpSync(dir, path.join(ROOT, id, 'v1'), { recursive: true }); fs.writeFileSync(path.join(ROOT, id, 'report.json'), JSON.stringify({ name: id, live: 'v1', roles: [] })); }
  let most = 0;
  const watch = setInterval(() => { const now = process._getActiveHandles().filter(h => h.spawnargs?.some(a => a.endsWith('warm.mjs'))); most = Math.max(most, now.length); for (const h of now) seen.add(h.pid); }, 5);
  const first = ['warm-a', 'warm-b', 'warm-b', 'warm-b'].map(prepare);
  while (!seen.size) await new Promise(r => setTimeout(r, 5));
  await Promise.all([...first, prepare('warm-a')]); // new rows for a report that is being prepared: once more
  clearInterval(watch);
  assert.deepEqual([most, seen.size], [1, 3]);
  for (const id of ids) (await getReport(id)).engine.close();
});

// These texts come from an uploaded file or a commit.
test('a Power Query text made to take for ever is read or refused at once', async () => {
  const { suggest, typed } = await import('../src/engine/sources.mjs'), quick = (what, work) => { const start = Date.now(), result = work(); assert.ok(Date.now() - start < 2000, `${what} took ${Date.now() - start} ms`); return result; };
  const many = Object.fromEntries([1, 2, 3, 4, 5].map(i => ['P' + i, i === 5 ? '"x"' : Array(300).fill('P' + (i + 1)).join(' & ')])), file = 'Csv.Document(File.Contents("C:\\\\a\\\\b.csv"))';
  assert.equal(quick('parameters in parameters', () => suggest('Csv.Document(File.Contents(P1 & "/a.csv"))', many)), null);
  assert.equal(suggest('Csv.Document(File.Contents(Folder & "b.csv"))', { Folder: '"C:/" & Sub', Sub: '"a/" meta [IsParameterQuery=true]' }).place, 'C:/a/');
  quick('open brackets', () => suggest(file + 'Table.RenameColumns('.repeat(2e5), {}));
  const renames = n => suggest(file + Array.from({ length: n }, (_, i) => `Table.RenameColumns(x, {{"a${i}", "b${i}"}})`).join(' '), {});
  assert.match(renames(3).sql, /"a0" AS "b0", "a1" AS "b1", "a2" AS "b2"/);
  assert.deepEqual([renames(3).more, renames(100).more], [[], ['more than 20 times Table.RenameColumns']], 'a query with names left out is not used by itself');
  for (const n of [1e5, 1e6]) quick('a name without an end', () => typed(`#table(type table [${'a'.repeat(n)}], {{1}})`));
  quick('tables without an end', () => typed('#table(' + 'type table ['.repeat(2e5)));
  quick('a name in front of many spaces', () => typed(`#table(type table [${'a'.repeat(300)}${' '.repeat(49_000)}], {{1}})`));
  quick('many short words', () => { for (let i = 0; i < 40; i++) typed(`#table(type table [${'ab c '.repeat(9_900)}], {{1}})`); });
  assert.match(typed('#table(type table [\n  Net price  = number,\n  #"A  B" = text\n], {{1, "a"}})').sql, /AS typed\("Net price", "A  B"\)/);
  assert.match(typed('#table(type table [Size = Int64.Type, #"My name" = text], {{1, "a"}, {2, null}})').sql, /VALUES \('1', 'a'\), \('2', NULL::VARCHAR\)\) AS typed\("Size", "My name"\)/);
});

test('the design of a report is read outside the website, and one that is too large is refused', async () => {
  const { openReport } = await import('../src/engine/pool.mjs'), heavy = path.join(home, 'heavy'), visual = path.join(heavy, 'report', 'definition', 'pages', 'p', 'visuals', 'v', 'visual.json');
  fs.cpSync(dir, heavy, { recursive: true });
  fs.mkdirSync(path.dirname(visual), { recursive: true });
  fs.writeFileSync(visual, JSON.stringify({ name: 'v', position: { x: 0, y: 0, width: 10, height: 10 }, visual: { visualType: 'tableEx', query: { queryState: { Values: { projections: [] } } }, objects: { values: Array.from({ length: 15_000 }, (_, i) => ({ properties: {}, selector: { id: 'k' + i } })) } } }));
  let last = Date.now(), longest = 0;
  const clock = setInterval(() => { longest = Math.max(longest, Date.now() - last); last = Date.now(); }, 20), report = await openReport(heavy);
  clearInterval(clock);
  assert.equal(report.definition.browser.pages[0].visuals[0].type, 'tableEx');
  assert.ok(longest < 500, `the website stood still for ${longest} ms`);
  report.close();
  fs.writeFileSync(visual, `{"name":"v","text":"${'x'.repeat(21e6)}"}`);
  const again = path.join(home, 'heavy2');
  fs.renameSync(path.join(heavy, 'report'), path.join(heavy, 'report2'));
  fs.cpSync(dir, again, { recursive: true }); fs.rmSync(path.join(again, 'report'), { recursive: true }); fs.renameSync(path.join(heavy, 'report2'), path.join(again, 'report'));
  await assert.rejects(openReport(again), e => e.code === 'SEMANTIC' && /larger than 20 MB/.test(e.message));
});

test('the theme counts for the size of a design, because every visual takes a copy of it', async () => {
  const { openReport } = await import('../src/engine/pool.mjs'), place = path.join(home, 'themed'), put = (name, value) => { const f = path.join(place, 'report', name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(value)); };
  const charts = n => { for (let i = 0; i < n; i++) put(`definition/pages/p/visuals/v${i}/visual.json`, { name: 'v' + i, position: { x: 0, y: 0, width: 10, height: 10 }, visual: { visualType: 'columnChart', query: { queryState: { Category: { projections: [{ field: { Column: { Expression: { SourceRef: { Entity: 'Product' } }, Property: 'Name' } }, queryRef: 'Product.Name' }] } } } } }); };
  fs.cpSync(dir, place, { recursive: true });
  put('definition/report.json', { resourcePackages: [{ name: 'RegisteredResources', type: 'RegisteredResources', items: [{ name: 'T.json', path: 'T.json', type: 'CustomTheme' }] }], themeCollection: { customTheme: { name: 'T.json', type: 'RegisteredResources' } } });
  put('StaticResources/RegisteredResources/T.json', { name: 'T', visualStyles: { '*': { '*': { general: [{ text: 'x'.repeat(1e6) }] } } } });
  charts(3);
  const report = await openReport(place);
  assert.equal(report.definition.browser.pages[0].visuals[2].o.general[0].text.length, 1e6);
  report.close();
  charts(40);
  await assert.rejects(openReport(place), e => e.code === 'SEMANTIC' && /with its theme/.test(e.message));
});

test('a refused version does not answer for the one that comes after it', async () => {
  const { openReport } = await import('../src/engine/pool.mjs'), place = path.join(home, 'place'), big = path.join(place, 'report', 'definition', 'big.json');
  const role = filter => { const { model } = JSON.parse(fs.readFileSync(path.join(dir, 'model.json'), 'utf8')); fs.writeFileSync(path.join(place, 'model.json'), JSON.stringify({ model: { ...model, roles: [{ name: 'R', modelPermission: 'read', tablePermissions: [{ name: 'Product', filterExpression: filter }] }] } })); };
  fs.cpSync(dir, place, { recursive: true });
  role('TRUE()'); fs.writeFileSync(big, ' '.repeat(21e6));
  await assert.rejects(openReport(place), /larger than 20 MB/);
  role('Product[Name] = "Mug"'); fs.rmSync(big);
  const report = await openReport(place);
  assert.deepEqual((await report.as({ user: 'a@example.com', roles: ['R'] }).query('EVALUATE ROW("n", COUNTROWS(Product))')).rows, [[1n]]);
  report.close();
});

test('who is in a role counts at the moment when a new version goes live', async () => {
  const { adoptVersion } = await import('../src/server/reports.mjs'), { inTurn } = await import('../src/server/limits.mjs'), folder = path.join(home, 'late'), live = path.join(DATA, 'reports', 'late', 'v1');
  fs.cpSync(dir, folder, { recursive: true }); fs.mkdirSync(path.dirname(live), { recursive: true });
  let open, end;
  inTurn('late', () => new Promise(r => { end = r; })); // an upload of the same report that still runs
  const adopted = adoptVersion(folder, { id: 'late', name: 'Late' }, () => { open = globalThis.__openpbiReports.has(live); return ['North']; });
  await new Promise(r => setImmediate(r));
  assert.ok(fs.existsSync(folder), 'one version of a report after the other');
  end();
  await assert.rejects(adopted, /no longer has the role North/);
  assert.equal(open, true, 'asked after the version was opened, not before');
});

test('a process holds a few reports open, not every report that was ever read', async () => {
  const { openReport } = await import('../src/engine/pool.mjs'), dirs = Array.from({ length: 5 }, (_, i) => path.join(home, `many${i}`));
  for (const d of dirs) fs.cpSync(dir, d, { recursive: true });
  const reports = [];
  for (const d of dirs) reports.push(await openReport(d));
  for (const w of globalThis.__openpbiPool.workers) assert.ok(w.open.size <= 3, `${w.open.size} open`);
  for (const r of reports) assert.deepEqual((await r.as({ unrestricted: true }).query('EVALUATE ROW("v", COUNTROWS(Product))')).rows, [[2n]]);
  for (const r of reports) r.close();
});
