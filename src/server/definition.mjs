// Reads a PBIR folder. Gives the browser a plain description of each page (no DAX, no measure names)
// and keeps the parts that need the engine (fields, filters, measure-driven formatting) on the server.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import classicTheme from './base-theme-classic.json' with { type: 'json' };
import desktopTheme from './base-theme.json' with { type: 'json' };

const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const folders = dir => fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => path.join(dir, d.name));

// 'text' with '' for a quote, 12D, 4L, 1.5M, true, null, datetime'2024-01-01T00:00:00'
export function parseLiteral(text) {
  if (text === 'null') return null;
  if (text === 'true' || text === 'false') return text === 'true';
  const string = /^(?:datetime)?'([\s\S]*)'$/.exec(text);
  if (string) return string[1].replaceAll("''", "'");
  const number = Number(text.replace(/[DLM]$/, ''));
  if (text === '' || Number.isNaN(number)) throw new Error('Unknown literal');
  return number;
}

// Percent > 0 mixes towards white, < 0 towards black, as in the Desktop colour picker.
export function shade(hex, percent = 0) {
  if (!percent) return hex;
  const to = percent > 0 ? 255 : 0;
  return '#' + [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).map(c => Math.round(c + (to - c) * Math.abs(percent)).toString(16).padStart(2, '0')).join('');
}

// A colour that is so many percent transparent, on top of another one.
const blend = (hex, transparency, below) => !hex || transparency >= 100 ? below : !transparency ? hex : '#' + [1, 3, 5].map(i => Math.round((parseInt(hex.slice(i, i + 2), 16) * (100 - transparency) + parseInt(below.slice(i, i + 2), 16) * transparency) / 100).toString(16).padStart(2, '0')).join('');

const AGGREGATIONS = ['SUM', 'AVERAGE', 'DISTINCTCOUNT', 'MIN', 'MAX', 'COUNT', 'MEDIAN'];

// A field expression -> { table, column } | { measure } | { table, column, aggregate }; null when we do not know it.
export function readField(expression, sources = {}, model) {
  const entity = e => e?.SourceRef?.Entity ?? sources[e?.SourceRef?.Source];
  const { Column, Measure, Aggregation, HierarchyLevel } = expression ?? {};
  if (Measure) return { measure: Measure.Property };
  if (Column && entity(Column.Expression)) return { table: entity(Column.Expression), column: Column.Property };
  if (HierarchyLevel && model) {
    const { Expression, Hierarchy } = HierarchyLevel.Expression?.Hierarchy ?? {};
    const variation = Expression?.PropertyVariationSource; // the automatic date hierarchy of a date column
    const link = variation && model.relationships?.find(r => r.fromTable === entity(variation.Expression) && r.fromColumn === variation.Property);
    const table = variation ? link?.toTable : entity(Expression);
    const column = model.tables.find(t => t.name === table)?.hierarchies?.find(h => h.name === Hierarchy)?.levels.find(l => l.name === HierarchyLevel.Level)?.column;
    return column ? { table, column } : null;
  }
  // A small line in a cell: one measure along one column.
  const { Measure: along, Groupings } = expression?.SparklineData ?? {}, by = Groupings?.length === 1 && readField(Groupings[0], sources, model), of = along && readField(along, sources, model);
  if (of && by?.column && !by.aggregate) return { ...of, spark: by };
  const inner = Aggregation && readField(Aggregation.Expression, sources, model);
  if (inner?.column && AGGREGATIONS[Aggregation.Function]) return { ...inner, aggregate: AGGREGATIONS[Aggregation.Function] };
  return null;
}

// Filter values: a literal, or a date relative to now, which is worked out when the query runs.
function readValue(e) {
  if (e?.Literal) return parseLiteral(e.Literal.Value);
  if (e?.Now) return { now: true };
  if (e?.DateSpan) return { startOf: readValue(e.DateSpan.Expression), unit: e.DateSpan.TimeUnit };
  if (e?.DateAdd) return { add: readValue(e.DateAdd.Expression), amount: e.DateAdd.Amount, unit: e.DateAdd.TimeUnit };
  throw new Error('Unknown value');
}

// A condition -> { op, ... } tree. The leaves are In, Compare, Contains and StartsWith.
export function readCondition(condition, sources, model) {
  const [kind, c] = Object.entries(condition)[0];
  const inner = x => readCondition(x, sources, model), field = x => {
    const f = readField(x, sources, model);
    if (!f) throw new Error('Unknown field');
    return f;
  };
  if (kind === 'And' || kind === 'Or') return { op: kind, parts: [inner(c.Left), inner(c.Right)] };
  if (kind === 'Not') return { op: 'Not', parts: [inner(c.Expression)] };
  if (kind === 'Comparison') return { op: 'Compare', field: field(c.Left), sign: ['=', '>', '>=', '<', '<='][c.ComparisonKind], value: readValue(c.Right) };
  if (kind === 'Between') return { op: 'And', parts: [['>=', c.LowerBound], ['<=', c.UpperBound]].map(([sign, v]) => ({ op: 'Compare', field: field(c.Expression), sign, value: readValue(v) })) };
  if (kind === 'Contains' || kind === 'StartsWith') return { op: kind, field: field(c.Left), value: readValue(c.Right) };
  if (kind === 'In' && c.Values) return { op: 'In', fields: c.Expressions.map(field), values: c.Values.map(row => row.map(readValue)) };
  throw new Error('Unknown condition');
}

// A saved filter -> list of conditions; { op: 'Unknown' } stops the visual with a message instead of showing unfiltered numbers.
export function readFilter(filter, model) {
  const sources = Object.fromEntries((filter.From ?? []).map(f => [f.Name, f.Entity]));
  return (filter.Where ?? []).map(({ Condition }) => {
    try {
      const top = Condition.In?.Table && filter.From.find(f => f.Name === Condition.In.Table.SourceRef.Source)?.Expression.Subquery.Query;
      if (!top) return readCondition(Condition, sources, model);
      const inside = Object.fromEntries(top.From.map(f => [f.Name, f.Entity]));
      const by = top.OrderBy?.[0];
      return { op: 'Top', field: readField(Condition.In.Expressions[0], sources, model), count: top.Top, by: readField(by.Expression, inside, model), descending: by.Direction === 2 };
    } catch { return { op: 'Unknown' }; }
  });
}
const readFilterConfig = (config, model) => (config?.filters ?? []).filter(f => f.filter)
  .flatMap(f => readFilter(f.filter, model).map(c => f.howCreated === 'Drillthrough' ? { ...c, through: true } : c));

