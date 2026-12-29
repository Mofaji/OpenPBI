// npm run demo: makes the report "All native visuals", with invented shop sales and one of every visual OpenPBI draws.
// npm run demo -- rls: the same report with row-level security, "Sales by region".
import fs from 'node:fs';
import path from 'node:path';
import { DuckDBInstance } from '@duckdb/node-api';

const rls = process.argv[2] === 'rls', [id, title] = rls ? ['sales-by-region', 'Sales by region'] : ['all-native-visuals', 'All native visuals'];
const home = path.join(process.env.OPENPBI_DATA ?? 'data', 'reports', id), root = path.join(home, 'v1'), pagesDir = path.join(root, 'report', 'definition', 'pages');
fs.mkdirSync(pagesDir, { recursive: true });
for (const f of ['data.duckdb', 'data.duckdb.wal', 'answers.jsonl']) fs.rmSync(path.join(root, f), { force: true });
const json = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 1)); };

// Data: the same numbers every time.
let seed = 7;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const places = [['Europe', 'Germany', 'Berlin', 52.5, 13.4], ['Europe', 'France', 'Lyon', 45.8, 4.8], ['Europe', 'Spain', 'Madrid', 40.4, -3.7], ['Asia', 'India', 'Pune', 18.5, 73.9], ['Asia', 'Japan', 'Osaka', 34.7, 135.5], ['Asia', 'Indonesia', 'Jakarta', -6.2, 106.8], ['Americas', 'Brazil', 'Recife', -8, -34.9], ['Americas', 'Canada', 'Toronto', 43.7, -79.4], ['Americas', 'United States', 'Denver', 39.7, -105], ['Africa', 'Kenya', 'Nairobi', -1.3, 36.8], ['Africa', 'Egypt', 'Cairo', 30, 31.2], ['Africa', 'Nigeria', 'Lagos', 6.5, 3.4]];
const goods = [['Paper', 'Notebook'], ['Paper', 'Envelope'], ['Desk', 'Lamp'], ['Desk', 'Chair'], ['Kitchen', 'Mug'], ['Kitchen', 'Kettle']];
const states = ['Texas', 'Ohio', 'California', 'Florida', 'New York', 'Washington', 'Colorado', 'Georgia', 'Illinois', 'Arizona'];
const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], sales = [];
for (let year = 2024; year <= 2026; year++) for (let m = 0; m < 12; m++) for (const [region, country, city, lat, lon] of places) for (const [category, product] of goods) {
  const units = Math.round(20 + 60 * random() * (1 + (year - 2024) * 0.25) * (1 + Math.sin(m / 2) * 0.3) * (city.length / 6)), price = 4 + product.length * 3;
  sales.push([`${year}-${String(m + 1).padStart(2, '0')}-01`, year, `Q${Math.floor(m / 3) + 1}`, month[m], m + 1, region, country, city, lat, lon, category, product, units, units * price, Math.round(units * price * (0.5 + random() * 0.4))]);
}
const tables = {
  Sales: { rows: sales, columns: { Date: 'dateTime', Year: 'int64', Quarter: 'string', Month: 'string', MonthNo: 'int64', Region: 'string', Country: 'string', City: 'string', Latitude: 'double', Longitude: 'double', Category: 'string', Product: 'string', Units: 'int64', Amount: 'double', Cost: 'double' } },
  State: { rows: states.map((s, i) => [s, 400 + Math.round(random() * 900) + i * 10]), columns: { State: 'string', Orders: 'int64' } },
  Stage: { rows: [['Visited', 1, 9200], ['Added to basket', 2, 4100], ['Checked out', 3, 2300], ['Paid', 4, 1900]], columns: { Stage: 'string', StageNo: 'int64', People: 'int64' } },
  Work: { rows: [['Plan', '2026-01-05', '2026-01-23', 1, 'Office'], ['Design', '2026-01-19', '2026-02-20', 0.8, 'Studio'], ['Build', '2026-02-09', '2026-04-10', 0.45, 'Studio'], ['Test', '2026-03-23', '2026-04-24', 0.1, 'Office'], ['Open', '2026-04-27', '2026-05-08', 0, 'Shop']], columns: { Task: 'string', Start: 'dateTime', End: 'dateTime', Done: 'double', Team: 'string' } },
};
// Who looks after which region. The addresses have capitals on purpose: DAX does not see a difference.
if (rls) tables.Person = { rows: [['Ana@Example.com', 'Asia'], ['ben@example.com', 'Africa']], columns: { Email: 'string', Region: 'string' } };
const role = (name, filterExpression) => ({ name, modelPermission: 'read', tablePermissions: [{ name: 'Sales', filterExpression }] });
const roles = rls ? [role('Europe', '[Region] = "Europe"'), role('Americas', '[Region] = "Americas"'), role('Own region', '[Region] = LOOKUPVALUE(Person[Region], Person[Email], USERPRINCIPALNAME())')] : [];
const SQL = { string: 'VARCHAR', int64: 'BIGINT', double: 'DOUBLE', dateTime: 'TIMESTAMP' }, value = v => typeof v === 'string' ? `'${v.replaceAll("'", "''")}'` : v;
const db = await DuckDBInstance.create(path.join(root, 'data.duckdb')), con = await db.connect();
for (const [name, { rows, columns }] of Object.entries(tables)) {
  await con.run(`CREATE TABLE "${name}" (${Object.entries(columns).map(([c, t]) => `"${c}" ${SQL[t]}`).join(', ')})`);
  await con.run(`INSERT INTO "${name}" VALUES ${rows.map(r => `(${r.map(value).join(',')})`).join(',')}`);
}
con.closeSync(); db.closeSync();

