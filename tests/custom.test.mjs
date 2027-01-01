// Custom visuals: what one of them gets, what is taken from it, and how the page that runs it is closed off. The shapes were compared with what Power BI Desktop gives the same visuals.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { PHASE_PRODUCTION_BUILD } from 'next/constants.js';
import config from '../next.config.mjs';
import { PROJECT_FILE } from '../src/app/post.js';
import { loadDefinition } from '../src/server/definition.mjs';
import { conditions, filtersDax, queryVisual } from '../src/server/query.mjs';
import { choiceFrom, dataViewOf, filterFrom, netFormat, pointsFrom } from '../src/visuals/dataview.js';

const text = (label, role, more) => ({ label, role, type: 'string', ...more }), number = (label, role, more) => ({ label, role, ...more });
const bind = role => ({ for: { in: role } }), table = { dataViewMappings: [{ table: { rows: bind('cols') } }] };
const chart = by => ({ dataViewMappings: [{ categorical: { categories: bind('cat'), values: by ? { group: { by: 'leg', select: [{ bind: { to: 'val' } }] } } : { select: [{ bind: { to: 'val' } }] } } }] });

test('a table gets its rows, the kinds of its columns, and names that say nothing about the model', () => {
  const fields = [text('Shop', 'cols'), number('Sales', 'cols', { format: '#,0' }), { label: 'Day', role: 'cols', type: 'dateTime', format: 'dd-mmm-yy' }], rows = [{ p0: 'A', p1: 2, p2: '2026-05-01T00:00:00.000Z' }, { p0: 'B', p1: 3, p2: null }];
  const { view } = dataViewOf({ fields, rows }, { capabilities: table });
  assert.deepEqual(view.table.columns.map(c => [c.displayName, c.queryName, c.type.integer, c.type.dateTime, c.format]), [['Shop', 'f0.Shop', false, false, undefined], ['Sales', 'f1.Sales', true, false, '#,0'], ['Day', 'f2.Day', false, true, 'dd\\-MMM\\-yy']]);
  assert.deepEqual(view.table.rows, [['A', 2, new Date(2026, 4, 1).toISOString()], ['B', 3, null]], 'midnight in the data is midnight for the reader');
  assert.deepEqual(view.table.identity[0], { point: { 0: 'A', 2: '2026-05-01T00:00:00.000Z' } }, 'a click stands for the columns, not for the values');
  assert.equal(dataViewOf({ fields, rows, decimals: [1] }, { capabilities: table }).view.table.columns[1].type.integer, false, '2.0 is not a whole number');
});

test('a chart gets categories, series and the marked share', () => {
  const plain = dataViewOf({ fields: [text('Shop', 'cat'), number('Sales', 'val')], rows: [{ p0: 'A', p1: 2, part: { p1: 1 } }, { p0: 'B', p1: 3, part: null }] }, { capabilities: chart(), marked: true }).view.categorical;
  assert.deepEqual([plain.categories[0].values, plain.values[0].values, plain.values[0].highlights, plain.values[0].minLocal, plain.values[0].maxLocal], [['A', 'B'], [2, 3], [1, null], 2, 3]);
  const fields = [text('Shop', 'cat'), text('Year', 'leg'), number('Sales', 'val')], rows = [{ p0: 'A', p1: '2026', p2: 5 }, { p0: 'B', p1: '2025', p2: 7 }];
  const { view, series } = dataViewOf({ fields, rows }, { capabilities: chart(true) });
  assert.deepEqual(series.groups.map(g => [g.name, g.identity, g.values]), [['2025', { point: { 1: '2025' } }, [0]], ['2026', { point: { 1: '2026' } }, [1]]]);
  assert.deepEqual(view.categorical.values.map(v => [v.source.groupName, v.values]), [['2025', [null, 7]], ['2026', [5, null]]]);
});

