// PBIR reading and DAX building. No server or report needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readModel } from '../src/engine/tmdl.mjs';
import { bodyOf, filesOf, jsonOf } from '../src/server/body.mjs';
import { loadDefinition, parseLiteral, readFilter, shade } from '../src/server/definition.mjs';
import { conditions, daxLiteral, filtersDax, formatValue, loadAnswers, queryVisual, rowsDax, pickOf } from '../src/server/query.mjs';
import { fill, pictureIn } from '../src/visuals/style.js';
import { PROJECT_FILE } from '../src/app/post.js';

test('literals and colours', () => {
  assert.deepEqual(["'it''s'", '12D', '-4L', 'true', 'null'].map(parseLiteral), ["it's", 12, -4, true, null]);
  assert.throws(() => parseLiteral('Foo()'));
  assert.equal(shade('#000000', 0.5), '#808080');
});

const bim = { model: { tables: [{ name: "It's", columns: [{ name: 'A]b', dataType: 'string' }, { name: 'n', dataType: 'int64' }, { name: 'Month', dataType: 'string', sortByColumn: 'n' }], measures: [{ name: 'M' }] }] } };
const field = column => ({ table: "It's", column });
const query = extra => ({ fields: [], bindings: [], sort: [], filters: [], slicers: [], off: [], limit: 1000, ...extra });
const active = (q, state) => filtersDax(bim, conditions(q, state)).filters;

test('values from the browser cannot break out of the DAX', () => {
  assert.equal(daxLiteral('"}, EVIL({"', 'string'), '"""}, EVIL({"""');
  assert.throws(() => daxLiteral('1); EVIL(', 'int64'));
  assert.throws(() => daxLiteral(Infinity, 'double'));
  assert.throws(() => daxLiteral('nonsense', 'dateTime'));
  const q = query({ slicers: [{ key: 's', fields: [field('A]b')], saved: [] }] });
  assert.deepEqual(active(q, { selections: { s: [['x"y']] } }), [`TREATAS({"x""y"}, 'It''s'[A]]b])`]);
  assert.deepEqual(active(q, { selections: { s: { contains: '") EVIL("' } } }), [`FILTER(ALL('It''s'[A]]b]), CONTAINSSTRING('It''s'[A]]b], """) EVIL("""))`]);
});

test('slicer: saved choice, viewer choice, range, cleared', () => {
  const q = query({ slicers: [{ key: 's', fields: [field('n')], saved: [{ op: 'In', fields: [field('n')], values: [[1]] }] }] });
  assert.deepEqual([{}, { s: [[2], [3]] }, { s: { from: 2 } }, { s: [] }].map(selections => active(q, { selections })),
    [["TREATAS({1}, 'It''s'[n])"], ["TREATAS({2, 3}, 'It''s'[n])"], ["FILTER(ALL('It''s'[n]), ('It''s'[n] >= 2))"], []]);
});

test('a clicked point filters, and a drillthrough page swaps its saved value for the one it was opened with', () => {
  const chart = query({ fields: [field('Month'), { measure: 'M' }] }), points = [{ 0: 'May' }];
  assert.deepEqual(active(query(), { cross: [{ query: chart, points }] }), ["TREATAS({\"May\"}, 'It''s'[Month])"]);
  assert.throws(() => conditions(query(), { cross: [{ query: chart, points: [{ 1: 5 }] }] }), /cannot be used/);
  const target = query({ filters: [{ op: 'In', fields: [field('Month')], values: [['Jan']], through: true }] });
  assert.deepEqual(active(target, {}), ["TREATAS({\"Jan\"}, 'It''s'[Month])"]);
  assert.deepEqual(active(target, { from: { query: chart, points } }), ["TREATAS({\"May\"}, 'It''s'[Month])"]);
});

test('a highlight counts for the values only, not for the rows, a Top N or a filter on a measure', () => {
  const chart = query({ fields: [field('Month')] }), marked = { cross: [{ query: chart, points: [{ 0: 'May' }] }] };
  const q = query({ fields: [field('A]b'), { measure: 'M' }], filters: [{ op: 'Top', field: field('A]b'), by: { measure: 'M' }, count: 3, descending: true }] }), may = "TREATAS({\"May\"}, 'It''s'[Month])";
  assert.equal(active(q, marked).length, 2); assert.match(active(q, marked)[1], /May/);
  assert.equal(active(q, { ...marked, highlight: true }).length, 1); assert.doesNotMatch(active(q, { ...marked, highlight: true })[0], /May/);
  assert.match(rowsDax(bim, q, { filters: [], tests: ['[M] > 5'], within: [may] }, [0]).dax, /SUMMARIZECOLUMNS\('It''s'\[A\]\]b\], "#p1", CALCULATE\(\[M\], KEEPFILTERS\(TREATAS\(\{"May"\}, 'It''s'\[Month\]\)\)\), "#z", IGNORE\(IF\(\[M\] > 5, 1, 0\)\)\)/);
});

test('an unknown filter stops the visual instead of being ignored', () => {
  const [f] = readFilter({ From: [{ Name: 's', Entity: "It's" }], Where: [{ Condition: { Comparison: {} } }] });
  assert.throws(() => active(query({ filters: [f] })), /not supported/);
});

