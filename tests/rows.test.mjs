// What a visual gets when the data has more rows than it loads: the right ones, in the right order, and word that some are missing. With a real engine and a report as Desktop saves it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { DuckDBInstance } from '@duckdb/node-api';
import { openReport } from '../src/engine/engine.mjs';
import { loadDefinition } from '../src/server/definition.mjs';
import { queryVisual } from '../src/server/query.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-rows-')), put = (file, value) => { const at = path.join(dir, 'report', 'definition', file); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(value)); };
const column = (name, dataType, more) => ({ name, dataType, sourceColumn: name, ...more }), measure = (name, expression) => ({ name, expression, formatString: '#,0' });
const model = { culture: 'en-US', roles: [], relationships: [], tables: [
  { name: 'Day', columns: [column('Day', 'dateTime'), column('Steps', 'int64')], measures: [measure('Steps of the day', 'SUM(Day[Steps])')] },
  { name: 'Shop', columns: [column('Shop', 'string'), column('Size', 'string', { sortByColumn: 'Order' }), column('Order', 'int64'), column('Sales', 'int64')], measures: [measure('Sold', 'SUM(Shop[Sales])'), measure('Sold on average', 'AVERAGE(Shop[Sales])'), { ...measure('Sold, but not in medium shops', 'CALCULATE([Sold], KEEPFILTERS(Shop[Size] <> "Medium"))'), formatStringDefinition: { expression: '"#,0 \\p\\i\\e\\c\\e\\s"' } }, measure('Colour', 'IF([Sold] > 4000000, "#00FF00", "#FF0000")')] },
  { name: 'Grid', columns: [column('Product', 'string'), column('Month', 'int64'), column('Units', 'int64')], measures: [measure('Units sold', 'SUM(Grid[Units])')] },
  { name: 'Spot', columns: [column('P1', 'string'), column('N', 'string', { sortByColumn: 'S0' }), column('S0', 'int64'), column('Seats', 'int64')], measures: [measure('Seated', 'SUM(Spot[Seats])'), measure('Z', '0'), measure('P2', '1')] },
  { name: 'Visit', columns: [column('Door', 'string'), column('Day', 'dateTime'), column('People', 'int64')], measures: [measure('Visits', 'SUM(Visit[People])')] },
  { name: 'Team', columns: [column('Person', 'string'), column('Month', 'string', { sortByColumn: 'No' }), column('No', 'int64'), column('Kind', 'string'), column('Earned', 'int64')], measures: [measure('Earnings', 'SUM(Team[Earned])')] },
] };
fs.writeFileSync(path.join(dir, 'model.json'), JSON.stringify({ model }));
{
  const db = await DuckDBInstance.create(path.join(dir, 'data.duckdb')), con = await db.connect();
  await con.run(`CREATE TABLE "Day" AS SELECT (DATE '2012-01-01' + n::INT)::TIMESTAMP AS "Day", n::BIGINT AS "Steps" FROM range(5000) t(n)`);
  // The sales of the shops go up and down with their number, and every one is there once.
  await con.run(`CREATE TABLE "Shop" AS SELECT printf('Shop %04d', n) AS "Shop", ['Large', 'Small', 'Medium'][n % 3 + 1] AS "Size", [3, 1, 2][n % 3 + 1]::BIGINT AS "Order", (n * 7919 % 10007)::BIGINT AS "Sales" FROM range(1, 2501) t(n)`);
  await con.run(`CREATE TABLE "Grid" AS SELECT printf('Product %04d', p) AS "Product", m::BIGINT AS "Month", (p * m % 97 + 1)::BIGINT AS "Units" FROM range(1, 1001) t(p), range(1, 13) u(m)`);
  await con.run(`CREATE TABLE "Spot" AS SELECT * FROM (VALUES ('North', 'Low', 2, 5), ('South', 'High', 1, 9), ('West', 'Low', 2, 7)) t("P1", "N", "S0", "Seats")`);
  // The last door was closed on the second day.
  await con.run(`CREATE TABLE "Visit" AS SELECT printf('Door %02d', d) AS "Door", (DATE '2024-01-01' + n::INT)::TIMESTAMP AS "Day", (d * 1000 + n)::BIGINT AS "People" FROM range(1, 31) t(d), range(1000) u(n) WHERE d <> 30 OR n <> 1`);
  // Ana has no February. Every month is better than the one before it.
  await con.run(`CREATE TABLE "Team" AS SELECT * FROM (VALUES ('Ana', 'Jan', 1, 'New', 1), ('Ana', 'Mar', 3, 'Old', 30), ('Ben', 'Jan', 1, 'New', 2), ('Ben', 'Feb', 2, 'New', 20), ('Ben', 'Feb', 2, 'Old', 21), ('Ben', 'Mar', 3, 'New', 31)) t("Person", "Month", "No", "Kind", "Earned")`);
  con.closeSync(); db.closeSync();
}
const M = name => ({ Measure: { Expression: { SourceRef: { Entity: 'Any' } }, Property: name } }), C = (table, name) => ({ Column: { Expression: { SourceRef: { Entity: table } }, Property: name } });
const visual = (name, visualType, roles, sort, objects) => put(`pages/p/visuals/${name}/visual.json`, { name, position: { x: 0, y: 0, z: 0, width: 300, height: 200 }, visual: { visualType, query: {
  queryState: Object.fromEntries(Object.entries(roles).map(([role, fields]) => [role, { projections: fields.map((field, i) => ({ field, queryRef: role + i, nativeQueryRef: role + i })) }])), ...(sort && { sortDefinition: { sort: [{ field: sort[0], direction: sort[1] }] } }) }, objects } });