test('a matrix gets its levels with their subtotals', () => {
  const capabilities = { dataViewMappings: [{ matrix: { rows: bind('row'), values: bind('val') } }] }, fields = [text('Region', 'row'), text('Shop', 'row'), number('Sales', 'val')];
  const { root } = dataViewOf({ fields, rows: [{ p0: 'N', p1: 'A', p2: 1 }, { p0: 'N', p1: 'B', p2: 2 }], levels: [{ open: [0], rows: [{ p0: 'N', p2: 3 }] }, { open: [], rows: [{ p2: 3 }] }] }, { capabilities }).view.matrix.rows;
  const [north, total] = root.children;
  assert.deepEqual([north.value, north.children.map(c => [c.value ?? 'subtotal', c.values[0].value]), total.isSubtotal, total.values[0].value], ['N', [['A', 1], ['B', 2], ['subtotal', 3]], true, 3]);
  assert.deepEqual(north.children[1].identity, { point: { 0: 'N', 1: 'B' } });
});

test('a visual that asks for one value gets it', () => {
  const one = (type, value) => dataViewOf({ fields: [{ role: 'html', label: 'Text', ...(type && { type }) }], rows: value === undefined ? [] : [{ p0: value, t0: String(value) }] }, { capabilities: { dataViewMappings: [{ conditions: [{ html: { max: 1 } }], single: { role: 'html' } }] } }).view.single;
  assert.deepEqual([one(null, '<b>7</b>'), one(null, 7), one(null, null), one(null, undefined)], [{ value: '<b>7</b>' }, { value: 7 }, { value: null }, { value: null }]);
});

test('settings: only those the visual declares, colours as Power BI writes them, never its saved filter', () => {
  const capabilities = { ...table, objects: { look: { properties: { color: { type: { fill: { solid: { color: true } } } }, size: { type: { numeric: true } } } }, general: { properties: { filter: { type: { filter: true } } } } } };
  const { objects } = dataViewOf({ fields: [], rows: [] }, { capabilities, o: { look: [{ color: '#FF0000', size: 3, other: 1 }], general: [{ filter: { table: 'Secret' } }], more: [{ x: 1 }] } }).view.metadata;
  assert.deepEqual(objects, { look: { color: { solid: { color: '#FF0000' } }, size: 3 } });
});

test('date formats of a model as .NET writes them', () => {
  assert.deepEqual(['mmm yyyy', 'dd/mm/yyyy hh:nn:ss', 'h:mm AM/PM', 'd', 'General Date', 'dd-mmm-yy'].map(netFormat), ['MMM yyyy', 'dd/MM/yyyy HH:mm:ss', 'h:mm tt', '%d', 'G', 'dd\\-MMM\\-yy']);
});

test('what a visual sends is checked: only values of the fields that split its rows', () => {
  const fields = [text('Shop', 'cat'), number('Sales', 'val'), { label: 'Day', role: 'cat', type: 'dateTime' }];
  assert.deepEqual(pointsFrom([{ 0: 'A' }, { 0: 'A' }, { 0: 'B' }], fields), [{ 0: 'A' }, { 0: 'B' }]);
  assert.deepEqual(pointsFrom([{ 1: 5 }, { 9: 'x' }, { constructor: 'x' }, { 0: { a: 1 } }, { 0: NaN }, null, 'x', { 0: 'x'.repeat(5000) }], fields), []);
  assert.deepEqual(pointsFrom([{ 0: 'A' }, { 0: 'A', 2: '2026-01-01T00:00:00.000Z' }], fields), [{ 0: 'A' }], 'all points have the same fields');
  for (const bad of [undefined, 'x', { length: 5 }]) assert.deepEqual(pointsFrom(bad, fields), []);
  assert.equal(pointsFrom(Array.from({ length: 5000 }, (_, i) => ({ 0: 'A' + i })), fields).length, 1000);

  const own = { target: { table: 'f0', column: 'Shop' }, operator: 'In', values: ['A'] };
  assert.deepEqual(choiceFrom(own, fields), { field: 0, choice: [['A']] });
  for (const bad of [null, {}, { ...own, target: { table: 'f1', column: 'Sales' } }, { ...own, target: { table: 'f7', column: 'x' } }, { ...own, target: { table: 'Staff', column: 'Salary' } }, { ...own, values: [{ x: 1 }] }, { ...own, operator: 'NotIn' }, { target: own.target, logicalOperator: 'Or', conditions: [{ operator: 'GreaterThanOrEqual', value: 1 }, { operator: 'LessThanOrEqual', value: 2 }] }, { target: own.target, conditions: [{ operator: 'Contains', value: 'x' }] }])
    assert.equal(choiceFrom(bad, fields), undefined, JSON.stringify(bad));
  const from = '2026-05-01T00:00:00.000Z', range = { field: 2, choice: { from, to: '2026-05-31T00:00:00.000Z' } };
  assert.deepEqual(choiceFrom(filterFrom(range.choice, 2, fields[2]), fields), range, 'a range comes back as it was sent');
});