// What a slicer has chosen: a list of rows [[value, ...]], or { from, to } for a range.
export function readChoice(conditions) {
  const [c] = conditions;
  if (!c) return [];
  if (c.op === 'In') return c.values;
  const range = {};
  for (const part of c.op === 'And' ? c.parts : [c]) {
    if (part.op !== 'Compare' || typeof part.value === 'object') return null;
    if (part.sign === '=') return [[part.value]];
    // Desktop saves "up to and with the 31st" as "before the 1st".
    range[part.sign.startsWith('>') ? 'from' : 'to'] = part.sign === '<' && /^\d{4}-\d\d-\d\dT/.test(part.value) ? new Date(Date.parse(part.value.replace(/Z?$/, 'Z')) - 1).toISOString() : part.value;
  }
  return range;
}

const SLICERS = ['slicer', 'advancedSlicerVisual', 'listSlicer', 'textSlicer'];

export function loadDefinition(root, model) {
  const definition = path.join(root, 'definition');
  const report = read(path.join(definition, 'report.json'));
  const theme = loadTheme(root, report);
  const resources = loadResources(root, report), packages = loadPackages(root);
  const isSlicer = v => SLICERS.includes(v.visual?.visualType) || !!packageOf(packages, v.visual?.visualType)?.filters;

  const { pageOrder, landingPageName, activePageName } = read(path.join(definition, 'pages', 'pages.json'));
  const rawPages = new Map(folders(path.join(definition, 'pages')).map(dir => {
    const page = read(path.join(dir, 'page.json'));
    const visuals = fs.existsSync(path.join(dir, 'visuals')) ? folders(path.join(dir, 'visuals')).map(v => read(path.join(v, 'visual.json'))) : [];
    return [page.name, { page, visuals }];
  }));
  const ordered = [...new Set([...pageOrder, ...rawPages.keys()])].map(id => rawPages.get(id)).filter(Boolean);
  const same = (a, b) => a && b && a.table === b.table && a.column === b.column && a.measure === b.measure;
  // Pages that open for one chosen value, and the field that value belongs to.
  const targets = ordered.filter(({ page }) => page.type === 'Drillthrough' || page.pageBinding?.type === 'Drillthrough').flatMap(({ page }) =>
    (page.pageBinding?.parameters ?? []).map(p => ({ page: page.name, name: page.displayName, field: readField(p.fieldExpr, {}, model) })));

  // Every visual and page takes a copy of what the theme says about it, so a small file can become a design that no browser can hold. The largest of 48 real reports has 4 MB.
  let weight = 0;
  const weigh = (part, ...more) => { if ((weight += JSON.stringify([part, more]).length) > 30e6) throw Object.assign(new Error('The design of its pages is larger than 30 MB with its theme.'), { code: 'SEMANTIC' }); return part; };

  const server = {}; // page -> visual -> what the query service needs
  const slicerKeys = {}; // page/visual -> selection key
  const renamed = {}; // selection key -> { shown, hidden }: the choice was saved on another column than the one on screen
  const pages = ordered.map(({ page, visuals }) => {
    const slicers = visuals.filter(isSlicer).flatMap(v => {
      const saved = v.visual.objects?.general?.map(g => g.properties?.filter?.filter).find(Boolean);
      const conditions = saved ? readFilter(saved, model) : [], shown = (v.visual.query?.queryState?.Values ?? Object.values(v.visual.query?.queryState ?? {})[0])?.projections?.map(p => readField(p.field, {}, model)) ?? [];
      // A field parameter shows its names but keeps the choice on its hidden column of fields.
      const [f] = conditions[0]?.op === 'In' && conditions[0].fields.length === 1 && shown.length === 1 ? conditions[0].fields : [], hidden = f?.table === shown[0]?.table && f?.column !== shown[0]?.column ? f : undefined;
      // A custom visual may filter by any of its fields: one key for each.
      if (packageOf(packages, v.visual.visualType)) {
        const all = Object.values(v.visual.query?.queryState ?? {}).flatMap(r => r.projections ?? []).map(p => readField(p.field, {}, model)), about = (c, f) => leaves(c).every(x => same(x, f)), left = conditions.filter(c => !all.some(f => about(c, f)));
        return [...all.flatMap((f, i) => f?.column && !f.aggregate ? [{ visual: v.name, key: `${page.name}/${v.name}#${i}`, saved: conditions.filter(c => about(c, f)), fields: [f], field: i }] : []), ...(left.length ? [{ visual: v.name, key: `${page.name}/${v.name}#`, saved: left, fields: [] }] : [])];
      }
      const key = v.visual.syncGroup?.filterChanges ? v.visual.syncGroup.groupName : `${page.name}/${v.name}`;
      slicerKeys[`${page.name}/${v.name}`] = key;
      if (hidden) renamed[key] = { shown: shown[0], hidden };
      return {
        visual: v.name, key, saved: conditions, fields: shown, ...(hidden && { hidden }),
      };
    });
    const off = new Set((page.visualInteractions ?? []).filter(i => i.type === 'NoFilter').map(i => `${i.source}>${i.target}`));
    // Which clicks filter a chart as a whole where Desktop would else mark a share of it.
    const ways = new Map((page.visualInteractions ?? []).map(i => [`${i.source}>${i.target}`, i.type])), way = (s, t) => ways.get(`${s}>${t}`) ?? (report.settings?.defaultFilterActionIsDataFilter ? 'DataFilter' : undefined);
    const pageFilters = [...readFilterConfig(report.filterConfig, model), ...readFilterConfig(page.filterConfig, model)];
    server[page.name] = {};
    const shown = visuals.map(v => {
      const { browser, query } = readVisual(v, theme, model, packages), own = slicers.find(s => s.visual === v.name);
      if (query) {
        query.own = readFilterConfig(v.filterConfig, model);
        query.filters = pageFilters; // one list for all of them
        query.slicers = slicers.filter(s => s.visual !== v.name && !off.has(`${s.visual}>${v.name}`));
        query.off = visuals.map(s => s.name).filter(s => off.has(`${s}>${v.name}`));
        browser.slicers = query.slicers.map(s => s.key);
        if (query.off.length) browser.off = query.off;
        const filtered = visuals.map(s => s.name).filter(s => way(s, v.name) === 'DataFilter');
        if (filtered.length) browser.filtered = filtered;
        const through = targets.flatMap(t => query.fields.flatMap((f, i) => t.page !== page.name && isGroup(f) && same(f, t.field) ? [{ page: t.page, name: t.name, field: i }] : []));
        if (through.length) browser.through = through;
        // The website goes through all of these for every question, and through the fields for every level of a matrix. The most that one visual of 15 real reports has is 14 fields and 5 levels.
        if ([query.fields, query.bindings, query.sort, query.filters, query.own, query.slicers].some(list => list.length > 1000) || query.fields.length * query.levels.length > 25_000) throw Object.assign(new Error(`The page "${page.displayName}" has a visual with too many fields, filters or rules for its format. The most is 1,000 of each, and about 100 fields in the rows of a matrix.`), { code: 'SEMANTIC' });
        server[page.name][v.name] = query;
      }
      if (own?.field !== undefined) browser.custom.slicers = slicers.filter(s => s.visual === v.name && s.field !== undefined).map(s => ({ key: s.key, field: s.field, chosen: readChoice(s.saved) ?? [] }));
      else if (own) {
        const set = (group, name) => browser.o?.[group]?.findLast(e => e[name] !== undefined)?.[name];
        // forced: it must have a value. A range or a period can carry that setting from a time when it was a list.
        Object.assign(browser, { slicerKey: own.key, selected: readChoice(own.saved) ?? [], ...(set('selection', 'strictSingleSelect') === true && browser.type !== 'textSlicer' && ['Basic', 'Dropdown', undefined].includes(set('data', 'mode')) && { forced: true }) });
      }
      return weigh(browser, query?.fields, query?.bindings, query?.levels);
    });
    const paper = name => Object.assign({}, ...[...theme.styles.map(s => s.page?.['*']?.[name]?.[0]), page.objects?.[name]?.[0]?.properties].map(o => plain(o ?? {}, theme)));
    const wall = paper('background'), outside = paper('outspace'), around = blend(outside.color, outside.transparency ?? 0, '#FFFFFF');
    const picture = wall.image?.image;
    return { ...weigh({
      id: page.name, name: page.displayName, width: page.width, height: page.height, fit: page.displayOption ?? 'FitToPage',
      visible: page.visibility !== 'HiddenInViewMode' && page.type !== 'Tooltip', ...(page.type === 'Tooltip' && { tooltip: true }),
      background: blend(wall.color, wall.transparency ?? 100, around), // the page is as see-through as it says, on the colour around it
      ...(picture?.url && { image: { url: picture.url, scaling: picture.scaling } }),
    }), visuals: shown };
  });

  return {
    server, resources, renamed, packages: Object.fromEntries(Object.entries(packages).map(([guid, p]) => [guid, p.file])),
    browser: {
      landing: landingPageName ?? activePageName ?? pageOrder[0],
      theme: { background: theme.colors.background, foreground: theme.colors.foreground, soft: theme.colors.foregroundNeutralSecondary, tableAccent: theme.colors.tableAccent, good: theme.colors.good, neutral: theme.colors.neutral, bad: theme.colors.bad, minimum: theme.colors.minimum, center: theme.colors.center, maximum: theme.colors.maximum, dataColors: theme.dataColors, text: theme.text, ...(theme.classic && { classic: true }) },
      pages, bookmarks: loadBookmarks(path.join(definition, 'bookmarks'), slicerKeys, model),
    },
  };
}

