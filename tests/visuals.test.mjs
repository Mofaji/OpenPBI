// The drawing rules, checked against values read from pictures of Power BI Desktop, and the choices of slicers.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { conditions, filtersDax } from '../src/server/query.mjs';
import { readChoice, subtotals } from '../src/server/definition.mjs';
import { airOf, apart, dateTicks, forecastOf, isLow, niceRange, placeLabel, sideward, statistic, telling, ticksIn, trendOf, unitOf, upward } from '../src/visuals/axis.js';
import { ownFiles } from '../src/app/r/[id]/cover.js';
import { branches, day, dayEnd, dayStart, dayText, period, starts, toggle } from '../src/visuals/choice.js';
import { display, fill, font, hues, pick, pictureIn, resource, shorten, takesTurns, wordless, wrap } from '../src/visuals/style.js';
import { barOf, best, layout, open, remove, resolve, split, start, swap } from '../src/visuals/tree.js';

// The visuals themselves, drawn as text. Without a browser every letter is 10 pixels wide, and only some fonts have the heights that they have in one. "Real" is as wide and as high as Segoe UI.
register('./jsx.mjs', import.meta.url);
const HIGH = { DIN: [0.8275, 0.2], Letters: [1.079, 0.251], Real: [1.079, 0.251] };
const WIDE = new Map(Object.entries({ 217: ',.', 242: 'il', 274: ' ', 302: '()', 313: 'f', 339: 't', 348: 'r', 357: 'J', 424: 's', 459: 'x', 462: 'c', 471: 'L', 479: 'v', 484: 'y', 488: 'F', 497: 'k', 509: 'a', 523: 'e', 524: 'T', 531: 'S', 539: '0123456789', 560: 'P', 566: 'hnu', 573: 'B', 580: 'K', 586: 'o', 588: 'pb', 589: 'dg', 598: 'R', 619: 'C', 645: 'A', 701: 'D', 710: 'H', 723: 'w', 733: '…', 748: 'N', 754: 'O', 818: '%', 861: 'm', 898: 'M', 934: 'W' }).flatMap(([wide, letters]) => [...letters].map(l => [l, wide / 1000])));
globalThis.document = { createElement: () => { const context = { measureText(t) { const [, size, family] = /([\d.]+)px "?(\w+)/.exec(this.font) ?? [], [up, down] = HIGH[family] ?? []; return { width: family === 'Real' ? [...String(t)].reduce((sum, l) => sum + (WIDE.get(l) ?? assert.fail(`no width for the letter ${l}`)) * size * (/^700/.test(this.font) ? 1.067 : 1), 0) : 10 * String(t).length, ...(up && { fontBoundingBoxAscent: up * size, fontBoundingBoxDescent: down * size }) }; } }; return { getContext: () => context }; } };
const drawn = Object.assign({}, ...await Promise.all(['Cards', 'Cartesian', 'Parts', 'Slicers', 'Tables', 'Tree'].map(name => import(`../src/visuals/${name}.jsx`)))), look = { dataColors: ['#118DFF', '#12239E'], text: {} };
const draw = (name, data, { o = {}, v, ui, ...props } = {}) => renderToStaticMarkup(createElement(drawn[name], { v: { id: 'v', o, ...v }, o: fill(o, data), raw: o, data, theme: look, area: { width: 320, height: 300 }, ui: { isOn: () => true, isPicked: () => false, memo: {}, spots: new Map(), tip() {}, menu() {}, ...ui }, ...props }));

test('an axis ends and steps where Desktop ends and steps', () => {
  // [lowest and highest value, length in pixels, upright?, range in Desktop, values shown in Desktop]
  for (const [data, length, up, range, shown] of [
    [[2820848, 4865804], 201, true, [2.5e6, 5e6]],                                    // a line far from zero does not start at zero
    [[0.1041111, 0.234792], 180, true, [0.1, 0.24]],
    [[33.71439, 53.08242], 192, true, [30, 55]],
    [[208, 235], 131, true, [200, 240]],
    [[0, 57e6], 81, true, [0, 60e6], [0, 50e6]],
    [[0, 6.2e6], 81, true, [0, 8e6], [0, 5e6]],
    [[0, 64.28e6], 265, false, [0, 80e6], [0, 50e6]],
    [[0, 48], 388, true, [0, 50], [0, 10, 20, 30, 40, 50]],
    [[1.31, 8.26], 580, false, [1, 9], [2, 4, 6, 8]],
    [[17, 91], 455, false, [0, 100], [0, 50, 100]],
    [[0.936, 0.993], 142, true, [0.92, 1], [0.95, 1]],
    [[1.19, 7.7], 860, false, [1, 8], [1, 2, 3, 4, 5, 6, 7, 8]],
  ]) {
    const most = (up ? upward : sideward)(length), got = niceRange(data, most);
    assert.deepEqual(got, range);
    if (shown) assert.deepEqual(ticksIn(got, most), shown);
  }
  assert.deepEqual(niceRange([5, 5], 3), [5, 5]);
});

test('labels never cover each other', () => {
  const taken = [], size = { width: 30, height: 10 }, room = { top: 0 };
  assert.deepEqual(placeLabel(taken, [{ x: 50, y: 50 }], size, room), { x: 50, y: 50 });
  assert.deepEqual(placeLabel(taken, [{ x: 60, y: 55 }, { x: 60, y: 80 }], size, room), { x: 60, y: 80 }, 'the second place, when the first is taken');
  assert.equal(placeLabel(taken, [{ x: 55, y: 52 }], size, room), null, 'left out when nothing is free');
  assert.equal(placeLabel(taken, [{ x: 200, y: 4 }], size, room), null, 'not over the edge');
});

test('a line label stands below a low point', () => {
  assert.equal(isLow(4.5, 4.3, 4.6), true);
  assert.equal(isLow(undefined, 4.1, 4.9), true, 'the first point, when the line goes up');
  assert.equal(isLow(3.8, 3.9, null), false, 'the last point, when the line went up');
  assert.equal(isLow(4.3, 4.6, 3.5), false);
  assert.equal(isLow(2, 2, 2), false, 'a flat line');
});

test('the values of an axis share one unit', () => {
  assert.equal(unitOf([0, 5e5, 1e6]).unit, 1e6);
  assert.equal(unitOf([0, 2e4, 4e4]).unit, 1e3);
  assert.equal(unitOf([0, 50, 100]).unit, 1);
  assert.equal(unitOf([]).unit, 1);
});

test('dates on an axis', () => {
  const years = dateTicks([Date.UTC(2015, 0), Date.UTC(2025, 0)], 5);
  assert.deepEqual(years.ticks.map(years.say), ['2015', '2020', '2025']);
  const months = dateTicks([Date.UTC(2025, 0, 1), Date.UTC(2025, 11, 31)], 5);
  assert.deepEqual(months.ticks.map(months.say), ['Jan 2025', 'Apr 2025', 'Jul 2025', 'Oct 2025']);
  assert.equal(dateTicks([Date.UTC(2025, 0, 5), Date.UTC(2025, 8, 20)], 8).ticks.length, 8, 'only the months inside the range count: February to September');
  const starts = from => dateTicks([from, Date.UTC(2026, 9, 15)], 5).ticks.map(t => new Date(t).getUTCMonth());
  assert.deepEqual([starts(Date.UTC(2026, 0, 2)), starts(Date.UTC(2025, 11, 30))], [[2, 4, 6, 8], [0, 3, 6, 9]], 'measured: three days earlier the range is too long for every second month');
  assert.equal(dateTicks([Date.UTC(2022, 0), Date.UTC(2026, 5)], 5).ticks.length, 5, 'every year while they fit');
  assert.equal(dateTicks([Date.UTC(2025, 0, 1), Date.UTC(2025, 0, 20)], 5), null, 'too short for months');
});

test('the lines of the analytics pane', () => {
  const list = [4, null, 1, 3, 2];
  assert.deepEqual(['min', 'max', 'avg', 'median'].map($stat => statistic({ $stat }, list)), [1, 4, 2.5, 2.5]);
  assert.equal(statistic({ $stat: 'percentile', k: 0.9 }, [0, 10]), 9);
  assert.equal(statistic({ $stat: 'percentile', k: 7 }, [0, 10]), 10, 'a share over 1 is 1');
  assert.equal(statistic({ $stat: 'avg' }, [null]), undefined);
  assert.deepEqual(trendOf([[0, 1], [1, 3], [2, 5]]), [[0, 1], [2, 5]]);
  assert.equal(trendOf([[1, 1]]), null);
  const next = forecastOf([10, 12, 14, 16, 18, 20], { ahead: 3 });
  assert.deepEqual(next.map(p => Math.round(p.value)), [22, 24, 26]);
  assert.ok(next.every(p => p.low <= p.value && p.value <= p.high));
  assert.equal(forecastOf([1, 2], {}), null);
});

test('a list with levels: choosing, taking out and opening', () => {
  const rows = [['Kitchen', 'Drinks'], ['Kitchen', 'Pans'], ['Office', 'Desks']];
  assert.deepEqual(toggle([], ['Kitchen'], rows), [['Kitchen']]);
  assert.deepEqual(toggle([['Kitchen']], ['Kitchen'], rows), []);
  assert.deepEqual(toggle([['Kitchen']], ['Kitchen', 'Pans'], rows), [['Kitchen', 'Drinks']], 'the others beside it stay');
  assert.deepEqual(toggle([['Kitchen', 'Pans']], ['Kitchen'], rows), [['Kitchen']], 'the whole takes the place of its part');
  assert.deepEqual(toggle([['Office']], ['Kitchen'], rows, true), [['Kitchen']], 'one at a time');
  const items = rows.map(value => ({ value, texts: value }));
  assert.deepEqual(branches(items, () => false).map(b => b.text), ['Kitchen', 'Office']);
  assert.deepEqual(branches(items, p => p[0] === 'Kitchen').map(b => b.text), ['Kitchen', 'Drinks', 'Pans', 'Office']);
});

test('a slicer that must have a value starts with its first one, and what it filters waits for that', () => {
  const slicer = (id, tab, others, more) => ({ id, tab, slicerKey: id, selected: [], forced: true, slicers: others, ...more }), year = slicer('year', 1, ['month', 'free']), month = slicer('month', 2, ['year', 'free']), free = { id: 'free', slicerKey: 'free', selected: [], slicers: ['year', 'month'] }, chart = { id: 'chart', slicers: ['year', 'month', 'free'] }, other = { id: 'other', slicers: ['free'] };
  const page = [chart, month, year, free, other], waiting = (...state) => { const { waits } = starts(page, ...state); return page.filter(v => waits({ ...v })).map(v => v.id); };
  assert.deepEqual(waiting({}, {}), ['chart', 'month', 'free'], 'the first slicer asks at once, the second chooses among what the first leaves');
  assert.deepEqual(waiting({}, { year: [[2024]] }), ['chart', 'year', 'free'], 'the first one keeps its list until the second has its value');
  assert.deepEqual(waiting({}, { year: [[2024]], month: [['Jan']] }), []);
  assert.deepEqual(starts(page, { free: [['x']] }, { year: [[2024]] }).selections, { free: [['x']], year: [[2024]] });
  assert.deepEqual(waiting({ year: [[2023]], month: [['May']] }, {}), [], 'a choice of the reader');
  assert.deepEqual(starts(page, { year: [[2023]] }, { year: [[2024]] }).selections, { year: [[2023]] });
  assert.deepEqual(starts(page, { year: [] }, { year: [[2024]] }).selections, { year: [[2024]] }, 'a bookmark without a choice');
  assert.deepEqual(waiting({}, { year: [], month: [] }), [], 'a list without values holds nothing up');
  assert.deepEqual(starts(page, {}, {}, v => v === year || v === month).waits(chart), false, 'nor does a slicer that is not shown');
  assert.deepEqual(starts([{ ...year, selected: [[2020]] }, chart], {}, {}).waits(chart), false, 'saved with a choice');
});

test('periods relative to today', () => {
  const today = Date.UTC(2025, 2, 31), of = (...a) => { const { from, to } = period({ relativeRange: a[0], relativeDuration: a[1], relativePeriod: a[2] }, today, a[3]); return [from.slice(0, 10), to.slice(0, 10)]; };
  assert.deepEqual(of('Last', 7, 'Days'), ['2025-03-25', '2025-03-31']);
  assert.deepEqual(of('Last', 7, 'Days', false), ['2025-03-24', '2025-03-30']);
  assert.deepEqual(of('Last', 2, 'Calendar Months'), ['2025-01-01', '2025-02-28']);
  assert.deepEqual(of('This', 1, 'Years'), ['2025-01-01', '2025-12-31']);
  assert.deepEqual(of('Next', 1, 'Calendar Years'), ['2026-01-01', '2026-12-31']);
  assert.deepEqual(period({ relativeDuration: 0 }, today), [], 'no number: nothing chosen');
  assert.equal(dayText(day('2025-03-31')), '3/31/2025');
  assert.deepEqual([dayStart(day('2025-03-31')), dayEnd(day('2025-03-31'))], ['2025-03-31T00:00:00.000Z', '2025-03-31T23:59:59.999Z']);
});

test('what a slicer was saved with, and what it asks for', () => {
  const field = { table: 'Date', column: 'Date' }, bim = { model: { tables: [{ name: 'P', columns: [{ name: 'Category', dataType: 'string' }, { name: 'Sub', dataType: 'string' }] }] } };
  assert.deepEqual(readChoice([{ op: 'And', parts: [{ op: 'Compare', field, sign: '>=', value: '2025-01-01T00:00:00' }, { op: 'Compare', field, sign: '<', value: '2025-02-01T00:00:00' }] }]), { from: '2025-01-01T00:00:00', to: '2025-01-31T23:59:59.999Z' });
  assert.equal(readChoice([{ op: 'Compare', field, sign: '>', value: { now: true } }]), null);
  const slicer = { key: 'k', saved: [], fields: [{ table: 'P', column: 'Category' }, { table: 'P', column: 'Sub' }] }, ask = choice => filtersDax(bim, conditions({ slicers: [slicer], filters: [] }, { selections: { k: choice } })).filters.join();
  assert.equal(ask([['Kitchen']]), `TREATAS({"Kitchen"}, 'P'[Category])`);
  assert.match(ask([['Kitchen'], ['Office', 'Desks']]), /'P'\[Category\] IN \{"Kitchen"\} \|\| \('P'\[Category\], 'P'\[Sub\]\) IN \{\("Office", "Desks"\)\}/);
  assert.match(ask([['"}) x']]), /TREATAS\(\{"""\}\) x"\}/, 'a quote stays inside its text');
  assert.throws(() => ask([['a', 'b', 'c']]), /wrong type/);
  assert.throws(() => ask([[1]]), /wrong type/);
});

test('the totals of a matrix', () => {
  const fields = ['Rows', 'Rows', 'Columns', 'Values'].map(role => ({ role }));
  assert.deepEqual(subtotals(fields, [0, 1, 2], []), [[0, 1], [0, 2], [0], [2], []]);
  assert.deepEqual(subtotals(fields, [0, 1, 2], [0, 1, 2]), [[0, 2]], 'a closed group has its value also without totals');
  const two = ['Rows', 'Columns', 'Columns', 'Values'].map(role => ({ role }));
  assert.deepEqual(subtotals(two, [0, 1, 2], []), [[0, 1], [0], [1, 2], [1], []], 'every group of columns has a total');
  assert.deepEqual([subtotals(two, [0, 1, 2], [1]), subtotals(two, [0, 1, 2], [2])], [[[0, 1], [1, 2], [1]], [[0], [1, 2], []]], 'the report can leave out the total over the values of one field');
});

test('the row headers of a matrix take the row colours only when two colours take turns', () => {
  const two = { backColorPrimary: '#ffffff', backColorSecondary: '#f7f9f4' };
  assert.deepEqual([two, { ...two, bandedRowHeaders: false }, { ...two, backColorSecondary: '#ffffff' }, {}].map(v => takesTurns(v)), [true, false, false, false]);
});

test('a value keeps its colour under every filter, for each report by itself', () => {
  const theme = {}, all = hues(theme, 'Region', ['Asia', 'Europe', 'Africa']);
  assert.deepEqual(['Asia', 'Europe', 'Africa'].map(all), [0, 1, 2]);
  assert.equal(hues(theme, 'Region', ['Africa'])('Africa'), 2);
  assert.equal(hues(theme, 'Region', ['Oceania'])('Oceania'), 3);
  assert.equal(hues(theme, 'Channel', ['Africa'])('Africa'), 0);
  assert.equal(hues({}, 'Region', ['Africa'])('Africa'), 0);
});

test('numbers and names as labels', () => {
  assert.equal(display(-3, { format: '#,0.0', units: 1e6, precision: 1 }), '0.0M', 'no -0.0M');
  assert.equal(display(3310382.45, { format: '$#,0' , precision: 2 }), '$3.31M');
  assert.equal(display(0.256, { format: '0.0%' }), '25.6%');
  assert.equal(display(85000, { format: '#,0.####', units: 1 }), '85,000', 'no point without decimals');
  assert.equal(display(-0.0001, { format: '0.0%' }), '0.0%', 'no minus before a zero');
  assert.equal(display(null), '');
  assert.equal(shorten('Furniture', 90), 'Furniture');
  assert.equal(shorten('Furniture', 50), 'Furn…');
  assert.equal(shorten('Furniture', 5), '');
  assert.equal(shorten('F', 5), '');
  assert.deepEqual(wrap('one two three four five six', 80, 10, 'x', 2), ['one two', 'three f…']);
  const start = Date.now();
  assert.equal(wrap('word '.repeat(20_000), 100, 10, 'x')[2], 'word word…');
  assert.ok(Date.now() - start < 1000, 'a very long text');
});

// Measured in Desktop, and the same in the source of Microsoft's formatting package for custom visuals.
test('cards have the units of Desktop', () => {
  const say = (name, role, value, format) => /<div style="[^"]*font-size[^"]*">([^<]*)</.exec(draw(name, { fields: [{ role, label: 'X', format }], rows: [{ p0: value, t0: 'text' }] }, { o: { label: [{ show: false }], categoryLabels: [{ show: false }] } }))[1];
  const both = [[999, '#,0', '999'], [10000, '#,0', '10K'], [12345, '#,0', '12K'], [99999, '#,0', '100K'], [123456, '#,0', '123K'], [999999, '#,0', '1M'], [1234567, '#,0', '1M'], [123456789, '#,0', '123M'], [1234567890, '#,0', '1bn'], [1234567890123, '#,0', '1T'],
    [12345.67, '0.0', '12.3K'], [4321.56, '#,0.00', '4.32K'], [1234567.89, '#,0.00', '1.23M'], [4321.56, undefined, '4.32K'], [4321.56, '$#,0.00', '$4.32K'], [0.377, '0.0%', '37.7%']];
  for (const [value, format, text] of [...both, [1000, '#,0', '1K'], [1499, '#,0', '1K'], [4321, '#,0', '4K'], [9999, '#,0', '10K'], [4321.56, '0.0', '4.3K'], [-4321, '#,0', '-4K']]) assert.equal(say('CardNew', 'Data', value, format), text, `new card: ${value} as ${format}`);
  // The older card writes a number below 10,000 in full when its format has less than two decimals.
  for (const [value, format, text] of [...both, [1000, '#,0', '1,000'], [4321, '#,0', '4,321'], [9999, '#,0', '9,999'], [4321.56, '0.0', '4321.6'], [-4321, '#,0', '-4,321']]) assert.equal(say('Card', 'Values', value, format), text, `card: ${value} as ${format}`);
});

test('cards have their texts where Desktop has them', () => {
  const style = html => [...html.matchAll(/<div[^>]*style="([^"]*)"[^>]*>([^<]+)</g)].map(m => ({ text: m[2], ...Object.fromEntries(m[1].split(';').map(x => x.split(/:(.*)/))) }));
  // Older card: the foot of the value and that of its name, from the top of a card of 100 pixels. Value 28 and name 16.8 pixels high, then 32 and 16.
  const card = (fontSize, small, o) => { const html = draw('Card', { fields: [{ role: 'Values', label: 'Amount', format: '#,0' }], rows: [{ p0: 3170, t0: '3,170' }] }, { o: { labels: [{ fontSize, fontFamily: 'Real' }], categoryLabels: [{ fontSize: small, fontFamily: 'Real', ...o }] } }), [value, name] = style(html), line = s => Math.round(1.079 * s) + Math.round(0.251 * s), up = s => Math.round(1.079 * s);
    const s = fontSize * 4 / 3, l = small * 4 / 3, moved = +/top:(-?[\d.]+)px/.exec(html)[1], gap = name ? parseFloat(name['margin-top']) : 0, top = (100 - line(s) - (name ? gap + line(l) : 0)) / 2 + moved; return [top + up(s), name && top + line(s) + gap + up(l)]; };
  const near = (got, seen, what) => assert.ok(got.every((n, i) => seen[i] === undefined ? n === undefined : Math.abs(n - seen[i]) < 1.5), `${what}: ${got}, in Desktop ${seen}`);
  const feet = (s, l) => { const value = 50 + 0.476 * s - 0.71 * l - 2.45; return [value, value + 1.33 * l + 8]; }; // measured with ten sizes
  near(card(21, 12.6), feet(28, 16.8), 'card'); near(card(24, 12), feet(32, 16), 'a card of the older themes'); near(card(45, 9), feet(60, 12), 'a large value'); near(card(21, 12.6, { show: false }), [50 + 0.35 * 28, undefined], 'without a name');
  // Multi-row card: a column for every 120 pixels, names cut at their end, the title in the first colour of the data.
  const many = (width, texts = 0) => draw('MultiRowCard', { fields: [...Array(texts).fill({ role: 'Values', label: 'Shop', type: 'string' }), ...['Amount', 'Rate', 'Orders'].map(label => ({ role: 'Values', label }))], rows: [Object.fromEntries(Array.from({ length: 4 }, (_, i) => [['p' + i, i], ['t' + i, 'T' + i]]).flat())] }, { area: { width, height: 200 }, o: { dataLabels: [{ fontFamily: 'Real', fontSize: 12.6 }], categoryLabels: [{ fontFamily: 'Real', fontSize: 12.6 }], cardTitle: [{ fontSize: 12, fontFamily: 'DIN' }], card: [{ barWeight: 2, barColor: '#BDBDBD' }] } });
  assert.deepEqual([100, 200, 240, 359, 360, 900].map(w => +/repeat\((\d)/.exec(many(w))[1]), [1, 1, 2, 2, 3, 3]);
  assert.match(many(200), /border-left:2px solid #BDBDBD/); assert.match(many(200, 1), /color:#118DFF[^>]*>T0</); assert.match(many(200), /text-overflow:ellipsis[^>]*>Amount</);
  // New card: lines as high as their letters with 2 pixels between them; the older themes keep 12 pixels free around all cards.
  const fields = ['A', 'B'].map(label => ({ role: 'Data', label, format: '#,0' })), tiles = (o, more) => draw('CardNew', { fields, rows: [{ p0: 1, p1: 2, t0: '1', t1: '2' }] }, { area: { width: 320, height: 100 }, o, ...more });
  const [name, value] = style(tiles({})); assert.deepEqual([name['line-height'], value['line-height'], value['margin-top']], ['normal', 'normal', '2px']);
  assert.match(tiles({ layout: [{ id: 'default', paddingUniform: 12, cellPadding: 12 }] }, { theme: { ...look, classic: true } }), /padding:12px[^"]*gap:12px[^"]*repeat\(2, 142px\);grid-auto-rows:76px/);
  // Its ground has the colour of the theme's background. Only "show" without a state takes it away; the same for the state "default" and that of the layout count for nothing.
  const ground = o => /data-i="0" style="background:([^;]*)/.exec(tiles(o, { theme: { ...look, background: '#FAFAFA' } }))[1];
  assert.deepEqual([{}, { fillCustom: [{ id: 'default', show: false }] }, { layout: [{ id: 'default', backgroundShow: false }] }, { fillCustom: [{ id: 'default', fillColor: '#123456' }] }, { fillCustom: [{ show: false }] }, { fillCustom: [{ show: false }, { id: 'default', show: true, fillColor: '#123456' }] }].map(ground), ['#FAFAFA', '#FAFAFA', '#FAFAFA', '#123456', 'transparent', 'transparent']);
  // The names of a multi-row card end 20 pixels before the next column, and a scroll bar takes no room from the columns.
  assert.match(many(200), /padding-right:20px[^>]*>/); assert.match(many(240), /overflow-x:hidden/); assert.match(many(240), /width:228px/);
});

test('the only text of a multi-row card is its title, also when it is a measure', () => {
  const card = (texts, o = {}) => draw('MultiRowCard', { fields: [...texts, 'Amount'].map(label => ({ role: 'Values', label })), rows: [Object.fromEntries([...texts.map(t => 'RANK ' + t), 5].flatMap((v, i) => [['p' + i, v], ['t' + i, String(v)]]))] }, { area: { width: 240, height: 100 }, o: { cardTitle: [{ color: '#111111' }], dataLabels: [{ color: '#222222' }], ...o } });
  const colorOf = (html, text) => new RegExp(`<div style="([^"]*)">${text}</div>`).exec(html)[1];
  assert.match(colorOf(card(['01 / 07']), 'RANK 01 / 07'), /(?=.*color:#111111)(?=.*white-space:nowrap)(?=.*text-overflow:ellipsis)/); // on one line, its end is cut
  for (const text of ['RANK 01', 'RANK 02']) assert.match(colorOf(card(['01', '02']), text), /color:#222222/); // of two texts none is the title
  // A title alone has no gap below it, which would give a low card a scroll bar.
  const alone = draw('MultiRowCard', { fields: [{ role: 'Values', label: 'Rank' }], rows: [{ p0: 'RANK 01', t0: 'RANK 01' }] }, { area: { width: 240, height: 30 } }); assert.match(colorOf(alone, 'RANK 01'), /margin-bottom:0/); assert.match(colorOf(card(['01']), 'RANK 01'), /margin-bottom:5px/);
  // Without the bar the texts begin at the edge.
  const edge = o => /data-i="0" style="padding:\d+px 0 0 (\d+)/.exec(card(['01'], o))[1]; assert.deepEqual([edge(), edge({ card: [{ barShow: false }] })], ['10', '0']);
});

test('a KPI writes its value and its goal in full, unless the report chose a unit', () => {
  const fields = [{ role: 'Indicator', label: 'Sales', format: '#,0' }, { role: 'TrendLine', label: 'Month', type: 'int64' }, { role: 'Goal', label: 'Plan', format: '#,0' }], rows = [{ p0: 1, p1: 1, p2: 1 }, { p0: 1234567, p1: 2, p2: 1000000 }];
  const say = indicator => draw('Kpi', { fields, rows }, { o: indicator && { indicator: [indicator] } }).replace(/<[^>]*>/g, '|');
  for (const o of [undefined, { indicatorDisplayUnits: 0 }]) { assert.match(say(o), /\|1,234,567\|/); assert.match(say(o), /Goal: 1,000,000 \(\+23\.46%\)/); }
  assert.match(say({ indicatorDisplayUnits: 1000 }), /\|1,234\.57K\|.*Goal: 1,000K /);
});

test('a KPI has the looks of Desktop: its colours, its sign, the places of its lines', () => {
  const kpi = (goals = [1000], o) => {
    const fields = [{ role: 'Indicator', label: 'Sales', format: '#,0' }, { role: 'TrendLine', label: 'Month', type: 'int64' }, ...goals.map(() => ({ role: 'Goal', label: 'Plan', format: '#,0' }))], row = (v, m) => ({ p0: v, p1: m, t1: 'M' + m, ...Object.fromEntries(goals.map((g, i) => ['p' + (i + 2), g])) });
    return draw('Kpi', { fields, rows: [row(700, 1), row(13095, 2)] }, { o: { indicator: [{ fontSize: 21, fontFamily: 'Real' }], goals: [{ fontSize: 12.6, fontFamily: 'Real' }], ...o } });
  };
  const area = html => /<path d="[^"]*" fill="([^"]*)" fill-opacity="([^"]*)"/.exec(html).slice(1), plain = html => html.replace(/<[^>]*>/g, '|').replace(/\|+/g, '|');
  // The distance has thousands, two decimals and its sign.
  assert.equal(plain(kpi()), '|13,095|Goal: 1,000 (+1,209.50%)|'); assert.deepEqual(area(kpi()), ['#1AAB40', '0.2']);
  // No goal: nothing to judge, so no colour and no sign. Several goals: neutral, without a distance.
  assert.equal(plain(kpi([])), '|13,095|'); assert.deepEqual(area(kpi([])), ['var(--page-soft, #605E5C)', '0.2']); assert.match(kpi([]), /color:var\(--page-ink, #252423\)[^>]*>13,095/);
  assert.equal(plain(kpi([42, 4000])), '|13,095|Goal: 42, 4,000|'); assert.deepEqual(area(kpi([42, 4000]))[0], '#D9B300');
  assert.equal(plain(kpi([1000], { goals: [{ showGoal: false }] })), '|13,095|(+1,209.50%)|');
  // The sign is a drawing of 13 pixels directly after the value.
  const sign = html => /<svg role="img" aria-label="([^"]*)" width="13"/.exec(html)?.[1]; assert.deepEqual([kpi(), kpi([99999]), kpi([42, 4000]), kpi([])].map(sign), ['Good', 'Bad', 'Neutral', undefined]);
  // "Transparency" counts the other way round in Desktop: 0 cannot be seen.
  assert.deepEqual([0, 50].map(transparency => area(kpi([1000], { trendline: [{ transparency }] }))[1]), ['0', '0.5']);
  // Lines of the height of their letters, the goal moved up to the value: 10.6 pixels from the line of the value to the foot of its letters.
  const [value, goal] = [...kpi().matchAll(/line-height:([\d.]+)px/g)].map(m => +m[1]); assert.deepEqual([value, goal], [37, 22]);
  assert.match(kpi(), /top:-7\.\d+px/); assert.equal(kpi([1000], { lastDate: [{ show: true }] }).match(/top:-7\.\d+px/g).length, 2); // the date goes with the goal
});

test('the arc of a gauge is as large and stands where it does in Desktop', () => {
  const own = { fontSize: 12.6, fontFamily: 'Real' };
  const gauge = (width, height, { value = 3170, target, high, o } = {}) => {
    const html = draw('Gauge', { fields: ['Y', ...(target === undefined ? [] : ['TargetValue']), ...(high === undefined ? [] : ['MaxValue'])].map(role => ({ role, label: role, format: '#,0' })), rows: [{ p0: value, p1: target ?? high, p2: high }] }, { area: { width, height }, o: { labels: [own], target: [own], ...o } });
    const [, cx, foot] = /translate\(([\d.]+),([\d.]+)\)/.exec(html), R = /A([\d.]+),/.exec(html)[1], texts = Object.fromEntries([...html.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)"[^>]*text-anchor="(\w+)"[^>]*>([^<]+)</g)].map(([, x, y, side, text]) => [text, [side, +x, +y]]));
    return { R: +R, cx: +cx, foot: +foot, texts };
  };
  const wrong = [], check = (what, got, seen) => { if (!(Math.abs(got - seen) <= 1.6)) wrong.push(`${what}: ${got}, in Desktop ${seen}`); };
  // 200 wide with a target: first the ends stand beside the foot, from 130 on below it.
  for (const [height, R, foot] of [[60, 26, 54.7], [80, 47, 74.1], [100, 65.5, 92.3], [120, 65.5, 101.5], [130, 75, 98], [140, 86, 107.5], [150, 97, 118], [160, 100, 124.3], [190, 100, 137.5]]) {
    const g = gauge(200, height, { target: 4000 }); check(`radius in ${height}`, g.R, R); check(`foot in ${height}`, g.foot, foot);
    assert.deepEqual([g.texts['0'][0], g.texts['6,340'][0]], height < 130 ? ['end', 'start'] : ['start', 'end'], `${height} high`);
  }
  for (const [width, height, R, foot] of [[239, 136, 103.4, 103], [261, 174, 130, 135], [240, 190, 120, 140]]) { const g = gauge(width, height); check(`radius in ${width} x ${height}`, g.R, R); check(`foot in ${width} x ${height}`, g.foot, foot); }
  check('radius in a flat one', gauge(288, 115).R, 109.5);
  check('foot without ends', gauge(240, 190, { o: { labels: [{ ...own, show: false }] } }).foot, 156);
  // A target near the beginning: its text stands at the left of the arc, which moves to the right for it.
  const low = gauge(240, 190, { value: 2000, target: 42, high: 4000 }); check('radius with a target at the left', low.R, 106); check('its right end', low.cx + low.R, 240); assert.equal(low.texts['42'][0], 'end');
  assert.equal('4,000' in gauge(140, 200, { target: 4000 }).texts, false, 'no text for the target in a narrow gauge');
  // The value is half as high as the hole of the arc is wide.
  const html = draw('Gauge', { fields: [{ role: 'Y', label: 'X', format: '#,0' }], rows: [{ p0: 3170 }] }, { area: { width: 240, height: 190 }, o: { labels: [own], calloutValue: [{ fontSize: 9 }] } });
  assert.match(html, /font-size="42" font-family="&quot;DIN Light&quot;[^>]*>3,170</); assert.match(draw('Gauge', { fields: [{ role: 'Y', label: 'X' }, { role: 'TargetValue', label: 'T' }], rows: [{ p0: 5, p1: 6 }] }), /<line [^>]*stroke="#12239E"/);
});

test('gauge, pie, donut and treemap have the units of Desktop', () => {
  const words = html => [...html.matchAll(/<(?:text|tspan)[^>]*>([^<]+)</g)].map(m => m[1]);
  const gauge = (value, format) => words(draw('Gauge', { fields: [{ role: 'Y', label: 'X', format }], rows: [{ p0: value, t0: 'text' }] }));
  assert.deepEqual(gauge(4321, '#,0'), ['0', '8,642', '4,321'], 'in full below 10,000');
  assert.deepEqual(gauge(123456, '#,0'), ['0K', '247K', '123K']);
  const scale = words(draw('Gauge', { fields: ['Y', 'MinValue', 'MaxValue'].map(role => ({ role, label: role, format: '#,0' })), rows: [{ p0: 20000, p1: 4200, p2: 42000 }] })); assert.deepEqual(scale, ['4,200', '42K', '20K'], 'each end has the unit of its own value');
  const fields = format => [{ role: 'Category', label: 'Month', type: 'string' }, { role: 'Y', label: 'X', format }], rows = value => ['Jan', 'Feb', 'Mar', 'Apr'].map(month => ({ p0: month, t0: month, p1: value, t1: 'text' }));
  const pie = (value, format, more = {}) => words(draw('Pie', { fields: fields(format), rows: rows(value), ...more }, { v: { type: 'donutChart' }, o: { legend: [{ show: false }], labels: [{ labelStyle: 'Data value' }], centerValue: [{ show: !!more.levels }] }, area: { width: 400, height: 300 } }));
  assert.deepEqual(pie(4321, '#,0'), Array(4).fill('4K'));
  assert.deepEqual(pie(123456, '#,0'), Array(4).fill('123K'));
  assert.deepEqual(pie(4321.56), Array(4).fill('4.32K'));
  // The value inside a donut is the one of the whole, which for an average or a rate is not the sum of the slices.
  assert.equal(pie(4321, '#,0', { levels: [{ open: [], rows: [{ p1: 5000, t1: '5,000' }] }] }).at(-1), '5K');
  const tree = words(draw('Treemap', { fields: fields('#,0').map((f, i) => ({ ...f, role: ['Group', 'Values'][i] })), rows: rows(4321) }, { o: { legend: [{ show: false }], labels: [{ show: true }] } }));
  assert.equal(tree.filter(t => t === '4K').length, 4, tree.join());
});

// Desktop can write 'Auto' for the number of decimal places.
test('"Auto" decimal places are the same as none', () => {
  assert.deepEqual(pick([{ labelPrecision: 'Auto', secLabelPrecision: 'Auto', show: true }]), { show: true });
  assert.deepEqual(pick([{ labelPrecision: 2, show: true }, { col: 1, labelPrecision: 'Auto' }], undefined, { col: 1 }), { show: true, col: 1 }, 'one series can take back what is set for all');
  assert.deepEqual([pick([{ labelPrecision: 'Auto' }, { col: 1, labelPrecision: 2 }], undefined, { col: 1 }).labelPrecision, pick([{ labelPrecision: 0 }]).labelPrecision], [2, 0]);
  const said = precision => { const l = pick([{ labelPrecision: precision }]); return [25000, 954].map(n => display(n, { format: '#,0', precision: l.labelPrecision })); };
  assert.deepEqual(said('Auto'), said(undefined)); assert.deepEqual(said('Auto'), ['25K', '954']);
});

test('formatting that depends on data', () => {
  const rule = { $rules: [{ when: { op: 'Comparison', sign: 1, left: { $b: 0, row: true }, right: 10 }, then: 'green' }], otherwise: 'red' };
  assert.equal(fill(rule, {}, { b0: 11 }), 'green');
  assert.equal(fill(rule, {}, { b0: null }), 'red');
  const scale = { $b: 0, row: true, $scale: [{ color: '#000000' }, { color: '#ffffff' }] };
  assert.equal(fill(scale, { rows: [{ b0: 0 }, { b0: 10 }] }, { b0: 5 }), '#808080');
  assert.deepEqual(pick([{ color: 'a', size: 1 }, { match: { 0: 'x' }, color: 'b' }], undefined, { row: { p0: 'x' } }), { color: 'b', size: 1, match: { 0: 'x' } });
});

test('a picture address in a row is loaded only when the model marks the field as a picture', () => {
  assert.equal(pictureIn('https://elsewhere.example/p.png', false, 'r'), undefined);
  assert.equal(pictureIn('https://elsewhere.example/p.png', true, 'r'), 'https://elsewhere.example/p.png');
  assert.equal(pictureIn('javascript:alert(1)', true, 'r'), undefined);
  assert.equal(pictureIn('http://elsewhere.example/p.png', true, 'r'), undefined);
  assert.equal(resource('r', 'res:../../x'), '/api/reports/r/resources/..%2F..%2Fx');
  assert.equal(resource('r', 'res:a_(1)\'.png'), '/api/reports/r/resources/a_%281%29%27.png');
  assert.equal(resource('r', 'javascript:alert(1)'), undefined);
});

test('the small picture of a report takes only the pictures of this report', () => {
  const logo = resource('shop', "res:logo (1)'s.png"), html = `<img src="${logo}"/><p style="background:url(${logo})"/> see /api/reports/other/cover and /api/reports/../../settings/people now, /api/reports/shop/cover, /api/reports/shop/resources/.., /api/reports/shop/resources/%2e%2e, /api/reports/shop2/resources/a.png`;
  assert.deepEqual(ownFiles(html, 'shop'), [logo]);
  assert.deepEqual(ownFiles('<p>no picture</p>', 'shop'), []);
});

test('a decomposition tree stands where Desktop puts it', () => {
  // height of the visual -> bars in a level, place of the total, place of the first bar; all read in Desktop
  for (const [height, rows, root, first] of [[310, 3, 167, 107], [344, 3, 178, 118], [347, 4, 179.5, 89.5], [420, 5, 216, 96], [590, 8, 301, 91], [1310, 20, 661, 91]]) { const at = layout({ height }); assert.deepEqual([at.rows, at.root, at.first(24)], [rows, root, first], String(height)); }
  const dense = layout({ height: 1030, density: 'dense' }), sparse = layout({ height: 420, density: 'sparse' }), own = layout({ height: 1270, responsive: false, most: 15 });
  assert.deepEqual([dense.rows, dense.column, dense.first(24)], [19, 162, 89]); assert.deepEqual([sparse.rows, sparse.column, sparse.first(24)], [4, 216, 108]); assert.deepEqual([own.rows, own.root, own.first(24)], [15, 630, 210]);
  assert.deepEqual([layout({ height: 330, names: 18.667 }).root, layout({ height: 330, subtitles: false }).root, layout({ height: 330, percent: 10 }).column], [177.5, 162.5, 63]);
  assert.deepEqual([start(24, 3), start(24, 3, 1), start(4, 3, 3), start(4, 3, 2), start(2, 3, 1)], [0, 0, 1, 1, 0]);
});

test('the bars of a decomposition tree', () => {
  const near = (bar, x, width) => assert.ok(Math.abs(bar.x - x) < 0.1 && Math.abs(bar.width - width) < 0.1, JSON.stringify(bar)), minus = [90_202, -40_255, -142_980, -336_247];
  near(barOf(374_177, [374_177, 1_570_721], 130), 0, 31); near(barOf(163_753, [163_753], 130, 1_570_721), 0, 13.6);
  near(barOf(-142_980, minus, 130), 37.4, 27.6); near(barOf(90_202, minus, 130), 65, 17.4); near(barOf(null, [], 130), 0, 0);
  near(barOf(-142_980, [2_810_382], 130), 0, 0); near(barOf(90_202, [...minus, -500_000], 130), 65, 11.7);
});

test('High value and Low value find what Desktop finds', () => {
  const split = list => list.map(([field, ...values]) => ({ field, rows: values.map(p => ({ p })) })), of = (s, low, relative) => (f => [f.field, f.row.p])(best(split(s), low, relative, r => r.p));
  const all = [['Region', 374_177, 1_570_721, 655_782, 709_703], ['Category', 1_237_636, 750_016, 357_523, 965_208], ['Channel', 1_169_796, 451_091, 1_689_495], ['Segment', 1_832_796, 865_228, 612_359]];
  assert.deepEqual([of(all), of(all, true), of(all, false, true), of(all, true, true)], [['Segment', 1_832_796], ['Category', 357_523], ['Region', 1_570_721], ['Channel', 451_091]]);
  assert.equal(best([{ field: 'a', rows: [] }, { field: 'b', rows: [{ p: null }] }], false, false, r => r.p), null);
});

test('opening, splitting, removing and swapping the levels of a decomposition tree', () => {
  const data = { 0: ['Blender', 'Charger'], 1: ['Americas', 'Asia'], 2: ['Online', 'Store'] }, tell = state => { const { shown, busy } = resolve(state, [0, 1, 2], { rowsOf: (f, point) => f in data ? data[f].filter(x => !(x === 'Asia' && point[0] === 'Charger')).map((x, i) => ({ ['p' + f]: x, n: i })) : undefined, number: r => r.n }); return shown.map(l => l.field + ':' + (l.at < 0 ? '-' : l.rows[l.at]['p' + l.field])).join(' ') + (busy ? ' …' : ''); };
  let s = { levels: [], path: [] };
  s = split(s, -1, undefined, { field: 0 }); assert.equal(tell(s), '0:-');
  s = split(s, 0, { field: 0, value: 'Blender' }, { field: 1 }); assert.equal(tell(s), '0:Blender 1:-');
  s = split(s, 1, { field: 1, value: 'Asia' }, { field: 2 }); assert.equal(tell(s), '0:Blender 1:Asia 2:-');
  assert.equal(tell(open(s, 0, { field: 0, value: 'Charger' })), '0:Charger 1:-', 'the open bar is not there in this branch');
  assert.equal(tell(open(open(s, 1, { field: 1, value: 'Americas' }), 0, { field: 0, value: 'Charger' })), '0:Charger 1:Americas 2:-', 'and here it is');
  assert.equal(tell(remove(s, 1)), '0:Blender 2:-'); assert.equal(tell(remove(s, 0)), '1:Asia 2:-'); assert.equal(tell(remove(s, 2)), '0:Blender 1:-');
  assert.equal(tell(swap(s, 1, 2)), '0:Blender 2:-');
  const smart = split(s, 2, { field: 2, value: 'Store' }, { ai: 'high' }); assert.equal(tell(smart), '0:Blender 1:Asia 2:Store', 'no field is left');
  assert.equal(tell({ levels: [{ ai: 'high' }, { field: 1 }], path: [] }), '0:Charger 1:-', 'the bar it finds is open'); assert.equal(tell({ levels: [{ field: 9 }], path: [] }), ' …');
});

test('a long line keeps the labels that say most', () => {
  const line = [5, 6, 7, 3, 4, 9, 8, 7, 7.5, 2, 3, 6];
  assert.deepEqual([...telling(line, 4)].sort((a, b) => a - b), [0, 5, 9, 11], 'the ends, the highest and the lowest value');
  assert.deepEqual([...telling(line, 5)].sort((a, b) => a - b), [0, 3, 5, 9, 11], 'then the deepest turn: 3, not 7.5');
  assert.deepEqual([...telling([1, 2, 3, 4, 5, 6], 5)].sort((a, b) => a - b), [0, 1, 2, 3, 5], 'without turns the others follow in their order');
  assert.equal(telling(line, 20).size, 12, 'all of them when there is room');
  assert.deepEqual([...telling([null, 4, null, 6], 5)], [1, 3], 'a point without a value has no label');
});

test('a colour scale with a middle: values on one side of it never get the colour of the other side', () => {
  const stops = [{ color: '#ff0000' }, { color: '#ffffff', at: 0 }, { color: '#00ff00' }], shown = (values, scale = stops) => {
    const rows = values.map(b0 => ({ b0 })), rule = [{ backColor: { $b: 0, row: true, $scale: scale } }];
    return rows.map(row => pick(rule, undefined, { row, data: { rows } }).backColor);
  };
  assert.deepEqual(shown([-1, -0.5, 0, 0.5, 1]), ['#ff0000', '#ff8080', '#ffffff', '#80ff80', '#00ff00']);
  assert.deepEqual(shown([0.5, 1]), ['#80ff80', '#00ff00']);
  assert.deepEqual(shown([-1, -0.5]), ['#ff0000', '#ff8080']);
  assert.deepEqual(shown([1.228, 1.228]), ['#00ff00', '#00ff00']);
  assert.deepEqual(shown([1, 2, 3], [stops[0], stops[2]]), ['#ff0000', '#808000', '#00ff00']);
});

test('bars are as thick as in Desktop, whatever axes are drawn', () => {
  // Measured in Desktop: the length of the axis, the air between the bars, the number of bars, what is set, and the thickness of one bar.
  for (const [length, inner, count, o, thick] of [
    [238, 0.5, 1, { drawn: true }, 31.3], [238, 0.5, 2, { drawn: true }, 31.3], [238, 0.5, 4, { drawn: true }, 24.8], [234, 0, 1, { drawn: true, set: 0 }, 234], [234, 0, 2, { drawn: true, set: 0 }, 117],
    [238, 0.5, 1, { drawn: true, set: 0 }, 119], [238, 0, 1, { drawn: true, set: 10 }, 198.3], [272, 0.5, 1, { drawn: false }, 45.3], [272, 0.5, 4, { drawn: false }, 34], [272, 0.5, 4, { drawn: false, set: 40 }, 28.3],
    [272, 0.5, 3, { drawn: false, scalar: true }, 35.8], [238, 0, 3, { drawn: true, scalar: true, set: 0 }, 62.6],
  ]) { const { outer, slots } = airOf(count, o), got = length / (slots + 2 * outer) * (1 - inner); assert.ok(Math.abs(got - thick) < 0.1, `${JSON.stringify(o)} ${count}: ${got} is not ${thick}`); }
});

test('the line of a combo chart shares the axis of the columns when their ranges overlap', () => {
  const columns = [0, 0.375e6, 1.571e6, 0.654e6, 0.708e6], own = [1, 0.5, 0.2, 0.12, 0.1, 0.09, 0.08, 0.05, -0.05, -0.3, 1.5, 8, 9, 11, 13, 30].filter(f => apart(columns, columns.slice(1).map(n => n * f)));
  assert.deepEqual(own, [0.09, 0.08, 0.05, -0.05, -0.3, 13, 30]); // as Desktop decides for these factors
});

test('a tooltip and a table of words leave out pictures and small lines', () => {
  assert.deepEqual(['data:image/svg+xml;utf8,<svg/>', ' <svg/>', [[0, 1]], 'Lamp', 12, null, 'https://example.com/a.png'].map(v => wordless(v)), [true, true, true, false, false, false, false]);
  assert.equal(wordless('https://example.com/a.png', true), true); // a column that the report marks as pictures
});

test('a visual that did not get all its rows says so', async () => {
  const { cutNote } = await import('../src/visuals/style.js'), rows = n => Array.from({ length: n }, (_, i) => ({ p0: 'S' + i, t0: 'S' + i, p1: i, t1: String(i) })), fields = [{ role: 'Values', label: 'Shop', type: 'string' }, { role: 'Values', label: 'Sales' }];
  assert.deepEqual([cutNote?.({ rows: rows(3500), more: true }), cutNote?.({ rows: rows(3500), more: true }, 'last'), cutNote?.({ rows: rows(3500), more: false }), cutNote?.({ rows: [] })], ['Showing the first 3,500 rows.', 'Showing the last 3,500 rows.', '', '']);
  assert.deepEqual([cutNote({ rows: [], lost: true }), cutNote({ rows: rows(10), more: true, lost: true })], ['Some values could not be calculated.', 'Showing the first 10 rows. Some values could not be calculated.']);
  for (const [name, said, props] of [['Table', 'Showing the first 1,000 rows.'], ['Slicer', 'Showing the first 1,000 values.'], ['Slicer', 'Showing the first 1,000 values.', { o: { data: [{ mode: 'Single' }] } }]]) for (const more of [true, false])
    assert.equal(draw(name, { fields: name === 'Slicer' ? fields.slice(0, 1) : fields, rows: rows(1000), more }, props).split(said).length - 1, more ? 1 : 0, `${name}, ${more ? 'cut' : 'complete'}`);
  // A tree asks for every level by itself.
  const tree = (more, lost) => draw('Tree', { fields: [{ role: 'Analyze', label: 'Sales' }, { role: 'ExplainBy', label: 'Shop', type: 'string' }], rows: [{ p0: 9, t0: '9' }] }, { v: { tree: { levels: [{ field: 1 }], path: [] } }, ui: { useLevels: () => () => ({ rows: [{ p0: 9, t0: '9', p1: 'A', t1: 'A' }], more, lost }) } });
  assert.deepEqual([tree(true), tree(false)].map(html => /Showing the first 1 rows/.test(html)), [true, false]);
  assert.ok(tree(false, true).includes('Some values could not be calculated.'));
  assert.equal((await import('../src/visuals/Visual.jsx')).join({ rows: [] }, { rows: [], lost: true }, []).lost, true, 'a marked share that could not be calculated');
  // Cards, one for every shop: the value of A could not be calculated, and B has none.
  const cards = draw('CardNew', { fields: [{ role: 'Rows', label: 'Shop', type: 'string' }, { role: 'Data', label: 'Sales' }], rows: [{ p0: 'A', t0: 'A', p1: null, t1: '…' }, { p0: 'B', t0: 'B', p1: null, t1: '' }] });
  assert.deepEqual([cards.split('>…<').length, cards.split('>--<').length], [2, 2]);
});

test('a cell of a matrix that was not loaded says so, a blank one stays blank', () => {
  const fields = [{ role: 'Rows', label: 'Product', type: 'string' }, { role: 'Columns', label: 'Month', type: 'int64' }, { role: 'Values', label: 'Units' }], cell = (p0, p1, p2) => ({ ...(p0 && { p0, t0: p0 }), ...(p1 && { p1, t1: 'M' + p1 }), p2, t2: String(p2) });
  const rows = [cell('A', 1, 1), cell('A', 3, 3), cell('B', 1, 5), cell('B', 2, 6)], levels = [{ open: [0], rows: [cell('A', 0, 40), cell('B', 0, 50)] }, { open: [1], rows: [cell(0, 1, 10), cell(0, 2, 20), cell(0, 3, 60)] }, { open: [], rows: [cell(0, 0, 90)] }];
  const drawn = answer => { const html = draw('Matrix', { fields, rows, more: false, levels, ...answer }); return [...[...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].slice(-3).map(([, tr]) => [...tr.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map(m => m[1]).join('|')), /<p>(.*?)<\/p>/.exec(html)?.[1]]; }, note = 'Showing the first 4 values. Cells with … were not loaded.';
  assert.deepEqual(drawn(), ['1||3|40', '5|6||50', '10|20|60|90', undefined]);
  assert.deepEqual(drawn({ more: true }), ['1||3|40', '5|6|…|50', '10|20|60|90', note], 'whole rows come first, so only the last one can lack something');
  assert.deepEqual(drawn({ more: true, scattered: true }), ['1|…|3|40', '5|6|…|50', '10|20|60|90', note], 'sorted by value, any cell can be missing');
  assert.deepEqual(drawn({ more: true, scattered: true, levels: [{ ...levels[0], rows: levels[0].rows.slice(1), more: true }, ...levels.slice(1)] }), ['1|…|3|…', '5|6|…|50', '10|20|60|90', note], 'a total as well');
});

test('in a matrix sorted by a value only the total is bold, and every value keeps its rules', () => {
  const fields = [{ role: 'Rows', label: 'Product', type: 'string' }, { role: 'Values', label: 'Units' }], rule = { $rules: [{ when: { op: 'Comparison', sign: 1, left: { $b: 0, row: true }, right: 10 }, then: '#00ff00' }] }, row = (p0, n) => ({ ...(p0 && { p0, t0: p0 }), p1: n, t1: String(n), b0: n });
  const html = draw('Matrix', { fields, rows: [row('A', 5), row('B', 20)], levels: [{ open: [], rows: [row('', 25)] }] }, { v: { sorted: { field: 1, descending: true } }, o: { values: [{ only: 'values', backColor: rule }] } });
  const told = [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].slice(1).map(([, tr]) => [...tr.matchAll(/<t[hd][^>]* style="([^"]*)"[^>]*>(?:<[^>]*>)*([^<]*)/g)].map(([, css, text]) => [text, /font-weight:700/.test(css), /background:(#\w+)/.exec(css)?.[1]]));
  assert.deepEqual(told, [[['B', false, undefined], ['20', false, '#00ff00']], [['A', false, undefined], ['5', false, undefined]], [['Total', true, undefined], ['25', true, undefined]]]);
});

// A drawn matrix as text, one list for every line: bold cells with *, the width of a header over several columns, and how far a name stands from the left.
const linesOf = (html, far) => [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].map(([, tr]) => [...tr.matchAll(/<(t[hd])([^>]*)>(.*?)<\/\1>/gs)].map(([, tag, about, inner]) => {
  const text = inner.replace(/<button.*?<\/button>/g, '').replace(/<[^>]*>/g, ''), wide = +(/colSpan="(\d+)"/.exec(about)?.[1] ?? 1), from = +/padding-left:(\d+)px/.exec(about)?.[1] + (/class="[^"]*fold/.test(inner) ? 18 : 0);
  return (text && /font-weight:700/.test(about) ? '*' : '') + text + (wide > 1 ? ' x' + wide : '') + (far && tag === 'th' && text && from ? ' @' + from : '');
}));
// Branches and kinds with an amount and a rate: the answer of the server with every level.
const branches_ = (more = [], of = [['Ana', 'New', 600, 1.8], ['Ana', 'Old', 400, 1.2], ['Ben', 'New', 702, 0.7]]) => {
  const cell = (amount, rate, branch, kind) => ({ ...(branch && { p0: branch, t0: branch }), ...(kind && { p1: kind, t1: kind }), p2: amount, t2: String(amount), p3: rate, t3: Math.round(rate * 100) + '%' }), fields = [{ role: 'Rows', label: 'Branch', type: 'string', active: true }, { role: 'Rows', label: 'Kind', type: 'string', active: true }, { role: 'Values', label: 'Amount' }, { role: 'Values', label: 'Rate' }];
  return { fields: fields.slice(0, 4 - more.length), rows: of.map(([b, k, a, r]) => cell(a, r, b, k)), levels: [{ open: [0], rows: [cell(1000, 3, 'Ana'), cell(702, 0.7, 'Ben')] }, { open: [], rows: [cell(1702, 3.7)] }] };
};

test('every group of columns in a matrix ends with its total, as in Desktop', () => {
  const fields = [{ role: 'Rows', label: 'Branch', type: 'string' }, { role: 'Columns', label: 'Day', type: 'dateTime' }, { role: 'Columns', label: 'Size', type: 'string' }, { role: 'Values', label: 'Amount' }], cell = (n, branch, day, size) => ({ ...(branch && { p0: branch, t0: branch }), ...(day && { p1: `2026-0${day}-01`, t1: day + '/1/2026' }), ...(size && { p2: size, t2: size }), p3: n, t3: String(n) });
  const data = { fields, rows: [cell(1, 'Ana', 1, 'L'), cell(2, 'Ana', 1, 'S'), cell(4, 'Ana', 2, 'S')], levels: [{ open: [0, 1], rows: [cell(3, 'Ana', 1), cell(4, 'Ana', 2)] }, { open: [0], rows: [cell(7, 'Ana')] }, { open: [1, 2], rows: [cell(1, '', 1, 'L'), cell(2, '', 1, 'S'), cell(4, '', 2, 'S')] }, { open: [1], rows: [cell(3, '', 1), cell(4, '', 2)] }, { open: [], rows: [cell(7)] }] };
  assert.deepEqual(linesOf(draw('Matrix', data)), [['Day', '1/1/2026 x3', '2/1/2026 x2', '*Total'], ['Branch', 'L', 'S', '*Total', 'S', '*Total', ''], ['Ana', '1', '2', '*3', '4', '*4', '*7'], ['*Total', '*1', '*2', '*3', '*4', '*4', '*7']]);
  const without = bare => linesOf(draw('Matrix', data, { v: { bare } }))[2];
  assert.deepEqual([without([1]), without([2]), without([1, 2])], [['Ana', '1', '2', '*3', '4', '*4'], ['Ana', '1', '2', '4', '*7'], ['Ana', '1', '2', '4']]);
  // The names above the columns stand at the left, also above numbers, and the names of the values below a total are bold.
  const two = draw('Matrix', { fields: [fields[0], fields[1], fields[3], { role: 'Values', label: 'Rate' }], rows: [{ p0: 'Ana', t0: 'Ana', p1: 1, t1: 'Jan', p2: 5, t2: '5', p3: 1, t3: '1' }], levels: [{ open: [0], rows: [{ p0: 'Ana', t0: 'Ana', p2: 5, t2: '5', p3: 1, t3: '1' }] }, { open: [1], rows: [] }, { open: [], rows: [] }] });
  assert.deepEqual([linesOf(two).slice(0, 2), /<thead>.*text-align:right.*<\/thead>/s.test(two)], [[['Day', 'Jan x2', '*Total x2'], ['Branch', 'Amount', 'Rate', '*Amount', '*Rate']], false]);
});

test('the rows of a matrix: names of open groups are bold, and only the last total stays in view', () => {
  const data = branches_(['Rate']), new_ = { rowHeaders: [{ legacyStyleDisabled: true }] }, rows = (o, v) => linesOf(draw('Matrix', data, { o: { ...new_, ...o }, v }), true).slice(1), total = ['*Total @23', '*1702'];
  const open = [['*Ana @23', '*1000'], ['New @33', '600'], ['Old @33', '400'], ['*Ben @23', '*702'], ['New @33', '702']];
  assert.deepEqual(rows({}), [...open, total]);
  assert.deepEqual(rows({ subTotals: [{ rowSubtotalsPosition: 'Bottom' }] }), [['*Ana @23', ''], ['New @33', '600'], ['Old @33', '400'], ['*Total @33', '*1000'], ['*Ben @23', ''], ['New @33', '702'], ['*Total @33', '*702'], total]);
  assert.deepEqual([rows({}, { bare: [0, 1] }), rows({}, { bare: [0] })], [[['*Ana @23', ''], ['New @33', '600'], ['Old @33', '400'], ['*Ben @23', ''], ['New @33', '702']], open]);
  const inFoot = o => /<tfoot/.test(draw('Matrix', data, { o }));
  assert.deepEqual([inFoot({}), inFoot({ general: [{ layout: 'Tabular' }] })], [true, false]);
  assert.deepEqual(rows({ general: [{ layout: 'Tabular' }] }).map(r => r.map(c => c.replace(/ @5$/, ''))), [['*Ana @23', 'New', '600'], ['', 'Old', '400'], ['', '*Total', '*1000'], ['*Ben @23', 'New', '702'], ['', '*Total', '*702'], ['*Total @23', '', '*1702']]);
});

// Every cell of a drawn table as [text, colour, ground], one list for every line.
const paintOf = html => [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].map(([, tr]) => [...tr.matchAll(/<(t[hd])([^>]*)>(.*?)<\/\1>/gs)].map(([, , about, inner]) => [inner.replace(/<button.*?<\/button>|<[^>]*>/g, ''), ...['color', 'background'].map(k => new RegExp(`[;"]${k}:([^;"]+)`).exec(about)?.[1] ?? '-')].join(' ')));
// Branches with kinds on the rows, sizes on the columns: the amounts and the sums of every level.
const summed = list => {
  const level = (rows, columns) => ({ open: [...[0, 1].slice(0, rows), ...[2].slice(0, columns)], rows: [...Map.groupBy(list, x => JSON.stringify([x.slice(0, rows), x.slice(2, 2 + columns)])).values()].map(group => ({ ...Object.fromEntries([...[0, 1].slice(0, rows), ...[2].slice(0, columns)].flatMap(i => [['p' + i, group[0][i]], ['t' + i, group[0][i]]])), p3: 1, t3: String(group.reduce((s, x) => s + x[3], 0)) })) });
  const [all, ...levels] = [[2, 1], [2, 0], [1, 1], [1, 0], [0, 1], [0, 0]].map(x => level(...x));
  return { fields: ['Rows', 'Rows', 'Columns'].map((role, i) => ({ role, label: ['Branch', 'Kind', 'Size'][i], type: 'string', active: true })).concat({ role: 'Values', label: 'Amount' }), rows: all.rows, levels };
};

test('a table shows the colours of its groups where Desktop shows them', () => {
  const cell = (month, n) => ({ p0: month, t0: month, p1: n, t1: String(n) }), data = { fields: [{ role: 'Values', label: 'Month', type: 'string' }, { role: 'Values', label: 'Amount' }], rows: [cell('Jan', 1), cell('Feb', 2)], levels: [{ open: [], rows: [{ p1: 3, t1: '3' }] }] };
  const o = { columnHeaders: [{ fontColor: '#h', backColor: '#H' }], values: [{ fontColor: '#no', backColor: '#NO', fontColorPrimary: '#a', fontColorSecondary: '#b', backColorPrimary: '#A', backColorSecondary: '#B' }], total: [{ fontColor: '#t' }] };
  assert.deepEqual(paintOf(draw('Table', data, { o })), [['Month #h #H', 'Amount #h #H'], ['Jan #a #A', '1 #a #A'], ['Feb #b #B', '2 #b #B'], ['Total #t -', '3 #t -']], 'the ground of the rows is not that of the total');
  assert.deepEqual(paintOf(draw('Table', data, { o: { total: [{ backColor: '#T' }] } })), [['Month - -', 'Amount - -'], ['Jan - -', '1 - -'], ['Feb - -', '2 - -'], ['Total - #T', '3 - #T']], 'nothing is invented');
});

test('a matrix shows the colours of its groups where Desktop shows them', () => {
  const data = summed([['Ana', 'New', 'L', 1], ['Ana', 'Old', 'L', 2], ['Ben', 'New', 'L', 4]]), colours = (fontColor, backColor, more) => [{ fontColor, backColor, ...more }], rows = o => paintOf(draw('Matrix', data, { o })).slice(1);
  const values = [{ fontColor: '#no', fontColorPrimary: '#a', fontColorSecondary: '#b', backColorPrimary: '#A', backColorSecondary: '#B' }], text = { rowHeaders: colours('#n', '#N'), subTotals: colours('#s'), rowTotal: colours('#r'), columnTotal: colours('#c') };
  // Two colours in turns: also below the names and the totals. The names of groups keep the colour of the row headers.
  assert.deepEqual(rows({ ...text, values }), [['Ana #n #A', '3 #s #A', '3 #c #A'], ['New #b #B', '1 #b #B', '1 #c #B'], ['Old #a #A', '2 #a #A', '2 #c #A'], ['Ben #n #B', '4 #s #B', '4 #c #B'], ['New #a #A', '4 #a #A', '4 #c #A'], ['Total #n #A', '7 #r #A', '7 #c #A']]);
  // A ground of their own for the totals: then the names of groups and of the total have that of the row headers.
  const totals = { ...text, values, subTotals: colours('#s', '#S'), rowTotal: colours('#r', '#R'), columnTotal: colours('#c', '#C') };
  assert.deepEqual(rows(totals), [['Ana #n #N', '3 #s #S', '3 #c #C'], ['New #b #B', '1 #b #B', '1 #c #C'], ['Old #a #A', '2 #a #A', '2 #c #C'], ['Ben #n #N', '4 #s #S', '4 #c #C'], ['New #a #A', '4 #a #A', '4 #c #C'], ['Total #n #N', '7 #r #R', '7 #c #C']]);
  // The ground of the totals of groups is also that of the last row and the last column, where these have none.
  assert.deepEqual(rows({ ...text, values, subTotals: colours('#s', '#S') }).map(r => r.join()), ['Ana #n #N,3 #s #S,3 #c #S', 'New #b #B,1 #b #B,1 #c #S', 'Old #a #A,2 #a #A,2 #c #S', 'Ben #n #N,4 #s #S,4 #c #S', 'New #a #A,4 #a #A,4 #c #S', 'Total #n #N,7 #r #S,7 #c #S']);
  // The names of the two totals take their colours only when the report asks for it.
  const named = paintOf(draw('Matrix', data, { o: { ...totals, columnHeaders: colours('#h', '#H'), rowTotal: colours('#r', '#R', { applyToHeaders: true }), columnTotal: colours('#c', '#C', { applyToHeaders: true }) } }));
  assert.deepEqual([named[0], named.at(-1)], [['Branch #h #H', 'L #h #H', 'Total #c #C'], ['Total #r #R', '7 #r #R', '7 #c #C']]);
  // One colour for all rows: the names keep the colours of the row headers. Different letters are enough to take turns.
  const one = more => rows({ ...text, values: [{ ...values[0], backColorSecondary: '#A', ...more }] }).slice(0, 2).map(r => r[0]);
  assert.deepEqual([one({ fontColorSecondary: '#a' }), one({}), one({ bandedRowHeaders: false })], [['Ana #n #N', 'New #n #N'], ['Ana #n #N', 'New #b #N'], ['Ana #n #N', 'New #n #N']]);
  // A style can give names and totals of groups two colours in turns as well.
  const turns = [{ fontColorPrimary: '#x', fontColorSecondary: '#y' }];
  assert.deepEqual(rows({ values, rowHeaders: turns, subTotals: turns }).slice(0, 4).map(r => r.slice(0, 2).join()), ['Ana #x #A,3 #x #A', 'New #b #B,1 #b #B', 'Old #a #A,2 #a #A', 'Ben #y #B,4 #y #B']);
});

test('in the tabular layout only the names beside the values have the colours of the rows', () => {
  const o = { general: [{ layout: 'Tabular' }], values: [{ fontColorPrimary: '#a', fontColorSecondary: '#b', backColorPrimary: '#A', backColorSecondary: '#B' }], rowHeaders: [{ fontColor: '#n', backColor: '#N' }] }, list = [['Ana', 'New', 'L', 1], ['Ana', 'Old', 'L', 2]];
  assert.deepEqual(paintOf(draw('Matrix', summed(list), { o })).slice(1).map(r => r.slice(0, 3)), [['Ana #n #N', 'New #a #A', '1 #a #A'], [' #n #N', 'Old #b #B', '2 #b #B'], [' #n #N', 'Total #n #A', '3 - #A'], ['Total #n #N', ' #n #A', '3 - #A']]);
  const onRows = paintOf(draw('Matrix', branches_(), { o: { ...o, values: [{ ...o.values[0], valuesOnRow: true }] } })).slice(1, 3).map(r => r.slice(0, 4));
  assert.deepEqual(onRows, [['Ana #n #N', 'New #n #N', 'Amount #a #A', '600 #a #A'], [' #n #N', ' #n #N', 'Rate #b #B', '180% #b #B']]);
});

test('the totals of groups have the name that the report gives them', () => {
  const said = o => linesOf(draw('Matrix', summed([['Ana', 'New', 'L', 1], ['Ana', 'Old', 'L', 2]]), { o })).map(r => r.join()).filter(r => /^\*?(Sum|Total)/.test(r) || /All/.test(r));
  const named = { rowSubtotalsLabel: 'Sum', columnSubtotalsLabel: 'All', rowSubtotalsPosition: 'Bottom' };
  assert.deepEqual(said({ subTotals: [named] }), ['Branch,L,*All', '*Sum,*3,*3', '*Sum,*3,*3']);
  assert.deepEqual(said({ subTotals: [named], general: [{ layout: 'Tabular' }] }).slice(0, 1), ['Branch,Kind,L,*All']);
});

test('values on the rows of a matrix stand below the name of their group, as in Desktop', () => {
  const data = branches_(), on = { rowHeaders: [{ legacyStyleDisabled: true }], values: [{ valuesOnRow: true }] }, rows = (o, v, d = data) => linesOf(draw('Matrix', d, { o: { ...on, ...o }, v }), true).slice(1), leaf = (name, a, r) => [[`${name} @33`, ''], ['Amount @43', a], ['Rate @43', r]], own = (a, r) => [['*Amount @33', '*' + a], ['*Rate @33', '*' + r]], total = [['*Amount @5', '*1702'], ['*Rate @5', '*370%']];
  const ana = [...leaf('New', '600', '180%'), ...leaf('Old', '400', '120%')], ben = leaf('New', '702', '70%');
  assert.deepEqual(rows(), [['*Ana @23', ''], ...own('1000', '300%'), ...ana, ['*Ben @23', ''], ...own('702', '70%'), ...ben, ...total]);
  assert.deepEqual(rows({ subTotals: [{ rowSubtotalsPosition: 'Bottom' }] }), [['*Ana @23', ''], ...ana, ...own('1000', '300%'), ['*Ben @23', ''], ...ben, ...own('702', '70%'), ...total]);
  assert.deepEqual(rows({}, { bare: [0, 1] }), [['*Ana @23', ''], ...ana, ['*Ben @23', ''], ...ben]);
  const shut = { ...data, fields: data.fields.map((f, i) => i === 1 ? { ...f, active: undefined } : f) }, closed = (name, far, a, r) => [[`${name} @${far}`, ''], ['Amount @33', a], ['Rate @33', r]];
  assert.deepEqual(rows({}, {}, shut), [...closed('Ana', 23, '1000', '300%'), ...closed('Ben', 23, '702', '70%'), ...total], 'closed groups');
  const flat = { fields: data.fields.map((f, i) => i === 1 ? { ...f, closed: true } : f), rows: data.levels[0].rows, levels: [data.levels[1]] };
  assert.deepEqual(rows({}, {}, flat), [...closed('Ana', 5, '1000', '300%'), ...closed('Ben', 5, '702', '70%'), ...total], 'one field');
  assert.deepEqual(rows({}, {}, { fields: data.fields.map((f, i) => i < 2 ? { ...f, closed: true } : f), rows: data.levels[1].rows }), [['Amount @5', '1702'], ['Rate @5', '370%']], 'no field');
  assert.deepEqual(rows({ general: [{ layout: 'Tabular' }] }).slice(0, 6).map(r => r.map(c => c.replace(/ @\d+$/, ''))), [['*Ana', 'New', 'Amount', '600'], ['', '', 'Rate', '180%'], ['', 'Old', 'Amount', '400'], ['', '', 'Rate', '120%'], ['', '*Total', '*Amount', '*1000'], ['', '', '*Rate', '*300%']]);
  const one = branches_(['Rate']);
  assert.deepEqual(rows({}, {}, one), linesOf(draw('Matrix', one, { o: { rowHeaders: on.rowHeaders } }), true).slice(1), 'one value makes an ordinary matrix');
});

test('a small line that was not loaded says so below the table', () => {
  const fields = [{ role: 'Rows', label: 'Shop', type: 'string' }, { role: 'Values', label: 'Sales by day', spark: true }];
  const said = (name, more, t1) => { const html = draw(name, { fields, more, rows: [{ p0: 'A', t0: 'A', p1: [[0, 1], [1, 2]] }, { p0: 'B', t0: 'B', p1: null, ...(t1 && { t1 }) }] }); return [html.split('<svg').length - 1, html.split('>…<').length - 1, /<p>(.*?)<\/p>/.exec(html)?.[1]]; };
  const lost = 'Cells with … were not loaded.';
  assert.deepEqual([said('Table', false), said('Table', false, '…'), said('Table', true, '…'), said('Table', true)], [[1, 0, undefined], [1, 1, lost], [1, 1, 'Showing the first 2 rows. ' + lost], [1, 0, 'Showing the first 2 rows.']]);
  assert.deepEqual([said('Matrix', false), said('Matrix', false, '…'), said('Matrix', true, '…')], [[1, 0, undefined], [1, 1, lost], [1, 1, 'Showing the first 2 values. ' + lost]]);
});

test('cards and buttons stand as in Desktop', () => {
  // How many stand side by side and one below the other, and how the others come into view.
  const stand = (name, layout, n) => {
    const at = Array.from({ length: n }, (_, i) => i), data = name === 'CardNew' ? { fields: at.map(i => ({ role: 'Data', label: 'M' + i })), rows: [Object.fromEntries(at.flatMap(i => [['p' + i, i], ['t' + i, 'n']]))] } : { fields: [{ role: 'Values', label: 'Month', type: 'string' }], rows: at.map(i => ({ p0: 'M' + i, t0: 'M' + i })) };
    const css = Object.fromEntries(/style="([^"]*grid-template-columns[^"]*)"/.exec(draw(name, data, { o: { layout: [layout] } }))[1].split(';').map(x => x.split(':'))), gap = layout.cellPadding ?? 8, side = css['overflow-x'] === 'auto', down = css['overflow-y'] === 'auto', [, all, wide] = /repeat\((\d+), ?(?:([\d.]+)px)?/.exec(css['grid-template-columns']);
    return [wide ? Math.round((320 - 12 * down + gap) / (wide * 1 + gap)) : Number(all), Math.round((300 - 14 * side + gap) / (parseFloat(css['grid-auto-rows']) + gap)), side ? 'side' : down ? 'down' : ''];
  };
  // Measured in Power BI Desktop: number of cards, orientation, columnCount, rowCount, maxTiles, and what it draws.
  for (const [n, orientation, columnCount, rowCount, maxTiles, ...drawn] of [
    [5, , , , , 5, 1, ''], [5, 0, , , , 5, 1, ''], [5, 2, , , , 5, 1, ''], [5, , 5, 1, , 5, 1, ''], [5, , 2, , , 2, 1, 'side'], [5, , , 2, , 5, 1, ''],
    [5, 1, 5, 1, 5, 1, 1, 'down'], [5, 1, , , , 1, 3, 'down'], [5, 1, , , 5, 1, 3, 'down'], [5, 1, 2, , , 1, 3, 'down'], [5, 1, , 2, , 1, 2, 'down'], [5, 2, , , 2, 5, 1, ''], [5, 2, 2, 1, , 2, 1, 'side'], [5, 0, 3, 2, , 3, 2, ''], [5, 0, 2, 1, , 2, 1, 'down'],
    [8, , , , , 8, 1, ''], [8, 0, , , , 5, 2, ''], [8, 0, 3, , , 3, 3, ''], [8, 0, , 2, , 5, 2, ''], [8, 1, , , , 1, 3, 'down'], [8, 2, 3, , , 3, 1, 'side'], [8, 2, , 2, , 8, 1, ''],
    [2, 1, , , , 1, 2, ''], [2, 1, , 3, , 1, 2, ''], [2, 1, , 1, , 1, 1, 'down'], [2, 0, , , , 2, 1, ''], [2, 0, 5, 1, , 2, 1, ''], [2, 0, 1, 1, , 1, 1, 'down'], [2, 2, 5, 1, , 2, 1, ''],
  ]) assert.deepEqual(stand('CardNew', { orientation, columnCount, rowCount, maxTiles }, n), drawn, `${n} cards, ${[orientation, columnCount, rowCount, maxTiles]}`);
  assert.deepEqual(stand('CardNew', { style: 'Rows' }, 5), [5, 1, ''], 'the style changes nothing');
  assert.deepEqual(stand('CardNew', { id: 'default', orientation: 1, columnCount: 1, rowCount: 4 }, 4), [4, 1, ''], 'Desktop reads no arrangement from a state');
  // The same for twelve buttons.
  for (const [orientation, columnCount, rowCount, maxTiles, ...drawn] of [
    [, , , , 3, 3, 'down'], [, , , 3, 3, 3, 'down'], [, 4, 1, 3, 4, 1, 'down'], [0, , , , 3, 3, 'down'], [0, , , 5, 3, 3, 'down'], [0, 3, 2, , 3, 2, 'down'],
    [1, , , , 1, 9, 'down'], [1, , , 3, 1, 3, 'down'], [1, 2, 3, , 1, 9, 'down'], [1, 1, 5, 3, 1, 3, 'down'], [1, 5, 1, 5, 1, 5, 'down'],
    [2, , , , 9, 1, 'side'], [2, , , 5, 5, 1, 'side'], [2, 5, 1, , 9, 1, 'side'], [2, 3, 1, 3, 3, 1, 'side'], [2, , , 2, 2, 1, 'side'],
  ]) assert.deepEqual(stand('ButtonSlicer', { orientation, columnCount, rowCount, maxTiles }, 12), drawn, `buttons, ${[orientation, columnCount, rowCount, maxTiles]}`);
  assert.deepEqual(stand('ButtonSlicer', { maxTiles: 3, columnCount: 5, rowCount: 1, cellPadding: 4 }, 4), [4, 1, ''], 'fewer buttons than places fill the space');
  // A card that is lower than the air around its texts gives up air, in equal shares. It does not grow over the next card.
  const air = (height, padding) => /data-i="0" style="[^"]*?padding:([^;"]*)/.exec(draw('CardNew', { fields: [1, 2, 3].map(i => ({ role: 'Data', label: 'M' + i })), rows: [{ p0: 1, t0: '1', p1: 2, t1: '2', p2: 3, t2: '3' }] }, { area: { width: 320, height }, o: { layout: [{ orientation: 1 }], padding: [{ id: 'default', ...padding }] } }))[1];
  assert.deepEqual([air(300, { paddingUniform: 16 }), air(82, { paddingUniform: 16 }), air(82, { paddingSelection: 'Custom', topMargin: 24, rightMargin: 5, bottomMargin: 8, leftMargin: 6 }), air(82, { paddingUniform: 0 })], ['16px 16px 16px 16px', '10px 16px 10px 16px', '15px 5px 5px 6px', '0px 0px 0px 0px']);
});

// The panels of small multiples, and the axes below them.
const panelsOf = html => html.split('data-at="').slice(1).filter(p => !p.startsWith('below')), belowOf = html => html.split('data-at="below').slice(1);

test('the panels of small multiples share their categories', () => {
  const people = ['Ana', 'Ben', 'Cleo'], years = [2019, 2020, 2021, 2022], missing = ['Ana 2020', 'Cleo 2021'], axes = { text: ['string', y => 'Y' + y], number: ['int64', y => y], date: ['dateTime', y => `${y}-01-01T00:00:00.000Z`] };
  // One panel below the other, so that the same year has to stand at the same x in all of them. The rows come as from the server: year after year.
  const chart = (type, axis, more = {}, v) => {
    const [kind, value] = axes[axis], rows = years.flatMap((y, n) => people.map((name, k) => ({ p0: value(y), t0: String(y), ...(axis === 'text' && { o0: y }), p1: name, t1: name, p2: 10 * (n + 1) + k, t2: 'n', is: `${name} ${y}` }))).filter(r => !missing.includes(r.is));
    const html = draw('Cartesian', { fields: [{ role: 'Category', label: 'Year', type: kind }, { role: 'Rows', label: 'Name', type: 'string' }, { role: 'Y', label: 'Sales' }], rows }, { area: { width: 320, height: 600 }, v: { type, ...v }, o: { smallMultiplesLayout: [{ columnCount: 1 }], ...more } });
    return { html, rows, panels: panelsOf(html) };
  };
  const near = list => [...new Set(list.map(Math.round))];
  for (const axis of ['text', 'number', 'date']) {
    const { html, rows } = chart('columnChart', axis), at = {};
    for (const [, x, w, i] of html.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="[\d.]+"[^>]*data-i="(\d+)"/g)) (at[rows[i].is.slice(-4)] ??= []).push(+x + w / 2);
    const places = years.map(y => near(at[y])), steps = places.flat().slice(1).map((x, n) => x - places.flat()[n]);
    assert.deepEqual([places.map(p => p.length), Math.max(...steps) - Math.min(...steps) <= 1, Math.min(...steps) > 20, years.map(y => at[y].length)], [[1, 1, 1, 1], true, true, [3, 2, 2, 3]], `columns, ${axis}: ${JSON.stringify(at)}`);
    // A line has a gap between two names, and a point that stands alone is a dot. On an axis of numbers or dates it goes straight on.
    const lines = chart('lineChart', axis).panels.map(svg => ({ d: /<path d="([^"]*)" fill="none"/.exec(svg)[1], dots: svg.split('<circle').length - 1, hover: [...svg.matchAll(/<rect[^>]*fill="transparent"([^>]*)>/g)].map(m => m[1].includes('data-i=')) })), x = d => [...d.matchAll(/[ML]([\d.]+),/g)].map(m => Math.round(m[1])), all = x(lines[1].d);
    assert.deepEqual(lines.map(l => [x(l.d).map(v => all.indexOf(v)), l.d.split('M').length - 1, l.dots]), axis === 'text' ? [[[0, 2, 3], 2, 1], [[0, 1, 2, 3], 1, 0], [[0, 1, 3], 2, 1]] : [[[0, 2, 3], 1, 0], [[0, 1, 2, 3], 1, 0], [[0, 1, 3], 1, 0]], `lines, ${axis}: ${JSON.stringify(lines)}`);
    assert.deepEqual(lines.map(l => l.hover), [[true, false, true, true], [true, true, true, true], [true, true, false, true]], 'an empty place tells nothing');
  }
  // A report can turn the panels round.
  const order = html => [...html.matchAll(/>(Ana|Ben|Cleo)</g)].map(m => m[1]);
  assert.deepEqual([{}, { turned: true }].map(v => order(chart('columnChart', 'text', {}, v).html)), [people, people.toReversed()]);
  // Names below the panels: all of them, also the one that a panel has no value for.
  assert.deepEqual(belowOf(chart('columnChart', 'text').html).map(svg => [...svg.matchAll(/>(20\d\d)</g)].map(m => +m[1])), [years]);
});

test('in small multiples a line can be read against the axis of its row, also against a second one', () => {
  const names = ['Ana', 'Ben', 'Cleo'], fields = [{ role: 'Category', label: 'Month', type: 'string' }, { role: 'Rows', label: 'Name', type: 'string' }, { role: 'Y', label: 'Sales' }, { role: 'Y2', label: 'Share' }];
  const read = (type, share, columnCount, more) => {
    const rows = [1, 2, 3].flatMap(m => names.map((n, k) => ({ p0: 'M' + m, t0: 'M' + m, o0: m, p1: n, t1: n, p2: 10 * m + k, t2: 's', p3: share(m, k), t3: 's' })));
    const html = draw('Cartesian', { fields, rows }, { area: { width: 600, height: 500 }, v: { type }, o: { smallMultiplesLayout: [{ columnCount }], ...more } });
    const panels = panelsOf(html).filter(svg => names.some(n => svg.includes(`>${n}<`))).map(svg => [.../style="position:absolute;left:([\d.]+)(?:px)?;width:([\d.]+)px/.exec(svg).slice(1), svg]).map(([left, width, svg]) => ({ ends: +left + +width, lines: [...svg.matchAll(/<path d="([^"]*)" fill="none"/g)].map(m => [...m[1].matchAll(/,([\d.]+)/g)].map(y => +y[1])),
      axes: ['end', 'start'].map(side => [...svg.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)" font-size="([\d.]+)"[^>]*text-anchor="(\w+)"[^>]*>([\d.]+)</g)].filter(m => m[4] === side).map(m => ({ x: +left + +m[1], y: m[2] - 0.35 * m[3], value: +m[5] }))) }));
    const rowsOf = Object.values(Object.groupBy(panels, (_, n) => Math.floor(n / columnCount))), second = rowsOf.map(row => row.flatMap(p => p.axes[1]));
    for (const [r, row] of rowsOf.entries()) {
      const axis = second[r].length ? second[r] : row.flatMap(p => p.axes[0]), [a, b] = [axis[0], axis.at(-1)];
      for (const [k, p] of row.entries()) assert.deepEqual(p.lines.at(-1).map(y => Math.round(100 * (a.value + (y - a.y) / (b.y - a.y) * (b.value - a.value))) / 100), [1, 2, 3].map(m => share(m, r * columnCount + k)), `${type}, ${names[r * columnCount + k]} of ${columnCount} in a row`);
      assert.ok(new Set(second[r].map(t => t.value)).size === second[r].length && second[r].every(t => t.x > Math.max(...panels.map(p => p.ends)) && t.x < 600 - 12), `the numbers of the second axis stand once at the end of the row: ${JSON.stringify(second[r])}`);
    }
    assert.equal(new Set(second.map(list => list.map(t => t.value).join())).size, 1, 'the same numbers in every row');
    return second.map(list => list.length > 0);
  };
  const far = (m, k) => (k ? 1 : 3) * m / 10, near = (m, k) => (k ? 10 : 1) * m; // Ana's numbers alone are far from her columns, those of all together are not
  for (const type of ['lineClusteredColumnComboChart', 'lineChart']) assert.deepEqual([1, 2, 3].map(n => read(type, far, n)), [[true, true, true], [true, true], [true]]);
  assert.deepEqual([1, 2, 3].map(n => read('lineClusteredColumnComboChart', near, n)), [[false, false, false], [false, false], [false]]);
  assert.deepEqual(read('lineClusteredColumnComboChart', near, 2, { valueAxis: [{ secShow: true }] }), [true, true]);
});

test('the axis below small multiples shows its own texts only', () => {
  const fields = [{ role: 'Category', label: 'Month', type: 'string' }, { role: 'Rows', label: 'Name', type: 'string' }, { role: 'Y', label: 'Sales' }, { role: 'Y2', label: 'Share' }], rows = ['Jan', 'Feb'].flatMap((m, o) => ['Ana', 'Ben'].map((n, k) => ({ p0: m, t0: m, o0: o, p1: n, t1: n, p2: 10 * o + k, t2: 's', p3: o + k, t3: 's' })));
  const texts = (type, n = 3) => belowOf(draw('Cartesian', { fields: fields.slice(0, n), rows }, { area: { width: 500, height: 400 }, v: { type } })).map(svg => [...svg.matchAll(/<text[^>]*>([^<]+)</g)].map(m => m[1])), months = ['Jan', 'Feb'];
  for (const [type, n] of [['columnChart', 3], ['lineChart', 4]]) assert.deepEqual(texts(type, n), [months, months], type); // not the values of a row a second time, of which only a half is in view
  for (const list of texts('barChart')) assert.ok(list.length > 1 && list.every(t => /^\d+$/.test(t)), `bars: ${list}`);
});

test('the highest value beside small multiples that scroll is whole', () => {
  const fields = [{ role: 'Category', label: 'Month', type: 'string' }, { role: 'Rows', label: 'Name', type: 'string' }, { role: 'Y', label: 'Sales' }], rows = Array.from({ length: 12 }, (_, o) => ['Ana', 'Ben'].map((n, k) => ({ p0: 'M' + o, t0: 'M' + o, o0: o, p1: n, t1: n, p2: 17 * o + k, t2: 's' }))).flat();
  // Where the axis ends at its highest value, that text reaches over the upper edge of the chart.
  const over = [200, 500].flatMap(height => [...draw('Cartesian', { fields, rows }, { area: { width: 260, height }, v: { type: 'columnChart' } }).matchAll(/<svg([^>]*)>((?:(?!<\/svg>).)*)<\/svg><div class="scroll"/g)].filter(m => [...m[2].matchAll(/<text[^>]* y="([\d.-]+)"/g)].some(t => +t[1] < 8)).map(m => m[1]));
  assert.equal(over.length, 4); for (const svg of over) assert.match(svg, /overflow:visible/);
});

test('the scroll bar below columns is whole', () => {
  const fields = [{ role: 'Category', label: 'Shop', type: 'string' }, { role: 'Y', label: 'Sales' }], rows = Array.from({ length: 200 }, (_, i) => ({ p0: 'S' + i, t0: 'S' + i, p1: 9, t1: '9' }));
  const box = type => /class="scroll" style="([^"]*)"/.exec(draw('Cartesian', { fields, rows }, { v: { type } }))[1];
  assert.match(box('columnChart'), /clip-path:polygon\(0 0, .*100% calc\(100% - 13px\), 100% 100%, 0 100%\)/); // the last 13 pixels are its own
});

const { Visual, titlesOf } = await import('../src/visuals/Visual.jsx'), classes = { largeTitle: { fontSize: 14, fontFace: 'DIN' }, lightLabel: { fontSize: 10, fontFace: 'Letters' } };
const framed = (box, { type = 'columnChart', ...v } = {}, text = classes) => renderToStaticMarkup(createElement(Visual, { v: { id: 'v', type, width: 300, height: 200, o: {}, box, ...v }, ui: { report: 'r', theme: { ...look, text }, selections: {} } }));

test('what has no room left below the titles does not stand outside the visual', () => {
  const cut = (height, type) => /^<div class="visual[^>]*overflow:hidden/.test(framed({ title: { text: 'Sales' }, subTitle: { show: true, text: 'by Month' } }, { type, height }));
  assert.deepEqual([cut(50), cut(200), cut(50, 'slicer')], [true, false, false]); // the list of a dropdown opens over its neighbours
  // A line as high as itself stands in its place and is not cut.
  for (const height of [1, 2, 40]) { const html = framed({}, { type: 'shape', height, o: { shape: [{ tileShape: 'line' }], outline: [{ weight: 1 }] } }); assert.deepEqual([/<svg[^>]* height="([\d.]+)"/.exec(html)[1], /^<div class="visual[^>]*overflow:hidden/.test(html)], [String(height), false], `a line of ${height} pixels`); }
});

test('a subtitle stays on one line unless the report lets it go over several, and then it takes the room of all of them', () => {
  const room = (letters, titleWrap) => +/<svg[^>]* height="([\d.]+)"/.exec(framed({ title: { text: 'Sales' }, subTitle: { show: true, text: 'x'.repeat(letters), titleWrap } }, { type: 'shape', o: { shape: [{ tileShape: 'line' }] } }))[1];
  assert.deepEqual([room(25), room(75), room(25, true), room(75, true)], [154, 154, 154, 120]);
});

test('a title and a subtitle say what those of Desktop say', () => {
  const of = (title, under, groups = 'Month', values = 'Sales') => titlesOf(values, groups, title, under), on = { show: true };
  assert.deepEqual([of({}), of({}, on), of({}, on, ''), of({ text: 'Own' }, on), of({}, { ...on, text: 'Own' }), of({ text: '' }, on), of({ text: '' }), of(undefined, on), of({}, on, 'Month', ''), of({ text: 'Own' }, on, 'Month', '')],
    [['Sales by Month', ''], ['Sales', 'by Month'], ['Sales', ''], ['Own', 'Sales by Month'], ['Sales by Month', 'Own'], ['', 'Sales by Month'], ['', ''], ['', ''], ['Month', ''], ['Own', 'Month']]);
  assert.deepEqual([of({}, { text: 'Sub' }), of({ text: 'Own' }, { text: 'Sub' })], [['Sales by Month', ''], ['Own', '']], 'a subtitle that nobody has turned on');
});

test('an automatic title names the values and the groups in the order of Desktop', () => {
  const title = (type, roles) => /class="title"[^>]*>([^<]*)</.exec(framed({ title: {} }, { type, fields: Object.entries(roles).flatMap(([role, labels]) => labels.split(',').map(label => ({ role, label, ...(/^(Month|Branch|Kind)$/.test(label) && { type: 'string' }) }))) }))?.[1];
  const wrong = [['gauge', { MaxValue: 'u16', MinValue: 'u04', TargetValue: 'Goal', Y: 'Amount' }, 'Amount, u04, u16 and Goal'], ['kpi', { Goal: 'Goal', Indicator: 'Amount', TrendLine: 'Month' }, 'Amount and Goal by Month'],
    ['waterfallChart', { Breakdown: 'Branch', Category: 'Month', Y: 'Amount' }, 'Amount by Month and Branch'], ['treemap', { Details: 'Branch', Group: 'Month', Values: 'Amount' }, 'Amount by Month and Branch'],
    ['scatterChart', { Category: 'Month', Series: 'Branch', Size: 'Amount', X: 'Amount', Y: 'Rate' }, 'Amount, Rate and Amount by Month and Branch'], ['lineStackedColumnComboChart', { Category: 'Month', Rows: 'Branch', Series: 'Kind', Y: 'Amount', Y2: 'Rate' }, 'Amount and Rate by Month, Kind and Branch'],
    ['columnChart', { Category: 'Month', Tooltips: 'Amount,Revenue', Y: 'Amount' }, 'Amount, Amount and Revenue by Month'], ['custom', { rows: 'Month', html: 'Amount' }, 'Amount by Month'], ['advancedSlicerVisual', { Values: 'Month' }, 'Month'], ['listSlicer', { Values: 'Month' }, 'Month'], ['textSlicer', { Values: 'Month' }, 'Month'],
    ['slicer', { Values: 'Month' }], ['card', { Values: 'Amount' }], ['multiRowCard', { Values: 'Month,Amount' }], ['tableEx', { Values: 'Month,Amount' }], ['cardVisual', { Data: 'Amount' }], ['decompositionTreeVisual', { Analyze: 'Amount', ExplainBy: 'Month' }]].filter(([type, roles, want]) => title(type, roles) !== want).map(([type, roles, want]) => `${type}: ${title(type, roles)}, not ${want}`);
  assert.deepEqual(wrong, []);
});

test('what a visual shows begins as far below its titles as in Desktop', () => {
  // The distance from the upper edge of the visual, without its border: what is above the title, every line, every space and the line between them.
  const top = (box, text) => { const html = framed(box, {}, text), n = re => [...html.matchAll(re)].reduce((n, m) => n + m.slice(1).reduce((a, b) => a + +(b ?? 0), 0), 0); return n(/class="visual[^>]*?padding:([\d.]+)px/g) + n(/class="title" style="[^"]*?line-height:([\d.]+)px/g) + n(/class="title" style="[^"]*?margin-top:([\d.]+)px/g) + n(/<hr style="[^"]*?border-top:([\d.]+)px[^"]*?margin:([\d.]+)px/g) + n(/class="body" style="margin-top:([\d.]+)px/g); };
  const on = { show: true }, set = s => ({ customizeSpacing: true, ...s }), title = {}, fields = [{ role: 'Y', label: 'Sales' }, { role: 'Category', label: 'Month', type: 'string' }];
  const older = (...boxes) => boxes.map(b => top({ ...b })), own = { text: 'Sales' };
  assert.deepEqual(older({}, { title: own }, { title: own, spacing: set() }, { title: own, spacing: set({ spaceBelowTitle: 0 }) }, { title: own, spacing: set({ spaceBelowTitle: 20 }) }, { title: own, spacing: { spaceBelowTitle: 20 } }, { title: own, spacing: set({ spaceBelowSubTitle: 20 }) }, { title: own, subTitle: { ...on, text: 'x' } }, { title: own, subTitle: { ...on, text: 'x' }, spacing: set({ verticalSpacing: 20 }) }, { title: own, subTitle: { ...on, text: 'x' }, spacing: set({ spaceBelowTitle: 20 }) },
    { title: own, divider: on, spacing: set({ spaceBelowTitle: 20, spaceAboveDivider: 20, spaceAbovePlotArea: 20 }) }, { title: own, divider: on }), [5, 24, 24, 19, 39, 24, 24, 46, 76, 61, 60, 30]);
  const fluent = { padding: { left: 16, top: 14, right: 16, bottom: 16 }, spacing: set({ spaceAboveSubtitle: 2, spaceAboveDivider: 16, spaceAbovePlotArea: 16, verticalSpacing: 2, spaceBelowSubTitle: 16 }) }, big = { ...own, fontSize: 15 }, under = { ...on, text: 'x', fontSize: 12 };
  assert.deepEqual([fluent, { ...fluent, title: big }, { ...fluent, title: { ...big, text: '' }, subTitle: under }, { ...fluent, title: big, subTitle: under }, { ...fluent, title: big, subTitle: under, spacing: { ...fluent.spacing, spaceBelowTitle: 20, spaceBelowSubTitle: 20, spaceAbovePlotArea: 20 } },
    { ...fluent, title: big, divider: on, spacing: { ...fluent.spacing, spaceAboveDivider: 20, spaceAbovePlotArea: 20 } }].map(b => top(b)), [14, 51, 51, 74, 78, 76]);
});

test('the colour behind a title goes from edge to edge and down to the chart, and a border without a colour is black', () => {
  const look = box => /class="visual" [^>]*style="([^"]*)"/.exec(framed({ title: { text: 'Sales', background: '#FFF2CC' }, border: { show: true }, background: { show: true }, ...box }))[1];
  assert.match(look({}), /background:linear-gradient\(#FFF2CC, #FFF2CC\) 0 0 \/ 100% 24px no-repeat, #FFFFFF.*border:1px solid #000000/);
  assert.match(look({ subTitle: { show: true, text: 'x' }, divider: { show: true } }), /100% 46px no-repeat/);
  assert.doesNotMatch(look({ title: { text: '', background: '#FFF2CC' } }), /gradient/);
});

test('the names of the web fonts of Power BI lead to the letters it draws', () => {
  assert.deepEqual(['DIN', 'wf_standard-font, helvetica, arial, sans-serif', 'wf_standard-font_light, helvetica, arial, sans-serif', "'Segoe UI Semibold', wf_segoe-ui_semibold, helvetica, arial, sans-serif", undefined].map(font),
    ['DIN, "Segoe UI", Selawik, sans-serif', 'DIN, "Segoe UI", Selawik, sans-serif', '"DIN Light", "Segoe UI", Selawik, sans-serif', '"Segoe UI Semibold", "Segoe UI", Selawik, sans-serif', '"Segoe UI", "Segoe UI", Selawik, sans-serif']);
});

test('the letters of a small chart get smaller in steps, as in Desktop', async () => {
  const { limited } = await import('../src/visuals/style.js'), o = { labels: [{ fontSize: 40 }], legend: [{ id: 'x', fontSize: 10, titleFontSize: 40 }], dataPoint: [{ fontSize: 40 }] };
  const at = side => limited(o, side, /^(labels|legend)$/);
  assert.deepEqual([239, 240, 319, 320, 459, 460, 539, 540].map(n => at(n).labels[0].fontSize), [9, 12, 12, 16, 16, 24, 24, 40]);
  // The labels of the data go by the room that the legend leaves.
  const rows = ['New', 'Old'].map(k => ({ p0: 'Jan', t0: 'Jan', p1: k, t1: k, p2: 7, t2: '7' })), fields = [{ role: 'Category', label: 'Month', type: 'string' }, { role: 'Series', label: 'Kind', type: 'string' }, { role: 'Y', label: 'Sales' }];
  const size = (legend, responsive) => +/font-size="([\d.]+)"[^>]*>7</.exec(draw('Cartesian', { fields, rows }, { area: { width: 400, height: 250 }, v: { type: 'clusteredColumnChart' }, o: { general: [{ responsive }], labels: [{ show: true, fontSize: 12 }], legend: [{ show: legend }] } }))[1];
  assert.deepEqual([size(false, true), size(true, true), size(true, false)], [16, 12, 16]);
  assert.deepEqual([at(330), at(239).legend, at(600)], [{ labels: [{ fontSize: 16 }], legend: [{ id: 'x', fontSize: 10, titleFontSize: 16 }], dataPoint: [{ fontSize: 40 }] }, [{ id: 'x', fontSize: 9, titleFontSize: 9 }], o]);
});

// Measured in charts of Desktop that are 1 to 10 pixels apart in size, under two base themes.
test('a low or a narrow chart leaves out the same texts as in Desktop', () => {
  const fields = [{ label: 'Month', role: 'Category', type: 'string' }, { label: 'Kind', role: 'Series', type: 'string' }, { label: 'Amount', role: 'Y', type: 'number', format: '0' }];
  const rows = ['Jan', 'Feb'].flatMap((m, i) => ['New', 'Old'].map(k => ({ p0: m, t0: m, p1: k, t1: k, p2: 100 + i * 100, t2: String(100 + i * 100) })));
  const said = (width, height, { type = 'clusteredColumnChart', responsive = true, position = 'Top' } = {}) => {
    const html = draw('Cartesian', { fields, rows }, { area: { width, height }, v: { type }, o: { general: [{ responsive }], categoryAxis: [{ showAxisTitle: true }], valueAxis: [{ showAxisTitle: true }], legend: [{ position }] } });
    const texts = [...html.matchAll(/<text[^>]*>([^<]*)</g)].map(m => m[1]), all = { names: /^J/, values: /^0$/, months: /^M(onth|.*…)$/, amounts: /^A(mount|.*…)$/ }; // a title that is longer than its axis ends with "…"
    return [...Object.keys(all).filter(k => texts.some(t => all[k].test(t))), ...(html.includes('class="legend"') ? [/flex-direction:row;[^"]*"><ul|flex-direction:row;[^"]*"><div/.test(html) ? 'legend beside' : 'legend'] : [])].join(' ');
  };
  const columns = (width, height, more) => said(width, height, more), bars = (width, height) => said(width, height, { type: 'clusteredBarChart' });
  assert.deepEqual([145, 144, 100, 99, 70, 69].map(h => columns(300, h)), ['names values months amounts legend', 'names values amounts legend', 'names values amounts legend', 'values amounts legend', 'values amounts legend', 'values amounts'], 'columns, by their height');
  assert.deepEqual([210, 209, 100, 99, 80, 79].map(w => columns(w, 300)), ['names values months amounts legend', 'names values months legend', 'names values months legend', 'names months legend', 'names months legend', 'names months'], 'columns, by their width');
  assert.deepEqual([145, 144, 100, 99].map(h => bars(300, h)), ['names values months amounts legend', 'names values months legend', 'names values months legend', 'names months legend'], 'bars, by their height');
  assert.deepEqual([210, 209, 100, 99].map(w => bars(w, 300)), ['names values months amounts legend', 'names values amounts legend', 'names values amounts legend', 'values amounts legend'], 'bars, by their width');
  assert.deepEqual([210, 209].map(w => columns(w, 300, { position: 'Right' }).split(' legend')[1]), [' beside', ''], 'a legend at the side goes to the top of a narrow chart');
  assert.equal(columns(200, 140, { responsive: false }), 'names values months amounts legend', 'a chart that is not responsive keeps everything');
  assert.deepEqual([upward(30), upward(74), upward(150), upward(300)], [3, 3, 5, 8], 'the axis of values never gets fewer than three steps');
});

test('the names below a chart stand level, slant or go over several lines as in Desktop', () => {
  const fields = [{ label: 'Name', role: 'Category', type: 'string' }, { label: 'Amount', role: 'Y', type: 'number', format: '0' }], amounts = [350, 450, 610, 710, 500, 550];
  const lists = { months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'], two: ['Coffee Maker', 'Desk Lamp', 'Office Chair', 'Paper Tray', 'Standing Desk', 'Water Bottle'], three: ['Black Office Chair', 'Large Standing Desk', 'Small Desk Lamp', 'Red Coffee Maker', 'Blue Water Bottle', 'White Paper Tray'],
    mixed: ['Notebook', 'Coffee Maker', 'Headphones', 'Desk Lamp', 'Pen', 'Water Bottle'], many: ['A name that has very many words in it', 'Second name with a few more words', 'The third name is somewhat shorter', 'Another long name with nine or ten words here', 'Number five has five words', 'The last of them all'] };
  const drawn = (theme, type, width, height, list, size, other) => { // other: the size of the values, when it is another one
    const look = theme === 'new' ? { maxMarginFactor: 50, innerPadding: 50 } : {}, own = { fontFamily: 'Real', showAxisTitle: false };
    const html = draw('Cartesian', { fields, rows: lists[list].map((p0, i) => ({ p0, t0: p0, o0: i, p1: amounts[i], t1: String(amounts[i]) })) }, { area: { width, height }, v: { type }, o: { general: [{ responsive: true }], categoryAxis: [{ ...own, ...look, fontSize: size }], valueAxis: [{ ...own, fontSize: other ?? size }], legend: [{ show: false }] } });
    const lines = Math.max(...[...html.matchAll(/<g style="pointer-events:none">((?:<text.*?<\/text>)+)/g)].map(m => m[1].split('<text').length - 1)), bars = [...html.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"[^>]*data-i/g)].map(m => m.slice(1).map(Number));
    return [html.includes('rotate(-35') ? 'slanted' : lines > 1 ? lines + ' lines' : 'level', ...(bars.length ? [bars[0][1] + bars[0][2], Math.min(...bars.map(b => b[0])), Math.min(...bars.map(b => b[1]))] : [])];
  };
  const wrong = [], check = (seen, ...chart) => { const [way, foot, left, top] = drawn(...chart), [asked, foot_, left_, top_] = seen; const off = (want, is, by) => want !== undefined && !(Math.abs(want - is) <= by); if (way !== asked || off(top_, top, 1) || off(foot_, foot, 1.5) || off(left_, left, 2)) wrong.push(`${chart.join(' ')}: ${way} ${foot?.toFixed(1)} ${left?.toFixed(1)} ${top?.toFixed(1)}, in Desktop ${seen.join(' ')}`); };
  // What Desktop shows: the way, the foot of the columns, the left of the first one, the top of the highest. Under the newest theme, and under an older one.
  for (const type of ['columnChart', 'lineChart']) for (const theme of ['new', 'old']) {
    for (const [width, way] of [[190, 'slanted'], [210, 'slanted'], [220, 'level'], [290, 'level']]) check([way], theme, type, width, 200, 'months', 9);
    for (const [width, way] of [[200, 'slanted'], [240, 'slanted'], ...(theme === 'new' ? [[280, 'slanted']] : []), [320, '2 lines'], [400, '2 lines'], [480, '2 lines']]) check([way], theme, type, width, 240, 'two', theme === 'new' && width >= 240 ? 10.5 : 9);
  }
  for (const height of [120, 160, 200]) check(['slanted', height - 74, 58.8], 'new', 'columnChart', 262, height, 'two', 9); // Desktop: 260, where the letters here are a little wider than in a browser
  for (const [width, height, list, size, ...seen] of [[200, 200, 'months', 9, 'slanted', 158, 40.8], [220, 200, 'months', 9, 'level', 175, 42], [200, 240, 'two', 9, 'slanted', 166, 54.8], [240, 240, 'two', 10.5, 'slanted', 156, 57.4, 25.5], [280, 240, 'two', 10.5, 'slanted', 156, 59.9], [320, 240, 'two', 10.5, '2 lines', 188, 51.2], [480, 240, 'two', 10.5, '2 lines', 188, 61.4],
    [240, 240, 'mixed', 10.5, 'slanted', 159, 57.4, 27.6], [360, 240, 'mixed', 10.5, 'slanted', 159, 65], [400, 240, 'mixed', 10.5, 'slanted', 159, 63.8], [480, 240, 'mixed', 10.5, 'slanted', 159, 61.4], [300, 250, 'many', 10.5, '6 lines', 122], [500, 250, 'many', 10.5, '6 lines', 122], [600, 250, 'many', 10.5, '5 lines', 141], [700, 250, 'many', 10.5, '4 lines', 160],
    [480, 120, 'many', 9, '3 lines', 58], [480, 160, 'many', 9, '5 lines', 66], [480, 300, 'many', 10.5, '7 lines', 153], [250, 200, 'three', 9, 'slanted', 106], [250, 300, 'three', 10.5, 'slanted', 193]]) check(seen, 'new', 'columnChart', width, height, list, size);
  for (const [size, ...seen] of [[11, 'level', 271, 44], [12, 'slanted', 250, 44], [14, 'slanted', 243, 44], [16, 'slanted', 238, 46.8], [18, 'slanted', 231, 52.4], [20, 'slanted', 225, 58]]) check(seen, 'new', 'columnChart', 250, 300, 'months', size, 9);
  for (const [width, height, list, ...seen] of [[200, 240, 'two', 'slanted', 166, 54.3], [240, 240, 'two', 'slanted', 166, 56.8], [320, 240, 'two', '2 lines', 194, 47.5], [200, 240, 'mixed', 'slanted', 169, 54.3], [280, 240, 'mixed', 'slanted', 169, 51.8], [400, 240, 'mixed', 'slanted', 169, 52.3],
    [300, 250, 'many', 'slanted', 173], [400, 250, 'many', '3 lines', 188], [480, 120, 'many', 'level', 90], [480, 160, 'many', '2 lines', 114], [480, 500, 'many', '5 lines', 405.9], [260, 120, 'two', 'slanted', 76], [260, 200, 'two', 'slanted', 136], [260, 400, 'two', 'slanted', 326], [250, 200, 'three', 'slanted', 136], [250, 400, 'three', 'slanted', 306]]) check(seen, 'old', 'columnChart', width, height, list, 9);
  assert.deepEqual(wrong, []);
});

test('a value axis is rounded twice: before and after the names below it have their room', () => {
  const fields = [{ label: 'Name', role: 'Category', type: 'string' }, { label: 'Amount', role: 'Y', type: 'number', format: '0' }], lists = { two: ['Coffee Maker', 'Desk Lamp', 'Office Chair', 'Paper Tray', 'Standing Desk', 'Water Bottle'], months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'] }, own = { fontFamily: 'Real', showAxisTitle: false };
  const values = (type, width, height, list, size) => [...draw('Cartesian', { fields, rows: lists[list].map((p0, i) => ({ p0, t0: p0, o0: i, p1: [350, 450, 610, 710, 500, 550][i], t1: 'x' })) }, { area: { width, height }, v: { type }, o: { categoryAxis: [{ ...own, fontSize: size, maxMarginFactor: 50, innerPadding: 50 }], valueAxis: [{ ...own, fontSize: size }], legend: [{ show: false }] } }).matchAll(/>(\d+)<\/text>/g)].map(m => +m[1]);
  // As in Desktop: a line in a chart 240 high, where the slanted names leave less than 150 pixels, begins at 200; with more room it begins at 300.
  assert.deepEqual([values('lineChart', 240, 240, 'two', 10.5), values('lineChart', 190, 200, 'months', 9), values('columnChart', 190, 200, 'months', 9), values('columnChart', 240, 240, 'two', 10.5)], [[200, 400, 600, 800], [400, 600, 800], [0, 200, 400, 600, 800], [0, 500]]);
});

test('columns that scroll are in view as a whole or not at all', () => {
  const fields = [{ label: 'Name', role: 'Category', type: 'string' }, { label: 'Amount', role: 'Y', type: 'number', format: '0' }], rows = Array.from({ length: 9 }, (_, i) => ({ p0: 'N' + i, t0: 'N' + i, p1: 100 + i, t1: String(100 + i) }));
  for (const [look, hidden] of [[{}, true], [{ innerPadding: 50 }, false]]) { // an older theme leaves more room beside the first column than between two columns
    const html = draw('Cartesian', { fields, rows }, { area: { width: 150, height: 200 }, v: { type: 'columnChart' }, o: { categoryAxis: [look], legend: [{ show: false }] } });
    const seen = +/class="scroll" style="width:([\d.]+)px/.exec(html)[1], strip = +(/clip-path:polygon\(0 0, ?calc\(100% - ([\d.]+)px\) 0/.exec(html)?.[1] ?? 0), from = +/class="scroll"[^]*?viewBox="([\d.]+) 0/.exec(html)[1];
    const bars = [...html.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="[\d.]+"[^>]*data-i/g)].map(m => [+m[1] - from, +m[1] + +m[2] - from]), end = seen - strip;
    assert.equal(strip > 0, hidden); assert.deepEqual(bars.filter(([a, b]) => a < end - 0.01 && b > end + 0.01), [], `the view ends at ${end}`); assert.ok(bars.filter(([, b]) => b <= end + 0.01).length >= 4);
  }
});

test('a bar chart keeps half of its last value free at the right, also when the axis goes on behind that value', () => {
  const fields = [{ label: 'Name', role: 'Category', type: 'string' }, { label: 'Amount', role: 'Y', type: 'number', format: '0' }], rows = [['Coffee Maker', 350], ['Desk Lamp', 450], ['Office Chair', 610], ['Paper Tray', 710], ['Standing Desk', 500], ['Water Bottle', 550]].map(([p0, p1]) => ({ p0, t0: p0, p1, t1: String(p1) })), own = { fontFamily: 'Real', fontSize: 9, showAxisTitle: false };
  const end = width => { const html = draw('Cartesian', { fields, rows }, { area: { width, height: 210 }, v: { type: 'barChart' }, o: { categoryAxis: [{ ...own, innerPadding: 50, maxMarginFactor: 50 }], valueAxis: [own], legend: [{ show: false }] } }); return [/>500</.test(html) && !/>600</.test(html), ...[...html.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="[\d.]+"[^>]*data-i/g)].map(m => +m[1] + +m[2])]; };
  for (const [width, seen] of [[200, 178.9], [250, 223.2], [300, 267.6]]) { const [ends, ...bars] = end(width); assert.ok(ends, 'the axis shows 0 and 500 only'); assert.ok(Math.abs(Math.max(...bars) - seen) < 1.5, `${width} wide: the longest bar ends at ${Math.max(...bars)}, in Desktop at ${seen}`); }
});

test('both axes of a scatter chart are rounded twice, as in Desktop', () => {
  const rows = [[350, 0.35], [450, 0.45], [500, 0.5], [550, 0.55], [610, 0.61], [710, 0.71]].map(([x, y], i) => ({ p0: 'S' + i, t0: 'S' + i, p1: x, t1: String(x), p2: y, t2: 's' })), fields = [{ role: 'Category', label: 'Shop', type: 'string' }, { role: 'X', label: 'Amount', format: '0' }, { role: 'Y', label: 'Rate', format: '0%' }], own = { fontFamily: 'Real', fontSize: 9, showAxisTitle: false };
  const ends = (width, more) => [...draw('Cartesian', { fields, rows }, { area: { width, height: 200 }, v: { type: 'scatterChart' }, o: { categoryAxis: [{ ...own, ...more }], valueAxis: [own], legend: [{ show: false }] } }).matchAll(/>(\d{3})</g)].map(m => +m[1]);
  assert.deepEqual([ends(200), ends(200, { start: 300 })], [[200, 400, 600, 800], [400, 600, 800]]); // 350 to 710 become 300 to 800, and that is not round for steps of 200
});

test('small multiples stand in a grid of fixed places, as in Desktop', () => {
  const fields = [{ role: 'Category', label: 'Month', type: 'string' }, { role: 'Rows', label: 'Name', type: 'string' }, { role: 'Y', label: 'Sales' }];
  const grid = (count, { columnCount, rowCount, height = 440, type = 'columnChart', months = 6, title } = {}) => {
    const rows = Array.from({ length: months * count }, (_, i) => ({ p0: 'M' + i % months, t0: 'M' + i % months, o0: i % months, p1: 'Place ' + Math.floor(i / months), t1: 'Place ' + Math.floor(i / months), p2: 100 + i, t2: 's' }));
    const html = draw('Cartesian', { fields, rows }, { area: { width: 490, height }, v: { type }, o: { general: [{ responsive: true }], smallMultiplesLayout: [{ columnCount, rowCount }], categoryAxis: [{ showAxisTitle: title }], legend: [{ show: false }] } });
    const names = [...html.matchAll(/>(Place \d+)</g)].length, places = [...html.matchAll(/data-at="(\w+)-(\d+)"/g)].map(m => m[1] + '-' + m[2]), below = html.slice(html.indexOf('data-at="below'));
    return { names, rows: new Set(places.filter(p => !p.startsWith('below')).map(p => p.split('-')[0])).size, below: places.filter(p => p.startsWith('below')).length, months: html.includes('data-at="below') ? [...below.matchAll(/>M\d+<\/text>/g)].length : 0, inside: [...html.slice(0, html.indexOf('data-at="below')).matchAll(/>M0</g)].length, scrolls: /class="scroll" style="[^"]*overflow-x:hidden/.test(html), title: />Month</.test(html), html };
  };
  const of = (...given) => { const { names, rows, below, months, inside, scrolls } = grid(...given); return [names, rows, below, months, inside, scrolls]; };
  // [names of panels, rows with an axis, columns with an axis below, months below, months inside the panels, one scroll bar for all]
  assert.deepEqual(of(1), [1, 2, 2, 12, 0, false], 'two by two when nobody said anything, also for one value');
  assert.deepEqual(of(5), [5, 3, 2, 12, 0, true], 'the axis below stays when the panels scroll');
  assert.deepEqual(of(2, { columnCount: 1, rowCount: 4 }), [2, 4, 1, 6, 0, false]);
  assert.deepEqual(of(5, { columnCount: 3 }), [5, 2, 3, 18, 0, false]);
  // What a low visual leaves out: first its title below, then the names of the panels, then the axis below.
  const low = (height, more) => { const { names, months, title } = grid(2, { height, title: true, ...more }); return [title && 'title', names && 'names', months && 'months'].filter(Boolean).join(' '); };
  assert.deepEqual([230, 220, 180, 170].map(h => low(h)), ['title names months', 'names months', 'names months', '']);
  assert.deepEqual([280, 270, 240, 230].map(h => low(h, { columnCount: 1, rowCount: 4 })), ['names months', 'months', 'months', '']);
  // Panels that are too narrow for their columns scroll together with the axis below them, so only that one has a scroll bar.
  const { html } = grid(4, { months: 30 }); assert.equal([...html.matchAll(/data-at="\d-\d" class="multiple"/g)].length, 4); assert.doesNotMatch(html, /data-at="below-\d" class="multiple"/);
});

test('the plots of small multiples stand where those of Desktop stand', () => {
  const fields = [{ role: 'Category', label: 'Month', type: 'string' }, { role: 'Rows', label: 'Name', type: 'string' }, { role: 'Y', label: 'Sales' }], months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
  const places = (type, [width, height], [rowCount, columnCount], parts, names) => {
    const rows = parts.flatMap((values, k) => values.map((v, n) => ({ p0: months[n], t0: months[n], o0: n, p1: 'Place ' + k, t1: 'Place ' + k, p2: v, t2: String(v) }))), flat = type === 'barChart', own = { fontFamily: 'Real', fontSize: names === 9 ? 10.5 : 10, showAxisTitle: false };
    const html = draw('Cartesian', { fields, rows }, { area: { width, height }, v: { type }, o: { general: [{ responsive: true }], smallMultiplesLayout: [{ columnCount, rowCount }], subheader: [{ fontSize: names, fontFamily: 'DIN' }], categoryAxis: [{ ...own, innerPadding: 50, maxMarginFactor: names === 9 ? 50 : 25 }], valueAxis: [own], legend: [{ show: false }] } });
    const panel = panelsOf(html)[0], head = +/<div style="position:absolute;top:([\d.]+)/.exec(panel.slice(panel.indexOf('</div>')))[1], texts = [...(flat ? belowOf(html)[0] : panel).matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"[^>]*>(\d+)</g)];
    return Object.fromEntries(texts.map(([, x, y, size, text]) => [text, Math.round(flat ? +x : head + +y - 0.35 * size)]));
  };
  const close = (got, seen, what) => assert.ok(Object.keys(got).join() === Object.keys(seen).join() && Object.keys(seen).every(k => Math.abs(got[k] - seen[k]) <= 3), `${what}: ${JSON.stringify(got)}, in Desktop ${JSON.stringify(seen)}`);
  const two = [[275, 302, 232, 356, 286, 216], [279, 178, 174, 267, 166, 162]], one = [[555, 482, 408, 623, 451, 378]], three = [[184, 181, 178, 175, 267, 250], [196, 162, 128, 110, 100, 90], [181, 146, 111, 105, 100, 90]];
  // 9: names of the panels as large as in the newest theme, 12: as in the older ones.
  close(places('columnChart', [490, 440], [4, 1], two, 9), { 0: 83.4, 200: 59, 400: 35.4 }, 'four low rows');
  close(places('columnChart', [490, 440], [2, 2], two, 12), { 0: 186.3, 200: 114.6, 400: 42.9 }, 'two by two');
  close(places('columnChart', [320, 250], [1, 3], three, 9), { 0: 174.4, 200: 83.2 }, 'a low visual');
  close(places('columnChart', [320, 150], [1, 3], three, 9), { 0: 91.2, 200: 47.8 }, 'a lower one');
  // Lines whose axis does not begin at zero: no value stands at the foot, so the plot is half a text higher. The values are as round as the height of the whole panel allows, then as that of the plot.
  close(places('lineChart', [490, 440], [2, 2], one, 9), { 400: 149.3, 600: 75.8 }, 'lines, the newest theme');
  close(places('lineChart', [490, 440], [2, 2], one, 12), { 400: 169, 500: 118.4, 600: 67.8 }, 'lines, an older theme');
  close(places('lineChart', [490, 440], [4, 1], two, 9), { 200: 75.2, 400: 36.4 }, 'lines in low rows');
  // Bars end earlier: half of a value stands at the right of every panel.
  close(places('barChart', [490, 440], [1, 4], two, 9), { 0: 50.3, 200: 91.3, 400: 132.2 }, 'bars');
});

test('small multiples fill their visual, and when it is too low the scroll bar covers nothing', () => {
  const fields = [{ role: 'Category', label: 'Month', type: 'string' }, { role: 'Rows', label: 'Name', type: 'string' }, { role: 'Y', label: 'Sales' }, { role: 'Y2', label: 'Share' }], rows = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'].flatMap((m, n) => ['Ana', 'Ben', 'Cleo'].map((name, k) => ({ p0: m, t0: m, o0: n, p1: name, t1: name, p2: 100 * n + k, t2: 's', p3: n / 10, t3: 's' })));
  const wrong = [], heights = {}; // heights: of the charts, by the way their names stand
  for (const width of [400, 450, 500, 550, 600, 650, 700]) for (const height of [110, 300]) for (const columnCount of [1, 2, 3]) {
    const html = draw('Cartesian', { fields, rows }, { area: { width, height }, v: { type: 'lineClusteredColumnComboChart' }, o: { smallMultiplesLayout: [{ columnCount }], legend: [{ show: false }] } });
    const low = Math.max(...[...html.matchAll(/position:absolute;left:[\d.]+(?:px)?;top:([\d.]+)(?:px)?;width:[\d.]+px;height:([\d.]+)px"><div/g)].map(m => +m[1] + +m[2])) > height + 1;
    const [, room, from] = /<svg width="([\d.]+)"[^>]*position:absolute;left:([\d.]+)px/.exec(html); // the numbers of the second axis
    if (height === 300 && low) wrong.push(`${width} x ${height}, ${columnCount} in a row: higher than the visual`);
    if (height === 300) (heights[`${columnCount} in a row, names ${/rotate\((-?\d+)/.exec(html)?.[1] ?? 'level'}${html.includes('class="scroll" style="width') ? ', scrolls' : ''}`] ??= new Set()).add(Math.round(/<clipPath id="[^"]*"><rect [^>]*height="([\d.]+)"/.exec(html)[1]));
    if (+from + +room > width - (low ? 10 : 0) + 0.1) wrong.push(`${width} x ${height}, ${columnCount} in a row: ends at ${+from + +room}`);
  }
  for (const [way, found] of Object.entries(heights)) if (Math.max(...found) - Math.min(...found) > 5) wrong.push(`${way}: ${[...found].join(' or ')} high`);
  assert.deepEqual(wrong, []);
});

test('a stack in small multiples has no total where it has no value, and a combo chart has its own line in every panel', () => {
  const names = ['Ana', 'Ben'], fields = [{ role: 'Category', label: 'Month', type: 'string' }, { role: 'Rows', label: 'Name', type: 'string' }, { role: 'Series', label: 'Kind', type: 'string' }, { role: 'Y', label: 'Sales' }, { role: 'Y2', label: 'Goal' }], row = (m, n, k, v) => ({ p0: 'M' + m, t0: 'M' + m, o0: m, p1: n, t1: n, ...(k && { p2: k, t2: k }), p3: v, t3: String(v), p4: v * 2, t4: String(v * 2) });
  const rows = [1, 2, 3].flatMap(m => names.flatMap((n, k) => m === 2 && !k ? [] : ['New', 'Old'].map(kind => row(m, n, kind, 10 + 10 * k)))), levels = [{ open: [0, 1], rows: [1, 2, 3].flatMap(m => names.flatMap((n, k) => m === 2 && !k ? [] : [row(m, n, null, 20 + 20 * k)])) }];
  const of = (type, more, used = fields) => panelsOf(draw('Cartesian', { fields: used, rows, levels }, { area: { width: 320, height: 400 }, v: { type }, o: { smallMultiplesLayout: [{ columnCount: 1 }], ...more } }));
  assert.deepEqual(of('columnChart', { totals: [{ show: true }], valueAxis: [{ show: false }] }, fields.slice(0, 4)).map(svg => [...svg.matchAll(/>(\d+)</g)].map(m => +m[1])), [[20, 20], [40, 40, 40]]);
  const lines = of('lineStackedColumnComboChart', { valueAxis: [{ secShow: false }] }).map(svg => near(svg)), [[, high], [, higher]] = lines;
  function near(svg) { const [, d] = /<path d="([^"]*)" fill="none"/.exec(svg); return [d.split('M').length - 1, ...new Set([...d.matchAll(/,([\d.]+)/g)].map(m => Math.round(m[1])))]; }
  assert.deepEqual([lines.map(l => l.length), lines[0][0], lines[1][0], high > higher], [[2, 2], 2, 1, true], `Ana 40, Ben 80, both level: ${JSON.stringify(lines)}`);
});

test('slicers have the looks of Desktop: a header, square marks, the letters of the theme', () => {
  const text = { title: { fontSize: 12, fontFace: 'Verdana', color: '#005500' }, largeLightLabel: { fontSize: 12.6, fontFace: 'Arial', color: '#111111' }, lightLabel: { fontSize: 10.5, fontFace: 'Tahoma', color: '#222222' }, smallLabel: { fontSize: 9, fontFace: 'Georgia', color: '#333333' }, label: { fontSize: 11.25, fontFace: 'Impact' } }, theme = { ...look, text, foreground: '#242424', background: '#FAFAFA' };
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'], slicer = (o = {}, { type = 'slicer', name = 'Slicer', ...more } = {}) => draw(name, { fields: [{ role: 'Values', label: 'Month' }], rows: months.map(m => ({ p0: m, t0: m })) }, { o, v: { type, ...more.v }, theme, chosen: [], ...more });
  const mode = m => ({ data: [{ mode: m }] }), header = html => />Month<\/div>/.test(html);
  // The name of the field stands above every older slicer, in the letters of a title, unless the report takes it away. The newer ones have a title instead.
  for (const o of [{}, mode('Dropdown'), mode('Tile'), { header: [{ show: true }] }]) assert.match(slicer(o), /font-family:Verdana[^"]*font-size:16px[^"]*color:#005500[^"]*">Month<\/div>/, JSON.stringify(o));
  assert.deepEqual([slicer({ header: [{ show: false }] }), slicer({}, { type: 'listSlicer' }), slicer({}, { type: 'textSlicer' })].map(header), [false, false, false]);
  // Marks are square, also where only one value can be chosen; round are those of a slicer that must have a value and those of the newer list.
  const round = (selection, more) => /class="choices[^"]* round"/.test(slicer({ selection: [selection] }, more));
  assert.deepEqual([round({}), round({ singleSelect: true }), round({ singleSelect: false }), round({ strictSingleSelect: true }), round({}, { type: 'listSlicer' }), round({ singleSelect: false }, { type: 'listSlicer' })], [false, false, false, true, true, false]);
  // The letters: of the list, of a dropdown (which has no ground of its own), of the newer list (only the size), of the newer text slicer.
  assert.match(slicer(), /<label style="padding:4px 8px[^"]*line-height:normal;font-family:Arial[^"]*font-size:16\.8px;color:#242424/); assert.match(slicer({ items: [{ textSize: 9, padding: 8 }] }), /<label style="padding:8px 8px[^"]*font-size:12px/);
  assert.match(slicer(mode('Dropdown')), /<button[^>]*font-family:Tahoma[^"]*font-size:14px;[^"]*color:#222222;background:transparent;border:1px solid #EAEAEA/); assert.match(slicer({ ...mode('Dropdown'), items: [{ textSize: 14, background: '#123456' }] }), /<button[^>]*font-size:18\.6+\d*px;[^"]*background:#123456/);
  assert.match(slicer({}, { type: 'listSlicer' }), /font-family:&quot;Segoe UI&quot;[^"]*font-size:16px/); assert.match(slicer({}, { type: 'textSlicer' }), /<input type="search"[^>]*font-family:Impact[^"]*font-size:15px/);
  // Tiles fill their columns evenly: six values that would fit into five rows stand in two columns of three.
  assert.match(slicer(mode('Tile'), { area: { width: 390, height: 266 } }), /--shown:2;--lines:3/); assert.match(slicer(mode('Tile')), /<label style="[^"]*font-family:Tahoma[^"]*font-size:14px;color:#222222[^"]*background:#FAFAFA/);
  // Buttons have the face of a title; under the older themes their text stands at the left.
  const button = classic => /<button[^>]*style="([^"]*)"/.exec(slicer({}, { type: 'advancedSlicerVisual', name: 'ButtonSlicer', theme: { ...theme, classic } }))[1];
  assert.match(button(), /font-family:Verdana/); for (const [style, side, padding] of [[button(), 'center', '0'], [button(true), 'flex-start', '0 12px']]) for (const one of ['flex-direction:column', 'justify-content:center', 'align-items:' + side, 'padding:' + padding]) assert.ok(style.split(';').includes(one), one);
});

test('boxes of a slicer grow with their letters, and a period that nobody chose filters nothing', () => {
  const theme = { ...look, text: { smallLabel: { fontSize: 9, fontFace: 'Georgia', color: '#333333' } } }, between = (o, more) => draw('Slicer', { fields: [{ role: 'Values', label: 'Steps', type: 'int64' }], rows: [1, 9].map(n => ({ p0: n, t0: String(n) })) }, { o: { data: [{ mode: 'Between' }], ...o }, v: { type: 'slicer', range: true }, theme, chosen: [], ...more });
  // With "responsive" off the two boxes stay on one line, and the slider has narrow handles close below them.
  const stiff = responsive => /class="range stiff"/.test(between({ ...(responsive !== undefined && { general: [{ responsive }] }) })); assert.deepEqual([stiff(), stiff(true), stiff(false)], [false, false, true]);
  assert.match(between(), /class="box" style="font-family:Georgia[^"]*font-size:12px;color:#333333/); assert.match(between({ numericInputStyle: [{ textSize: 14 }] }), /class="box" style="[^"]*font-size:18\.6/);
  const line = classic => /--color:([^;]*)/.exec(between({}, { theme: { ...theme, classic } }))[1]; assert.equal(line(), 'var(--page-ink, #252423)'); assert.equal(line(true), 'var(--page-soft, #605E5C)');
  const last = data => draw('Slicer', { fields: [{ role: 'Values', label: 'Day', type: 'dateTime' }], rows: [] }, { o: { data: [{ mode: 'Relative', ...data }] }, v: { type: 'slicer' }, theme, chosen: [] });
  assert.match(last(), /<option value="" selected="">Select<\/option>/); assert.match(last(), /No filters applied/); assert.match(last(), /type="number"[^>]*value="1"/);
  assert.match(last({ relativeDuration: 12, relativePeriod: 'Months' }), /<option value="Months" selected="">/); assert.doesNotMatch(last({ relativeDuration: 12, relativePeriod: 'Months' }), /No filters applied/);
});

test('the names at the end of lines have the colour of the theme, and a title longer than its axis is cut', () => {
  const fields = [{ role: 'Category', label: 'Month', type: 'string' }, { role: 'Series', label: 'Branch', type: 'string' }, { role: 'Y', label: 'A name that is much longer than the axis', format: '#,0' }];
  const rows = ['Jan', 'Feb', 'Mar'].flatMap(m => ['Ana', 'Ben'].map((b, i) => ({ p0: m, t0: m, p1: b, t1: b, p2: 10 + i * 9, t2: '10' })));
  const line = (seriesLabels, more) => draw('Cartesian', { fields, rows }, { v: { type: 'lineChart' }, o: { seriesLabels: [{ show: true, ...seriesLabels }], legend: [{ show: false }], ...more } });
  const color = html => [...html.matchAll(/<text([^>]*)>(?:<title>[^<]*<\/title>)?(?:Ana|Ben)</g)].map(m => /fill="([^"]*)"/.exec(m[1])[1]).sort();
  assert.deepEqual(color(line({})), look.dataColors, 'without a theme'); assert.deepEqual(color(line({ seriesColor: '#605E5C' })), ['#605E5C', '#605E5C'], 'of an older theme');
  assert.deepEqual(color(line({ seriesColor: '#605E5C', seriesMatchColor: true })), look.dataColors, 'of the theme of today');
  const titles = (width, height) => [...draw('Cartesian', { fields, rows }, { area: { width, height }, v: { type: 'columnChart' }, o: { valueAxis: [{ showAxisTitle: true }], legend: [{ show: false }] } }).matchAll(/>(A name[^<]*)</g)].map(m => m[1]);
  assert.match(titles(320, 200).at(-1), /^A name that.*…$/); assert.equal(titles(320, 900).at(-1), fields[2].label);
});

// Measured in funnels of Desktop that are 60 to 600 pixels high and 80 to 640 wide, under two base themes (letters of 10.5 and of 10 points).
test('a funnel has its bars, lines and texts where Desktop has them', () => {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'], funnel = (width, height, { size = 10.5, names = months, amounts = [350, 450, 610, 710, 500, 550], ...o } = {}) => {
    const own = { fontSize: size, fontFamily: 'Real' }, html = draw('Funnel', { fields: [{ role: 'Category', label: 'Month', type: 'string' }, { role: 'Y', label: 'Amount', format: '#,0' }], rows: names.map((n, i) => ({ p0: n, t0: n, p1: amounts[i % 6], t1: String(amounts[i % 6]) })) },
      { area: { width, height }, o: { categoryAxis: [{ ...own, ...o.category }], labels: [{ ...own, ...o.labels }], percentBarLabel: [{ ...own, ...o.percent }] } });
    const bars = [...html.matchAll(/<rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([-\d.]+)"/g)].map(m => { const [x, y, w, h] = m.slice(1).map(Number); return { left: x, right: x + w, top: y, foot: y + h }; });
    const texts = [...html.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)"[^>]*text-anchor="(\w+)"[^>]*>(?:<title>[^<]*<\/title>)?([^<]*)</g)].map(([, x, y, side, text]) => ({ x: +x, y: +y, side, text })), shares = texts.filter(t => /%$/.test(t.text) && t.side === 'middle');
    return { html, top: bars[0].top, foot: bars.at(-1).foot, left: Math.min(...bars.map(b => b.left)), right: Math.max(...bars.map(b => b.right)), bars, texts, lines: /<path/.test(html), shares,
      names: names.filter(n => texts.some(t => t.text === n)), values: texts.filter(t => /^\d+$/.test(t.text)).map(t => (t.side === 'start' ? 'beside ' : t.side === 'end' ? 'end ' : '') + t.text) };
  };
  const wrong = [], check = (what, got, seen) => { if (!(Math.abs(got - seen) <= 1.7)) wrong.push(`${what}: ${got}, in Desktop ${seen}`); };
  // [width, height, top of the first bar, foot of the last one, left and right end of the longest one, points]
  for (const [w, h, top, foot, left, right, size] of [[200, 60, 1.6, 59.6, 5.7, 194.9], [200, 80, 2, 79.3, 43, 194.6], [200, 120, 2.6, 118.6, 43, 194.6], [200, 140, 29.2, 110.5, 43, 194.6], [200, 180, 33.3, 146.5, 43, 194.6], [250, 200, 34.5, 163.7, 43.3, 245.1], [250, 320, 46.7, 271.5, 43.3, 245.1], [250, 500, 69.8, 428.4, 43.3, 245.1],
    [250, 600, 119.7, 478.5, 43.3, 245.1], [200, 140, 28.4, 112.8, 41.1, 194.1, 10], [200, 180, 32.4, 148.7, 41.1, 194.1, 10], [230, 232, 36.2, 194, 42.3, 224.6, 10]]) {
    const f = funnel(w, h, { size }); for (const [name, seen] of Object.entries({ top, foot, left, right })) check(`${name} in ${w} x ${h} (${size ?? 10.5} pt)`, f[name], seen);
    assert.deepEqual([f.lines, f.shares.length, f.names.length], [h >= 140, h >= 140 ? 2 : 0, h >= 80 ? 6 : 0], `${w} x ${h}`);
  }
  const two = { names: ['New', 'Old'], amounts: [1902, 1268] }; for (const [h, top, foot] of [[140, 40.6, 97.6], [300, 90.5, 207.7], [600, 240.4, 357.7]]) { const f = funnel(160, h, two); check(`top of two in ${h}`, f.top, top); check(`foot of two in ${h}`, f.foot, foot); }
  const year = { names: Array.from({ length: 12 }, (_, i) => 'M' + i) }; assert.deepEqual([100, 150, 200, 240].map(h => { const f = funnel(240, h, year); return [f.names.length, f.lines]; }), [[0, false], [12, false], [12, false], [12, true]], 'twelve bars');
  check('first share', funnel(250, 600).shares[0].y - 4.9, 68); check('last share', funnel(250, 200).shares[1].y - 4.9, 188.9); assert.deepEqual(funnel(250, 200).shares.map(s => s.text), ['100%', '157.1%']);
  // Values stand in the bar when it is high enough, else beside it: not outside the visual, and not over another one.
  for (const [w, h, size, ...seen] of [[200, 60, 10.5], [200, 80, 10.5, 450], [200, 100, 10.5, 450], [200, 100, 10, 350], [200, 120, 10.5, 350, 450], [200, 140, 10.5, 350], [200, 140, 10, 350], [200, 160, 10.5, 350], [200, 160, 10, 350, 450], [200, 180, 10.5, 350, 450], [120, 200, 10.5], [160, 200, 10.5, 350], [240, 200, 10.5, 350, 450, 500], [280, 200, 10.5, 350, 450, 500, 550], [500, 200, 10.5, 350, 450, 610, 500, 550]])
    assert.deepEqual(funnel(w, h, { size }).values, seen.map(n => 'beside ' + n), `beside the bars in ${w} x ${h} (${size} pt)`);
  for (const [h, size, inside] of [[224, 10.5, false], [228, 10.5, true], [204, 10, false], [208, 10, true]]) assert.equal(funnel(230, h, { size }).values[0], inside ? '350' : 'beside 350', `${h} high, ${size} pt`);
  assert.deepEqual([13, 14].map(fontSize => funnel(230, 260, { labels: { fontSize } }).values[0]), ['350', 'beside 350'], 'larger letters');
  assert.deepEqual(funnel(280, 260, { labels: { labelPosition: 'OutsideEnd' } }).values, ['beside 350', 'beside 450', 'end 610', 'end 710', 'beside 500', 'beside 550']);
  // Long names are cut, and the longest bars begin before the end of them.
  const long = ['A name that has very many words in it', 'Second name with a few more words', 'The third name is somewhat shorter']; for (const [w, left, ...seen] of [[140, 45, 'A na…', 'Secon…', 'The th…'], [280, 80.3, 'A name that…', 'Second name…', 'The third na…'], [640, 171.9, 'A name that has very many wor…', 'Second name with a few more…', 'The third name is somewhat sh…']]) {
    const f = funnel(w, 200, { names: long, amounts: [610, 710, 500] }); check(`left end beside long names in ${w}`, f.left, left); assert.deepEqual(f.texts.filter(t => t.text.endsWith('…')).map(t => t.text), seen, String(w));
  }
  // Shares have two decimal places unless the report says otherwise, and the first bar has its value.
  const said = labels => funnel(230, 260, { labels }).texts.filter(t => t.side === 'middle').slice(2).map(t => t.text).slice(0, 2).concat(funnel(230, 260, { labels }).texts.filter(t => t.side === 'middle').at(-1).text);
  for (const [labels, ...seen] of [[{ funnelLabelStyle: 'Percent of first' }, '350', '128.57%', '157.14%'], [{ funnelLabelStyle: 'Percent of previous' }, '350', '128.57%', '110%'], [{ funnelLabelStyle: 'Percent of first', percentageLabelPrecision: 0 }, '350', '129%', '157%'], [{ funnelLabelStyle: 'Data, percent of first', percentageLabelPrecision: 1 }, '350', '450 (128.6%)', '550 (157.1%)'], [{ funnelLabelStyle: 'Data, percent of previous' }, '350', '450 (128.57%)', '550 (110%)']]) assert.deepEqual(said(labels), seen, JSON.stringify(labels));
  assert.deepEqual(wrong, []);
});

// Measured in cards of Desktop that are 100 to 400 pixels high, under two base themes.
test('the small line of a new card has the axis of Desktop', () => {
  const card = (height, values, line) => {
    const html = draw('CardNew', { fields: [{ role: 'Data', label: 'Amount', format: '#,0' }, { role: 'TrendVisualCategory', label: 'Month', type: 'string' }], rows: values.map((n, i) => ({ p0: n, t0: String(n), p1: 'M' + i, t1: 'M' + i })) }, { area: { width: 170, height }, v: { type: 'cardVisual' }, o: { layout: [{ cellPadding: 0 }], lineTrendVisual: [{ ...line }] } });
    const svg = /<svg[^>]*width="([\d.]+)" height="([\d.]+)"/.exec(html), paths = [...html.matchAll(/<path d="([^"]*)"([^>]*)>/g)], points = (paths.at(-1)?.[1] ?? '').split(/[MCL]/).slice(1).map(part => part.split(',').slice(-2).map(Number)); // where every piece of the line ends
    return { html, svg: svg && svg.slice(1).map(Number), paths, points };
  };
  const one = [350, 450, 610, 710, 500, 550], two = [554, 480, 406, 623, 452, 378], wrong = [];
  // The line has the lower half of the card without 16 pixels on every side. Its axis has a step for every 30 pixels and is rounded until it stays as it is.
  for (const [values, list] of [[one, [[120, 0, 1000], [180, 0, 1000], [200, 200, 800], [300, 200, 800], [320, 300, 800], [400, 300, 800]]], [two, [[180, 0, 1000], [200, 200, 800], [240, 200, 800], [260, 300, 700], [360, 300, 700], [380, 350, 650]]]]) for (const [height, low, high] of list) {
    const { svg, points } = card(height, values), h = height / 2 - 32; assert.deepEqual(svg, [138, h], `${height} high`); assert.equal(points[0][0], 0);
    const [from, to] = [values[0], values.at(-1)].map((v, i) => [points.at(-i)[1], h - (v - low) / (high - low) * h]); for (const [got, seen] of [from, to]) if (Math.abs(got - seen) > 0.5) wrong.push(`${height} high: ${got}, in Desktop ${seen}`);
  }
  assert.deepEqual(wrong, []);
  // No area unless the report asks for it, no line in a card that has no room for it, and a line of equal values stands in the middle.
  assert.equal(card(200, one).paths.length, 1); assert.match(card(200, one, { fillArea: true }).paths[0][2], /fill="[^"]*1[9a][^"]*"/i); assert.equal(card(96, one).paths.length, 0); assert.equal(card(100, one).paths.length, 1);
  assert.deepEqual(card(200, [5, 5, 5]).points.map(p => p[1]), [34, 34, 34]);
  // The line that divides the card stands in the middle whatever the air around the texts is: the halves do not grow with their padding.
  const halves = padding => [...draw('CardNew', { fields: [{ role: 'Data', label: 'Amount' }, { role: 'TrendVisualCategory', label: 'Month', type: 'string' }], rows: one.map((n, i) => ({ p0: n, t0: 'x', p1: 'M' + i, t1: 'M' + i })) }, { area: { width: 170, height: 200 }, v: { type: 'cardVisual' }, o: { padding: [{ id: 'default', ...padding }] } }).matchAll(/flex:([^;"]*50%)/g)].map(m => m[1]);
  for (const padding of [{ paddingUniform: 0 }, { paddingUniform: 24 }, { paddingSelection: 'Custom', topMargin: 0, bottomMargin: 0, leftMargin: 30, rightMargin: 0 }]) assert.deepEqual(halves(padding), ['0 0 50%', '0 0 50%'], JSON.stringify(padding));
  // Every value has its own colour of the data.
  const both = draw('CardNew', { fields: [{ role: 'Data', label: 'Amount' }, { role: 'Data', label: 'Rate' }, { role: 'TrendVisualCategory', label: 'Month', type: 'string' }], rows: one.map((n, i) => ({ p0: n, t0: 'x', p1: n, t1: 'x', p2: 'M' + i, t2: 'M' + i })) }, { area: { width: 400, height: 200 }, v: { type: 'cardVisual' } });
  assert.deepEqual([...both.matchAll(/stroke="(#\w+)"/g)].map(m => m[1]), look.dataColors);
});