test('a report with a custom visual: its code stays a file, and its fields are slicers of their own', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-custom-')), put = (file, value) => { const at = path.join(root, file); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(value)); };
  try {
    const model = { tables: [{ name: 'Staff', columns: [{ name: 'Name', dataType: 'string' }, { name: 'Team', dataType: 'string' }], measures: [{ name: 'Pay' }] }] };
    const column = Property => ({ field: { Column: { Expression: { SourceRef: { Entity: 'Staff' } }, Property } }, queryRef: 'Staff.' + Property }), pay = { field: { Measure: { Expression: { SourceRef: { Entity: 'Staff' } }, Property: 'Pay' } }, queryRef: 'Staff.Pay' };
    const visual = (name, visualType, more) => put(`definition/pages/p/visuals/${name}/visual.json`, { name, position: { x: 0, y: 0, width: 10, height: 10 }, visual: { visualType, query: { queryState: { cols: { projections: [column('Name'), column('Team'), pay] } } }, ...more } });
    const code = 'powerbi.visuals.plugins.pick1 = {}', pack = (guid, capabilities, more) => put(`CustomVisuals/${guid}/resources/${guid}.pbiviz.json`, { visual: { guid, displayName: 'Pick' }, capabilities, content: { js: code }, ...more });
    put('definition/report.json', {}); put('definition/pages/pages.json', { pageOrder: ['p'], activePageName: 'p' }); put('definition/pages/p/page.json', { name: 'p', displayName: 'P', width: 100, height: 100 });
    const rows = count => ({ dataViewMappings: [{ table: { rows: { ...bind('cols'), dataReductionAlgorithm: { top: { count } } } } }] });
    pack('pick1', { ...rows(1e6), objects: { general: { properties: { filter: { type: { filter: true } } } } } }); pack('small1', { ...rows(50), suppressDefaultTitle: true }); pack('liar1', rows(50), { visual: { guid: 'pick1' } });
    const saved = { Version: 2, From: [{ Name: 's', Entity: 'Staff', Type: 0 }], Where: [{ Condition: { In: { Expressions: [{ Column: { Expression: { SourceRef: { Source: 's' } }, Property: 'Team' } }], Values: [[{ Literal: { Value: "'North'" } }]] } } }] };
    visual('a', 'pick1', { objects: { general: [{ properties: { filter: { filter: saved } } }] } }); visual('b', 'small1'); visual('c', 'liar1'); visual('d', 'gone1');
    const { browser, server, packages } = loadDefinition(root, model), [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => browser.pages[0].visuals.find(v => v.id === id));
    assert.deepEqual([a.type, b.type, !!c.unsupported, !!d.unsupported], ['custom', 'custom', true, true], 'no code, or code that says it is another one');
    assert.deepEqual([a.custom.unnamed, b.custom.unnamed], [undefined, true], 'it says itself that it wants no automatic title');
    assert.deepEqual(a.custom.slicers, [{ key: 'p/a#0', field: 0, chosen: [] }, { key: 'p/a#1', field: 1, chosen: [['North']] }]);
    assert.deepEqual(b.slicers.filter(k => k.startsWith('p/a')), ['p/a#0', 'p/a#1']); assert.ok(!a.slicers.includes('p/a#0'), 'a visual does not filter itself');
    assert.deepEqual([server.p.a.limit, server.p.b.limit], [30_000, 50], 'as many rows as the visual asks for, up to what Power BI gives');
    assert.deepEqual(Object.keys(packages).sort(), ['pick1', 'small1']);
    assert.doesNotMatch(JSON.stringify(browser), /Staff|powerbi\.visuals|CustomVisuals/, 'neither names of the model nor the code');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('the frame of a custom visual has no way out, and other pages cannot be framed', async () => {
  const headers = await config(PHASE_PRODUCTION_BUILD).headers(), policy = source => Object.fromEntries(headers.find(h => h.source === source).headers.find(h => h.key === 'Content-Security-Policy').value.split('; ').map(p => [p.split(' ')[0], p.split(' ').slice(1).join(' ')]));
  const frame = policy('/visual.html');
  assert.equal(frame.sandbox, 'allow-scripts', 'an origin of its own: no cookies, no page around it, no windows, no downloads');
  assert.deepEqual([frame['default-src'], frame['form-action'], frame['base-uri'], frame['frame-ancestors'], frame['require-trusted-types-for'], frame['trusted-types']], ["'none'", "'none'", "'none'", "'self'", "'script'", 'default']);
  for (const [name, value] of Object.entries(frame)) if (/-src$/.test(name)) assert.match(value, /^('none'|'unsafe-inline'( 'unsafe-eval')?|data:( blob:)?)$/, `${name} names an address`);
  assert.equal(headers.at(-1).source, '/visual.html', 'the last rule wins');
  assert.equal(headers.at(-1).headers.find(h => h.key === 'Connection-Allowlist')?.value, '()', 'also no look-up of a name, which can carry data');
  assert.equal(policy('/:path*')['frame-ancestors'], "'none'"); assert.equal(policy('/:path*')['frame-src'], "'self'");
  assert.match(fs.readFileSync('src/visuals/Custom.jsx', 'utf8'), /sandbox="allow-scripts"/);
  for (const good of ['A.Report/CustomVisuals/x1/resources/x1.pbiviz.json']) assert.ok(PROJECT_FILE.test(good));
});

// The page runs here with stand-ins for the parts of a browser that make elements. Each gives back the name that it was asked for.
test('the page of a custom visual makes no link, and takes HTML only where the browser checks all of it at once', () => {
  const run = `class Node {} class Element extends Node { setHTML() {} setHTMLUnsafe() {} streamHTML() {} streamHTMLUnsafe() {} insertAdjacentHTML() {} get innerHTML() {} get outerHTML() {} }
    class CharacterData extends Node { afterHTML() {} streamAfterHTML() {} appendData() {} } class DocumentFragment extends Node { appendHTML() {} } class ShadowRoot extends DocumentFragment { get innerHTML() {} }
    class Document extends Node { static parseHTML() {} static parseHTMLUnsafe() {} createElement(tag) { return tag; } createElementNS(space, tag) { return tag; } write() {} writeln() {} } class HTMLDocument extends Document { write() {} }
    class DOMImplementation { createDocument(space, tag) { return tag; } createHTMLDocument() {} } class CustomElementRegistry { define() {} } class XSLTProcessor {} class RTCPeerConnection {}
    Object.assign(globalThis, { Node, Element, CharacterData, DocumentFragment, ShadowRoot, Document, HTMLDocument, DOMImplementation, CustomElementRegistry, XSLTProcessor, RTCPeerConnection, window: globalThis, addEventListener() {} });
    Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('not in this frame'); }, configurable: true });
    ${/<script>([\s\S]*)<\/script>/.exec(fs.readFileSync('public/visual.html', 'utf8'))[1]}
    ;({ page: new Document(), maker: new DOMImplementation(), gone: ['XSLTProcessor', 'RTCPeerConnection'].filter(n => n in globalThis), left: [Element, CharacterData, DocumentFragment, ShadowRoot, Document, HTMLDocument].flatMap(c => [...Object.getOwnPropertyNames(c), ...Object.getOwnPropertyNames(c.prototype)]).filter(n => /HTML|write/.test(n)).sort().join(' ') })`;
  const { page, maker, gone, left } = vm.runInNewContext(run);
  for (const tag of ['link', 'LINK', 'a:Link', 'iframe', 'object']) assert.deepEqual([page.createElement(tag), page.createElementNS('x', tag), maker.createDocument('x', tag)], Array(3).fill('x-not-here'), tag);
  let asked = 0;
  assert.equal(maker.createDocument('x', { toString: () => asked++ ? 'link' : 'div' }), 'div', 'the name is read once');
  assert.deepEqual([maker.createDocument(null, null), maker.createDocument('x', 'svg'), page.createElement('div')], [null, 'svg', 'div'], 'the rest is as before');
  assert.equal(left, 'innerHTML innerHTML insertAdjacentHTML outerHTML parseHTMLUnsafe setHTMLUnsafe'); assert.deepEqual([...gone], []);
});

test('a click takes the filters of the clicked visual along, but not one on a measure', () => {
  const bim = { model: { tables: [{ name: 'T', columns: [{ name: 'Region', dataType: 'string' }, { name: 'Year', dataType: 'int64' }], measures: [{ name: 'M' }] }] } }, region = { table: 'T', column: 'Region' }, year = { table: 'T', column: 'Year' };
  const list = { op: 'In', fields: [year], values: [[2026]] }, top = { op: 'Top', field: region, by: { measure: 'M' }, count: 2, descending: true }, measure = { op: 'Compare', field: { measure: 'M' }, sign: '>', value: 5 }, page = { op: 'In', fields: [year], values: [[2025]] };
  const clicked = { fields: [region, { measure: 'M' }], filters: [page], own: [list, top, measure], slicers: [] }, { filters, tests } = filtersDax(bim, conditions({ fields: [], filters: [], slicers: [] }, { cross: [{ query: clicked, points: [{ 0: 'North' }] }] }));
  assert.equal(filters.length, 3); assert.equal(filters[0], `TREATAS({"North"}, 'T'[Region])`); assert.equal(filters[1], `TREATAS({2026}, 'T'[Year])`); assert.match(filters[2], /^CALCULATETABLE\(TOPN\(2,/); assert.deepEqual(tests, []);
});

test('columns alone follow a slicer on a related table, and totals count only the rows that pass a filter on a measure', async () => {
  const bim = { model: { relationships: [{ fromTable: 'Sales', fromColumn: 'Shop', toTable: 'Shop', toColumn: 'Id' }], tables: [{ name: 'Sales', columns: [{ name: 'Shop', dataType: 'int64' }, { name: 'Note', dataType: 'string' }] }, { name: 'Shop', columns: [{ name: 'Id', dataType: 'int64' }, { name: 'City', dataType: 'string' }], measures: [{ name: 'M' }] }] } };
  const ask = async (type, fields, filters) => { const asked = []; await queryVisual({ engine: { bim, personal: false, as: () => ({ query: async dax => { asked.push(dax); return { rows: [] }; } }) }, cache: new Map(), who: { unrestricted: true } }, { type, fields, filters, slicers: [], bindings: [], sort: [], limit: 10, levels: [[]] }); return asked; };
  const city = { op: 'In', fields: [{ table: 'Shop', column: 'City' }], values: [['Pune']] }, note = { table: 'Sales', column: 'Note', role: 'Values' };
  assert.match((await ask('custom', [note], [city]))[0], /"n", COUNTROWS\('Sales'\)/);
  assert.doesNotMatch((await ask('custom', [note], []))[0], /COUNTROWS/, 'without a filter every value is there');
  assert.match((await ask('custom', [{ table: 'Shop', column: 'Id' }, note], [city]))[0], /"n", COUNTROWS\('Sales'\)/, 'from the many to the one, in any order');
  bim.model = { ...bim.model, relationships: [{ ...bim.model.relationships[0], isActive: false }] };
  assert.doesNotMatch((await ask('custom', [{ table: 'Shop', column: 'Id' }, note], [city]))[0], /COUNTROWS/, 'nothing connects these tables');
  const total = (await ask('tableEx', [note, { measure: 'M', role: 'Values' }], [{ op: 'Compare', field: { measure: 'M' }, sign: '>', value: 5 }])).find(q => /FILTER\(SUMMARIZECOLUMNS/.test(q) && !/TOPN/.test(q));
  assert.match(total ?? '', /\[z\] = 1/);
});