// The custom visuals that are saved in the report, with the parts of their capabilities that change a query: guid -> { file, version, ... }.
// Their code is only read here. It runs in the reader's browser, in a frame that is cut off from the website (public/visual.html).
function loadPackages(root) {
  const base = path.join(root, 'CustomVisuals'), packages = {};
  for (const dir of fs.existsSync(base) ? folders(base) : []) {
    const guid = path.basename(dir), file = path.join(dir, 'resources', guid + '.pbiviz.json');
    try {
      if (!/^\w{1,200}$/.test(guid) || fs.statSync(file).size > 20e6) continue;
      const text = fs.readFileSync(file), { visual, capabilities = {}, content } = JSON.parse(text.toString('utf8').replace(/^\uFEFF/, '')), mapping = capabilities.dataViewMappings?.[0] ?? {};
      if (visual.guid !== guid || typeof content.js !== 'string') continue;
      const count = part => { const [way] = Object.values(part?.dataReductionAlgorithm ?? {}); return Number.isInteger(way?.count) && way.count > 0 ? way.count : 1000; };
      packages[guid] = {
        file, version: createHash('sha256').update(text).digest('hex').slice(0, 12), name: String(visual.displayName ?? visual.name ?? guid).slice(0, 200),
        limit: Math.min(30_000, mapping.table ? count(mapping.table.rows) : mapping.matrix ? count(mapping.matrix.rows) : count(mapping.categorical?.categories) * (mapping.categorical?.values?.group ? count(mapping.categorical.values.group) : 1)),
        unnamed: capabilities.suppressDefaultTitle === true, marks: !!capabilities.supportsHighlight && !!mapping.categorical, levels: mapping.matrix?.rows?.for?.in, group: mapping.categorical?.values?.group?.by,
        filters: Object.values(capabilities.objects ?? {}).some(o => Object.values(o.properties ?? {}).some(p => p.type?.filter)),
      };
    } catch { /* a package that cannot be read: the visual shows its name */ }
  }
  return packages;
}
const packageOf = (packages, type) => typeof type === 'string' && typeOf(type) === type && Object.hasOwn(packages, type) ? packages[type] : undefined; // Deneb has a renderer of our own
const leaves = c => c.parts ? c.parts.flatMap(leaves) : c.fields ?? [c.field];

function loadBookmarks(dir, slicerKeys, model) {
  if (!fs.existsSync(dir)) return [];
  const all = fs.readdirSync(dir).filter(f => f.endsWith('.bookmark.json')).map(f => read(path.join(dir, f)));
  const order = fs.existsSync(path.join(dir, 'bookmarks.json')) ? read(path.join(dir, 'bookmarks.json')).items ?? [] : [];
  const rank = new Map(order.flatMap(i => [i.name, ...(i.children ?? [])]).map((name, i) => [name, i]));
  const group = Object.fromEntries(order.flatMap(i => (i.children ?? []).map(c => [c, i.name])));
  return all.sort((a, b) => (rank.get(a.name) ?? 1e9) - (rank.get(b.name) ?? 1e9)).map(b => {
    const { suppressActiveSection, suppressData, suppressDisplay, applyOnlyToTargetVisuals, targetVisualNames } = b.options ?? {};
    const { activeSection, sections = {}, filters } = b.explorationState;
    const mine = visual => !applyOnlyToTargetVisuals || targetVisualNames?.includes(visual);
    const hidden = {}, set = {}; // page/visual -> hidden after this bookmark; slicer key -> its choice after this bookmark
    let filtersLeft = !suppressData && !!filters?.byExpr?.some(f => f.filter);
    for (const [page, { visualContainers = {}, visualContainerGroups = {}, filters: pageFilters }] of Object.entries(sections)) {
      filtersLeft ||= !suppressData && !!pageFilters?.byExpr?.some(f => f.filter);
      const groups = list => { for (const [name, g] of Object.entries(list)) { if (!suppressDisplay && mine(name)) hidden[`${page}/${name}`] = !!g.isHidden; groups(g.children ?? {}); } };
      groups(visualContainerGroups);
      for (const [visual, { singleVisual }] of Object.entries(visualContainers)) {
        if (!mine(visual)) continue;
        if (!suppressDisplay) hidden[`${page}/${visual}`] = singleVisual?.display?.mode === 'hidden';
        const key = slicerKeys[`${page}/${visual}`];
        if (suppressData || !key) continue;
        const merged = singleVisual?.objects?.merge ?? singleVisual?.objects ?? {};
        const saved = merged.general?.map(g => g.properties?.filter?.filter).find(Boolean);
        const choice = readChoice(saved ? readFilter(saved, model) : []);
        if (choice) set[key] = choice; else filtersLeft = true;
      }
    }
    return { id: b.name, name: b.displayName, group: group[b.name], hidden, set, ...(filtersLeft && { filtersLeft }), ...(suppressActiveSection ? {} : { page: activeSection }) };
  });
}

