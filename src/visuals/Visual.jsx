'use client';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { post } from '../app/post.js';
import { Button, Navigator, Picture, Shape, Textbox } from './Basic.jsx';
import { Card, CardNew, MultiRowCard } from './Cards.jsx';
import { Cartesian } from './Cartesian.jsx';
import { Funnel, Gantt, Gauge, Kpi, Pie, Treemap } from './Parts.jsx';
import { ButtonSlicer, Slicer } from './Slicers.jsx';
import { alpha, cutNote, fill, font, limited, linesIn, pt, SOFT, textHeight, wordless } from './style.js';
import { Matrix, Table } from './Tables.jsx';
import { Tree } from './Tree.jsx';

const Custom = lazy(() => import('./Custom.jsx')), Deneb = lazy(() => import('./Deneb.jsx')), WorldMap = lazy(() => import('./Map.jsx'));

// Answers already received, so going back to a page shows it at once. Emptied by a reload.
// An answer that depends on the date or the time has an end. After it the old one stays in view until the new one is here.
const seen = new Map(), MINUTE = 60_000;
const remember = (key, data) => { if (data.lasts) data.ends = Date.now() + data.lasts; seen.set(key, data); };
const isOld = data => data?.ends <= Date.now();
const later = key => { if (isOld(seen.get(key))) seen.get(key).ends = Date.now() + MINUTE; }; // asking again went wrong: try once more in a minute
// Calls back when an answer has ended, but only while the page is in view. It looks at the clock, because a timer stands still while a computer sleeps.
function watch(ends, back) {
  if (!ends) return;
  const look = () => { if (!document.hidden && ends <= Date.now()) back(); }, timer = setInterval(look, 10_000);
  document.addEventListener('visibilitychange', look);
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); };
}
export function useAnswer(report, body) {
  const [state, setState] = useState({}), [turn, setTurn] = useState(0), last = useRef(), key = body && report + JSON.stringify(body), had = key && seen.get(key), { ends } = had || state.data || {};
  if (had) last.current = had;
  useEffect(() => watch(ends, () => setTurn(ends)), [ends]);
  useEffect(() => {
    if (!key || seen.has(key) && !isOld(seen.get(key))) return;
    const abort = new AbortController();
    setState(s => ({ ...s, loading: true }));
    post(`/api/reports/${report}/query`, body, { signal: abort.signal })
      .then(data => { if (seen.size > 1000) seen.clear(); remember(key, data); last.current = data; setState({ data }); }, e => { if (!abort.signal.aborted) { later(key); setState({ error: e.message }); } });
    return () => abort.abort();
  }, [key, turn]);
  return had ? { data: had } : { ...state, data: last.current }; // while the next answer is on its way, the one that was in view stays
}

// The same for a visual that finds out what to ask next while it draws: call the result with a question, and it gives the answer or nothing yet.
function useAsk(report) {
  const [, again] = useState(0), kept = useRef({ had: new Map(), out: new Map() }), wanted = new Map();
  useEffect(() => {
    const { had, out } = kept.current;
    for (const [key, abort] of out) if (!wanted.has(key)) { abort.abort(); out.delete(key); }
    const got = key => seen.get(key) ?? had.get(key)?.data;
    for (const [key, body] of wanted) if ((isOld(got(key)) || !seen.has(key) && !had.has(key)) && !out.has(key)) {
      const abort = new AbortController();
      out.set(key, abort);
      post(`/api/reports/${report}/query`, body, { signal: abort.signal }).then(data => ({ data }), e => ({ error: e.message })).then(answer => { if (abort.signal.aborted) return; out.delete(key); had.set(key, answer); if (answer.data) remember(key, answer.data); else later(key); again(n => n + 1); });
    }
    const ends = [...wanted.keys()].flatMap(key => !out.has(key) && got(key)?.ends || []);
    return watch(ends.length && Math.min(...ends), () => again(n => n + 1));
  });
  useEffect(() => () => { for (const abort of kept.current.out.values()) abort.abort(); kept.current.out.clear(); }, []);
  return body => { const key = report + JSON.stringify(body); wanted.set(key, body); return seen.has(key) ? { data: seen.get(key) } : kept.current.had.get(key) ?? {}; };
}