test('a column sorts by its sort-by column', () => {
  const { dax, keys } = rowsDax(bim, query({ fields: [field('Month'), { measure: 'M' }] }), { filters: [], tests: [] }, [0]);
  assert.equal(dax, `EVALUATE TOPN(1001, SUMMARIZECOLUMNS('It''s'[Month], 'It''s'[n], "#p1", [M]), 'It''s'[n], ASC) ORDER BY 'It''s'[n] ASC`);
  assert.deepEqual(keys, ['p0', 'o0', 'p1']);
});

test('only the files a report needs are taken from a project', () => {
  for (const good of ['A.Report/definition.pbir', 'A.Report/definition/pages/p/page.json', 'A.Report/StaticResources/x.png', 'A.SemanticModel/.pbi/cache.abf']) assert.ok(PROJECT_FILE.test(good), good);
  for (const bad of ['A.pbip', '.git/config', 'A.SemanticModel/.pbi/localSettings.json', '/definition.pbir', 'A.Report/other.txt']) assert.ok(!PROJECT_FILE.test(bad), bad);
});

test('number formats', () => {
  assert.deepEqual([[6412, '#,0'], [0.913, '0%'], [1.5, '0.0"x"'], [null, '0'], [new Date(Date.UTC(2024, 0, 31)), 'yyyy-mm-dd'], [6412n, undefined], [6412, undefined]].map(([v, f]) => formatValue(v, f)),
    ['6,412', '91%', '1.5x', '', '2024-01-31', '6412', '6,412.00']);
  // A model or a formula can give a format of any length. A long one takes time to read, and nobody writes one.
  const start = performance.now();
  assert.deepEqual([formatValue(1.239, '[$'.repeat(50_000)), formatValue(new Date(Date.UTC(2024, 0, 31)), 'y'.repeat(2000)), formatValue(2, `"${'a'.repeat(900)}"0`)], ['1.24', '1/31/2024', 'a'.repeat(900) + '2']);
  assert.ok(performance.now() - start < 1000, `${(performance.now() - start).toFixed()} ms`);
});