// Pictures that belong to the report: name -> file, only from inside its StaticResources folder.
function loadResources(root, report) {
  const base = path.resolve(root, 'StaticResources'), files = {};
  for (const pack of report.resourcePackages ?? []) for (const item of pack.items ?? []) {
    const file = path.resolve(base, pack.name, item.path ?? '');
    if (/\.(png|jpe?g|gif|svg|webp|bmp)$/i.test(file) && file.startsWith(base + path.sep) && fs.existsSync(file)) files[item.name] = file;
  }
  return files;
}

// The text classes of a theme. What it leaves out follows from its main classes, as measured: the light ones have the quiet colour of the theme, whatever colour its labels have.
function completed({ title, label, ...others }, quiet) {
  const of = (main, times = 1, more) => ({ ...main, fontSize: Math.round(main.fontSize * times * 100) / 100, ...more }), light = { color: quiet };
  const all = { title, label, largeTitle: of(title, 7 / 6), largeLabel: of(label, 1.2), smallLabel: of(label, 0.9), boldLabel: label, lightLabel: of(label, 1, light), largeLightLabel: of(label, 1.2, light), smallLightLabel: of(label, 0.9, light) };
  return Object.fromEntries([...new Set([...Object.keys(all), ...Object.keys(others)])].map(k => [k, { ...all[k], ...others[k] }]));
}

// Which class Desktop takes for which text of a visual, as measured: the format group, the class, and how the group calls the size, the letters and the colour. '' = not from the class.
// This is the weakest of all looks: the styles of every theme win over it.
const AXIS = name => [[name, 'smallLightLabel', 'fontSize', 'fontFamily', 'labelColor'], [name, 'title', 'titleFontSize', 'titleFontFamily', 'titleColor']];
const LEGEND = ['legend', 'lightLabel', 'fontSize', 'fontFamily', 'labelColor'], LABELS = ['labels', 'smallLightLabel'], GREY = ['labels', 'smallLightLabel', 'fontSize', 'fontFamily', ''];
const SECOND = ['secFontSize', 'secFontFamily', 'secLabelColor'], CHART = [...AXIS('categoryAxis'), ...AXIS('valueAxis'), ...['valueAxis', 'y2Axis'].flatMap(g => [[g, 'smallLightLabel', ...SECOND], [g, 'title', 'secTitleFontSize', 'secTitleFontFamily', 'secTitleColor']]),
  LEGEND, ['subheader', 'title', 'fontSize', 'fontFamily', 'fontColor'], ['totals', 'smallLightLabel'], ['seriesLabels', 'smallLightLabel', 'fontSize', 'fontFamily', 'seriesColor'], ['categoryLabels', 'smallLightLabel']];
// Tables keep the text colour of the theme. Totals are as large as the values, unless the theme has letters of its own for what is bold.
const TABLE = (texts, totals) => [...texts.map(g => [g, 'label', 'fontSize', 'fontFamily', '']), ...totals.map(g => [g, 'boldLabel', 'fontSize', 'fontFamily', 'fontColor', 'label'])];
const LETTERS = {
  ...Object.fromEntries(['barChart', 'clusteredBarChart', 'columnChart', 'clusteredColumnChart', 'hundredPercentStackedBarChart', 'hundredPercentStackedColumnChart', 'lineClusteredColumnComboChart', 'lineStackedColumnComboChart', 'scatterChart'].map(t => [t, [...CHART, GREY]])), // on a bar a label has the colour that can be read there
  ...Object.fromEntries(['lineChart', 'areaChart', 'stackedAreaChart', 'hundredPercentStackedAreaChart', 'ribbonChart', 'waterfallChart'].map(t => [t, [...CHART, LABELS]])),
  pieChart: [LEGEND, GREY], donutChart: [LEGEND, GREY, ['centerValue', 'callout']], funnel: [['categoryAxis', 'lightLabel'], ['percentBarLabel', 'lightLabel'], ['labels', 'lightLabel', 'fontSize', 'fontFamily', '']], treemap: [LEGEND, ['categoryLabels', 'label', 'fontSize', 'fontFamily', ''], GREY],
  gauge: [['labels', 'largeLightLabel'], ['target', 'largeLightLabel'], ['calloutValue', 'largeLightLabel', '', '', 'color']],
  kpi: [['indicator', 'callout', 'fontSize', 'fontFamily', ''], ['goals', 'largeLabel', 'fontSize', 'fontFamily', 'goalFontColor'], ['lastDate', 'smallLabel', 'fontSize', 'lastDateFontFamily', 'lastDateFontColor']],
  card: [['labels', 'callout'], ['categoryLabels', 'largeLightLabel']], cardVisual: [['value', 'callout', 'fontSize', 'fontFamily', ''], ['label', 'largeLightLabel', 'fontSize', 'fontFamily', '']], multiRowCard: [['cardTitle', 'title', 'fontSize', 'fontFamily', ''], ['dataLabels', 'largeLabel'], ['categoryLabels', 'largeLightLabel']],
  tableEx: TABLE(['values', 'columnHeaders'], ['total']), pivotTable: TABLE(['values', 'columnHeaders', 'rowHeaders'], ['rowTotal', 'columnTotal', 'subTotals']),
};
// unlike: a class whose size and letters are not worth saying again.
function lettersOf(type, text) {
  const out = {};
  for (const [group, of, size = 'fontSize', face = 'fontFamily', color = 'color', unlike] of LETTERS[type] ?? []) {
    const { fontSize, fontFace, ...look } = text[of], other = text[unlike];
    Object.assign(out[group] ??= {}, size && fontSize !== other?.fontSize && { [size]: fontSize }, face && fontFace !== other?.fontFace && { [face]: fontFace }, color && { [color]: look.color });
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [v]]));
}