const BODY = {
  shape: Shape, basicShape: Shape, actionButton: Button, textbox: Textbox, aiNarratives: Textbox, image: Picture, pageNavigator: Navigator, bookmarkNavigator: Navigator,
  card: Card, cardVisual: CardNew, multiRowCard: MultiRowCard, kpi: Kpi, gauge: Gauge, advancedSlicerVisual: ButtonSlicer, slicer: Slicer, listSlicer: Slicer, textSlicer: Slicer,
  tableEx: Table, pivotTable: Matrix, decompositionTreeVisual: Tree, pieChart: Pie, donutChart: Pie, funnel: Funnel, treemap: Treemap, ganttChart: Gantt,
  map: WorldMap, filledMap: WorldMap, azureMap: WorldMap, shapeMap: WorldMap, deneb: Deneb, custom: Custom,
};
const NAMES = { qnaVisual: 'Q&A', keyDriversVisual: 'Key influencers', scriptVisual: 'R visual', pythonVisual: 'Python visual', PowerApps: 'Power Apps', rdlVisual: 'Paginated report', scorecard: 'Metrics', FlowVisual: 'Power Automate' };
const STILL = new Set(['shape', 'basicShape', 'textbox', 'aiNarratives', 'card']), SLICER = new Set(['slicer', 'listSlicer', 'advancedSlicerVisual', 'textSlicer']);
const QUIET = new Set([...STILL, ...SLICER, 'actionButton', 'image', 'pageNavigator', 'bookmarkNavigator', 'cardVisual', 'multiRowCard']); // no tooltip unless the report sets one
const UNNAMED = new Set([...QUIET, 'tableEx', 'pivotTable', 'decompositionTreeVisual', 'deneb']); for (const type of ['listSlicer', 'advancedSlicerVisual', 'textSlicer']) UNNAMED.delete(type); // no title but the one that the report writes

const DRAWN = new Set(['shape', 'basicShape', 'actionButton', 'pageNavigator', 'bookmarkNavigator', 'textbox', 'aiNarratives', 'image']); // these need no data; any other visual without fields stays empty
const BARE = new Set(['shape', 'basicShape', 'actionButton', 'pageNavigator', 'bookmarkNavigator']);
const LISTS = new Set(['tableEx', 'pivotTable', 'slicer', 'listSlicer', 'textSlicer']); // these say at their end that rows are missing, all others below

// A click in another visual marks its share of these, as in Desktop, and filters all the others.
const MARKED = /bar|column|pie|donut|funnel|ribbon|treemap|decomposition/i;
const groupsOf = fields => fields.flatMap((f, i) => f.type && !f.closed ? [i] : []);

// The full answer with the marked share of every row as its part; the lines of a combo chart show the share alone.
export function join(whole, share, fields) {
  const groups = groupsOf(fields), lines = fields.flatMap((f, k) => f.role === 'Y2' ? [k] : []), key = r => JSON.stringify(groups.map(k => r['p' + k]));
  const mark = (rows, parts) => { const of = new Map(parts.map(r => [key(r), r])); return rows.map(r => { const part = of.get(key(r)) ?? null; return { ...r, ...Object.fromEntries(lines.flatMap(k => ['p', 't', 'f'].map(x => [x + k, part?.[x + k] ?? null]))), part }; }); };
  return { ...whole, lost: whole.lost || share.lost, rows: mark(whole.rows, share.rows), ...(whole.levels && { levels: whole.levels.map((l, i) => ({ ...l, rows: mark(l.rows, share.levels?.[i]?.rows ?? []) })) }) };
}