test('a request stops at its limit, also when it does not say how large it is', async () => {
  const send = (size, headers = {}) => new Request('http://127.0.0.1/', { method: 'POST', duplex: 'half', headers: { 'Content-Type': 'application/json', ...headers }, body: new ReadableStream({ pull(out) { if (size <= 0) return out.close(); out.enqueue(new TextEncoder().encode('1'.repeat(Math.min(size, 1000)))); size -= 1000; } }) });
  const refused = e => e.status === 413 && e.constructor.name === 'UserError';
  assert.equal((await bodyOf(send(5000), 5000).arrayBuffer()).byteLength, 5000);
  await assert.rejects(bodyOf(send(5001), 5000).arrayBuffer(), refused);
  assert.throws(() => bodyOf(send(10, { 'Content-Length': '5001' }), 5000), refused);
  await assert.rejects(bodyOf(send(9000, { 'Content-Type': 'multipart/form-data; boundary=x' }), 5000).formData(), refused);
  await assert.rejects(jsonOf(send(9000), 5000), refused);
  const text = body => new Request('http://127.0.0.1/', { method: 'POST', body });
  assert.deepEqual([await jsonOf(text('{"a":1}')), await jsonOf(text('{')), await jsonOf(new Request('http://127.0.0.1/', { method: 'POST' }))], [{ a: 1 }, null, null]);
  // Every route reads its request this way.
  for (const file of fs.readdirSync('src/app/api', { recursive: true }).map(f => path.join('src/app/api', String(f))).filter(f => f.endsWith('route.js'))) assert.ok(!/request\.(json|text|arrayBuffer|formData|blob)\(/.test(fs.readFileSync(file, 'utf8')), file);
});

test('the files of a project arrive as they are, and reading them ends soon whatever is sent', async () => {
  const mark = '----x', part = (head, text = '') => `--${mark}\r\n${head}\r\n\r\n${text}\r\n`, name = n => `Content-Disposition: form-data; name="${n}"; filename="f"`;
  const send = (body, type = `multipart/form-data; boundary=${mark}`) => filesOf(new Request('http://x/', { method: 'POST', body, headers: { 'Content-Type': type } }), 30e6);
  // The same as the built-in reader gives, also for bytes that look like the end of a file.
  const form = new FormData(), files = [['Büro "A".Report/definition.pbir', '{}'], ['a/definition/leer.json', ''], ['a/.pbi/cache.abf', Buffer.from([0, 255, 13, 10, 45, 45, 13, 10, 13, 10])]];
  for (const [n, bytes] of files) form.append(n, new File([bytes], 'f'));
  const got = await filesOf(new Request('http://x/', { method: 'POST', body: form }), 1e6);
  assert.deepEqual(got.map(([n, bytes]) => [n, Buffer.from(bytes)]), files.map(([n, bytes]) => [n, Buffer.from(bytes)]));
  await assert.rejects(send(part(name('a')).repeat(20_001) + `--${mark}--`), /more than 20,000 files/);
  for (const bad of [`--${mark}\r\n` + 'a:\r\n'.repeat(5e6), part(name('a'.repeat(1e6))) + `--${mark}--`, part('a: b') + `--${mark}--`, part(name('a')), '', 'x']) await assert.rejects(send(bad), /could not be read/);
  await assert.rejects(send(part(name('a')) + `--${mark}--`, 'multipart/form-data'), /could not be read/);
  await assert.rejects(filesOf(new Request('http://x/', { method: 'POST', body: form }), 100, 'Too large.'), /Too large/);
});

test('packed copies of the project stay out of the Docker image', () => {
  assert.ok(fs.readFileSync('.dockerignore', 'utf8').split(/\r?\n/).includes('*.tgz'));
});

test('an address in the data is loaded as a picture only when the model says that the field holds pictures', async () => {
  const web = 'https://example.com/a.png', drawn = 'data:image/png;base64,AAAA';
  assert.deepEqual([pictureIn(web, undefined, 'r'), pictureIn(web, true, 'r'), pictureIn('https://example.com/pic?id=1', true, 'r'), pictureIn('http://example.com/a.png', true, 'r'), pictureIn(drawn, undefined, 'r'), pictureIn(5, true, 'r')], [undefined, web, 'https://example.com/pic?id=1', undefined, drawn, undefined]);
  assert.match(pictureIn('<svg/>', undefined, 'r'), /^data:image\/svg/);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-web-')), put = (file, value) => { const at = path.join(root, 'definition', file); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, typeof value === 'string' ? value : JSON.stringify(value)); };
  try {
    put('tables/Item.tmdl', "table Item\n\n\tmeasure Shown = MAX(Item[Photo])\n\t\tdataCategory: ImageUrl\n\n\tmeasure Words = MAX(Item[Link])\n\n\tcolumn Photo\n\t\tdataType: string\n\t\tdataCategory: ImageUrl\n\t\tsourceColumn: Photo\n\n\tcolumn Link\n\t\tdataType: string\n\t\tsourceColumn: Link\n\n\tpartition Item = m\n\t\tmode: import\n\t\tsource = #table({\"Photo\"}, {})\n");
    put('model.tmdl', 'model Model\n\tculture: en-US\n\nref table Item\n');
    const { bim } = readModel(root), of = kind => name => ({ field: { [kind]: { Expression: { SourceRef: { Entity: 'Item' } }, Property: name } }, queryRef: `Item.${name}` });
    put('report.json', {}); put('pages/pages.json', { pageOrder: ['p'], activePageName: 'p' }); put('pages/p/page.json', { name: 'p', displayName: 'P', width: 100, height: 100 });
    put('pages/p/visuals/v/visual.json', { name: 'v', position: { x: 0, y: 0, width: 10, height: 10 }, visual: { visualType: 'tableEx', query: { queryState: { Values: { projections: [...['Photo', 'Link'].map(of('Column')), ...['Shown', 'Words'].map(of('Measure'))] } } } } });
    assert.deepEqual(loadDefinition(root, bim.model).browser.pages[0].visuals[0].fields.map(f => !!f.image), [true, false, true, false]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a colour that comes from the data is only a colour, never an address', () => {
  const from = { $color: { $b: 0, row: true } }, rule = { $color: { $rules: [{ when: { op: 'Comparison', sign: 0, left: { $b: 1, row: true }, right: 1 }, then: { $b: 0, row: true } }] } }, of = (value, b0) => fill(value, {}, { b0, b1: 1 });
  for (const good of ['#abc', '#11AA22', '#11AA2280', 'Red', 'rgb(1, 2, 3)', 'rgba(1,2,3,.5)', 'hsl(120, 50%, 50%)']) assert.deepEqual([of(from, good), of(rule, good)], [good, good]);
  for (const bad of ['url(https://example.com/a.png)', 'red url(//example.com/a)', 'image-set("https://example.com/a.png" 1x)', 'var(--x)', '#fff;x', 5, null]) assert.deepEqual([of(from, bad), of(rule, bad)], [undefined, undefined], String(bad));

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-web-')), put = (file, value) => { const at = path.join(root, 'definition', file); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(value)); };
  try {
    const M = { Measure: { Expression: { SourceRef: { Entity: "It's" } }, Property: 'M' } }, field = { field: M, queryRef: 'M' };
    put('report.json', {}); put('pages/pages.json', { pageOrder: ['p'], activePageName: 'p' }); put('pages/p/page.json', { name: 'p', displayName: 'P', width: 100, height: 100 });
    put('pages/p/visuals/v/visual.json', { name: 'v', position: { x: 0, y: 0, width: 10, height: 10 }, visual: { visualType: 'tableEx', query: { queryState: { Values: { projections: [field] } } }, objects: { values: [{ properties: { backColor: { solid: { color: { expr: M } } } }, selector: { data: [{ dataViewWildcard: { matchingOption: 1 } }], metadata: 'M' } }] } } });
    const [visual] = loadDefinition(root, bim.model).browser.pages[0].visuals, colors = visual.o.values.map(e => e.backColor).filter(c => typeof c === 'object');
    assert.deepEqual(colors.map(c => Object.keys(c)), [['$color']]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('what a report still says about a field that a visual no longer has does nothing', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-web-')), put = (file, value) => { const at = path.join(root, 'definition', file); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(value)); };
  try {
    const of = name => ({ field: { Measure: { Expression: { SourceRef: { Entity: 'T' } }, Property: name } }, queryRef: 'T.' + name }), label = (metadata, name) => ({ properties: { value: { expr: of(name).field } }, selector: { data: [{ dataViewWildcard: { matchingOption: 0 } }], metadata, id: 'field-1' } });
    put('report.json', {}); put('pages/pages.json', { pageOrder: ['p'], activePageName: 'p' }); put('pages/p/page.json', { name: 'p', displayName: 'P', width: 100, height: 100 });
    put('pages/p/visuals/v/visual.json', { name: 'v', position: { x: 0, y: 0, width: 10, height: 10 }, visual: { visualType: 'cardVisual', query: { queryState: { Data: { projections: [of('Here')] } } }, objects: { referenceLabel: [label('T.Gone', 'Costly'), label('T.Here', 'Small')] } } });
    const { browser, server } = loadDefinition(root, { tables: [] }), labels = browser.pages[0].visuals[0].o.referenceLabel.filter(e => e.value !== undefined);
    assert.deepEqual(labels.map(e => e.col), [0]);
    const asked = JSON.stringify(server); assert.match(asked, /Small/); assert.doesNotMatch(asked, /Costly/); // and its measure is not calculated
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a decomposition tree opens as Desktop saved it, and a page without its own colour takes that of the theme', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-tree-')), put = (file, value) => { const at = path.join(root, 'definition', file); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(value)); };
  try {
    const of = (name, active) => ({ field: { Column: { Expression: { SourceRef: { Entity: 'T' } }, Property: name } }, queryRef: 'T.' + name, active }), level = (name, more) => ({ queryRefs: ['T.' + name], isCollapsed: true, ...more }), pin = { isPinned: true };
    const tree = (name, expansionStates) => put(`pages/p/visuals/${name}/visual.json`, { name, position: { x: 0, y: 0, width: 10, height: 10 }, visual: { visualType: 'decompositionTreeVisual', query: { queryState: { Analyze: { projections: [{ field: { Measure: { Expression: { SourceRef: { Entity: 'T' } }, Property: 'M' } }, queryRef: 'M' }] }, ExplainBy: { projections: [of('A', true), of('B', true), of('C', false)] } } }, expansionStates } });
    const color = (value, transparency) => [{ properties: { color: { solid: { color: { expr: { Literal: { Value: `'${value}'` } } } } }, transparency: { expr: { Literal: { Value: transparency } } } } }];
    put('report.json', { themeCollection: { baseTheme: { name: 'Fluent2-CY26SU10', type: 'SharedResources' } } }); put('pages/pages.json', { pageOrder: ['p', 'own'], activePageName: 'p' }); put('pages/p/page.json', { name: 'p', displayName: 'P', width: 100, height: 100 });
    put('pages/own/page.json', { name: 'own', displayName: 'Own', width: 100, height: 100, objects: { background: color('#FF0000', '0D') } }); fs.mkdirSync(path.join(root, 'definition/pages/own/visuals'));
    tree('saved', [{ roles: ['ExplainBy'], levels: [level('B', { ...pin, isLocked: true }), level('A', { ...pin, AIInformation: { method: 'MinSplit' } }), level('C')], root: { children: [{ identityValues: [{ Literal: { Value: "'it''s'" } }], isToggled: true, children: [{ identityValues: [{ Literal: { Value: '5L' } }], isToggled: true }] }] } }]); tree('plain');
    const { pages } = loadDefinition(root, bim.model).browser, trees = Object.fromEntries(pages[0].visuals.map(v => [v.id, v.tree]));
    assert.deepEqual(trees, { saved: { levels: [{ field: 2, locked: true }, { ai: 'low' }], path: [{ field: 2, value: "it's" }, { field: 1, value: 5 }] }, plain: { levels: [{ field: 1 }], path: [] } });
    assert.deepEqual(pages.map(p => p.background), ['#f7f7f7', '#FF0000']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a question ends when nobody waits for it any more, and not before', async () => {
  const asked = [], engine = { bim, personal: false, as: () => ({ query: (dax, options) => new Promise((ok, no) => { asked.push({ ...options, ok }); options.signal?.addEventListener('abort', () => no(new Error('Cancelled'))); }) }) };
  const report = { engine, cache: new Map(), who: { unrestricted: true } }, visual = query({ fields: [{ measure: 'M' }] }), gone = [new AbortController(), new AbortController()];
  const ask = (by, signal) => queryVisual({ ...report, by, signal }, visual).then(() => 'answer', e => e.message);
  const both = ['ana', 'ben'].map((by, i) => ask(by, gone[i].signal));
  await new Promise(setImmediate);
  assert.equal(asked.length, 1); assert.deepEqual([...asked[0].by], ['ana', 'ben']);
  gone[0].abort(); assert.equal(asked[0].signal.aborted, false);
  gone[1].abort(); assert.equal(asked[0].signal.aborted, true);
  assert.deepEqual(await Promise.all(both), ['Cancelled', 'Cancelled']);
  // The next person asks again, and one without a signal always gets the answer.
  const again = ask('cleo'), third = new AbortController(), short = ask('dora', third.signal);
  await new Promise(setImmediate);
  third.abort(); assert.equal(asked[1].signal.aborted, false);
  asked[1].ok({ rows: [[1]] });
  assert.deepEqual([await again, await short, asked.length], ['answer', 'answer', 2]);
  assert.match(await ask('eli', AbortSignal.abort()) , /answer|Cancelled/);
});

test('the questions of one person take a limited amount of memory, and those of other people go on', async () => {
  const { questionOf } = await import('../src/server/body.mjs'), ends = [], none = async () => {}, send = body => new Request('http://127.0.0.1/', { method: 'POST', body });
  const ask = (person, size, work = () => new Promise(end => ends.push(end))) => questionOf(send(JSON.stringify('x'.repeat(size - 2))), person, work).then(() => 'answer', e => e.code ?? e.status);
  let refused = 0;
  const crowd = Array.from({ length: 100 }, () => ask('ana', 5e5).then(said => { if (said === 'BUSY') refused++; }));
  while (ends.length + refused < 100) await new Promise(setImmediate);
  assert.ok(ends.length >= 10 && ends.length <= 50, `${ends.length} questions of 500 KB at the same time`);
  assert.deepEqual([await ask('ben', 100, none), await ask('ana', 5e5, none)], ['answer', 'BUSY']);
  for (const end of ends) end();
  await Promise.all(crowd);
  assert.deepEqual([await ask('ana', 5e5, none), await ask('ana', 5e5 + 1, none)], ['answer', 413]);
  const broken = new Request('http://127.0.0.1/', { method: 'POST', duplex: 'half', body: new ReadableStream({ pull(out) { out.error(Object.assign(new Error('the browser is gone'), { code: 'ECONNRESET' })); } }) });
  assert.deepEqual(await Promise.all([send('{"a":1}'), send('{'), broken].map(request => questionOf(request, 'ana', async question => question))), [{ a: 1 }, null, null]);
});

test('the texts of many rows are made in pieces, so that nobody else waits for them', async () => {
  const rows = Array.from({ length: 2000 }, (_, i) => Array.from({ length: 10 }, (_, k) => i + k / 7)), engine = { bim, personal: false, as: () => ({ query: async dax => ({ rows: /M9/.test(dax) ? rows : [[1]] }) }) };
  const large = query({ fields: Array.from({ length: 10 }, (_, i) => ({ measure: 'M' + i, format: '#,0.00' })), limit: 2000 }), small = query({ fields: [{ measure: 'M' }] }), done = [];
  const ask = (visual, by) => queryVisual({ engine, cache: new Map(), who: { unrestricted: true }, by }, visual).then(answer => { done.push(by); return answer; });
  let last = performance.now(), longest = 0, on = true;
  const start = last, look = () => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; if (on) setImmediate(look); };
  try {
    look();
    const [answer] = await Promise.all([ask(large, 'ana'), ask(large, 'ana'), ask(large, 'ana'), ask(small, 'ben')]), all = performance.now() - start;
    look();
    assert.deepEqual([answer.rows.length, answer.rows[1999].t0, answer.rows[1999].t1, answer.rows[0].p9], [2000, '1,999.00', '1,999.14', 9 / 7]);
    assert.equal(done[0], 'ben');
    assert.ok(longest < all / 4, `nothing else happened for ${longest.toFixed()} of ${all.toFixed()} ms`);
  } finally { on = false; }
});

test('long work for one person lets others through, also when their request needs many steps', async () => {
  const { pause } = await import('../src/server/limits.mjs'), busy = ms => { for (const end = performance.now() + ms; performance.now() < end;); };
  let pieces = 0;
  const work = (async () => { for (; pieces < 25; pieces++) { await pause('ana'); busy(40); } })();
  await new Promise(setImmediate);
  const before = pieces;
  for (let step = 0; step < 15; step++) await new Promise(setImmediate);
  assert.ok(pieces - before <= 3, `${pieces - before} pieces of work in the meantime`);
  await work;
});

test('the large pages of one person are made one after the other, and one that hangs does not hold up the rest', async () => {
  const { afterSent } = await import('../src/server/limits.mjs'), made = [], page = (person, name, most) => { let sent; afterSent(person, done => { sent = done; }, most).then(() => made.push(name)); return sent; }, wait = ms => new Promise(r => setTimeout(r, ms)), until = async n => { for (let i = 0; made.length < n && i < 500; i++) await wait(10); };
  const first = page('ana', 'a1'), second = page('ana', 'a2', 1000), gone = page('ana', 'a3'), last = page('ana', 'a4');
  page('ben', 'b1');
  gone(); // this reader left before the page was made
  await until(2); await wait(50); assert.deepEqual(made, ['a1', 'b1']);
  first(); await until(3); assert.deepEqual(made, ['a1', 'b1', 'a2']);
  await until(5); assert.deepEqual(made, ['a1', 'b1', 'a2', 'a3', 'a4']);
  second(); last();
});

test('many measures that each pick another one are looked at in pieces', async () => {
  const names = Array.from({ length: 600 }, (_, i) => 'M' + i), choice = { table: 'P', column: 'N' }, picks = { model: { tables: [{ name: 'P', columns: [{ name: 'N', dataType: 'int64' }] }, { name: 'T', measures: names.map(name => ({ name, expression: `SWITCH(SELECTEDVALUE(P[N], 1), ${names.map((n, i) => `${i}, [${n}]`).join(', ')})` })) }] } };
  const visual = query({ fields: names.map(measure => ({ measure })), filters: names.map(() => ({ op: 'In', fields: [choice], values: [[1]] })) }), engine = { bim: picks, personal: false, as: () => ({ query: async dax => ({ rows: [[/"v"/.test(dax) ? 1n : 5]] }) }) };
  const start = performance.now();
  let last = start, longest = 0, on = true;
  const look = () => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; if (on) setImmediate(look); };
  try {
    look();
    assert.equal((await queryVisual({ engine, cache: new Map(), who: { unrestricted: true }, by: 'ana' }, visual)).rows[0].p0, 5);
    look();
    assert.ok(longest < (performance.now() - start) / 2, `nothing else happened for ${longest.toFixed()} of ${(performance.now() - start).toFixed()} ms`);
  } finally { on = false; }
});

test('a visual with more data than anybody can look at is refused, and the rest of it is not calculated', async () => {
  const jobs = [], engine = { bim, personal: false, as: () => ({ query: (dax, { signal }) => new Promise((ok, no) => { const job = { ok }; jobs.push(job); signal.addEventListener('abort', () => { job.gone = true; no(new Error('Cancelled')); }); }) }) };
  const ask = bindings => queryVisual({ engine, cache: new Map(), who: { unrestricted: true }, by: 'ana' }, query({ fields: [{ measure: 'M' }], bindings: Array.from({ length: bindings }, (_, i) => ({ measure: 'B' + i })) })).then(() => 'answer', e => e.code ?? e.message);
  const rounds = async () => { for (let i = 0; i < 2000; i++) await new Promise(setImmediate); }; // on a slow computer the work of a person pauses for some rounds
  const large = { rows: [['x'.repeat(10e6)]] }, give = async () => { let given = 0; for (const job of jobs.splice(0)) if (!job.gone) { job.ok(large); given++; await rounds(); } return given; };
  const asked = ask(50);
  await rounds();
  assert.equal(jobs.length, 51);
  const given = await give();
  assert.deepEqual([await asked, given < 15], ['LARGE', true], `${given} answers of 20 MB`);
  // What it took is given back.
  const next = ask(5);
  await rounds();
  assert.deepEqual([await give(), await next], [6, 'answer']);
});

test('answers take a limited amount of memory and disk, and what people use stays', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-answers-')), file = name => path.join(dir, name), megabyte = 'x'.repeat(500_000), asked = [], visual = query({ fields: [{ measure: 'M' }], slicers: [{ key: 's', fields: [field('n')], saved: [] }] });
  const report = (wait, more) => ({ engine: { bim, personal: false, as: () => ({ query: async dax => { asked.push(dax); if (wait) await new Promise(r => setTimeout(r, wait)); return { rows: [[megabyte]] }; } }) }, cache: new Map(), who: { unrestricted: true }, ...more });
  const ask = (r, n) => queryVisual(r, visual, { selections: { s: [[n]] } }), again = async (r, n) => { const before = asked.length; await ask(r, n); return asked.length > before; };
  try {
    const quick = report(0);
    for (let n = 0; n <= 100; n++) { await ask(quick, n); await ask(quick, 0); } // everyone sees number 0, the first page
    assert.ok(quick.cache.size > 20 && quick.cache.size <= 32, `${quick.cache.size} answers of 1 MB`);
    assert.deepEqual([await again(quick, 0), await again(quick, 100), await again(quick, 1)], [false, false, true]);
    fs.writeFileSync(file('small'), ''); fs.writeFileSync(file('full'), Buffer.alloc(33e6, '\n'));
    await Promise.all(['small', 'full'].map(name => ask(report(450, { answers: file(name) }), 1)));
    await new Promise(setImmediate);
    assert.deepEqual([fs.statSync(file('small')).size > 5e5, fs.statSync(file('full')).size], [true, 33e6]);
    fs.writeFileSync(file('many'), Array.from({ length: 50 }, (_, i) => JSON.stringify({ dax: 'q' + i, rows: [[megabyte]] })).join('\n'));
    const kept = [...loadAnswers(file('many')).keys()];
    assert.ok(kept.length <= 32 && kept.at(-1) === 'q49', `${kept.length} kept`);
    fs.writeFileSync(file('huge'), ''); fs.truncateSync(file('huge'), 65e6);
    assert.deepEqual([loadAnswers(file('huge')).size, fs.existsSync(file('huge'))], [0, false]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the words of a role are read in any case, as Power BI does', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-words-')), put = (file, value) => { const at = path.join(root, 'definition', file); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, value); };
  const roles = role => { put('roles/R.tmdl', role); return readModel(root).bim.model; };
  try {
    put('model.tmdl', 'model Model\n\tculture: en-US\n');
    for (const t of ['A', 'B']) put(`tables/${t}.tmdl`, `table ${t}\n\n\tcolumn Key\n\t\tdataType: string\n\t\tsourceColumn: Key\n\n\tpartition ${t} = m\n\t\tmode: import\n\t\tsource =\n\t\t\t\tlet\n\t\t\t\t    Role = 1,\n\t\t\t\t    IsActive = Role\n\t\t\t\tin\n\t\t\t\t    IsActive\n`);
    put('relationships.tmdl', 'Relationship r\n\tFromColumn: A.Key\n\tToColumn: B.Key\n');
    const usual = roles('role R\n\tmodelPermission: read\n\n\ttablePermission B = [Key] = "x"\n');
    assert.deepEqual(usual.roles, [{ name: 'R', modelPermission: 'read', tablePermissions: [{ name: 'B', filterExpression: '[Key] = "x"' }] }]);
    assert.deepEqual(usual.relationships.map(r => [r.fromTable, r.fromColumn, r.toTable, r.toColumn]), [['A', 'Key', 'B', 'Key']]);
    assert.deepEqual(roles('\uFEFFROLE R\n\tModelPermission: read\n\n\tTablePermission B = [Key] = "x"\n'), usual);
    assert.match(readModel(root).sources.tables.A.expression, /Role = 1,\n\s+IsActive = Role/, 'Power Query text stays as it is');
    for (const hidden of ['\tTablePermission B\n\t\tMetadataPermission: none\n', '\ttablepermission B\n\t\tcolumnpermission Key = none\n']) assert.throws(() => roles('Role R\n\tmodelPermission: read\n\n' + hidden), /Object-level security/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a relationship, a mode and a role are read as Power BI reads them, or the model is refused', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-links-')), put = (file, value) => { const at = path.join(root, 'definition', file); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, value); };
  const ends = '\tfromColumn: A.Key\n\ttoColumn: B.Key\n', read = role => 'role R\n\tmodelPermission: read\n' + (role ?? '');
  const model = (link, { settings = '', mode = '\t\tmode: import\n', more = '', role = read() } = {}) => {
    put('model.tmdl', `model Model\n\tculture: en-US\n${settings}`);
    for (const t of ['A', 'B']) put(`tables/${t}.tmdl`, `table ${t}\n${t === 'A' ? more : ''}\n\tcolumn Key\n\t\tdataType: string\n\t\tsourceColumn: Key\n\n\tpartition ${t} = m\n${mode}\t\tsource = 1\n`);
    put('relationships.tmdl', `relationship r\n${link}`); put('roles/R.tmdl', role);
    return readModel(root);
  };
  const link = (lines, column = ends) => model(lines + column).bim.model.relationships[0];
  try {
    for (const off of ['isActive: false', 'isActive: False', 'ISACTIVE: FALSE']) assert.equal(link(`\t${off}\n`).isActive, false, off);
    for (const on of ['', '\tisActive\n', '\tIsActive: True\n']) assert.equal(link(on).isActive, true, on);
    assert.deepEqual([link('\tcrossFilteringBehavior: BothDirections\n').crossFilteringBehavior, link('\tToCardinality: Many\n').toCardinality, model('\tJOINONDATEBEHAVIOR: DatePartOnly\n' + ends).sources.dateJoins], ['bothDirections', 'many', [['A', 'Key']]]);
    for (const odd of ['isActive: no', 'crossFilteringBehavior: automatic', 'securityFilteringBehavior: some', 'joinOnDateBehavior: never']) assert.throws(() => link(`\t${odd}\n`), /setting that is not supported/, odd);
    // Names count in any case too. One that is not there is a relationship less, and then a role filters less.
    const { fromTable, fromColumn } = link('', '\tfromColumn: a.KEY\n\ttoColumn: B.Key\n');
    assert.deepEqual([fromTable, fromColumn], ['A', 'Key']);
    for (const gone of ['C.Key', 'A.Other']) assert.throws(() => link('', `\tfromColumn: ${gone}\n\ttoColumn: B.Key\n`), new RegExp(gone.replace('.', '\\[') + '\\]'));
    assert.throws(() => model(ends, { settings: '\tDEFAULTMODE: DirectQuery\n', mode: '' }), /Only Import mode/);
    assert.throws(() => model(ends, { mode: '\t\tMODE: directQuery\n' }), /Only Import mode/);
    model(ends, { mode: '\t\tmode: Import\n' });
    assert.throws(() => model(ends, { more: '\n\tCALCULATIONGROUP\n\t\tprecedence: 1\n\n\t\tcalculationItem X = 1\n' }), /Calculation groups/);
    assert.deepEqual(model(ends, { role: read('\n\ttablePermission b = [Key] = "x"\n').replace('read', 'Read') }).bim.model.roles, [{ name: 'R', modelPermission: 'read', tablePermissions: [{ name: 'B', filterExpression: '[Key] = "x"' }] }]);
    assert.throws(() => model(ends, { role: read('\n\ttablePermission B = [Key] = "x"\n') + '\nrole r\n\tmodelPermission: read\n' }), /twice/);
    assert.throws(() => model(ends, { role: read('\n\ttablePermission B = [Key] = "x"\n\n\ttablePermission b = TRUE()\n') }), /twice/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a measure that only picks another one is calculated for the chosen one alone', async () => {
  const model = (expression, relationships = []) => ({ model: { relationships, tables: [
    { name: 'Metric', columns: [{ name: 'No', dataType: 'int64' }] }, { name: 'Sales', columns: [{ name: 'Month', dataType: 'string' }], measures: [{ name: 'Pick', expression }, { name: 'Units', expression: '1' }, { name: 'Cost, all', expression: '2' }] },
  ] } });
  const plain = "SWITCH(SELECTEDVALUE('Metric'[No], 1),\n 1, [Units],\n 2, [Cost, all])";
  assert.deepEqual(pickOf(model(plain), 'Pick').branch, ['[Units]', '[Cost, all]']);
  assert.equal(pickOf(model(plain), 'Pick').dax, "SWITCH(SELECTEDVALUE('Metric'[No], 1), 1, 0, 2, 1)");
  assert.deepEqual(pickOf(model(plain.replace(/\)$/, ', BLANK())')), 'Pick').branch, ['[Units]', '[Cost, all]']);
  // Everything else goes the usual way: a table with a relationship, a calculation in a branch, a name written another way.
  assert.equal(pickOf(model(plain, [{ fromTable: 'Sales', toTable: 'Metric' }]), 'Pick'), null);
  for (const other of [plain.replace('[Units]', '[Units] * 2'), plain.replace("'Metric'", "'metric'"), plain + ' + 1', plain.replace(/\)$/, ', 0)'), plain.replace(/\)$/, ',)'), plain.replace('1, [Units],', '1 [Units],,'), 'SUM(Sales[Month])']) assert.equal(pickOf(model(other), 'Pick'), null, other);
  // Also a very long text is only read once from its start to its end.
  for (const long of ['a', '[', "'", '"', '1', '1,[Units],'].map(part => `SWITCH(SELECTEDVALUE('Metric'[No], 1), 1, ${part.repeat(50_000)})`)) {
    const start = performance.now();
    assert.equal(pickOf(model(long), 'Pick'), null);
    const took = performance.now() - start;
    assert.ok(took < 500, `${long.slice(43, 60)}: ${took.toFixed(0)} ms`);
  }

  const ask = async (fields, filters = []) => {
    const asked = [], engine = { bim: model(plain), personal: false, as: () => ({ query: async dax => { asked.push(dax); return { rows: /SWITCH/.test(dax) ? [[1n]] : [] }; } }) };
    await queryVisual({ engine, cache: new Map(), who: { unrestricted: true } }, { type: 'barChart', fields, filters, slicers: [], bindings: [], sort: [], limit: 10 });
    return asked;
  };
  const chart = [{ table: 'Sales', column: 'Month', role: 'Category' }, { measure: 'Pick', role: 'Y' }], chosen = { op: 'In', fields: [{ table: 'Metric', column: 'No' }], values: [[2]] };
  const [first, second] = await ask(chart, [chosen]);
  assert.match(first, /SWITCH\(.*TREATAS\(\{2\}, 'Metric'\[No\]\)/s);
  assert.match(second, /"p1", \[Cost, all\]/);
  assert.match((await ask([{ table: 'Metric', column: 'No', role: 'Category' }, chart[1]])).join(), /"p1", \[Pick\]/); // here every bar has its own choice
});

test('a question about a very large model is put together at once', () => {
  const size = 20_000, all = Array.from({ length: size }, (_, i) => i), from = size - 300, none = { filters: [], tests: [] };
  const large = { model: { tables: all.map(i => ({ name: `T${i}`, columns: [{ name: 'A', dataType: 'int64' }], measures: [{ name: `M${i}`, expression: '1' }] })), relationships: all.slice(1).map(i => ({ fromTable: `T${i - 1}`, toTable: `T${i}` })) } };
  const columns = all.slice(from).reverse().map(i => ({ table: `T${i}`, column: 'A' })), quick = (what, work) => { const start = performance.now(), result = work(), took = performance.now() - start; assert.ok(took < 500, `${what}: ${took.toFixed()} ms`); return result; };
  assert.equal(quick('1,000 measures', () => rowsDax(large, query({ fields: all.slice(-1000).map(i => ({ measure: `M${i}` })) }), none, [])).values.length, 1000);
  assert.match(quick('a filter of 50,000 values', () => filtersDax(large, [{ op: 'In', fields: [columns[0]], values: all.concat(all, all).slice(0, 50_000).map(i => [i]) }])).filters[0], /^TREATAS\(\{0, 1, .*\}, 'T19999'\[A\]\)$/);
  // The one table that leads to all the others, also when it is the last of them.
  assert.match(quick('300 tables in a row', () => rowsDax(large, query({ fields: columns }), { filters: ['x'], tests: [] }, columns.map((_, i) => i))).dax, new RegExp(`"n", COUNTROWS\\('T${from}'\\)`));
});

test('all visuals of a page share its filters, and a visual has a limited number of fields, filters and rules', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-many-')), put = (file, value) => { const at = path.join(root, 'definition', file); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(value)); };
  try {
    const entity = { Expression: { SourceRef: { Entity: "It's" } } }, M = { Measure: { ...entity, Property: 'M' } }, only = value => ({ filter: { From: [{ Name: 'i', Entity: "It's" }], Where: [{ Condition: { In: { Expressions: [{ Column: { ...entity, Property: 'n' } }], Values: [[{ Literal: { Value: `${value}L` } }]] } } }] } });
    const visual = (name, fields, more) => put(`pages/p/visuals/${name}/visual.json`, { name, position: { x: 0, y: 0, width: 10, height: 10 }, visual: { visualType: 'tableEx', query: { queryState: { Values: { projections: Array(fields).fill({ field: M, queryRef: 'M' }) } } } }, ...more });
    const page = filters => put('pages/p/page.json', { name: 'p', displayName: 'Sales', width: 100, height: 100, filterConfig: { filters: Array(filters).fill(only(1)) } }), load = () => loadDefinition(root, bim.model).server.p;
    put('report.json', {}); put('pages/pages.json', { pageOrder: ['p'], activePageName: 'p' });
    page(1000); visual('a', 1000, { filterConfig: { filters: [only(2)] } }); visual('b', 1);
    const { a, b } = load();
    assert.deepEqual([a.fields.length, a.filters.length, a.filters === b.filters], [1000, 1000, true]);
    assert.deepEqual(active(a), ["TREATAS({1}, 'It''s'[n])", "TREATAS({2}, 'It''s'[n])"]);
    const refused = e => e.code === 'SEMANTIC' && /page "Sales".* 1,000/.test(e.message);
    visual('b', 1001); assert.throws(load, refused);
    visual('b', 1); page(1001); assert.throws(load, refused);
    // The totals of a matrix are a grouping for every level of its rows, and each of them goes through all fields.
    const matrix = rows => visual('b', 1, { visual: { visualType: 'pivotTable', query: { queryState: { Rows: { projections: Array(rows).fill({ field: { Column: { ...entity, Property: 'n' } }, queryRef: 'n' }) } } } } });
    page(1); matrix(100); assert.equal(load().b.levels.length, 100);
    matrix(1000); assert.throws(load, refused);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