const SORT = { Month: 'MonthNo', Stage: 'StageNo' }, measures = [['Revenue', 'SUM(Sales[Amount])', '$#,0'], ['Cost total', 'SUM(Sales[Cost])', '$#,0'], ['Profit', '[Revenue] - [Cost total]', '$#,0'], ['Margin', 'DIVIDE([Profit], [Revenue])', '0.0%'], ['Units sold', 'SUM(Sales[Units])', '#,0'], ['Goal', '[Revenue] * 1.08 - 9000', '$#,0'], ['Orders', 'SUM(State[Orders])', '#,0'], ['People', 'SUM(Stage[People])', '#,0'], ['Progress', 'MAX(Work[Done])', '0%'], ['Starts', 'MIN(Work[Start])', 'd mmm'], ['Ends', 'MAX(Work[End])', 'd mmm']];
json(path.join(root, 'model.json'), { model: { culture: 'en-US', relationships: [], roles, tables: Object.entries(tables).map(([name, { columns }], i) => ({
  name, columns: Object.entries(columns).map(([c, dataType]) => ({ name: c, dataType, sourceColumn: c, ...(SORT[c] && { sortByColumn: SORT[c] }), ...(dataType === 'dateTime' && { formatString: 'd mmm yyyy' }) })),
  measures: i ? [] : measures.map(([m, expression, formatString]) => ({ name: m, expression, formatString })) })) } });

