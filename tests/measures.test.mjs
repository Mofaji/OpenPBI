// Measures: the rules of Power BI that the compiler does not follow by itself (src/engine/repairs.mjs), and the comparison with values that Desktop stored.
// The shop is small enough to check every number by hand. The rules come from questions that Desktop answered about a larger one: tests/measure_project.py.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { DuckDBInstance } from '@duckdb/node-api';
import { openReport } from '../src/engine/engine.mjs';
import { openReport as inProcess } from '../src/engine/pool.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-measures-')), column = (name, dataType, more) => ({ name, dataType, sourceColumn: name, ...more }), measure = (name, expression) => ({ name, expression });
const join = (name, fromColumn, toTable, toColumn) => ({ name, fromTable: 'Sales', fromColumn, toTable, toColumn, isActive: true, fromCardinality: 'many', toCardinality: 'one', crossFilteringBehavior: 'oneDirection' });
const stored = 'SUMMARIZECOLUMNS(Product[Category], "Sold", [Sold], "Share", [Share])';
fs.writeFileSync(path.join(dir, 'model.json'), JSON.stringify({ model: { culture: 'en-US', roles: [], relationships: [join('a', 'Key', 'Product', 'Key'), join('b', 'Day', 'Date', 'Date'),
  { ...join('c', 'Desk', 'Desk', 'Desk'), fromTable: 'Person', fromCardinality: 'one', crossFilteringBehavior: 'bothDirections' }, { ...join('d', 'Team', 'Team', 'Team'), fromTable: 'Person' }], tables: [
  { name: 'Product', columns: [column('Key', 'int64'), column('Product', 'string'), column('Category', 'string'), column('Price', 'decimal')], measures: [] },
  { name: 'Date', dataCategory: 'Time', columns: [column('Date', 'dateTime', { isKey: true }), column('Month', 'dateTime')], measures: [] },
  { name: 'Sales', columns: [column('Key', 'int64'), column('Day', 'dateTime'), column('Units', 'int64')], measures: [measure('Sold', 'SUM(Sales[Units])'), measure('Share', 'DIVIDE([Sold], CALCULATE([Sold], ALLSELECTED()))')] },
  { name: 'Check', columns: [column('Category', 'string'), column('Sold', 'int64'), column('Share', 'double')], measures: [] },
  { name: 'Person', columns: [column('Desk', 'int64'), column('Team', 'string')], measures: [] }, { name: 'Desk', columns: [column('Desk', 'int64')], measures: [] }, { name: 'Team', columns: [column('Team', 'string')], measures: [] },
] } }));
fs.writeFileSync(path.join(dir, 'sources.json'), JSON.stringify({ tables: { Check: { calculated: true, expression: stored, columns: [{ name: 'Category', source: 'Product[Category]' }, { name: 'Sold', source: '[Sold]' }, { name: 'Share', source: '[Share]' }] } } }));
async function fill(...statements) { const db = await DuckDBInstance.create(path.join(dir, 'data.duckdb')), con = await db.connect(); for (const s of statements) await con.run(s); con.closeSync(); db.closeSync(); }
await fill(
  `CREATE TABLE "Product" AS SELECT * FROM (VALUES (1::BIGINT, 'Pen', 'Office', 2::DECIMAL(19, 4)), (2, 'Cup', 'Kitchen', 5), (3, 'Pan', 'Kitchen', 20)) t("Key", "Product", "Category", "Price")`,
  `CREATE TABLE "Date" AS SELECT d::TIMESTAMP AS "Date", date_trunc('month', d)::TIMESTAMP AS "Month" FROM range(DATE '2026-01-01', DATE '2026-03-01', INTERVAL 1 DAY) t(d)`,
  // Product 9 is not in the table of products.
  `CREATE TABLE "Sales" AS SELECT * FROM (VALUES (1::BIGINT, TIMESTAMP '2026-01-10', 4::BIGINT), (2, TIMESTAMP '2026-01-20', 3), (2, TIMESTAMP '2026-02-01', 5), (3, TIMESTAMP '2026-02-02', 1), (9, TIMESTAMP '2026-02-03', 10)) t("Key", "Day", "Units")`,
  `CREATE TABLE "Check" AS SELECT * FROM (VALUES ('Office', 4::BIGINT, 4 / 23), ('Kitchen', 9, 9 / 23), (NULL, 10, 10 / 23)) t("Category", "Sold", "Share")`,
  `CREATE TABLE "Person" AS SELECT * FROM (VALUES (1::BIGINT, 'Red'), (2, 'Red')) t("Desk", "Team")`, `CREATE TABLE "Desk" AS SELECT d::BIGINT AS "Desk" FROM range(1, 4) t(d)`, `CREATE TABLE "Team" AS SELECT 'Red' AS "Team"`);