// The names of these fields, in the order of the places that Desktop has for them: whatever the order in the file, the small multiples and the values of the tooltip come last.
const PLACES = ['Category', 'Group', 'TrendLine', 'Series', 'Breakdown', 'Details', 'Rows', 'X', 'Y', 'Y2', 'Size', 'MinValue', 'MaxValue', 'TargetValue', 'Indicator', 'Goal', 'Tooltips'];
const listOf = fields => { const names = [...fields].sort((a, b) => PLACES.indexOf(a.role) - PLACES.indexOf(b.role)).map(f => f.label); return names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0] ?? ''; };
// What the title and the subtitle say, as measured in Desktop. Without a title there is no subtitle either. When neither has words of its own, the title names the values and the subtitle the groups; otherwise the one without words names all.
export function titlesOf(values, groups, title, under) {
  if (!title) return ['', ''];
  const by = values && groups && 'by ' + groups, all = [values || groups, by].filter(Boolean).join(' '), on = under?.show === true, free = on && under.text === undefined;
  return [title.text ?? (free ? values || groups : all), !on ? '' : under.text ?? (title.text === undefined ? by : all)];
}
// How such a text looks, and how much room it takes. It stays on one line unless the theme or the report lets it wrap.
function wordsOf(text, own, { fontSize, fontFace, color } = {}, room) {
  if (!text) return { height: 0 };
  const size = pt(own.fontSize ?? fontSize ?? 12), family = font(own.fontFamily ?? fontFace), line = textHeight(size, family), wraps = own.titleWrap === true;
  return { height: line * (wraps ? linesIn(text, room, size, family, own.bold) : 1), style: { fontFamily: family, fontSize: size, lineHeight: line + 'px', fontWeight: own.bold ? 700 : 400, fontStyle: own.italic ? 'italic' : undefined, textDecoration: own.underline ? 'underline' : undefined,
    color: own.fontColor ?? color, textAlign: own.alignment ?? 'left', whiteSpace: wraps ? 'pre-wrap' : 'nowrap', textOverflow: 'ellipsis' } };
}