// The looks that Desktop has in its own code and in no theme file, all of them measured: the styles of tables, the rest of the arc of a gauge, the bar beside a multi-row card, and the tiles of a slicer in the themes before Fluent2. Every theme wins over them.
function builtIn({ foreground: ink, background: paper, foregroundNeutralSecondary: soft, foregroundNeutralLight, foregroundNeutralTertiary, backgroundLight, backgroundNeutral }, [first], text, classic) {
  const over = transparency => blend(ink, transparency, paper), light = { fontColor: ink, backColor: paper }, dark = { fontColor: paper, backColor: ink }, quiet = { fontColor: soft, backColor: paper }, turns = { fontColorPrimary: paper, fontColorSecondary: ink };
  const one = { backColorPrimary: paper, backColorSecondary: paper }, flashy = { backColorPrimary: blend(first, 60, paper), backColorSecondary: blend(first, 20, paper) };
  const lines = color => ({ gridHorizontalColor: color, gridVerticalColor: color }), style = (rowPadding, head, side, end, values, grid) => { const ends = [{ ...end, applyToHeaders: end === dark }]; return { grid: [{ rowPadding, ...grid }], columnHeaders: [head], rowHeaders: [side], total: [end], rowTotal: ends, columnTotal: ends, values: [values] }; };
  const tables = lined => ({ // lined: with lines between the rows where the style does not say so
    '*': { grid: [{ rowPadding: 1, gridHorizontal: lined, ...lines(over(88)) }], columnHeaders: [light], rowHeaders: [light], values: [{ fontColorPrimary: ink, fontColorSecondary: ink, backColorPrimary: paper, backColorSecondary: over(92) }] },
    None: style(0, quiet, quiet, light, one, { ...lines(foregroundNeutralLight ?? backgroundLight), outlineColor: backgroundNeutral }),
    Minimal: style(3, light, light, light, one, { gridHorizontal: true }),
    BoldHeader: style(3, dark, dark, light, one, { gridHorizontal: true }),
    AlternatingRows: style(3, dark, light, dark, {}, { gridHorizontal: true }),
    AlternatingRowsNew: style(3, dark, light, dark, {}, { gridHorizontal: true }),
    ContrastAlternatingRows: { ...style(3, dark, { ...light, ...turns }, dark, { ...turns, backColorPrimary: over(25), backColorSecondary: over(75) }, { gridHorizontal: true }), subTotals: [turns] },
    FlashyRows: style(3, light, light, light, flashy, { gridHorizontal: false, outlineColor: ink }),
    BoldHeaderFlashyRows: style(3, dark, light, dark, flashy, { gridHorizontal: false, outlineColor: paper }),
    Sparse: style(6, dark, dark, dark, one, { gridHorizontal: false }),
    Condensed: style(0, dark, dark, dark, one, { gridHorizontal: true, gridVertical: true, ...lines(over(80)) }),
  });
  // The tiles of a slicer. They name a state, so they win over settings of the report that name none.
  const tiles = { value: [{ $id: 'default', fontSize: text.title.fontSize, fontColor: ink }], fillCustom: [{ $id: 'default', fillColor: paper }], outline: [{ $id: 'default', lineColor: '#B3B0AD', weight: 1 }], image: [{ $id: 'default', show: false }] };
  return { tableEx: tables(true), pivotTable: tables(false), gauge: { '*': { dataPoint: [{ backgroundFill: backgroundLight }] } }, multiRowCard: { '*': { card: [{ barColor: foregroundNeutralTertiary }] } }, ...(classic && { advancedSlicerVisual: { '*': tiles } }) };
}
function loadTheme(root, report) {
  const { baseTheme, customTheme } = report.themeCollection ?? {};
  const find = t => {
    const pack = report.resourcePackages?.find(p => p.name === t?.type);
    const item = pack?.items.find(i => i.name === t.name || i.path === t.name);
    const file = item && path.resolve(root, 'StaticResources', t.type, item.path ?? '');
    return file?.startsWith(path.resolve(root) + path.sep) && fs.existsSync(file) && file; // a theme that is registered without its .json is not found by Desktop either
  };
  // Desktop does not always save its own base theme with a project, or saves only a part of it; these files hold the values we need then. The newer themes are called Fluent2.
  const classic = !!baseTheme && !/^Fluent2/.test(baseTheme.name), ours = classic ? classicTheme : desktopTheme, base = find(baseTheme), saved = base && read(base);
  // Desktop's own theme asks for the total inside a donut, but Desktop draws it only when the visual itself asks for it.
  delete saved?.visualStyles?.donutChart?.['*']?.centerValue;
  const files = [!saved?.visualStyles && ours, saved, find(customTheme) && read(find(customTheme))].filter(Boolean);
  const colors = {}, textClasses = structuredClone(ours.textClasses);
  for (const f of files) {
    for (const [k, v] of Object.entries(f)) if (typeof v === 'string' && v.startsWith('#')) colors[k] = v;
    for (const [k, v] of Object.entries(f.textClasses ?? {})) textClasses[k] = { ...textClasses[k], ...v };
  }
  const text = completed(textClasses, colors.foregroundNeutralSecondary), dataColors = files.findLast(f => f.dataColors)?.dataColors ?? [];
  return { classic, colors, text, dataColors, styles: [builtIn({ ...ours, ...colors }, dataColors.length ? dataColors : ours.dataColors, text, classic), ...files.map(f => f.visualStyles ?? {})] };
}

const isGroup = f => !f.measure && !f.aggregate;
const TEXT = new Set(['text', 'altText', 'expr', 'value', 'detail', 'title', 'subtitle', 'dynamicLabelDetail', 'dynamicLabelValue', 'dynamicLabelTitle']);