put('report.json', {}); put('pages/pages.json', { pageOrder: ['p'], activePageName: 'p' }); put('pages/p/page.json', { name: 'p', displayName: 'P', width: 1280, height: 720 });
visual('kpi', 'kpi', { Indicator: [M('Steps of the day')], TrendLine: [C('Day', 'Day')] });
visual('plain kpi', 'kpi', { Indicator: [M('Steps of the day')] });
visual('table', 'tableEx', { Values: [C('Shop', 'Shop'), C('Shop', 'Size'), M('Sold')] }, [C('Shop', 'Shop'), 'Ascending']);
visual('spots', 'tableEx', { Values: [C('Spot', 'P1'), M('Seated')] }, [M('Seated'), 'Descending']);
visual('spots by a hidden value', 'columnChart', { Category: [C('Spot', 'N')], Y: [M('Seated')] }, [M('P2'), 'Ascending']);
visual('spot names', 'tableEx', { Values: [C('Spot', 'N')] });
visual('kpi by size', 'kpi', { Indicator: [M('Sold, but not in medium shops')], TrendLine: [C('Shop', 'Size')] });
visual('sizes', 'columnChart', { Category: [C('Shop', 'Size')], Y: [M('Sold, but not in medium shops')] }, undefined, { dataPoint: [{ properties: { fill: { solid: { color: { expr: M('Colour') } } } }, selector: { data: [{ dataViewWildcard: { matchingOption: 1 } }] } }] });
const line = (along, of) => ({ SparklineData: { Measure: M(of), Groupings: [along] } });
visual('lines', 'tableEx', { Values: [C('Grid', 'Product'), line(C('Grid', 'Month'), 'Units sold')] });
visual('long lines', 'tableEx', { Values: [C('Visit', 'Door'), M('Visits'), line(C('Visit', 'Day'), 'Visits')] }, [M('Visits'), 'Descending']);
visual('matrix', 'pivotTable', { Columns: [C('Grid', 'Month')], Rows: [C('Grid', 'Product')], Values: [M('Units sold')] });
visual('matrix by value', 'pivotTable', { Rows: [C('Grid', 'Product')], Columns: [C('Grid', 'Month')], Values: [M('Units sold')] }, [M('Units sold'), 'Descending']);
visual('donut', 'donutChart', { Category: [C('Shop', 'Size')], Y: [M('Sold on average')] }, undefined, { centerValue: [{ properties: { show: { expr: { Literal: { Value: 'true' } } } } }] });
visual('donut without a value inside', 'donutChart', { Category: [C('Shop', 'Size')], Y: [M('Sold on average')] });
const say = value => ({ expr: { Literal: { Value: value } } }), must = (mode, more) => ({ data: [{ properties: { mode: say(`'${mode}'`) } }], selection: [{ properties: { strictSingleSelect: say('true') } }], ...more });
visual('list', 'slicer', { Values: [C('Shop', 'Size')] }, undefined, must('Basic'));
visual('dropdown', 'slicer', { Values: [C('Shop', 'Size')] }, undefined, must('Dropdown'));
visual('buttons', 'advancedSlicerVisual', { Values: [C('Shop', 'Size')] }, undefined, { selection: must('').selection });
visual('last days', 'slicer', { Values: [C('Day', 'Day')] }, undefined, must('Relative'));
visual('between', 'slicer', { Values: [C('Day', 'Steps')] }, undefined, must('Between'));
visual('free list', 'slicer', { Values: [C('Shop', 'Size')] }, undefined, {});

const team = { Rows: [C('Team', 'Person')], Category: [C('Team', 'Month')], Y: [M('Earnings')] };
visual('small multiples', 'columnChart', team, [M('Earnings'), 'Descending']);
visual('small multiples, last month first', 'columnChart', team, [C('Team', 'Month'), 'Descending']);
visual('small multiples, last person first', 'columnChart', team, [C('Team', 'Person'), 'Descending']);
visual('combo in small multiples', 'lineStackedColumnComboChart', { ...team, Series: [C('Team', 'Kind')], Y2: [M('Earnings')] });

