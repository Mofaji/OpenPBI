// What a visual looks like where the report says nothing: the order of the themes, the styles of tables and the text classes, as measured in Power BI Desktop. No data needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadDefinition } from '../src/server/definition.mjs';
import { pick } from '../src/visuals/style.js';

const say = value => ({ expr: { Literal: { Value: typeof value === 'string' ? `'${value}'` : typeof value === 'number' ? value + 'D' : String(value) } } });
const groups = objects => Object.fromEntries(Object.entries(objects).map(([name, properties]) => [name, [{ properties: Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, /color/i.test(k) ? { solid: { color: say(v) } } : say(v)])) }]]));
// A report with one visual. base: the name of its base theme, saved: the file of that theme when Desktop saved one, own: the theme of the report's author.
function report({ type = 'tableEx', box = {}, objects = {}, base = 'Fluent2-CY26SU10', saved, own }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-theme-')), put = (file, value) => { const at = path.join(root, file); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(value)); };
  try {
    put('definition/report.json', { themeCollection: { baseTheme: { name: base, type: 'SharedResources' }, ...(own && { customTheme: { name: 'Own.json', type: 'RegisteredResources' } }) },
      resourcePackages: [{ name: 'SharedResources', items: saved ? [{ name: base, path: 'Base.json' }] : [] }, { name: 'RegisteredResources', items: own ? [{ name: 'Own.json', path: 'Own.json' }] : [] }] });
    if (saved) put('StaticResources/SharedResources/Base.json', saved);
    if (own) put('StaticResources/RegisteredResources/Own.json', own);
    put('definition/pages/pages.json', { pageOrder: ['p'] }); put('definition/pages/p/page.json', { name: 'p', displayName: 'P', width: 100, height: 100 });
    put('definition/pages/p/visuals/v/visual.json', { name: 'v', position: { x: 0, y: 0, width: 10, height: 10 }, visual: { visualType: type, objects: groups(objects), visualContainerObjects: groups(box) } });
    const { theme, pages } = loadDefinition(root, { tables: [] }).browser, [visual] = pages[0].visuals;
    return { theme, box: visual.box, look: name => pick(visual.o[name]) };
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const only = (o, ...names) => names.map(n => o[n]), solid = color => ({ solid: { color } });

test('a table has the style that its theme names, unless the report names another one', () => {
  for (const type of ['tableEx', 'pivotTable']) {
    const table = preset => report({ type, ...(preset !== undefined && { box: { stylePreset: { name: preset } } }) });
    const usual = table(), minimal = table('Minimal'), condensed = table('Condensed');
    assert.deepEqual([...only(usual.look('columnHeaders'), 'fontColor', 'backColor'), ...only(usual.look('values'), 'backColorPrimary', 'backColorSecondary')], ['#242424', '#FFFFFF00', '#FFFFFF00', '#FFFFFF00'], type);
    assert.deepEqual([...only(minimal.look('grid'), 'gridHorizontal', 'gridHorizontalColor', 'rowPadding'), minimal.look('values').backColorSecondary], [true, '#E0E0E0', 4, '#FFFFFF'], type);
    assert.deepEqual([condensed.look('grid').rowPadding, condensed.look('total').fontColor], [0, '#FFFFFF'], type);
    // The older styles are still there, with the padding and the lines of this theme. Under a name that Desktop does not know a table has stripes, without a name it has the style None.
    const seen = name => { const look = table(name).look; return [look('grid').rowPadding, look('grid').gridHorizontal, look('columnHeaders').fontColor, look('columnHeaders').backColor, look('values').backColorPrimary, look('values').backColorSecondary]; };
    assert.deepEqual(seen('BoldHeader'), [4, false, '#FFFFFF', '#242424', '#FFFFFF', '#FFFFFF'], type);
    assert.deepEqual(seen('AlternatingRows'), [4, false, '#FFFFFF', '#242424', '#FFFFFF', '#ededed'], type);
    assert.deepEqual(seen('Sparse'), [8, false, '#FFFFFF', '#242424', '#FFFFFF', '#FFFFFF'], type);
    assert.deepEqual(seen('Something else'), [4, false, '#242424', '#FFFFFF', '#FFFFFF', '#ededed'], type);
    assert.deepEqual(seen(''), seen('None'), type);
    assert.deepEqual(only(usual.look('grid'), 'gridHorizontalColor', 'gridVerticalColor'), [type === 'tableEx' ? '#707070' : '#F0F0F0', '#707070'], type); // when the report turns the lines on
  }
});

test('the theme of the author wins over the style of a table, and the table itself over both', () => {
  const total = color => [{ fontColor: solid(color), backColor: solid(color) }], saved = { name: 'Base', visualStyles: { tableEx: { '*': { stylePreset: [{ name: 'Plain' }], total: [{ bold: true, ...total('#000001')[0] }] }, Plain: { total: total('#000002') }, Other: { total: total('#000003') } } } };
  const looks = more => only(report({ saved, ...more }).look('total'), 'bold', 'fontColor', 'backColor');
  assert.deepEqual(looks({}), [true, '#000002', '#000002']);
  assert.deepEqual(looks({ box: { stylePreset: { name: 'Other' } } }), [true, '#000003', '#000003']);
  const own = { visualStyles: { tableEx: { '*': { total: [{ backColor: solid('#000004') }] } } } };
  assert.deepEqual(looks({ own }), [true, '#000002', '#000004']);
  assert.deepEqual(looks({ own, box: { stylePreset: { name: 'Other' } } }), [true, '#000003', '#000004']);
  assert.deepEqual(looks({ own, objects: { total: { backColor: '#000005' } } }), [true, '#000002', '#000005']);
  // It can also bring a style of its own and make it the usual one.
  assert.deepEqual(looks({ own: { visualStyles: { tableEx: { '*': { stylePreset: [{ name: 'Mine' }], total: [{ backColor: solid('#000004') }] }, Mine: { total: [{ backColor: solid('#000006') }] } } } } }), [true, '#000001', '#000006']);
});

test('the styles that tables had before Fluent2 look as Desktop draws them from its own code', () => {
  const table = (preset, type = 'tableEx') => report({ type, base: 'CY26SU02', ...(preset !== undefined && { box: { stylePreset: { name: preset } } }) }).look, ink = '#252423', paper = '#FFFFFF';
  const line = (preset, type) => { const look = table(preset, type), grid = look('grid'), values = look('values'); return [grid.rowPadding, grid.gridHorizontal && grid.gridHorizontalColor, look('columnHeaders').backColor, values.backColorPrimary, values.backColorSecondary, look(type ? 'columnTotal' : 'total').backColor]; };
  assert.deepEqual(line(), [1, '#e5e5e5', paper, paper, '#eeeded', undefined]); // the total of a table is see-through
  assert.equal(line(undefined, 'pivotTable')[1], false); // a matrix has no lines between its rows, unless its style brings them
  assert.equal(table()('grid').gridVerticalColor, '#e5e5e5');
  assert.deepEqual(line(''), line('None'));
  for (const type of [undefined, 'pivotTable']) {
    assert.deepEqual(line('None', type), [0, !type && '#F3F2F1', paper, paper, paper, paper]);
    assert.deepEqual(line('Minimal', type), [3, '#e5e5e5', paper, paper, paper, paper]);
    assert.deepEqual(line('BoldHeader', type), [3, '#e5e5e5', ink, paper, paper, paper]);
    for (const name of ['AlternatingRows', 'AlternatingRowsNew']) assert.deepEqual(line(name, type), [3, '#e5e5e5', ink, paper, '#eeeded', ink]);
    assert.deepEqual(line('ContrastAlternatingRows', type), [3, '#e5e5e5', ink, '#5c5b5a', '#c9c8c8', ink]);
    assert.deepEqual(line('FlashyRows', type), [3, false, paper, '#a0d1ff', '#41a4ff', paper]);
    assert.deepEqual(line('BoldHeaderFlashyRows', type), [3, false, ink, '#a0d1ff', '#41a4ff', ink]);
    assert.deepEqual(line('Sparse', type), [6, false, ink, paper, paper, ink]);
    assert.deepEqual(line('Condensed', type), [0, '#d3d3d3', ink, paper, paper, ink]);
  }
  assert.deepEqual(['None', 'Minimal', 'FlashyRows', 'BoldHeaderFlashyRows'].map(name => table(name)('grid').outlineColor), ['#C8C6C4', undefined, ink, paper]); // the lines below the header and above the total
  assert.deepEqual(['None', 'Minimal', 'BoldHeader', 'AlternatingRows', 'Sparse'].map(name => only(table(name, 'pivotTable')('rowHeaders'), 'fontColor', 'backColor')), [['#605E5C', paper], [ink, paper], [paper, ink], [ink, paper], [paper, ink]]);
  // On rows that are dark and light in turns the names and the totals of groups can be read too. Desktop writes some of them dark on dark.
  for (const group of ['values', 'rowHeaders', 'subTotals']) assert.deepEqual(only(table('ContrastAlternatingRows', 'pivotTable')(group), 'fontColorPrimary', 'fontColorSecondary'), [paper, ink], group);
  // Where the totals are dark, their names are dark too.
  for (const group of ['rowTotal', 'columnTotal']) assert.deepEqual(['AlternatingRows', 'BoldHeader'].map(name => only(table(name, 'pivotTable')(group), 'fontColor', 'backColor', 'applyToHeaders')), [[paper, ink, true], [ink, paper, false]], group);
});

test('the text classes that a theme leaves out follow from its main ones', () => {
  const { text } = report({ own: { textClasses: { title: { fontSize: 18, fontFace: 'Arial', color: '#111111' }, label: { fontSize: 10, color: '#222222' }, smallLabel: { fontSize: 7 }, largeLightLabel: { color: '#333333' } } } }).theme;
  assert.deepEqual(text.largeTitle, { fontSize: 21, fontFace: 'Arial', color: '#111111' });
  assert.deepEqual(text.largeLabel, { fontSize: 12, fontFace: 'Segoe UI', color: '#222222' });
  assert.deepEqual(text.smallLabel, { fontSize: 7, fontFace: 'Segoe UI', color: '#222222' });
  assert.deepEqual(text.boldLabel, { fontSize: 10, fontFace: 'Segoe UI', color: '#222222' });
  // The light ones have the quiet colour of the theme, whatever colour the labels have.
  assert.deepEqual(text.lightLabel, { fontSize: 10, fontFace: 'Segoe UI', color: '#616161' });
  assert.deepEqual(text.largeLightLabel, { fontSize: 12, fontFace: 'Segoe UI', color: '#333333' });
  assert.deepEqual(text.smallLightLabel, { fontSize: 9, fontFace: 'Segoe UI', color: '#616161' });
});

test('every text of a visual takes its size, letters and colour from its class, unless the theme or the report says more', () => {
  const size = (fontSize, fontFace, color) => ({ fontSize, fontFace, color }), own = { textClasses: { callout: size(30, 'Georgia', '#880000'), title: size(16, 'Verdana', '#005500'), label: size(12, 'Arial', '#000088'), lightLabel: size(11, 'Times', '#FF8800'), smallLightLabel: size(7, 'Courier', '#777700'), largeLightLabel: size(9, 'Impact', '#AA00AA'), largeLabel: size(13, 'Tahoma', '#FF00FF') } };
  const see = (type, name, names, more) => only(report({ type, own, base: 'CY26SU02', ...more }).look(name), ...names), words = ['fontSize', 'fontFamily'];
  const light = [11, 'Times', '#FF8800'], tiny = [7, 'Courier', '#777700'], title = [16, 'Verdana', '#005500'];
  for (const name of ['categoryAxis', 'valueAxis']) assert.deepEqual(see('lineChart', name, [...words, 'labelColor', 'titleFontSize', 'titleFontFamily', 'titleColor']), [...tiny, ...title]);
  assert.deepEqual(see('lineClusteredColumnComboChart', 'valueAxis', ['secFontSize', 'secLabelColor', 'secTitleFontSize', 'secTitleFontFamily', 'secTitleColor']), [7, '#777700', ...title]);
  assert.deepEqual(see('lineChart', 'legend', [...words, 'labelColor']), light);
  assert.deepEqual(see('lineChart', 'subheader', [...words, 'fontColor']), title); // the names of small multiples
  for (const type of ['lineChart', 'areaChart', 'ribbonChart', 'waterfallChart']) assert.deepEqual(see(type, 'labels', [...words, 'color']), tiny, type);
  assert.deepEqual(see('scatterChart', 'categoryLabels', [...words, 'color']), tiny);
  // The labels of columns, bars, pies and funnels keep their grey, or the colour that can be read on a bar.
  for (const type of ['clusteredColumnChart', 'barChart', 'pieChart', 'lineClusteredColumnComboChart']) assert.deepEqual(see(type, 'labels', [...words, 'color']), [7, 'Courier', undefined], type);
  assert.deepEqual(see('funnel', 'labels', [...words, 'color']), [...light.slice(0, 2), undefined], 'the values of a funnel are as large as its names');
  assert.deepEqual(see('donutChart', 'centerValue', [...words, 'color']), [30, 'Georgia', '#880000']);
  for (const name of ['categoryAxis', 'percentBarLabel']) assert.deepEqual(see('funnel', name, [...words, 'color']), light, name);
  assert.deepEqual(see('treemap', 'categoryLabels', [...words, 'color']), [12, 'Arial', undefined]);
  for (const name of ['labels', 'target']) assert.deepEqual(see('gauge', name, [...words, 'color']), [9, 'Impact', '#AA00AA']);
  assert.deepEqual(see('gauge', 'calloutValue', [...words, 'color']), [undefined, undefined, '#AA00AA']); // it is as large as its arc allows
  assert.deepEqual([see('gauge', 'dataPoint', ['backgroundFill']), see('gauge', 'dataPoint', ['backgroundFill'], { own: { backgroundLight: '#123456' } })], [['#F3F2F1'], ['#123456']]); // the rest of its arc
  assert.deepEqual(see('card', 'labels', [...words, 'color']), [30, 'Georgia', '#880000']);
  assert.deepEqual(see('card', 'categoryLabels', [...words, 'color']), [9, 'Impact', '#AA00AA']);
  assert.deepEqual(see('kpi', 'indicator', words), [30, 'Georgia']);
  assert.deepEqual(see('kpi', 'goals', [...words, 'goalFontColor']), [13, 'Tahoma', '#FF00FF']);
  assert.deepEqual(see('kpi', 'lastDate', ['fontSize', 'lastDateFontFamily', 'lastDateFontColor']), [10.8, 'Arial', '#000088']);
  assert.deepEqual(see('multiRowCard', 'dataLabels', [...words, 'color']), [13, 'Tahoma', '#FF00FF']);
  assert.deepEqual(see('multiRowCard', 'categoryLabels', [...words, 'color']), [9, 'Impact', '#AA00AA']);
  assert.deepEqual(see('multiRowCard', 'cardTitle', [...words, 'color']), [16, 'Verdana', undefined]); // in the first colour of the data
  assert.deepEqual([see('multiRowCard', 'card', ['barColor']), see('multiRowCard', 'card', ['barColor'], { base: 'Fluent2-CY26SU10' })], [['#B3B0AD'], ['#BDBDBD']]);
  // A new card has the letters of its classes, but not their colours. What the theme says about it wins.
  assert.deepEqual([see('cardVisual', 'value', words), see('cardVisual', 'label', words)], [[30, "'Segoe UI Semibold', wf_segoe-ui_semibold, helvetica, arial, sans-serif"], [9, 'Impact']]);
  assert.deepEqual([see('cardVisual', 'value', words, { base: 'Fluent2-CY26SU10' }), see('cardVisual', 'label', words, { base: 'Fluent2-CY26SU10' })], [[30, 'Georgia'], [12, 'Impact']]);
  for (const name of ['values', 'columnHeaders', 'rowHeaders']) assert.deepEqual(see('pivotTable', name, [...words, name === 'values' ? 'fontColorPrimary' : 'fontColor']), [12, 'Arial', '#252423'], name); // tables keep the text colour of the theme
  // Totals have the colour of the labels and the size of the values, unless the theme has letters of its own for what is bold.
  const bold = { own: { textClasses: { ...own.textClasses, boldLabel: size(15, 'Arial', '#00AA00') } } };
  for (const [type, name] of [['tableEx', 'total'], ['pivotTable', 'rowTotal'], ['pivotTable', 'columnTotal'], ['pivotTable', 'subTotals']]) assert.deepEqual([see(type, name, [...words, 'fontColor']), see(type, name, [...words, 'fontColor'], bold)], [[undefined, undefined, '#000088'], [15, undefined, '#00AA00']], name);
  // The newer base theme sets the size of the axes itself, so only the letters change; the report has the last word.
  assert.deepEqual(see('lineChart', 'categoryAxis', words, { base: 'Fluent2-CY26SU10' }), [10.5, 'Courier']);
  assert.deepEqual(see('lineChart', 'categoryAxis', words, { objects: { categoryAxis: { fontSize: 20 } } }), [20, 'Courier']);
});