// PBIR property values -> plain values. onField gets every field reference and returns what stands in for it.
function plain(value, theme, onField = () => undefined, name) {
  if (Array.isArray(value)) return value.map(v => plain(v, theme, onField, name));
  if (value === null || typeof value !== 'object') return value;
  if (value.expr) {
    const e = value.expr;
    if (e.expr) return plain(e, theme, onField, name);
    if (e.Literal) return parseLiteral(e.Literal.Value);
    if (e.ThemeDataColor) {
      // 0 = background, 1 = foreground (measured: black in reports with an older base theme), then the data colours.
      const { ColorId, Percent } = e.ThemeDataColor;
      const color = ColorId === 0 ? theme.colors.background : ColorId === 1 ? theme.classic ? '#000000' : theme.colors.foreground : theme.dataColors[(ColorId - 2) % theme.dataColors.length];
      return color && shade(color, Percent);
    }
    if (e.ResourcePackageItem) return 'res:' + e.ResourcePackageItem.ItemName;
    const inner = x => plain({ expr: x }, theme, onField, name);
    if (e.FillRule) { // colour scale
      const input = inner(e.FillRule.Input), rule = Object.values(e.FillRule.FillRule ?? {})[0] ?? {};
      const format = onField(readField(e.FillRule.Input) ?? {}, '$format');
      return input && { ...input, ...(format && { format }), $scale: ['min', 'mid', 'max'].filter(k => rule[k]).map(k => ({ color: theme.colors[inner(rule[k].color)] ?? inner(rule[k].color), at: rule[k].value && inner(rule[k].value) })) };
    }
    if (e.Conditional) { // rules
      const read = c => {
        const [kind, b] = Object.entries(c)[0];
        if (kind === 'And' || kind === 'Or') return { op: kind, parts: [read(b.Left), read(b.Right)] };
        if (kind === 'Not') return { op: kind, parts: [read(b.Expression)] };
        if (kind === 'Comparison') return { op: kind, sign: b.ComparisonKind, left: plain({ expr: b.Left }, theme, onField), // the value itself, also where the result is a text
           right: b.Right.Literal ? inner(b.Right) : null };
        return { op: 'Never' };
      };
      return { $rules: e.Conditional.Cases.map(c => ({ when: read(c.Condition), then: inner(c.Value) })), otherwise: e.Conditional.DefaultValue && inner(e.Conditional.DefaultValue) };
    }
    // A line at the average, the lowest value ... of a series: worked out in the browser, from the values that are drawn.
    if (e.Aggregation?.Expression?.SelectRef) return { $stat: { 1: 'avg', 3: 'min', 4: 'max', 6: 'median' }[e.Aggregation.Function] };
    if (e.Percentile?.Expression?.SelectRef) return { $stat: 'percentile', k: e.Percentile.K };
    const field = readField(e);
    return field ? onField(field, name) : undefined;
  }
  if (value.algorithm && Array.isArray(value.parameters)) return { algorithm: value.algorithm, ...Object.fromEntries(value.parameters.map(p => [p.Name, p.Literal && parseLiteral(p.Literal.Value)])) }; // a forecast
  if (value.solid) {
    const color = plain(value.solid.color, theme, onField, name);
    if (color && typeof color === 'object' && !color.$scale) return { $color: color }; // from the data: the browser takes it only when it is a colour
    return theme.colors[color] ?? color;
  }
  return Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'filter').map(([k, v]) => [k, plain(v, theme, onField, k)]));
}

const CONTAINER = ['title', 'subTitle', 'divider', 'spacing', 'background', 'border', 'padding', 'dropShadow', 'visualTooltip', 'visualLink'];
const STATIC = new Set(['shape', 'basicShape', 'actionButton', 'textbox', 'image', 'pageNavigator', 'bookmarkNavigator', 'aiNarratives']);
// Visuals that read data. The role names after a visual are the ones that split its rows into groups you can drill through.
const DATA = {
  ...Object.fromEntries(['barChart', 'clusteredBarChart', 'columnChart', 'clusteredColumnChart', 'hundredPercentStackedBarChart', 'hundredPercentStackedColumnChart',
    'lineChart', 'areaChart', 'stackedAreaChart', 'hundredPercentStackedAreaChart', 'lineClusteredColumnComboChart', 'lineStackedColumnComboChart', 'ribbonChart',
    'waterfallChart', 'funnel', 'pieChart', 'donutChart', 'scatterChart', 'map', 'filledMap', 'azureMap', 'shapeMap'].map(t => [t, ['Category']])),
  treemap: ['Group'], ganttChart: ['Task'], gauge: [], kpi: [], card: [], cardVisual: [], multiRowCard: [], tableEx: [], pivotTable: [], decompositionTreeVisual: [],
  slicer: [], advancedSlicerVisual: [], listSlicer: [], textSlicer: [], deneb: [],
};
const typeOf = type => /^deneb/i.test(type) ? 'deneb' : type;