const engine = await openReport(dir), { server, browser } = loadDefinition(path.join(dir, 'report'), model), report = { engine, cache: new Map(), who: { unrestricted: true } };
after(() => { engine.close(); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Windows may still hold a file */ } });
const ask = (name, state) => queryVisual(report, server.p[name], state);
// The same with an engine that never finishes with some questions.
const without = (name, ...slow) => queryVisual({ ...report, cache: new Map(), engine: { bim: engine.bim, as: who => ({ query: (dax, options) => slow.some(s => s.test(dax)) ? Promise.reject(new Error('Interrupted: it took too long')) : engine.as(who).query(dax, options) }) } }, server.p[name]);

test('a KPI ends with the last day, however many days there are', async () => {
  const { rows, more } = await ask('kpi'), days = rows.map(r => r.p1.slice(0, 10));
  assert.deepEqual([rows.length, more, days[0], days.at(-1), rows.at(-1).p0], [3500, true, '2016-02-09', '2025-09-08', 4999]);
  assert.deepEqual(days, days.toSorted(), 'the days follow each other');
  assert.deepEqual(await ask('plain kpi'), { props: {}, more: false, rows: [{ p0: 12497500, t0: '12,497,500' }] });
});

test('columns and measures of a model may be called like the names that OpenPBI gives to its own values', async () => {
  const shown = async (name, slow) => (slow ? await without(name, slow) : await ask(name)).rows.map(r => [r.p0, r.p1]), filtered = (name, from, filter) => { server.p[name] = { ...server.p[from], filters: [filter] }; };
  filtered('busy spots', 'spots', { op: 'Compare', field: { measure: 'Seated' }, sign: '>', value: 5 }); filtered('low spots', 'spot names', { op: 'In', fields: [{ table: 'Spot', column: 'P1' }], values: [['West']] });
  assert.deepEqual(await shown('spots'), [['South', 9], ['West', 7], ['North', 5]]);
  for (const slow of [undefined, /SUMMARIZECOLUMNS[^]*"#p1"/]) assert.deepEqual(await shown('busy spots', slow), [['South', 9], ['West', 7]]);
  assert.equal((await ask('busy spots')).levels[0].rows[0].p1, 16);
  assert.deepEqual(await shown('spots by a hidden value'), [['High', 9], ['Low', 12]]);
  assert.deepEqual(await shown('low spots'), [['Low', undefined]]);
});

test('a table is sorted by the server: over all its rows, and by the sort-by column of the model', async () => {
  const first = async (field, descending, at = field) => (await ask('table', { sort: { field, descending } })).rows.slice(0, 3).map(r => r['p' + at]), sold = Array.from({ length: 2500 }, (_, i) => (i + 1) * 7919 % 10007).sort((a, b) => b - a);
  assert.deepEqual([await first(2, true), await first(2, false)], [sold.slice(0, 3), sold.slice(-3).reverse()], 'the largest and the smallest of all 2,500, not of the first 1,000');
  assert.deepEqual([await first(1, false), await first(1, false, 0), await first(1, true, 1)], [['Small', 'Small', 'Small'], ['Shop 0001', 'Shop 0004', 'Shop 0007'], ['Large', 'Large', 'Large']], 'Small, Medium, Large, as the model orders them');
  const { rows, more, levels, sort } = await ask('table', { sort: { field: 0, descending: true } });
  assert.deepEqual([rows.length, more, rows[0].p0, levels[0].rows[0].p2, sort], [1000, true, 'Shop 2500', sold.reduce((a, b) => a + b), { field: 0, descending: true }]);
  // The order of the report when nobody chose one, or when a field parameter took the chosen column away.
  for (const state of [{}, { sort: { field: 3, descending: true } }]) { const { rows, sort } = await ask('table', state); assert.deepEqual([rows[0].p0, sort], ['Shop 0001', undefined]); }
});