const report = await openReport(dir);
after(() => { report.close(); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Windows may still hold a file */ } });

const plain = v => typeof v === 'bigint' ? Number(v) : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'number' ? Number(v.toFixed(6)) : v;
const ask = async dax => (await report.as({ unrestricted: true }).query(`EVALUATE ${dax}`)).rows.map(r => r.map(plain)), value = async dax => (await ask(`ROW("v", ${dax})`))[0][0];
// A visual with these columns in its rows, a slicer or nothing, and one value: { row: value }.
const visual = async (columns, slicer, dax) => Object.fromEntries((await ask(`SUMMARIZECOLUMNS(${columns}, ${slicer ? `${slicer}, ` : ''}"v", ${dax})`)).map(r => [r.slice(0, -1).join(' '), r.at(-1)]));
const BOTH = 'TREATAS({ "Office", "Kitchen" }, Product[Category])', KITCHEN = 'TREATAS({ "Kitchen" }, Product[Category])', FEBRUARY = `TREATAS({ DATE(2026, 2, 1) }, 'Date'[Month])`;

test('sales of a product that is not in its table belong to the blank row', async () => {
  assert.equal(await value('SUMX(ALL(Product), [Sold])'), 23);
  assert.equal(await value('SUMX(VALUES(Product), [Sold])'), 23);
  assert.equal(await value('SUMX(Product, [Sold])'), 13, 'the name of a table alone has no blank row');
  assert.equal(await value('CALCULATE([Sold], FILTER(ALL(Product), Product[Category] <> "Office"))'), 19);
  assert.deepEqual(await visual('Product[Product]', '', 'IF([Sold] > 0, RANKX(ALL(Product), [Sold]))'), { '': 1, Cup: 2, Pen: 3, Pan: 4 });
});

test('a desk without a person gives a blank row to the persons, and none to the desks', async () => {
  assert.equal(await value('COUNTROWS(ALL(Person))'), 3);
  assert.deepEqual(await visual('Team[Team]', '', '1'), { Red: 1, '': 1 }, 'the blank person has no team');
  assert.deepEqual(await visual('Desk[Desk]', '', '1'), { 1: 1, 2: 1, 3: 1 }, 'a slicer on the desks has no blank choice');
});

test('a share of the selection counts what the slicers leave', async () => {
  assert.deepEqual(await visual('Product[Category]', '', '[Share]'), { Office: 0.173913, Kitchen: 0.391304, '': 0.434783 });
  assert.deepEqual(await visual('Product[Category]', BOTH, '[Share]'), { Office: 0.307692, Kitchen: 0.692308 });
  assert.deepEqual(await visual('Product[Product]', KITCHEN, 'COUNTROWS(ALLSELECTED(Product[Category]))'), { Cup: 1, Pan: 1 }, 'the column of the slicer is not in the rows');
});

test('a filter in CALCULATE stays below ALLSELECTED', async () => {
  assert.deepEqual(await visual('Product[Category]', BOTH, 'CALCULATE([Share], Product[Category] = "Kitchen")'), { Office: 1, Kitchen: 1 });
  assert.deepEqual(await visual('Product[Category]', BOTH, 'CALCULATE([Share], KEEPFILTERS(Product[Category] = "Kitchen"))'), { Kitchen: 1 });
  assert.deepEqual(await visual('Product[Category]', BOTH, 'CALCULATE(COUNTROWS(ALLSELECTED(Product[Category])), KEEPFILTERS(Product[Category] = "Kitchen"))'), { Office: 1, Kitchen: 1 });
  assert.deepEqual(await visual("'Date'[Month]", '', `CALCULATE([Share], DATEADD('Date'[Date], -1, MONTH))`), { '2026-02-01': 1 }, 'the share of last month');
  assert.equal(await value('SUMX(VALUES(Product[Category]), CALCULATE([Share], Product[Category] = "Kitchen"))'), 3, 'the same in the rows of an iterator');
});