export function Visual({ v, ui }) {
  const [view, setView] = useState(null), [order, setOrder] = useState(null), [raised, raise] = useState(false), spots = useRef(new Map()); // view: { open, point } after drilling; order: of a table, after a click on a header
  const { report, theme } = ui, body = v.slicers && ui.body(v);
  const asked = body && { ...body, ...(view && { view }), ...(order && { sort: order }) }, marks = asked?.cross && (v.custom ? v.custom.marks : MARKED.test(v.type)) && !v.filtered?.includes(asked.cross[0].visual);
  const main = useAnswer(report, marks ? { ...asked, cross: undefined } : asked), share = useAnswer(report, marks ? { ...asked, highlight: true } : null);
  const answer = useMemo(() => marks && main.data && share.data ? join(main.data, share.data, main.data.fields ?? v.fields) : main.data, [marks, main.data, share.data]), error = main.error ?? (marks && share.error), loading = main.loading || marks && share.loading;
  // A slicer that must have a value tells the page which one comes first, or that there is none.
  useEffect(() => { if (v.forced && !loading && (answer || error)) ui.first(v.slicerKey, answer?.rows.length ? [(answer.fields ?? v.fields).flatMap((f, i) => f.role === 'Values' && !f.closed ? [answer.rows[0]['p' + i]] : [])] : []); }, [answer, error, loading]);
  const box = { left: v.x, top: v.y, width: v.width, height: v.height, zIndex: raised ? 99999 : v.layer };
  const known = v.unsupported && Object.keys(NAMES).find(k => v.type.startsWith(k)); // Power Apps and Power Automate have a number behind their name
  if (v.unsupported) return <div className="visual unsupported" style={box}><span>{NAMES[known] ?? v.type}<br />{known ? 'This visual needs a Microsoft service or program' : v.unsupported === 'field' ? 'One of its fields is of a kind that is not supported yet' : 'The report file does not hold the code of this custom visual'}</span></div>;
  if (error) return <div className="visual unsupported" role="alert" style={box}><span>{error}</span></div>;

  const fields = answer?.fields ?? v.fields ?? [], data = answer && { ...answer, fields: view ? fields.map((f, i) => f.type ? { ...f, closed: !view.open.includes(i) } : f) : fields };
  const { title, subTitle, divider, spacing, background, border: rim, padding, dropShadow: shadow } = fill(v.box, data), border = rim?.show && rim, dropShadow = shadow?.show && shadow; // a theme can give a border a width without showing it
  const shown = data?.fields ?? fields, unnamed = UNNAMED.has(v.type) || v.custom?.unnamed, [heading, second] = titlesOf(unnamed ? '' : listOf(fields.filter(f => !f.type)), unnamed ? '' : listOf(fields.filter((f, i) => f.type && f.role !== 'Tooltips' && !shown[i].closed)), title, subTitle);
  // Desktop's own space around what a visual shows, when neither the report nor its theme sets one. A title has none above it.
  const p = v.o?.shape?.some(s => s.tileShape === 'line') ? {} : { ...(!BARE.has(v.type) && { top: heading || second ? 0 : 5, right: 5, bottom: 5, left: 5 }), ...padding }, alt = fill(v.alt, data), link = v.box.visualLink && fill(v.box.visualLink, data), edge = border ? border.width ?? 1 : 0;
  const area = { width: v.width - (p.left ?? 0) - (p.right ?? 0) - edge * 2, height: v.height - (p.top ?? 0) - (p.bottom ?? 0) - edge * 2 };
  // The titles, the line below them, and the spaces between all of these, as measured in Desktop: 5 pixels each, unless the report or its theme sets others.
  const head = wordsOf(heading, title, theme.text.largeTitle, area.width), under = wordsOf(second, subTitle, theme.text.lightLabel, area.width), ruled = divider?.show === true && (divider.width ?? 1), set = spacing?.customizeSpacing ? spacing : {}, air = set.verticalSpacing ?? 5;
  const between = heading && second ? set.spaceAboveSubtitle ?? set.spaceBelowTitle ?? air : 0, above = ruled ? set.spaceAboveDivider ?? air : 0, gap = heading || second || ruled ? set.spaceAbovePlotArea ?? (second ? set.spaceBelowSubTitle : set.spaceBelowTitle) ?? air : 0;
  const high = head.height + between + under.height, ground = (heading || second) && title.background; // ground: a colour behind the titles, from edge to edge

  const tip = v.box.visualTooltip, tipPage = tip && tip.type !== 'Default' && tip.section, hasTip = tip !== false && (tipPage || !QUIET.has(v.type) || fields.some(f => f.role === 'Tooltips'));
  const rows = data?.rows ?? [], note = data ? cutNote(data, v.type === 'kpi' ? 'last' : 'first') : '', below = !!note && !LISTS.has(v.type), mine = ui.cross?.visual === v.id && ui.cross.points;
  const pointOf = i => rows[i] && Object.fromEntries(groupsOf(data.fields).filter(k => 'p' + k in rows[i]).map(k => [k, rows[i]['p' + k]]));
  const at = event => { const mark = event.target.closest?.('[data-i], [data-k]'); return mark && event.currentTarget.contains(mark) ? mark.dataset.k !== undefined ? spots.current.get(mark.dataset.k) ?? null : { i: Number(mark.dataset.i), m: mark.dataset.m, all: 'all' in mark.dataset, legend: 'legend' in mark.dataset } : null; };
  const pointFor = mark => {
    if (mark.point) return mark.point; // of a visual that knows its own points
    const point = pointOf(mark.i);
    if (!point || !(mark.all || mark.legend)) return point;
    const legend = ['Series', 'Breakdown', 'Legend', 'Group'].find(role => data.fields.some(f => f.role === role)) ?? (/pie|donut/i.test(v.type) ? 'Category' : 'Series');
    const keep = data.fields.flatMap((f, k) => (mark.legend ? f.role === legend : f.role !== 'Series') ? [String(k)] : []); // a legend entry or a whole category
    return Object.fromEntries(Object.entries(point).filter(([k]) => keep.includes(k)));
  };
  const lines = mark => {
    if (mark.lines) return mark.lines;
    const r = rows[mark.i], say = (k, row = r) => [data.fields[k].label, row['t' + k] === '' ? '(Blank)' : row['t' + k]], words = k => !wordless(r['p' + k], data.fields[k].image);
    const groups = groupsOf(data.fields).filter(k => 'p' + k in r && words(k)), values = data.fields.flatMap((f, k) => !f.type && words(k) ? [k] : []);
    if (!mark.all) return [...groups.map(k => say(k)), ...values.filter(k => mark.m === undefined || Number(mark.m) === k || data.fields[k].role === 'Tooltips').flatMap(k => [say(k), ...(r.part?.['t' + k] ? [['Highlighted', r.part['t' + k]]] : [])])];
    const series = groups.find(k => data.fields[k].role === 'Series'), rest = groups.filter(k => k !== series), same = rows.filter(x => rest.every(k => x['p' + k] === r['p' + k]));
    return [...rest.map(k => say(k)), ...(series === undefined ? values.map(k => say(k)) : same.flatMap(x => values.filter(k => x['p' + k] !== null).map(k => [x['t' + series] || '(Blank)', x['t' + k]])))];
  };
  const over = event => {
    if (!hasTip || event.buttons) return;
    // Beside the marks of a chart there is nothing to tell; a picture or a button is one mark as a whole.
    const mark = at(event) ?? (tipPage && !event.currentTarget.querySelector('[data-i]') ? { i: 0, whole: true } : null);
    if (!mark || (!tipPage && !rows[mark.i] && !mark.lines) || mark.legend) return ui.tip(null);
    const point = mark.whole ? {} : pointFor(mark);
    ui.tip({ x: event.clientX, y: event.clientY, look: tip || {}, key: v.id + JSON.stringify(point) + mark.m, ...(tipPage ? { page: tipPage, from: { ...body, points: point && Object.keys(point).length ? [point] : [] } } : { lines: lines(mark) }) });
  };

  // Drill path: the levels of the role that has some of them closed.
  const drillRole = v.fields?.find(f => f.closed)?.role, path = drillRole ? fields.flatMap((f, i) => f.role === drillRole ? [i] : []) : [], now = path.findLast(i => !data?.fields[i].closed), next = path[path.indexOf(now) + 1], others = groupsOf(fields).filter(i => !path.includes(i));
  const menu = (event, mark) => {
    const point = mark && pointFor(mark), items = [];
    for (const t of v.through ?? []) if (point && t.field in point) items.push([`Drill through to ${t.name}`, () => ui.drill(t.page, { ...body, points: [{ [t.field]: point[t.field] }] })]);
    if (next !== undefined && point) items.push(['Drill down', () => setView({ open: [...others, next], point: { ...view?.point, [now]: point[now] } })]);
    if (next !== undefined) items.push(['Go to the next level', () => setView({ open: [...others, next], point: view?.point })], ['Expand to the next level', () => setView({ open: [...(view?.open ?? groupsOf(fields)), next], point: view?.point })]);
    if (view) items.push(['Back to the first level', () => setView(null)]);
    if (rows.length && !QUIET.has(v.type)) items.push(['Show as a table', () => ui.table({ title: spoken || alt || v.custom?.name || v.type, data, note })]);
    if (!items.length) return;
    event.preventDefault();
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    ui.menu({ x: event.clientX || left + 20, y: event.clientY || bottom - 20, items });
  };
  const click = event => {
    const mark = at(event), point = mark && !SLICER.has(v.type) && pointFor(mark);
    if (!point || !Object.keys(point).length || event.target.closest('button, a, summary')) return;
    event.stopPropagation();
    ui.tip(null);
    const same = q => JSON.stringify(q) === JSON.stringify(point), on = mine && mine.some(same);
    ui.select(v.id, event.ctrlKey || event.metaKey ? (on ? mine.filter(q => !same(q)) : [...(mine || []), point]) : on && mine.length === 1 ? [] : [point]);
  };
  const spoken = [heading, second].filter(Boolean).join(title?.text ? '. ' : ' '), Body = BODY[v.type] ?? Cartesian, chart = !QUIET.has(v.type) && !['tableEx', 'pivotTable', 'decompositionTreeVisual', 'custom'].includes(v.type), still = STILL.has(v.type) && !link && !hasTip;
  const own = { ...ui, isOn: i => !mine || i === undefined || (o => mine.some(q => Object.entries(q).every(([k, x]) => o?.['p' + k] === x)))(rows[i]), memo: ui.memo, sort: setOrder };
  // For a visual with levels of its own: the rows of one view, each with its marked share.
  own.spots = spots.current; own.marked = !!marks && !!share.data; own.chosen = mine?.[0];
  own.useLevels = () => {
    const ask = useAsk(report);
    return asked => { const whole = ask({ ...body, ...(marks && { cross: undefined }), view: asked }), part = marks ? ask({ ...body, highlight: true, view: asked }) : whole; return { error: whole.error ?? part.error, more: whole.data?.more, lost: whole.data?.lost || part.data?.lost, rows: whole.data && part.data && (marks ? join(whole.data, part.data, data.fields).rows : whole.data.rows) }; };
  };
  own.isPicked = i => !!mine && own.isOn(i) && mine.some(q => Object.keys(q).length && Object.keys(q).every(k => fields[k].role === 'Category')); // its name on the axis goes bold
  // For a custom visual, which tells itself what is under the pointer.
  own.open = menu;
  own.tell = t => { if (!t || tip === false) return ui.tip(null); if (!tipPage && !t.lines?.length) return; ui.tip({ x: t.x, y: t.y, look: tip || {}, ...(tipPage ? { key: v.id + JSON.stringify(t.points), page: tipPage, from: { ...body, points: t.points.slice(0, 1) } } : { key: v.id + JSON.stringify(t.lines), lines: t.lines }) }); };
  const left = area.height - high - above - (ruled || 0) - gap - (below ? 16 : 0), inner = { ...area, height: Math.max(BARE.has(v.type) ? 1 : 10, left) };
  const looks = chart && v.o?.general?.some(g => g.responsive) ? limited(v.o, Math.min(inner.width, inner.height), /^(categoryAxis|valueAxis|y2Axis|legend|labels|totals|categoryLabels|subheader)$/) : v.o;
  return (
    <div className={`visual${still ? ' still' : ''}${link && !['actionButton', 'image'].includes(v.type) ? ' link' : ''}`} aria-busy={loading || (v.slicers && !data) || undefined} data-visual={v.id}
      {...(!['actionButton', 'image', 'deneb'].includes(v.type) && !SLICER.has(v.type) && (alt || chart) && { role: STILL.has(v.type) || chart ? 'img' : 'group', 'aria-label': (alt || spoken || v.type) + (below ? '. ' + note : '') })} {...(chart && { tabIndex: 0, onKeyDown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) menu(e); } })}
      onPointerMove={hasTip ? over : undefined} onPointerLeave={hasTip ? () => ui.tip(null) : undefined} onClick={link && v.type !== 'actionButton' && v.type !== 'image' ? () => ui.follow(link) : click} onContextMenu={data && !SLICER.has(v.type) ? e => menu(e, at(e)) : undefined}
      style={{ ...box, overflow: left < 10 && !SLICER.has(v.type) && !BARE.has(v.type) ? 'hidden' : undefined, padding: [p.top ?? 0, p.right ?? 0, p.bottom ?? 0, p.left ?? 0].map(n => n + 'px').join(' '), boxShadow: dropShadow ? shadowOf(dropShadow) : undefined,
        background: [ground && `linear-gradient(${ground}, ${ground}) 0 0 / 100% ${(p.top ?? 0) + high + (above || gap)}px no-repeat`, background && alpha(background.color ?? '#FFFFFF', background.transparency)].filter(Boolean).join(', ') || undefined, '--paper': background && !background.transparency ? background.color ?? '#FFFFFF' : undefined, borderRadius: border?.radius, border: border && `${edge}px solid ${border.color ?? '#000000'}` }}>
      {heading && <div className="title" style={head.style}>{heading}</div>}
      {second && <div className="title" style={{ ...under.style, marginTop: between || undefined }}>{second}</div>}
      {ruled && <hr style={{ border: 0, borderTop: `${ruled}px ${divider.style ?? 'solid'} ${divider.color ?? SOFT}`, margin: divider.ignorePadding === false ? `${above}px 0 0` : `${above}px -${p.right ?? 0}px 0 -${p.left ?? 0}px` }} />}
      <div className="body" style={{ marginTop: gap || undefined }}>
        {(data || !v.slicers && (DRAWN.has(v.type) || v.custom)) && <Suspense fallback={<span aria-busy="true" />}><Body v={v} o={fill(looks, data)} raw={looks} data={data} theme={theme} area={inner} alt={alt} link={link} ui={own} report={report} raise={raise}
          chosen={ui.selections[v.slicerKey] ?? v.selected} onSelect={choice => ui.slice(v.slicerKey, choice)} /></Suspense>}
      </div>
      {below && <p className="cut">{note}</p>}
      {view && <button type="button" className="up" onClick={() => setView(null)} aria-label="Back to the first level">↑</button>}
    </div>
  );
}

// The named shadows of Desktop, by the direction they fall in; the theme or the report can also give every number.
const FALLS = { Right: 0, BottomRight: 45, Bottom: 90, BottomLeft: 135, Left: 180, TopLeft: 225, Top: 270, TopRight: 315 };
export function shadowOf(s) {
  const own = /^custom$/i.test(s.preset ?? (s.shadowDistance === undefined ? '' : 'custom')), angle = (own ? s.angle ?? 90 : FALLS[s.preset] ?? 45) * Math.PI / 180, far = own ? s.shadowDistance ?? 1 : s.preset === 'Center' ? 0 : 10;
  const px = n => Math.round(n * 10) / 10 + 'px';
  return `${s.position === 'Inner' ? 'inset ' : ''}${px(Math.cos(angle) * far)} ${px(Math.sin(angle) * far)} ${px(own ? s.shadowBlur ?? 3 : 10)} ${px(own ? s.shadowSpread ?? 0 : 3)} ${alpha(s.color ?? '#000000', own ? s.transparency ?? 86 : 70)}`;
}