test('when values are calculated one by one, a missing one is marked and not left out', async () => {
  const whole = /SUMMARIZECOLUMNS[^]*"#p1"/, all = await ask('sizes'), large = (more, without) => ({ ...all, rows: all.rows.map(r => r.p0 === 'Large' ? Object.fromEntries(Object.entries({ ...r, ...more }).filter(([k]) => k !== without)) : r) });
  assert.deepEqual(all.rows.map(r => [r.p0, r.t1.replace(/[\d,]+/, 'n'), r.b0]), [['Small', 'n pieces', '#00FF00'], ['Large', 'n pieces', '#00FF00']], 'all at once: no row for the medium shops, which have no value');
  assert.deepEqual(await without('sizes', whole), all, 'one by one: the same');
  assert.deepEqual(await without('sizes', whole, /Sold, but[^F]*"Large"/), { ...large({ p1: null, t1: '…' }), lost: true }, 'the value of the large shops is missing');
  assert.deepEqual(await without('sizes', whole, /FormatString[^]*"Large"/), { ...large({ p1: null, t1: '…' }, 'f1'), lost: true }, 'a number without its unit could be read wrongly');
  assert.deepEqual(await without('sizes', whole, /Colour[^]*"Large"/), large({ b0: null }), 'a colour may be missing');
  await assert.rejects(without('sizes', whole, /Sold, but/), /Interrupted/, 'nothing could be calculated');
  const kpi = /SUMMARIZECOLUMNS[^]*"#p0"/;
  assert.deepEqual(await without('kpi by size', kpi), await ask('kpi by size'));
  await assert.rejects(without('kpi by size', kpi, /Sold, but[^F]*"Large"/), /Interrupted/, 'a KPI shows its last value, and not the one before it');
});

test('a matrix gets whole rows first, and every level says whether it is complete', async () => {
  const { rows, more, scattered } = await ask('matrix'), months = Object.values(Object.groupBy(rows, r => r.p1)).map(r => r.length);
  assert.deepEqual([rows.length, more, scattered, months.length, months.filter(n => n < 12)], [10_000, true, undefined, 834, [4]], '833 products with all their months, and the beginning of the next one');
  const cut = await queryVisual(report, { ...server.p.matrix, limit: 500 }), byValue = await ask('matrix by value');
  assert.deepEqual([{ open: 'all', ...cut }, ...cut.levels].map(l => [l.open, l.rows.length, !!l.more]), [['all', 500, true], [[1], 500, true], [[0], 12, false], [[], 1, false]]);
  assert.deepEqual([byValue.rows.length, byValue.more, byValue.scattered, byValue.rows[0].p2], [10_000, true, true, 97], 'by value: the largest cells, wherever they are');
});

test('the value inside a donut is the one of the whole, not the sum of its slices', async () => {
  const { rows, levels } = await ask('donut'), [whole] = levels[0].rows;
  assert.equal(rows.length, 3);
  assert.ok(whole.p1 > Math.min(...rows.map(r => r.p1)) && whole.p1 < Math.max(...rows.map(r => r.p1)), `${whole.p1} lies between ${rows.map(r => r.p1)}`);
  assert.equal((await ask('donut without a value inside')).levels, undefined);
});

test('a list, a dropdown or buttons can ask for a value all the time; a period or a range with that setting left over cannot', () => {
  const forced = browser.pages[0].visuals.filter(v => v.forced).map(v => v.id).sort();
  assert.deepEqual(forced, ['buttons', 'dropdown', 'list']);
});

test('a small line in a cell is complete, or it says that it is not there', async () => {
  const { rows } = await ask('lines');
  assert.deepEqual(rows[2].p1, Array.from({ length: 12 }, (_, m) => [m, 3 * (m + 1) % 97 + 1]), 'along a whole number');
  const long = (await ask('long lines')).rows.map(r => [r.p0, r.p2?.length, r.p2?.[1], r.p2?.at(-1), r.t2]);
  assert.deepEqual([long.length, long[0], long[19]], [30, ['Door 30', 999, [2, 30002], [999, 30999], undefined], ['Door 11', 1000, [1, 11001], [999, 11999], undefined]], '20,000 points are whole lines for the first 20 rows, and every day has its own place');
  assert.deepEqual(long.slice(20).map(r => r.slice(1)), Array(10).fill([undefined, undefined, undefined, '…']));
  const failed = (await without('lines', /'Grid'\[Month\]/)).rows;
  assert.deepEqual([failed.length, failed[0].p0, new Set(failed.map(r => r.t1))], [1000, 'Product 0001', new Set(['…'])], 'a line that cannot be calculated');
});

test('small multiples get their categories in their own order, and the lines of a combo chart for every panel', async () => {
  const rows = async name => (await ask(name)).rows.map(r => `${r.p1} ${r.p0}`);
  assert.deepEqual(await rows('small multiples'), ['Jan Ana', 'Jan Ben', 'Feb Ben', 'Mar Ana', 'Mar Ben'], 'an order by value counts for nothing, as in Desktop');
  assert.deepEqual(await rows('small multiples, last month first'), ['Mar Ana', 'Mar Ben', 'Feb Ben', 'Jan Ana', 'Jan Ben']);
  assert.deepEqual(browser.pages[0].visuals.filter(v => v.turned).map(v => v.id), ['small multiples, last person first']);
  const { levels } = await ask('combo in small multiples');
  assert.deepEqual(levels[0].rows.map(r => `${r.p1} ${r.p0} ${r.p4}`).sort(), ['Feb Ben 41', 'Jan Ana 1', 'Jan Ben 2', 'Mar Ana 30', 'Mar Ben 31']);
});