test('a rank among all dates counts the days that a slicer on the month hides', async () => {
  assert.deepEqual(await visual("'Date'[Date]", FEBRUARY, `IF([Sold] > 0, RANKX(ALL('Date'[Date]), [Sold]))`), { '2026-02-01': 2, '2026-02-02': 5, '2026-02-03': 1 });
});

test('a date is the number of its day beside numbers, and its time is rounded in a text', async () => {
  assert.equal(await value('MOD(MAX(Sales[Day]), 7)'), 3); // 3 February 2026 is day 46056
  assert.equal(await value('IF([Sold] > 0, MAX(Sales[Day]), 0)'), 46056);
  assert.equal(await value('COALESCE(MAX(Sales[Day]), 0)'), 46056);
  assert.equal(await value('SUMX(Sales, Sales[Day] - DATE(2026, 1, 1)) * 1'), 124); // 9 + 19 + 31 + 32 + 33 days
  assert.equal(await value('STDEVX.P(Sales, Sales[Day])'), 9.389356); // the root of 440.8 / 5
  assert.equal(await value('STDEVX.S(Sales, Sales[Day])'), 10.497619); // the root of 440.8 / 4
  assert.equal(await value('FORMAT(MAX(Sales[Day]) + 59.7 / 86400, "hh:nn:ss")'), '00:01:00');
  assert.equal(await value('"" & (MAX(Sales[Day]) + 59.7 / 86400)'), '2/3/2026 12:01:00 AM');
  assert.equal(await value('STDEV.P(Product[Price]) * 1000000'), 7874000, 'the deviation of a fixed decimal number has four decimals');
  // A sum in each argument would double the query at every level.
  const [{ sql }] = report.as({ unrestricted: true }).compile('EVALUATE ROW("v", POWER(SQRT(LN([Sold])), 2))');
  assert.ok(!/\* CAST\(1 AS/.test(sql), 'a number needs no calculation to be read as one');
});

// The bounds of the series are a sum that belongs to the row of the visual.
test('a number format that takes a text apart letter by letter works in the rows of a visual', async () => {
  const apart = 'VAR s = FORMAT([Sold], "0") RETURN CONCATENATEX(GENERATESERIES(1, LEN(s)), "\\" & MID(s, [Value], 1), "", [Value], ASC)';
  assert.deepEqual(await visual('Product[Category]', '', apart), { Office: '\\4', Kitchen: '\\9', '': '\\1\\0' });
  assert.equal(await value(apart), '\\2\\3');
});

test('a row meets the average of its own group only, not those of all groups', async () => {
  const above = 'VAR a = AVERAGE(Product[Price]) RETURN COUNTROWS(FILTER(Product, Product[Price] > a))', [{ sql }] = report.as({ unrestricted: true }).compile(`EVALUATE SUMMARIZECOLUMNS(Product[Category], "v", ${above})`);
  assert.deepEqual(await visual('Product[Category]', '', above), { Kitchen: 1 });
  assert.ok(!sql.includes('CROSS JOIN'), 'with 220 groups, a table of a million rows would become 220 million');
});

test('a text of 400 parts, as in a formula that draws a picture, does not end the process', async () => {
  const other = await inProcess(dir), parts = Array.from({ length: 400 }, (_, i) => i % 2 ? '","' : '[Sold]').join(' & ');
  assert.equal((await other.as({ unrestricted: true }).query(`EVALUATE ROW("v", ${parts})`)).rows[0][0], '23,'.repeat(200));
  await other.close();
});

test('npm run check:measures finds the values that differ from those of Desktop', async () => {
  const run = () => { const { status, stdout, stderr } = spawnSync(process.execPath, ['--no-warnings', 'scripts/check-measures.mjs', dir], { encoding: 'utf8' }); return { status, text: stdout + stderr }; };
  const good = run();
  assert.match(good.text, /Measures: 2 of 2 ran/);
  assert.match(good.text, /Compared with Power BI Desktop: 2 measures in 1 tables, 6 values, 0 differ/);
  assert.equal(good.status, 0, good.text);
  report.close(); // the file is written again
  await fill(`UPDATE "Check" SET "Sold" = 8 WHERE "Category" = 'Kitchen'`);
  const wrong = run();
  assert.match(wrong.text, /DIFFERS Sold: 1 of 3 values, for example in Check \(Category "Kitchen"\): Desktop 8, OpenPBI 9/);
  assert.ok(!wrong.text.includes('DIFFERS Share'), wrong.text);
  assert.equal(wrong.status, 1);
});