// Report: visuals in a grid, written as Power BI Desktop writes them.
const lit = v => ({ expr: { Literal: { Value: typeof v === 'string' ? `'${v}'` : typeof v === 'number' ? v + 'D' : String(v) } } }), source = Entity => ({ SourceRef: { Entity } });
const c = (table, column) => ({ field: { Column: { Expression: source(table), Property: column } }, queryRef: `${table}.${column}`, nativeQueryRef: column }), s = column => c('Sales', column);
const m = name => ({ field: { Measure: { Expression: source('Sales'), Property: name } }, queryRef: `Sales.${name}`, nativeQueryRef: name });
const props = o => Object.fromEntries(Object.entries(o).map(([k, list]) => [k, [list].flat().map(p => ({ properties: Object.fromEntries(Object.entries(p).map(([a, b]) => [a, b?.expr || b?.solid ? b : lit(b)])) }))])), color = hex => ({ solid: { color: lit(hex) } });
const visual = (type, title, roles, objects = {}, active = {}) => ({ type, title, roles, objects, active });
const year = s('Year'), mon = s('Month'), region = s('Region'), category = s('Category'), product = s('Product'), country = s('Country'), rev = m('Revenue'), profit = m('Profit'), cost = m('Cost total'), units = m('Units sold'), on = { labels: { show: true } };
const pages = {
  'Bars and columns': [
    visual('barChart', 'Stacked bar', { Category: [region], Series: [category], Y: [rev] }), visual('clusteredBarChart', 'Clustered bar', { Category: [region], Y: [rev, cost] }, on), visual('hundredPercentStackedBarChart', '100% stacked bar', { Category: [region], Series: [category], Y: [rev] }, on),
    visual('columnChart', 'Stacked column', { Category: [mon], Series: [category], Y: [rev] }), visual('clusteredColumnChart', 'Clustered column', { Category: [region], Series: [year], Y: [rev] }), visual('hundredPercentStackedColumnChart', '100% stacked column', { Category: [year], Series: [region], Y: [rev] }),
    visual('lineClusteredColumnComboChart', 'Line and clustered column', { Category: [mon], Y: [rev], Y2: [m('Margin')] }), visual('lineStackedColumnComboChart', 'Line and stacked column', { Category: [mon], Series: [category], Y: [rev], Y2: [units] }), visual('waterfallChart', 'Waterfall', { Category: [region], Y: [profit] }, on)],
  'Lines, areas and flow': [
    visual('lineChart', 'Line', { Category: [mon], Series: [region], Y: [rev] }), visual('areaChart', 'Area', { Category: [s('Date')], Y: [rev, cost] }), visual('stackedAreaChart', 'Stacked area', { Category: [mon], Series: [category], Y: [rev] }),
    visual('hundredPercentStackedAreaChart', '100% stacked area', { Category: [mon], Series: [region], Y: [rev] }), visual('ribbonChart', 'Ribbon', { Category: [year], Series: [region], Y: [rev] }), visual('waterfallChart', 'Waterfall with a breakdown', { Category: [year], Breakdown: [region], Y: [profit] }),
    visual('scatterChart', 'Scatter with bubbles', { Category: [country], Series: [region], X: [units], Y: [profit], Size: [rev] }), visual('funnel', 'Funnel', { Category: [c('Stage', 'Stage')], Y: [m('People')] }), visual('lineChart', 'Small multiples', { Category: [mon], Rows: [category], Y: [rev] })],
  'Parts and maps': [
    visual('pieChart', 'Pie', { Category: [region], Y: [rev] }), visual('donutChart', 'Donut', { Category: [category], Y: [rev] }), visual('treemap', 'Treemap', { Group: [category], Details: [product], Values: [rev] }),
    visual('map', 'Map', { Category: [country], Size: [rev] }), visual('filledMap', 'Filled map', { Category: [country], Size: [rev] }), visual('azureMap', 'Azure map', { Category: [s('City')], Series: [region], Y: [s('Latitude')], X: [s('Longitude')], Size: [rev] }),
    visual('shapeMap', 'Shape map', { Category: [c('State', 'State')], Value: [m('Orders')] }), visual('ganttChart', 'Gantt', { Task: [c('Work', 'Task')], Legend: [c('Work', 'Team')], StartDate: [m('Starts')], EndDate: [m('Ends')], Progress: [m('Progress')] }), visual('decompositionTreeVisual', 'Decomposition tree', { Analyze: [rev], ExplainBy: [region, category, product] }, {}, { ExplainBy: 1 })],
  'Numbers and tables': [
    visual('card', 'Card', { Values: [rev] }), visual('cardVisual', 'New card', { Data: [rev, profit, m('Margin')] }), visual('multiRowCard', 'Multi-row card', { Values: [region, rev, units] }),
    visual('gauge', 'Gauge', { Y: [rev], TargetValue: [m('Goal')] }), visual('kpi', 'KPI', { Indicator: [rev], Goal: [m('Goal')], TrendLine: [year] }), visual('tableEx', 'Table', { Values: [country, rev, profit, m('Margin')] }),
    visual('pivotTable', 'Matrix', { Rows: [region, country], Columns: [year], Values: [rev] }), visual('pivotTable', 'Matrix with two values', { Rows: [category, product], Values: [rev, m('Margin')] }), visual('columnChart', 'Columns with drill down', { Category: [year, s('Quarter'), mon], Y: [rev] }, on, { Category: 1 })],
  'Slicers and buttons': [
    visual('slicer', 'Slicer: list', { Values: [region] }, { data: { mode: 'Basic' }, selection: { singleSelect: false } }), visual('slicer', 'Slicer: dropdown', { Values: [country] }, { data: { mode: 'Dropdown' } }), visual('slicer', 'Slicer: between', { Values: [s('MonthNo')] }, { data: { mode: 'Between' } }),
    visual('advancedSlicerVisual', 'Button slicer', { Values: [category] }, { layout: { maxTiles: 3, cellPadding: 8 } }), visual('listSlicer', 'List slicer', { Values: [product] }), visual('textSlicer', 'Text slicer', { Values: [country] }),
    visual('clusteredBarChart', 'Follows the slicers', { Category: [country], Y: [rev] }, on), visual('pageNavigator', 'Page navigator', {}), visual('shape', 'Shape', {}, { shape: { tileShape: 'rectangleRounded', rectangleRoundedCurve: 12 }, fill: { show: true, fillColor: color('#DCEBE4') }, text: { show: true, text: 'A shape with text', fontColor: color('#1B4332'), fontSize: 14 } })],
};
let n = 0;
const names = Object.keys(pages), schema = 'https://developer.microsoft.com/json-schemas/fabric/item/report/definition';
for (const [name, list] of Object.entries(pages)) {
  const pageId = 'demo-' + name.toLowerCase().replace(/\W+/g, '-'), dir = path.join(pagesDir, pageId);
  json(path.join(dir, 'page.json'), { $schema: `${schema}/page/2.1.0/schema.json`, name: pageId, displayName: name, displayOption: 'FitToPage', width: 1600, height: 900 });
  list.forEach(({ type, title, roles, objects, active }, i) => {
    const queryState = Object.fromEntries(Object.entries(roles).map(([role, fields]) => [role, { projections: fields.map((f, k) => ({ ...f, ...(active[role] && { active: k < active[role] }) })) }]));
    json(path.join(dir, 'visuals', `v${++n}`, 'visual.json'), { $schema: `${schema}/visualContainer/2.4.0/schema.json`, name: `v${n}`, position: { x: 20 + (i % 3) * 525, y: 20 + Math.floor(i / 3) * 292, width: 510, height: 276, z: i, tabOrder: i },
      visual: { visualType: type, ...(Object.keys(roles).length && { query: { queryState } }), objects: props(objects), visualContainerObjects: props({ title: { show: true, text: title, fontSize: 12 } }) } });
  });
}
json(path.join(pagesDir, 'pages.json'), { pageOrder: names.map(x => 'demo-' + x.toLowerCase().replace(/\W+/g, '-')), activePageName: 'demo-bars-and-columns' });
json(path.join(root, 'report', 'definition', 'report.json'), { $schema: `${schema}/report/3.0.0/schema.json`, themeCollection: {} });
json(path.join(home, 'report.json'), { name: title, live: 'v1', roles: roles.map(r => r.name), published: new Date().toISOString() });
console.log(`${id} v1: ${n} visuals`);