function readVisual(v, theme, model, packages) {
  const { x, y, width, height, z = 0, tabOrder = 0 } = v.position;
  const browser = { id: v.name, x, y, width, height, z, tab: tabOrder, ...(v.isHidden && { hidden: true }), ...(v.parentGroupName && { parent: v.parentGroupName }) };
  if (v.visualGroup) {
    const back = plain(v.visualGroup.objects?.background?.[0]?.properties ?? {}, theme);
    return { browser: { ...browser, type: 'group', ...(back.show !== false && back.color && { background: back.color, transparency: back.transparency }) } };
  }

  const { visualType, query, objects = {}, visualContainerObjects = {} } = v.visual;
  const pack = packageOf(packages, visualType), type = browser.type = pack ? 'custom' : typeOf(visualType), data = pack ? [] : DATA[type], known = data || STATIC.has(type);

  // Fields, in one list over all roles: field i arrives in the browser as p<i> (value) and t<i> (text).
  const fields = [], parameters = [];
  let unsupported = known ? '' : 'visual';
  for (const [role, { projections = [], fieldParameters = [] }] of Object.entries(query?.queryState ?? {})) {
    const path = data?.includes(role) || visualType === 'pivotTable' && role === 'Columns' && projections.some(p => p.active), drill = path && projections.some(p => p.active);
    for (const f of fieldParameters) parameters.push({ role, at: fields.length + f.index, length: f.length, field: readField(f.parameterExpr, {}, model) });
    projections.forEach((p, i) => {
      const field = readField(p.field, {}, model);
      if (!field) { unsupported ||= 'field'; return; }
      const column = field.column && model.tables.find(t => t.name === field.table)?.columns.find(c => c.name === field.column);
      const measure = field.measure && model.tables.flatMap(t => t.measures ?? []).find(m => m.name === field.measure);
      const format = p.format ?? (['COUNT', 'DISTINCTCOUNT'].includes(field.aggregate) ? '#,0' : (column || measure)?.formatString);
      fields.push({ ...field, role, ref: p.queryRef, label: p.displayName ?? p.nativeQueryRef ?? field.measure ?? field.column, ...(format && { format }), ...(isGroup(field) && column && { type: column.dataType }), ...(isPicture(column || measure) && { image: true }), ...((column || measure)?.dataCategory === 'WebUrl' && { web: true }),
        // Levels of a drill path that are not open now.
        ...(path && isGroup(field) && (drill ? !p.active : i > 0) && { closed: true }), ...(p.active && ['Rows', 'ExplainBy'].includes(role) && { active: true }) });
    });
  }

  // A decomposition tree: the levels it opens with, and the open bar of each.
  if (visualType === 'decompositionTreeVisual') {
    const saved = v.visual.expansionStates?.find(s => s.roles?.includes('ExplainBy')), levels = [], path = [];
    for (const l of saved ? saved.levels.filter(l => l.isPinned) : fields.filter(f => f.role === 'ExplainBy' && f.active).slice(0, 1).map(f => ({ queryRefs: [f.ref] }))) {
      const field = fields.findIndex(f => f.role === 'ExplainBy' && f.ref === l.queryRefs?.[0]), ai = l.AIInformation?.method;
      if (field < 0) break;
      levels.push({ ...(ai ? { ai: /min/i.test(ai) ? 'low' : 'high' } : { field }), ...(l.isLocked && { locked: true }) });
    }
    const refs = saved?.levels.filter(l => l.isPinned).map(l => fields.findIndex(f => f.role === 'ExplainBy' && f.ref === l.queryRefs?.[0]));
    for (let node = saved?.root; (node = node?.children?.find(c => c.isToggled)) && path.length < levels.length;) { const value = node.identityValues?.[0]?.Literal?.Value; if (value === undefined) break; path.push({ field: refs[path.length], value: parseLiteral(value) }); }
    browser.tree = { levels, path };
  }

  // Formatting that comes from a measure: number i arrives as b<i>, per row or once for the visual.
  const bindings = [];
  const convert = (list, group = '') => (list ?? []).map(({ selector, properties }) => {
    const points = selector?.data ?? [];
    const perRow = points.some(d => d.dataViewWildcard);
    // Formatting for one named data point: { field number: value }.
    const match = {};
    for (const { scopeId } of points) {
      if (!scopeId) continue;
      const read = c => { if (c.And) { read(c.And.Left); read(c.And.Right); } else {
        const f = c.Comparison && readField(c.Comparison.Left, {}, model), at = f ? fields.findIndex(g => g.table === f.table && g.column === f.column && !g.aggregate) : -1;
        match[at] = at < 0 || !c.Comparison.Right.Literal ? null : parseLiteral(c.Comparison.Right.Literal.Value);
      } };
      read(scopeId);
    }
    if (-1 in match || (points.length && !perRow && !Object.keys(match).length)) return null;
    const col = selector?.metadata === undefined ? undefined : fields.findIndex(f => f.ref === selector.metadata);
    if (col === -1) return null; // left over from a field that the visual no longer has
    const formatOf = field => (field.measure ? model.tables.flatMap(t => t.measures ?? []).find(m => m.name === field.measure) : model.tables.find(t => t.name === field.table)?.columns.find(c => c.name === field.column))?.formatString;
    const onField = (field, name) => {
      if (name === '$format') return formatOf(field);
      if (!field.measure && !field.aggregate) {
        const at = fields.findIndex(f => f.table === field.table && f.column === field.column && isGroup(f));
        return at < 0 ? undefined : { $f: at, row: true };
      }
      const same = bindings.findIndex(b => b.perRow === perRow && b.measure === field.measure && b.column === field.column && b.table === field.table && b.aggregate === field.aggregate);
      return { $b: same >= 0 ? same : bindings.push({ ...field, perRow }) - 1, ...(perRow && { row: true }), ...(group === 'referenceLabel' && name === 'value' ? { short: { name: field.measure ?? field.column, format: formatOf(field) ?? '' } } : TEXT.has(name) && !/ReferenceLine$/i.test(group) && { text: true }) };
    };
    return { ...(selector?.id !== undefined && { id: stateId(selector.id) }), ...(selector?.order !== undefined && { order: selector.order }), ...(col !== undefined && { col }), ...(points.some(d => d.dataViewWildcard?.matchingOption === 1) && { only: 'values' }),
      ...(Object.keys(match).length && { match }), ...Object.fromEntries(Object.entries(properties ?? {}).filter(([k]) => k !== 'filter').map(([k, p]) => [k, plain(p, theme, onField, k)])) };
  }).filter(Boolean);
  // A theme can hold several styles for a visual and name the usual one; the visual can name another. The style of a weaker theme loses against the general looks of a stronger one.
  let style;
  const letters = lettersOf(type, theme.text), layers = all => theme.styles.flatMap(s => [all && s['*']?.['*'], s[visualType]?.['*'], style && s[visualType]?.[style]]);
  const themed = (name, all) => [data && letters, ...layers(all)].flatMap(s => s?.[name] ?? [])
    .map(({ $id, ...properties }) => ({ ...($id && { id: stateId($id) }), ...plain(properties, theme) }));
  const merged = (name, own, all = true) => {
    const out = [];
    for (const entry of [...themed(name, all), ...convert(own, name)]) {
      const at = entry.match ? -1 : out.findIndex(o => o.id === entry.id && o.col === entry.col && o.order === entry.order && !o.match);
      if (at < 0) out.push(entry); else out[at] = { ...out[at], ...entry };
    }
    return out;
  };

  const { name: named } = Object.assign({}, ...merged('stylePreset', visualContainerObjects.stylePreset));
  style = named === '' ? 'None' : named;

  browser.box = {};
  for (const name of CONTAINER) {
    const entry = Object.assign({}, ...merged(name, visualContainerObjects[name]));
    if (entry.show !== false && Object.keys(entry).length) browser.box[name] = entry;
    else if (name === 'visualTooltip' && entry.show === false) browser.box[name] = false;
  }
  const alt = convert(visualContainerObjects.general).find(g => g.altText !== undefined)?.altText;
  if (alt) browser.alt = alt;
  if (pack) browser.custom = { guid: visualType, version: pack.version, name: pack.name, ...(pack.unnamed && { unnamed: true }), ...(pack.marks && { marks: true }) };
  const twins = pack && fields.flatMap((f, i) => { const first = fields.findIndex(g => g.ref === f.ref); return first < i ? [[i, first]] : []; }); // Power BI gives a field in two roles only once
  if (twins?.length) browser.custom.twins = Object.fromEntries(twins);
  if (pack && !unsupported) {
    // As in Desktop: only what the report, or its theme for this very visual, sets.
    browser.o = Object.fromEntries([...new Set([...Object.keys(objects), ...theme.styles.flatMap(s => Object.keys(s[visualType]?.['*'] ?? {}))])].map(name => [name, merged(name, objects[name], false)]));
    browser.fields = fields.map(publicField);
  } else if (known && !unsupported) {
    // All format groups the report sets, and the theme's groups for this visual. The theme's general groups matter only to charts and tables.
    const names = new Set([...Object.keys(objects), ...Object.keys(letters), ...layers(!!data).flatMap(s => Object.keys(s || {}))]);
    for (const skip of ['*', 'outspacePane', 'filterCard', 'visualHeader', 'stylePreset', ...CONTAINER.filter(c => !(c in objects) && !theme.styles.some(s => s[visualType]?.['*']?.[c]?.some(e => e.$id)))]) names.delete(skip);
    browser.o = {};
    for (const name of names) {
      const list = merged(name, objects[name], !!data && !CONTAINER.includes(name)).filter(e => Object.keys(e).length);
      if (list.length) browser.o[name] = list;
    }
    if (browser.o.general?.some(g => g.paragraphs)) {
      const by = Object.fromEntries((browser.o.values ?? []).map(e => [e.id, e.expr]));
      // A run with cases is a sentence that Microsoft's own analysis writes. One note stands for all of them.
      let note = 'A part of this text is written by an analysis of Microsoft that is not available here. ';
      for (const g of browser.o.general) for (const p of g.paragraphs ?? []) for (const r of p.textRuns ?? []) if (r.cases) { r.value = note; r.textStyle = { fontStyle: 'italic' }; note = ''; delete r.cases; } else if (r.value?.propertyIdentifier) r.value = by[r.value.selector?.id] ?? '';
      delete browser.o.values;
    }
    if (data) browser.fields = fields.map(publicField);
  } else browser.unsupported = unsupported;

  const same = (a, b) => ['measure', 'table', 'column', 'aggregate'].every(k => a[k] === b[k]);
  let sort = (query?.sortDefinition?.sort ?? []).map(s => ({ field: readField(s.field, {}, model), descending: s.direction === 'Descending' })).filter(s => s.field);
  // In small multiples the categories and the charts stand in their own order, or turned round. An order by a value counts for nothing there, as measured in Desktop.
  const groups = fields.filter(f => f.role === 'Category' && isGroup(f)), split = fields.find(f => f.role === 'Rows'), down = field => !!sort.find(s => same(s.field, field))?.descending;
  if (groups.length && split) {
    if (down(split)) browser.turned = true;
    sort = groups.map(field => ({ field, descending: down(field) }));
  }
  const sortAt = sort[0] ? fields.findIndex(f => !f.spark && same(f, sort[0].field)) : -1;
  if (sortAt >= 0) browser.sorted = { field: sortAt, descending: sort[0].descending };
  const needsData = data && !unsupported && fields.length;
  if (!needsData && !bindings.length) return { browser };
  const o = name => Object.assign({}, ...(browser.o?.[name] ?? []).filter(e => e.id === undefined && e.col === undefined && !e.match));
  const roleOf = role => fields.flatMap((f, i) => f.role === role && isGroup(f) ? [i] : []);
  const levels = []; // extra, coarser groupings: totals and subtotals
  if (type === 'tableEx' && o('total').totals !== false && fields.some(f => !isGroup(f))) levels.push([]);
  const bare = []; // the fields of a matrix that the report wants no total over: all of its rows or columns, or single levels of them
  if (type === 'pivotTable') {
    const sums = o('subTotals'), off = i => browser.o?.subTotals?.some(e => e.col === i && e.levelSubtotalEnabled === false);
    bare.push(...fields.flatMap((f, i) => f.role === 'Rows' && (sums.rowSubtotals === false || sums.perRowLevel === true && off(i)) || f.role === 'Columns' && (sums.columnSubtotals === false || sums.perColumnLevel === true && off(i)) ? [i] : []));
    if (bare.length) browser.bare = bare;
    levels.push(...subtotals(fields, fields.flatMap((f, i) => isGroup(f) && !f.closed ? [i] : []), bare));
  }
  // The lines of a combo chart are not split by the legend of its columns, and a chart with a legend is sorted by the measure of the whole category.
  if ((/ComboChart$/.test(type) || data?.includes('Category') && !/^(scatter|pie|donut)|map$/i.test(type) && sortAt >= 0 && !isGroup(fields[sortAt])) && fields.some(f => f.role === 'Series')) levels.push(fields.flatMap((f, i) => isGroup(f) && !f.closed && ['Category', 'Rows'].includes(f.role) ? [i] : []));
  if (type === 'donutChart' && o('centerValue').show === true && roleOf('Category').length) levels.push([]); // the value inside
  if (type === 'ganttChart' && roleOf('Category').length) levels.push(roleOf('Category')); // the rows of the groups
  // A new card with a trend line shows the value of the whole period, not of its last point.
  if (type === 'cardVisual' && fields.some(f => f.role === 'TrendVisualCategory')) levels.push(fields.flatMap((f, i) => isGroup(f) && f.role === 'Rows' ? [i] : []));
  if (pack?.group && roleOf(pack.group).length && sortAt >= 0 && !isGroup(fields[sortAt])) levels.push(fields.flatMap((f, i) => isGroup(f) && f.role !== pack.group ? [i] : []));
  if (pack?.levels) { const rows = roleOf(pack.levels); for (let n = rows.length - 1; n >= 0; n--) levels.push(rows.slice(0, n)); }
  const limit = pack ? pack.limit : type === 'scatterChart' ? Math.min(10_000, o('general').dataVolume ?? 10_000) : type === 'deneb' || type === 'pivotTable' ? 10_000 : ['tableEx', ...SLICERS].includes(type) ? 1000 : 3500;
  // A slicer from one value to another only needs the lowest and the highest.
  const range = type === 'slicer' && ['Between', 'Before', 'After', 'RelativeDatePicker'].includes(o('data').mode) && fields.length > 0 && ['int64', 'double', 'decimal', 'dateTime'].includes(fields[0].type);
  if (range) browser.range = true;
  return { browser, query: { type, fields: needsData ? fields : [], bindings, sort, levels, limit, parameters, ...(range && { range }), ...(type === 'kpi' && { last: true }), /* it shows its last row, so that one has to come */ ...(type === 'pivotTable' && { bare }) } };
}

// The groupings of a matrix that its totals need, for the levels that are open. bare: the fields without a total over their values.
export function subtotals(fields, open, bare) {
  const [rows, columns] = ['Rows', 'Columns'].map(role => open.filter(i => fields[i].role === role)), out = [];
  for (let r = rows.length; r >= 0; r--) for (let c = columns.length; c >= 0; c--) {
    if (r === 0 && bare.includes(rows[0]) || bare.includes(columns[c])) continue; // the other groups of rows show their value when they are closed
    if (r !== rows.length || c !== columns.length) out.push([...rows.slice(0, r), ...columns.slice(0, c)]);
  }
  return out;
}

// The author of the model said that this column or measure holds addresses of pictures.
export const isPicture = field => field?.dataCategory === 'ImageUrl';
// What the browser may know of a field: no table, column or measure name.
export const publicField = ({ role, label, format, type, image, web, spark, closed, active }) => ({ role, label, ...(format && { format }), ...(type && { type }), ...(image && { image }), ...(web && { web }), ...(spark && { spark: true }), ...(closed && { closed }), ...(active && { active }) });
// 'interaction:hover' and 'selection:selected' are the same states as 'hover' and 'selected'.
const stateId = id => String(id).replace(/^(interaction|selection):/, '');
