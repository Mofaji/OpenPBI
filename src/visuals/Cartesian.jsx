'use client';
// Every chart with an x and a y axis: bars, columns, lines, areas, combos, ribbons, waterfalls and scatters.
import { useEffect, useMemo, useState } from 'react';
import { scaleLinear, scaleLog, scaleUtc, scaleSqrt } from 'd3-scale';
import { area as areaShape, curveLinear, curveMonotoneX, curveStep, curveStepAfter, curveStepBefore, line as lineShape, symbol, symbolCircle, symbolCross, symbolDiamond2, symbolSquare, symbolTriangle } from 'd3-shape';
import { Legend, legendRoom } from './Legend.jsx';
import { airOf, apart, dateTicks, forecastOf, isLow, niceRange, placeLabel, sideward, statistic, telling, ticksIn, trendOf, unitOf, upward } from './axis.js';
import { alpha, DASH, decimals, display, fill, fitting, font, hues, INK, limited, lineHeight, pick, pt, resource, shorten, SOFT, textHeight, textWidth, wrap } from './style.js';

const SIN = Math.sin(35 * Math.PI / 180), COS = Math.cos(35 * Math.PI / 180); // the slope of labels that do not fit
const NUMBER = new Set(['int64', 'double', 'decimal', 'dateTime']);
const sum = list => list.reduce((a, b) => a + (b ?? 0), 0);

// Round axis values, or powers of ten on a log axis.
function ticksOf(scale, count, log) {
  if (!log) return scale.domain()[0] instanceof Date ? scale.ticks(count) : ticksIn(scale.domain(), count);
  const [a, b] = scale.domain(), out = [];
  for (let p = Math.floor(Math.log10(a)); p <= Math.ceil(Math.log10(b)); p++) if (10 ** p >= a * 0.999 && 10 ** p <= b * 1.001) out.push(10 ** p);
  const every = Math.max(1, Math.ceil((out.length - 1) / (count + 1)));
  return out.filter((_, i) => i % every === 0);
}

// The text of axis values: all with the decimals that the steps need, and no K or M on a log axis.
function axisText(ticks, { format, precision, units }, log) {
  const percent = /%/.test(format ?? ''), unit = percent || log ? 1 : units || unitOf(ticks).unit, by = percent ? 0.01 : unit;
  const places = Math.max(0, ...ticks.map(t => (String(Number((t / by).toPrecision(10))).split('.')[1] ?? '').length));
  if (unit !== 1) return t => display(t, { units: unit, precision: precision ?? places, format });
  const saved = /\.([0#]+)/.exec(format ?? '')?.[1].length ?? 0, trimmed = precision === undefined && saved > places ? decimals(format, places) : format;
  return t => display(t, { units: 1, precision, loose: true, format: trimmed });
}
const compare = (a, b) => a === b ? 0 : a === null || a === undefined ? -1 : b === null || b === undefined ? 1 : a < b ? -1 : 1;

export function Cartesian(props) {
  const split = props.data.fields.findIndex(f => f.role === 'Rows' && !f.closed), play = props.v.type === 'scatterChart' ? props.data.fields.findIndex(f => f.role === 'Play') : -1;
  if (play >= 0 && props.data.rows.length) return <Play key={props.v.id} {...props} play={play} />;
  return split >= 0 ? <Multiples key={props.v.id} {...props} split={split} /> : <Plot key={props.v.id} {...props} />;
}

// A scatter chart that moves along a field, such as the years. All steps share the axes, the sizes and the colours.
const PLAY = 80;
function Play({ play, ...props }) {
  const { data, area } = props, order = r => r['o' + play] ?? r['p' + play];
  const steps = useMemo(() => [...Map.groupBy(data.rows.map((r, at) => ({ ...r, at })), r => r['p' + play]).values()].sort((a, b) => compare(order(a[0]), order(b[0]))).map(rows => ({ name: rows[0]['t' + play] || '(Blank)', data: { ...data, rows, all: data.rows } })), [data]);
  const [now, setNow] = useState(steps.length - 1), [runs, setRuns] = useState(false), at = Math.min(now, steps.length - 1), last = at >= steps.length - 1;
  useEffect(() => {
    if (!runs) return;
    if (last) { setRuns(false); return; }
    const timer = setTimeout(() => setNow(at + 1), 900);
    return () => clearTimeout(timer);
  }, [runs, at, last]);
  const from = 40, wide = area.width - from - 36, every = Math.ceil(steps.length / Math.max(1, Math.floor(wide / 70)));
  return (
    <div style={{ position: 'relative', width: area.width, height: area.height }}>
      <Plot {...props} data={{ ...steps[at].data, shift: steps.length }} area={{ width: area.width, height: area.height - PLAY }} />
      <div aria-live="polite" style={{ position: 'absolute', right: 26, top: 36, fontSize: 16, color: '#7F7F7F', pointerEvents: 'none' }}>{steps[at].name}</div>
      <div className="play" style={{ position: 'absolute', left: 9, top: area.height - PLAY, width: area.width - 9, height: PLAY }} onClick={e => e.stopPropagation()}>
        <button type="button" aria-label={runs ? 'Pause' : 'Play'} onClick={() => { if (!runs && last) setNow(0); setRuns(!runs); }}><svg width="26" height="26" aria-hidden><circle cx="13" cy="13" r="12" fill="#fff" stroke="#7F7F7F" strokeWidth="1.6" />{runs ? <path d="M9.5,8.5h2.5v9h-2.5zM14,8.5h2.5v9h-2.5z" fill="#9A9A9A" /> : <path d="M9,7.5l10,5.5l-10,5.5z" fill="#9A9A9A" />}</svg></button>
        <input type="range" min={0} max={steps.length - 1} step={1} value={at} aria-label={data.fields[play].label} aria-valuetext={steps[at].name} style={{ left: from - 4, width: wide + 8 }} onChange={e => { setRuns(false); setNow(+e.target.value); }} />
        {steps.map((s, i) => i % every === 0 && <span key={i} style={{ left: from + (steps.length > 1 ? wide * i / (steps.length - 1) : 0) }}>{s.name}</span>)}
      </div>
    </div>);
}

// Small multiples: one chart per value, in a grid of fixed places: two by two when neither the report nor its theme says more. The charts share their axes: one stands beside every row, the other below every column, also when there is no chart.
// With more charts than places the grid scrolls and the axis below stays. A second value axis stands at the end of every row. The numbers are measured in Desktop.
function Multiples({ split, ...props }) {
  const { v, data, area, o, theme } = props, flat = /bar/i.test(v.type) && !/column/i.test(v.type);
  const grid = useMemo(() => {
    const fields = data.fields.map((f, i) => i === split ? { ...f, role: 'Tooltips' } : f), order = rows => rows[0]['o' + split] ?? rows[0]['p' + split];
    const parts = [...Map.groupBy(data.rows.map((r, at) => ({ ...r, at })), r => r['p' + split]).values()].sort((a, b) => compare(order(a), order(b)) * (v.turned ? -1 : 1)).map(rows => ({ ...data, rows, fields, levels: data.levels?.map(l => ({ ...l, rows: l.rows.filter(r => r['p' + split] === rows[0]['p' + split]) })) }));
    if (!parts.length) return null;
    const { legend, categories } = build({ ...props, data: { ...data, fields } }), layout = pick(o.smallMultiplesLayout), sub = pick(o.subheader), size = pt(sub.fontSize ?? 10.5);
    const columns = Math.max(1, layout.columnCount ?? 2), shown = Math.max(1, layout.rowCount ?? 2), rows = Math.max(shown, Math.ceil(parts.length / columns)), responsive = !!o.general?.some(g => g.responsive);
    const inner = { width: legend.width / columns, height: legend.height / shown }, bare = { ...props, o: { ...o, legend: [{ show: false }] }, area: inner }, leaves = { low: responsive && area.height < 120 + 30 * shown, plain: responsive && area.height < 170 + 30 * shown, full: legend.height }; // what a low visual leaves out below
    // All charts together tell where the axes end, and whether the lines of a combo chart get an axis of their own (far).
    const own = far => parts.map(part => build({ ...bare, data: part, far })), alone = own(), [bars, lines] = [0, 1].map(k => alone.flatMap(c => c.spans[k])), far = bars.length && lines.length ? pick(o.valueAxis).secShow ?? apart(bars, lines) : undefined;
    const charts = far === undefined ? alone : own(far), range = list => [Math.min(...list), Math.max(...list)], second = charts.flatMap(c => c.second), cell = { ...leaves, values: range(charts.flatMap(c => c.extent)), categories, ...(second.length && { second: range(second) }) };
    // The names below need to know how wide a chart is, and that depends on the room that the value axes take. 13: a scroll bar. pad: the air beside every chart.
    const measure = width => build({ ...bare, area: { ...inner, width }, data: parts[0], far, cell }), { left, right } = measure(inner.width).plot, wide = (legend.width - left - right - (rows > shown ? 13 : 0)) / columns, pad = Math.min(flat ? 17 : 13, wide * 0.1);
    const { plot, side } = measure(wide - 2 * pad + left + right), bottom = plot.bottom + (side ? 13 : 0), high = Math.max(20, (legend.height - bottom) / shown);
    // head: from the top of a panel to its chart; air: under its plot, with half of the text that stands at the foot. Both grow with the panel and with the visual, up to an end.
    const named = sub.show !== false && !cell.low && (!responsive || high >= 62), head = named ? textHeight(size, font(sub.fontFamily)) + Math.max(4, Math.min(flat ? 23.5 : 26.5, 14.5 + 0.075 * high, legend.height / 6 - 15.5)) : 9;
    const air = cell.low ? 10 : Math.max(2, Math.min(flat ? 10.5 : 22.3, 10 + 0.085 * high, 0.12 * legend.height - 7.7));
    return { parts, legend, layout, sub, size, columns, shown, rows, named, head, far, cell: { ...cell, right, end: left + wide * columns, wide, high, pad, air }, left, bottom, bare: bare.o, wide, high };
  }, [data, area.width, area.height, v]);
  if (!grid) return null;
  const { parts, legend, layout, sub, size, columns, shown, rows, named, head, far, cell, left, bottom, wide, high } = grid;
  // One chart, or only its axis (empty). last: with the axis below. The charts of a column scroll sideways together, and those of a row up and down; only the last of them shows a scroll bar.
  const chart = (part, n, { last, empty }) => { const first = n % columns === 0; return <Plot {...props} o={grid.bare} data={part} name={v.id + (last ? 'below' : '') + n} area={{ width: wide + (first ? left : 0), height: high - head + (last ? bottom : 0) }} far={far} cell={{ ...cell, left: first ? left : 0, bottom: last ? bottom : 0, first, last, empty }} />; };
  const place = n => { const first = n % columns === 0; return { position: 'absolute', left: first ? 0 : left + wide * (n % columns), width: wide + (first ? left : 0) }; };
  const together = e => { const from = e.target, [row, column] = from.closest('[data-at]')?.dataset.at.split('-') ?? []; if (row) for (const s of e.currentTarget.querySelectorAll('[data-at] .scroll')) { const [r, c] = s.closest('[data-at]').dataset.at.split('-'); if (s === from) continue; if (c === column) s.scrollLeft = from.scrollLeft; if (r === row) s.scrollTop = from.scrollTop; } };
  const lines = layout.gridLineShow === false ? '' : layout.gridLineType ?? 'inner', stroke = `${layout.gridLineWidth ?? 1}px solid ${alpha(layout.gridLineColor ?? '#D1D1D1', layout.gridLineTransparency)}`;
  return (
    <Legend {...legend} o={o} area={area} theme={theme}>
      <div style={{ position: 'relative', width: legend.width, height: legend.height }} onScrollCapture={together}><div className={rows > shown ? 'scroll' : undefined} style={{ position: 'relative', width: legend.width, height: high * shown, overflowX: 'hidden' }}>
        {/inner$|inner(H|V)|all/.test(lines) && <>
          {!/Horizontal/.test(lines) && Array.from({ length: columns - 1 }, (_, i) => <div key={'v' + i} style={{ position: 'absolute', left: left + wide * (i + 1), top: 0, height: high * rows, borderLeft: stroke }} />)}
          {!/Vertical/.test(lines) && Array.from({ length: rows - 1 }, (_, i) => <div key={'h' + i} style={{ position: 'absolute', top: high * (i + 1), left, width: wide * columns, borderTop: stroke }} />)}
        </>}
        {Array.from({ length: rows * columns }, (_, n) => {
          const part = parts[n], first = n % columns === 0, row = Math.floor(n / columns);
          return (part || first) && (
            <div key={n} data-at={`${row}-${n % columns}`} className={flat && (n === parts.length - 1 || n % columns === columns - 1) ? undefined : 'multiple'} style={{ ...place(n), top: high * row, height: high }}>
              <div style={{ position: 'absolute', top: 5, left: (first ? left : 0) + Math.min(16, wide * 0.1), right: 2, height: head - 5, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', fontSize: size, lineHeight: `${size * lineHeight}px`, fontFamily: font(sub.fontFamily), fontWeight: sub.bold ? 700 : undefined, fontStyle: sub.italic ? 'italic' : undefined, color: sub.fontColor, textAlign: sub.alignment }}>{named && part && (part.rows[0]['t' + split] || '(Blank)')}</div>
              <div style={{ position: 'absolute', top: head, left: 0 }}>{chart(part ?? parts[0], n, { last: false, empty: !part })}</div>
            </div>);
        })}
        </div>{/* The axis below: a chart without its marks, of which only the foot is in view. */}
        {bottom > 1 && Array.from({ length: columns }, (_, n) => <div key={n} data-at={`below-${n}`} style={{ ...place(n), top: high * shown, height: bottom, overflow: 'hidden' }}><div style={{ position: 'absolute', bottom: 0, left: 0 }}>{chart(parts[0], n, { last: true, empty: true })}</div></div>)}
      </div>
    </Legend>);
}

function Plot(props) {
  const { v, o, area, theme, ui, cell } = props;
  const [view, setView] = useState({}); // the part of an axis between the handles of its zoom slider: { value: [from, to], category: [from, to] }, as shares
  const chart = useMemo(() => build(props, view), [props.data, area.width, area.height, v, view]);
  const { width, height, plot, legend, foot, side, slide } = chart; // foot and side: the room of an axis that stays in place while the bars scroll
  const id = (props.name ?? v.id).replace(/\W/g, ''), seen = side ? legend.width - side.left - side.right : legend.width, whole = side ? width - side.left - side.right : width;
  const on = i => ui.isOn(i) ? undefined : 0.4;
  const strip = (where, room = side?.[where], from = where === 'left' ? 0 : width - side?.right, style) => room > 0 && <svg width={room} height={height} viewBox={`${from} 0 ${room} ${height}`} aria-hidden style={{ display: 'block', flex: 'none', ...style }}>{chart.texts.filter(t => t.side === where).map((t, i) => <Text key={i} {...t} />)}</svg>;
  return (
    <Legend {...legend} o={o} area={area} theme={theme}>
      <div style={{ position: 'relative', width: legend.width, height: legend.height, ...(side && { display: 'flex' }) }}>{strip('left', undefined, undefined, cell && { overflow: 'visible' } /* its highest value can stand at the upper edge */)}<div className={whole > seen || height > chart.tall ? 'scroll' : ''} style={{ width: seen, height: chart.tall - foot, clipPath: chart.hide }}>
        <svg width={whole} height={height - foot} viewBox={side ? `${side.left} 0 ${whole} ${height - foot}` : undefined} aria-hidden style={{ display: 'block', overflow: side ? 'hidden' : 'visible' }}>
          <defs><clipPath id={'c' + id}><rect x={plot.left} y={plot.top} width={Math.max(0, plot.width)} height={Math.max(0, plot.height)} /></clipPath></defs>
          {chart.image && <image href={chart.image.url} x={plot.left} y={plot.top} width={Math.max(0, plot.width)} height={Math.max(0, plot.height)} preserveAspectRatio={chart.image.fit === 'Fill' ? 'xMidYMid slice' : chart.image.fit === 'Fit' ? 'none' : 'xMinYMin'} opacity={1 - (chart.image.transparency ?? 0) / 100} />}
          {chart.grid.map((l, i) => <line key={i} {...l} />)}
          {chart.references.filter(r => !r.front).map((r, i) => <Reference key={i} {...r} clip={`url(#c${id})`} />)}
          {chart.hulls.map((a, i) => <path key={i} d={a.d} fill={a.color} clipPath={`url(#c${id})`} style={{ pointerEvents: 'none' }} />)}
          {/* Lines and areas have no mark under the pointer between two points; these bands find the nearest one. */}
          {chart.bands?.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.width} height={b.height} fill="transparent" data-i={b.i} data-all="" />)}
          <g clipPath={chart.clip ? `url(#c${id})` : undefined}>
            {chart.areas.map((a, i) => <path key={i} d={a.d} fill={a.color} style={{ pointerEvents: 'none' }} />)}
            {chart.bars.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.width} height={b.height} rx={b.radius} fill={b.color} stroke={b.stroke} strokeWidth={b.strokeWidth} opacity={b.whole ? 0.4 : on(b.i)} data-i={b.i} data-m={b.m} />)}
            {chart.lines.filter(l => !l.free).map((l, i) => <path key={i} d={l.d} fill="none" stroke={l.color} strokeWidth={l.width} strokeDasharray={l.dash} strokeLinejoin="round" strokeLinecap={l.round ? 'round' : 'butt'} style={{ pointerEvents: 'none' }} />)}
          </g>
          {chart.lines.filter(l => l.free).map((l, i) => <path key={i} d={l.d} fill="none" stroke={l.color} />)}
          <g clipPath={chart.cut ? `url(#c${id})` : undefined}>{chart.points.map((p, i) => p.shape === 'circle'
            ? <circle key={i} cx={p.x} cy={p.y} r={p.r} fill={p.color} stroke={p.stroke} strokeWidth={p.strokeWidth} opacity={on(p.i)} data-i={p.i} data-m={p.m} style={p.color === 'none' && !p.stroke ? { pointerEvents: 'all' } : undefined} />
            : <path key={i} d={p.d} transform={`translate(${p.x},${p.y})${p.turn ? ` rotate(${p.turn})` : ''}`} fill={p.color} stroke={p.stroke} strokeWidth={p.strokeWidth} opacity={on(p.i)} data-i={p.i} data-m={p.m} />)}</g>
          {chart.errors.map((e, i) => <g key={i} style={{ pointerEvents: 'none' }} clipPath={`url(#c${id})`}>{e.dots.map((d, j) => <path key={j} {...d} />)}{e.bar && <rect {...e.bar} />}{e.dots.map((d, j) => <path key={j} {...d} stroke="none" />)}</g>)}
          {chart.references.filter(r => r.front).map((r, i) => <Reference key={i} {...r} clip={`url(#c${id})`} />)}
          {chart.texts.filter(t => !(foot && t.foot) && !(side && t.side) && !(cell && t.side === 'right')).map((t, i) => <Text key={i} {...t} bold={t.bold || t.of?.some(({ i }) => ui.isPicked(i))} />)}
          {chart.references.map((r, i) => r.label && <Text key={i} {...r.label} />)}
        </svg>
      </div>{cell ? cell.first && strip('right', cell.right, cell.end, { position: 'absolute', left: cell.end, top: 0, overflow: 'visible' }) : strip('right')}{foot > 0 && <svg width={width} height={foot} viewBox={`0 ${height - foot} ${width} ${foot}`} aria-hidden style={{ display: 'block' }}>{chart.texts.filter(t => t.foot).map((t, i) => <Text key={i} {...t} />)}</svg>}
        {slide.map(s => <Slider key={s.of} {...s} part={view[s.of] ?? [0, 1]} label={s.of === 'value' ? 'values' : 'categories'} onChange={part => setView(now => ({ ...now, [s.of]: part }))} />)}
        {chart.scale && <Scale {...chart.scale} />}</div>
    </Legend>);
}

// The zoom slider beside an axis: a line with a handle at each end.
function Slider({ x, y, length, upright, part, label, onChange }) {
  const set = (n, at) => { const next = [...part]; next[n] = n ? Math.max(part[0] + 0.02, Math.min(1, at)) : Math.min(part[1] - 0.02, Math.max(0, at)); onChange(next); };
  const share = e => { const box = e.currentTarget.ownerSVGElement.getBoundingClientRect(), scale = box.width / (upright ? 18 : length + 18); return upright ? 1 - (e.clientY - box.top - 9 * scale) / (length * scale) : (e.clientX - box.left - 9 * scale) / (length * scale); };
  const at = s => 9 + (upright ? 1 - s : s) * length, size = upright ? { width: 18, height: length + 18 } : { width: length + 18, height: 18 };
  const line = upright ? { x1: 9, x2: 9, y1: at(part[0]), y2: at(part[1]) } : { y1: 9, y2: 9, x1: at(part[0]), x2: at(part[1]) };
  return (
    <svg {...size} style={{ position: 'absolute', left: x - 9, top: y - 9, touchAction: 'none' }}>
      <line {...line} stroke="#E1DFDD" strokeWidth="3" {...(upright ? { y1: at(0), y2: at(1) } : { x1: at(0), x2: at(1) })} /><line {...line} stroke="#484644" strokeWidth="3.5" />
      {part.map((s, n) => <circle key={n} cx={upright ? 9 : at(s)} cy={upright ? at(s) : 9} r="7.5" fill="#fff" stroke="#484644" strokeWidth="1.8" role="slider" tabIndex={0} aria-label={`${n ? 'End' : 'Start'} of the ${label} shown`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(s * 100)} style={{ cursor: 'pointer' }}
        onPointerDown={e => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) set(n, share(e)); }} onClick={e => e.stopPropagation()}
        onKeyDown={e => { const by = { ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05 }[e.key]; if (by) { e.preventDefault(); e.stopPropagation(); set(n, s + by); } }} />)}
    </svg>);
}

// The legend of a colour scale: the lowest and the highest value with the colours between them.
const Scale = ({ y, low, middle, high, colors, size, family, color }) => <div style={{ position: 'absolute', left: 0, top: y, display: 'flex', alignItems: 'center', gap: 4, fontSize: size, fontFamily: family, color, height: 18 }}>
  {low}<i style={{ position: 'relative', width: 71, height: 18, background: `linear-gradient(90deg, ${colors.join(', ')})` }}>{middle && <b style={{ position: 'absolute', left: '50%', top: 0, height: 22, borderLeft: '1px solid #605E5C' }}><span style={{ position: 'absolute', top: 18, transform: 'translateX(-50%)', fontWeight: 400, fontStyle: 'normal' }}>{middle}</span></b>}</i>{high}</div>;

// boxed: a background as combo charts have it, with more air beside the text.
export function Text({ x, y, text, lines, parts, size, family, color, anchor = 'start', bold, italic, turn, background, boxed, title }) {
  const all = lines ?? [parts ? parts.map(p => p.text).join('  ') : text], high = lines && textHeight(size, family), plain = l => l?.text ?? l, w = background && Math.max(...all.map(l => textWidth(plain(l), size, family)));
  return (
    <g style={{ pointerEvents: 'none' }} transform={turn ? `rotate(${turn} ${x} ${y})` : undefined}>
      {background && <rect x={x - (anchor === 'middle' ? w / 2 : anchor === 'end' ? w : 0) - (boxed ? 8 : 4)} y={y - size * 0.5 * lineHeight - 1} width={w + (boxed ? 16 : 8)} height={(high ?? size * lineHeight) * all.length + 2} rx="2" fill={background} />}
      {all.map((l, i) => <text key={i} x={x} y={y + size * 0.35 + (i && i * high)} fontSize={l?.size ?? size} fontFamily={family} fill={l?.color ?? color} textAnchor={anchor} fontWeight={((typeof l === 'object' ? l?.bold : undefined) ?? bold) ? 700 : undefined} fontStyle={italic ? 'italic' : undefined}>
        {parts ? parts.map((p, k) => <tspan key={k} dx={k ? p.gap ?? 10 : undefined} fontSize={p.size ?? size} fontFamily={p.family} fill={p.color ?? color} fontWeight={(p.bold ?? bold) ? 700 : undefined}>{p.text}</tspan>) : plain(l)}</text>)}
      {title && <title>{title}</title>}
    </g>);
}

const Reference = ({ line, shade, clip }) => <g style={{ pointerEvents: 'none' }}>
  {shade && <rect {...shade} clipPath={clip} />}<line {...line} />
</g>;

const SYMBOLS = { circle: symbolCircle, square: symbolSquare, diamond: symbolDiamond2, triangle: symbolTriangle, x: symbolCross, plus: symbolCross };
// longDash and shortDash are flat bars, in the size of the circle they replace.
export const mark = (shape, r) => shape === 'longDash' || shape === 'shortDash' ? { d: `M${-r * (shape === 'longDash' ? 1 : 0.5)},${-r / 4}h${r * (shape === 'longDash' ? 2 : 1)}v${r / 2}h${-r * (shape === 'longDash' ? 2 : 1)}z` }
  : { d: symbol(SYMBOLS[shape] ?? symbolCircle, shape === 'square' ? 4 * r * r : shape === 'diamond' ? (r * 1.25 / 0.62625) ** 2 : Math.PI * r * r)(), turn: shape === 'x' ? 45 : 0 };

// view: the parts of the axes that the zoom sliders leave. cell: the place of a small multiple, whose axes belong to the whole grid. far: the lines of this combo chart have their own axis, or not.
function build({ v, o, raw, data, theme, area, report, cell, far }, view = {}) {
  const type = v.type, { fields } = data, all = data.all ?? data.rows; // all: with the other steps of a play axis, which share the axes and the colours
  const flat = /bar/i.test(type) && !/column/i.test(type), scatter = type === 'scatterChart', waterfall = type === 'waterfallChart', ribbon = type === 'ribbonChart';
  const percent = /^hundred/.test(type), areas = /area/i.test(type), hasLines = /line|area/i.test(type), combo = /combo/i.test(type), hasBars = !scatter && (!hasLines || combo);
  const stacks = percent || ribbon || waterfall || ['barChart', 'columnChart', 'stackedAreaChart', 'lineStackedColumnComboChart'].includes(type);
  const role = name => fields.flatMap((f, i) => f.role === name && !f.closed ? [i] : []);
  const categories = role('Category'), legendField = role('Series')[0] ?? role('Breakdown')[0];
  const cat = pick(o.categoryAxis), val = pick(o.valueAxis);
  const levels = !flat && !cell && !scatter && !waterfall && categories.length > 1 && cat.concatenateLabels === false; // the names of the upper levels stand below those of the last one
  const nameOf = r => (levels ? categories.slice(-1) : categories).map(i => r['t' + i] || '(Blank)').join(' ');

  // Series: one per value measure, or one per legend value.
  const legendValues = legendField === undefined ? null : [...new Map(all.map(r => [r['p' + legendField], r])).values()]
    .sort((a, b) => { const [x, y] = [a, b].map(r => r['o' + legendField] ?? r['p' + legendField]); return x === y ? 0 : x === null ? -1 : y === null ? 1 : x < y ? -1 : 1; });
  const hue = legendValues && !data.shift && hues(theme, fields[legendField].label, legendValues.map(r => r['p' + legendField]));
  const measures = scatter ? role('Y').slice(0, 1) : role('Y');
  // Desktop reads the colour of a line only from the measure's own setting, and that of bars with one measure only from the general one.
  const colorsFor = line => scatter ? raw.dataPoint : raw.dataPoint?.map(e => e.match || typeof e.fill === 'object' || (line ? e.col !== undefined : e.col === undefined || measures.length > 1 || legendField !== undefined) ? e : { ...e, fill: undefined, ...(!line && { defaultColor: undefined }) });
  const barColors = colorsFor(false), lineColors = colorsFor(true);
  const make = (m, k, onLine, sample) => {
    const style = pick(onLine ? lineColors : barColors, undefined, { col: m, row: sample, data });
    const color = style.fill ?? style.defaultColor ?? theme.dataColors[(hue && sample ? hue(sample['p' + legendField]) : k + (data.shift ?? 0)) % theme.dataColors.length]; // shift: Desktop gives the first colours to the steps of the play axis
    return { m, k, line: onLine, key: sample ? sample['p' + legendField] : undefined, name: sample ? sample['t' + legendField] || '(Blank)' : fields[m]?.label, color, sample };
  };
  const series = [];
  if (legendValues && !waterfall) for (const row of legendValues) series.push(make(measures[0], series.length, hasLines && !combo, row));
  else for (const m of measures) series.push(make(m, series.length, hasLines && !combo));
  for (const m of role('Y2')) series.push({ ...make(m, series.length, true), other: true });
  // A stack of one series is drawn as plain bars.
  const stacked = stacks && (percent || ribbon || waterfall || areas || series.filter(s => !s.line).length > 1);

  // Rows by category, in the order the server sorted them. With a legend the order goes by the measure of the whole category, which is not always the sum of its parts.
  let groups = scatter ? [] : [...Map.groupBy(data.rows.map((r, i) => ({ r, i: r.at ?? i })), ({ r }) => JSON.stringify(categories.map(c => r['p' + c]))).values()];
  // A category that only a tooltip field has a value for is not drawn.
  if (!scatter) groups = groups.filter(g => g.some(({ r }) => [...role('Y'), ...role('Y2')].some(m => r['p' + m] !== null && r['p' + m] !== undefined)));
  const keyOf = r => JSON.stringify(categories.map(c => r['p' + c])), wholes = new Map(legendField === undefined ? [] : (data.levels?.[0]?.rows ?? []).map(r => [keyOf(r), r]));
  if (legendField !== undefined && v.sorted && fields[v.sorted.field] && !fields[v.sorted.field].type && !scatter) {
    const c = categories.at(-1), name = g => g[0].r['o' + c] ?? g[0].r['p' + c], total = g => (data.levels ? wholes.get(keyOf(g[0].r))?.['p' + v.sorted.field] : sum(g.map(x => x.r['p' + v.sorted.field]))) ?? -Infinity;
    const by = (a, b) => a === b ? 0 : a === null || a < b ? -1 : 1;
    groups.sort((a, b) => by(total(a), total(b)) * (v.sorted.descending ? -1 : 1) || by(name(a), name(b)));
  }
  // All small multiples have the same categories. One that this chart has no value for is an empty place: a group without the number of a row (i).
  if (cell?.categories && !scatter) { const own = new Map(groups.map(g => [keyOf(g[0].r), g])); groups = cell.categories.map(r => own.get(keyOf(r)) ?? [{ r: Object.fromEntries(categories.flatMap(c => ['p', 't', 'o'].map(k => [k + c, r[k + c]]))) }]); }
  const empty = g => g[0].i === undefined;
  // The lines of a combo chart come as rows of their own when the columns have a legend.
  const lineRows = combo && wholes, lineRow = g => { const r = wholes.get(keyOf(g[0].r)); return r && { r, i: g[0].i }; };
  const cellOf = (g, s) => empty(g) ? undefined : lineRows?.size && s.line ? lineRow(g) : g.find(({ r }) => s.key === undefined || s.line && combo || r['p' + legendField] === s.key);
  const single = categories.length === 1 ? categories[0] : -1, isDate = fields[single]?.type === 'dateTime';
  const position = r => isDate ? Date.parse(r['p' + single]) : r['p' + single];
  const scalar = !scatter && !waterfall && !ribbon && single >= 0 && NUMBER.has(fields[single].type) && (cat.axisType ?? 'Scalar') === 'Scalar' && groups.length > 0 && groups.every(g => Number.isFinite(position(g[0].r)));
  if (scalar) groups = groups.sort((a, b) => position(a[0].r) - position(b[0].r));
  const zoom = pick(o.zoom), sliders = zoom.show === true && !cell ? { value: scatter ? zoom.showOnValueAxis !== false : zoom.showOnValueAxis === true, category: zoom.showOnCategoryAxis !== false } : {};
  if (view.category && !scalar && !scatter && !waterfall) groups = groups.slice(Math.floor(view.category[0] * groups.length), Math.max(1, Math.ceil(view.category[1] * groups.length)));

  // Waterfall: every step starts where the last one ended, and a total closes the chart.
  let steps;
  if (waterfall) {
    steps = []; let level = 0;
    const m = measures[0], breakdown = legendField;
    if (breakdown === undefined) for (const g of groups) { const value = g[0].r['p' + m] ?? 0; steps.push({ name: nameOf(g[0].r), i: g[0].i, from: level, to: level += value, value }); }
    else groups.forEach((g, n) => {
      const total = sum(g.map(x => x.r['p' + m]));
      if (n) { // the largest changes one by one, the others together
        const changes = legendValues.map(row => { const get = h => h.find(x => x.r['p' + breakdown] === row['p' + breakdown]), now = get(g), before = get(groups[n - 1]); return { name: row['t' + breakdown] || '(Blank)', i: (now ?? before)?.i, value: (now?.r['p' + m] ?? 0) - (before?.r['p' + m] ?? 0) }; })
          .filter(c => c.value).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)), most = pick(o.breakdown).maxBreakdowns ?? 5, others = changes.slice(most);
        for (const c of [...changes.slice(0, most), ...(others.length ? [{ name: 'Other', value: sum(others.map(c => c.value)), other: true }] : [])]) steps.push({ ...c, from: level, to: level += c.value });
      }
      level = total;
      steps.push({ name: nameOf(g[0].r), i: g[0].i, from: 0, to: total, value: total, total: true });
    });
    if (breakdown === undefined && steps.length) steps.push({ name: 'Total', from: 0, to: level, value: level, total: true });
  }

  // Bars, lines and areas in units of the axes: { s, g, from, to, value }.
  const bars = [], tops = [], tracks = [];
  const barSeries = series.filter(s => !s.line), lineSeries = series.filter(s => s.line);
  groups.forEach((g, at) => {
    if (waterfall) return;
    const share = percent ? sum(series.map(s => Math.abs(cellOf(g, s)?.r['p' + s.m] ?? 0))) || 1 : 1;
    let up = 0, down = 0;
    const order = ribbon ? [...barSeries].sort((a, b) => (cellOf(g, a)?.r['p' + a.m] ?? 0) - (cellOf(g, b)?.r['p' + b.m] ?? 0)) : stacked && pick(o.layout).seriesOrderReversed === true ? [...barSeries].reverse() : barSeries;
    for (const s of order) {
      const x = cellOf(g, s), value = x?.r['p' + s.m];
      if (value === null || value === undefined || typeof value !== 'number') continue;
      const part = value / share, from = !stacked ? 0 : part < 0 ? down : up;
      if (stacked) { if (part < 0) down += part; else up += part; }
      bars.push({ s, at, i: x.i, r: x.r, from, to: from + part, value });
      // The share a click in another visual marks: drawn in front of the whole bar, which goes pale.
      if (x.r.part !== undefined) { const lit = x.r.part?.['p' + s.m] ?? null; Object.assign(bars.at(-1), { lit, upTo: stacked ? from + part * (value ? (lit ?? 0) / value : 0) : lit ?? 0 }); }
    }
    tops.push({ at, up, down, total: up + down, i: g[0].i });
    let base = 0;
    for (const s of lineSeries) {
      const x = cellOf(g, s), value = x?.r['p' + s.m], track = tracks[s.k] ??= [];
      if (stacked && areas && !empty(g)) { const from = base; base += (value ?? 0) / share; track.push({ at, i: x?.i ?? g[0].i, r: x?.r, from, y: base, value }); }
      else track.push({ at, i: x?.i ?? g[0].i, r: x?.r, from: 0, y: typeof value === 'number' ? value : null, value });
    }
  });

  // Value axis.
  const errorsOf = s => {
    const style = pick((raw.error ?? []).map(({ errorRange, ...e }) => e), undefined, { col: s.m, row: s.sample, data });
    const range = (raw.error ?? []).filter(e => e.errorRange && (e.col === undefined || e.col === s.m)).at(-1)?.errorRange;
    if (!style.enabled || !range) return null;
    return { style, bounds: (r, value) => {
      if (range.explicit) { const e = fill(range.explicit, data, r), base = e.isRelative ? value : 0; return typeof e.lowerBound === 'number' && typeof e.upperBound === 'number' ? [base + e.lowerBound * (e.isRelative ? 1 : 1), base + e.upperBound] : null; }
      if (range.percentage) { const e = fill(range.percentage, data, r); return [value - Math.abs(value) * (e.lowerBound ?? 0) / 100, value + Math.abs(value) * (e.upperBound ?? 0) / 100]; }
      return null;
    } };
  };
  const errorSets = series.map(s => [s, errorsOf(s)]).filter(([, e]) => e);
  // A second axis: for all lines of a combo chart, or for the measures that a line chart has on it.
  const valuesOf = list => list.flatMap(s => (tracks[s.k] ?? []).map(t => t.y)), spans = combo ? [bars.flatMap(b => [0, b.from, b.to]), valuesOf(lineSeries)] : [[], []];
  const sec = combo ? val : pick(o.y2Axis), secondary = combo ? far ?? (lineSeries.length > 0 && barSeries.length > 0 && (val.secShow ?? apart(...spans))) : hasLines && !stacked && role('Y2').length > 0 && role('Y').length > 0;
  const onSecond = s => secondary && s.line && (combo || s.other === true), firstLines = lineSeries.filter(s => !onSecond(s)), secondLines = lineSeries.filter(onSecond);
  // A forecast goes on after the last point of its line.
  const ahead = scalar && !stacked && !cell ? lineSeries.flatMap(s => {
    const f = pick(raw.forecast?.map(({ id, ...e }) => e), undefined, { col: s.m, row: s.sample, data }), set = f.show === true && f.transform, track = tracks[s.k] ?? [], end = track.at(-1);
    const list = set && forecastOf(track.map(t => t.y), { ahead: Math.min(1000, set.ForecastLength ?? 10), skip: set.IgnoreLast ?? 0, confidence: set.ConfidenceLevel ?? 0.95, season: set.Seasonality });
    if (!list) return [];
    const at = groups.map(g => position(g[0].r)), last = at.length - 1 - (set.IgnoreLast ?? 0), gap = at[last] - at[last - 1], months = isDate && gap > 27 * 864e5 && Math.round(gap / (30.44 * 864e5)), from = new Date(at[last]);
    return [{ s, f, start: { x: at[last], y: track[last].y }, list: list.map((p, i) => ({ ...p, x: months ? Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + months * (i + 1), from.getUTCDate()) : at[last] + gap * (i + 1) })) }];
  }) : [];
  const log = val.logAxisScale === true && !stacked, yIndex = measures[0];
  const numbers = scatter ? all.map(r => r['p' + yIndex]) : waterfall ? steps.flatMap(s => s.total && legendField !== undefined ? [s.to] : [s.from, s.to])
    : [...(hasBars ? [log ? 1 : 0] : []), ...bars.flatMap(b => [b.from, b.to, ...(b.lit === undefined ? [] : [b.upTo])]), ...valuesOf(firstLines), ...(areas && stacked ? [0] : []), ...ahead.filter(a => !onSecond(a.s)).flatMap(a => a.list.flatMap(p => [p.low, p.high]))];
  for (const [s, e] of errorSets) for (const b of [...bars.filter(b => b.s === s), ...(tracks[s.k] ?? [])]) { const z = b.r && e.bounds(b.r, b.value); if (z) numbers.push(...z); }
  const valueAxis = cell?.values ? [...cell.values] : domain(numbers, val.start, val.end, { log, whole: percent ? [0, 1] : null, flat: hasLines && !hasBars && !stacked }), extent = [...valueAxis];
  const lineValues = cell?.second ?? valuesOf(secondLines);
  const secondAxis = secondary ? domain(lineValues, sec.secStart, sec.secEnd, {}) : null;
  const xIndex = scatter ? role('X')[0] : -1, xLog = scatter && cat.logAxisScale === true;
  // Texts on the horizontal axis of a scatter chart stand side by side like the names of columns.
  const spots = scatter && xIndex >= 0 && ['string', 'boolean'].includes(fields[xIndex].type) ? [...new Map(all.map(r => [r['p' + xIndex], r])).values()].sort((a, b) => compare(a['o' + xIndex] ?? a['p' + xIndex], b['o' + xIndex] ?? b['p' + xIndex])) : null;
  const xOf = r => spots ? spots.findIndex(s => s['p' + xIndex] === r['p' + xIndex]) : fields[xIndex]?.type === 'dateTime' ? Date.parse(r['p' + xIndex]) : r['p' + xIndex];
  const sizeField = role('Size')[0], sizes = sizeField === undefined ? [] : all.map(r => r['p' + sizeField]).filter(n => typeof n === 'number'), grow = slider => Math.max(0.08, 1 + 0.03 * (slider ?? -10)); // the size slider, from -100 to 100
  const areaIn = (width, height) => { const ratio = Math.min(width, height) ** 2 / 90000; return scaleLinear().domain([Math.min(0, ...sizes), Math.max(...sizes, 0) || 1]).range([200 * ratio, 3000 * ratio]); };
  // Measured: in the older themes the axis along the bottom has room for the whole of every bubble.
  const bubbled = () => {
    const at = all.map(xOf), known = at.filter(n => typeof n === 'number'), unit = (Math.max(...known) - Math.min(...known)) / Math.max(1, area.width - 50), areaOf = areaIn(area.width - 50, area.height - 30);
    return all.flatMap((r, i) => { const wide = Math.sqrt(Math.max(0, areaOf(r['p' + sizeField] ?? 0)) / Math.PI) * grow(pick(o.bubbles).bubbleSize) * unit; return typeof at[i] === 'number' ? [at[i] - wide, at[i] + wide] : []; });
  };
  const rounded = (list, more) => domain(list, cat.start, cat.end, { log: xLog, steps: fields[xIndex]?.type === 'dateTime' ? 0 : sideward(area.width - 50 - (val.showAxisTitle && val.show !== false ? 20 : 0)), ...more });
  const across = spots ? [-0.8, spots.length - 0.2] : scatter ? rounded(rounded(theme.classic && sizes.length && !xLog && fields[xIndex]?.type !== 'dateTime' ? bubbled() : all.map(xOf), { air: pick(o.bubbles).preventOverflow === true ? 0.05 : 0 })) // twice, as the value axis
    : scalar ? scalarDomain([...groups.map(g => position(g[0].r)), ...ahead.flatMap(a => a.list.map(p => p.x))], cat, isDate || hasLines && !combo, sideward(flat ? area.height : area.width)) : null;
  if ((scalar || scatter) && view.category) { const [a, b] = across, at = s => xLog ? a * (b / a) ** s : a + (b - a) * s; [across[0], across[1]] = view.category.map(at); }

  // Desktop leaves texts out of a low or a narrow chart, unless the report turns that off: first the titles of the axes, then their texts, then the legend. below: what stands below the chart, not beside it.
  const responsive = !!o.general?.some(g => g.responsive), hides = (below, low, narrow) => cell ? below && (low > 100 ? cell.plain : cell.low) : responsive && (below ? area.height < low : area.width < narrow);

  // Legend.
  const named = legendField !== undefined || series.length > 1;
  const marks = pick(o.legend).legendMarkerRendering, looks = s => { // the marker and the line of a series, as the legend shows them
    if (!s.line || marks === 'markerCircleDefault') return {};
    const l = pick(raw.lineStyles, undefined, { col: s.m, row: s.sample, data });
    return { ...(marks !== 'lineOnly' && l.showMarker === true && (l.markerShape ?? 'circle') !== 'circle' && { mark: mark(l.markerShape, 5) }), ...(/^line/.test(marks ?? '') && { line: { width: l.strokeWidth ?? 3, dash: DASH[l.lineStyle] }, dot: marks === 'lineAndMarker' && l.showMarker === true }) };
  };
  const items = waterfall ? ['Increase', 'Decrease', 'Total', ...(steps.some(s => s.other) ? ['Other'] : [])].map(k => ({ name: k, color: sentiment(o, theme)[k] })) : series.map(s => ({ ...looks(s), name: s.name, color: scatter ? alpha(s.color, pick(raw.markers, undefined, { row: s.sample, data }).transparency ?? 15) : s.color, i: s.sample ? data.rows.indexOf(s.sample) : undefined }));
  const title_ = legendField === undefined ? undefined : fields[legendField].label, showLegend = pick(o.legend).show !== false && (named || waterfall) && items.length > 0 && !hides(true, 70) && !hides(false, 0, 80);
  const room = legendRoom({ show: showLegend, o, area, items, title: title_, top: hides(false, 0, 210) });
  let { width, height } = room;
  if (responsive) raw = limited(raw, Math.min(width, height), /^labels$/);
  // A colour scale has a legend of its own.
  const l_ = pick(o.legend), scale_ = !named && !cell && l_.show === true && l_.showGradientLegend === true && raw.dataPoint?.map(e => e.fill).find(f => f?.$scale?.length > 1), reach = scale_ && data.rows.map(r => r['b' + scale_.$b]).filter(n => typeof n === 'number'), onTop = /^Top/.test(l_.position ?? '');
  const graded = reach?.length > 0 && { low: Math.min(...reach), high: Math.max(...reach) };
  if (graded) height -= scale_.$scale.length > 2 ? 42 : 28.5;
  if (sliders.value && flat || sliders.category && !flat) height -= 15.5;
  const tall = height;

  // Room for axis labels and titles.
  const catFont = font(cat.fontFamily), catSize = pt(cat.fontSize ?? 9), valFont = font(val.fontFamily), valSize = pt(val.fontSize ?? 9);
  const valueFormat = percent ? '0%' : fields[yIndex ?? barSeries[0]?.m]?.format, yUnits = { format: valueFormat, units: val.labelDisplayUnits ?? 0, precision: val.labelPrecision, reference: Math.max(...valueAxis.map(Math.abs)) };
  const rows = scatter ? [] : waterfall ? steps : groups, names = waterfall ? steps.map(s => s.name) : groups.map(g => nameOf(g[0].r));
  const inner = (cat.innerPadding ?? (ribbon ? 65 : 20)) / 100, least = Math.max(20, cat.preferredCategoryWidth ?? 20);
  const plot = { left: 0, right: 0, top: cell ? 1 : flat ? 8 : 9, bottom: flat ? 0 : 1 }; // 9 and 1: measured in Desktop screenshots, within 2 pixels
  const showCat = !hides(!flat, 100, 100) && cat.show !== false && (scatter || categories.length > 0), showVal = !hides(flat, 100, 100) && val.show !== false && (scatter ? yIndex !== undefined : true);
  const count = Math.max(1, rows.length), { outer, slots } = hasBars ? airOf(count, { scalar, set: cat.outerPadding, drawn: showCat || showVal }) : { outer: (cat.outerPadding ?? 40) / 100, slots: count };
  let points = hasLines && !combo;
  const fits = space => Math.max(1, Math.floor(space / least + 0.05 - 2 * outer)); // how many categories Desktop puts into a chart before it scrolls
  const pad = scalar && hasLines && !flat && (isDate || !combo) ? 10 : 0; // the air beside the first and the last point on an axis of dates or numbers
  // The length of a category axis in steps: from the middle of the first point to the last, or from the first bar to the last, with some air.
  const long = n => points ? Math.max(1, n - 1 + 2 * outer) : n - inner + 2 * outer;
  const titleFont = axis => font(axis.titleFontFamily ?? theme.text.title?.fontFace), isBelow = axis => axis === val === flat;
  const title = (axis, text) => axis.showAxisTitle && text && !hides(isBelow(axis), 145, 210) ? textHeight(pt(axis.titleFontSize ?? 9), titleFont(axis)) + (isBelow(axis) ? -3 : 4) : 0; // below a chart the title stands closer to the labels
  const labelOf = list => [...new Set(list.filter(i => i !== undefined).map(i => fields[i].label))].join(' and ');
  const catTitle = cat.titleText ?? (scatter ? labelOf([xIndex]) : labelOf(categories)), valTitle = val.titleText ?? labelOf(scatter ? [yIndex] : [...new Set(barSeries.length ? barSeries.map(s => s.m) : lineSeries.map(s => s.m))]);
  // The values along an axis of dates or numbers, for a length in pixels.
  const across_ = length => {
    if (spots) return { ticks: spots.map((_, i) => i), say: i => spots[i]?.['t' + xIndex] || '(Blank)' };
    const dates = isDate || fields[xIndex]?.type === 'dateTime', scale = (xLog ? scaleLog() : dates ? scaleUtc() : scaleLinear()).domain(across), n = dates && !scatter ? Math.max(2, Math.round(length / 100)) : sideward(length);
    const whole = !scatter && !dates && groups.every(g => Number.isInteger(position(g[0].r))), days = dates && dateTicks(across, sideward(length + 2 * pad));
    if (days) return days;
    const ticks = ticksOf(scale, n, xLog).filter(t => !whole || Number.isInteger(t)), units = { format: fields[scatter ? xIndex : single]?.format, units: cat.labelDisplayUnits ?? (scatter ? 0 : 1), precision: cat.labelPrecision };
    if (!scatter && /[yd]/i.test(units.format ?? '')) units.format = undefined;
    return { ticks, say: dates ? scale.tickFormat(Math.max(2, n)) : whole && !units.format ? String : axisText(ticks, units, xLog) };
  };
  const catTitleRoom = title(cat, catTitle), valTitleRoom = title(val, valTitle);
  const right = val.position === 'Right' || val.switchAxisPosition === true;
  // The value axis ends at a round value, also when it is not shown.
  const round = (most, from = extent) => {
    const steps = !combo || secondary ? most : val.secShow === undefined ? Math.max(3, most) : showVal ? most : 10; // measured: columns and lines on one axis get finer steps
    if (log || percent || val.start !== undefined && val.end !== undefined) return;
    if (hasBars && !combo && scalar && (cat.start ?? cat.end) !== undefined) return; // measured: a year range set by hand keeps the highest bar as the end
    const [a, b] = niceRange(from, steps);
    if (val.start === undefined) valueAxis[0] = a;
    if (val.end === undefined) valueAxis[1] = b;
  };
  const [lowest, highest] = extent;
  let rise = cell && (cell.high ?? height);
  const climb = () => upward(rise ?? height - plot.bottom - 8); // how many steps the values have: as many as if the plot began at its highest place. In a small multiple first as many as the whole panel has room for, then as its plot (rise)
  const second = () => { const ticks = ticksIn(secondAxis, climb()); return { ticks, say: axisText(ticks, { format: fields[secondLines[0].m]?.format, units: sec.secLabelDisplayUnits ?? 0, precision: sec.secLabelPrecision }) }; };
  const showSec = secondary && (combo || sec.show !== false) && !hides(false, 0, 100), secSize = pt(sec.secFontSize ?? val.fontSize ?? 9), secTitle = sec.secShowAxisTitle === true && !hides(false, 0, 210) && (sec.secTitleText ?? labelOf([...new Set(secondLines.map(s => s.m))])), secTitleSize = pt(sec.secTitleFontSize ?? 9);
  const airy = scatter && pick(o.bubbles).preventOverflow === true; // the axes grow until no bubble is cut off
  let foot = 0, side, limit, fixed_, angle = 35; // fixed_: the thickness of bars that scroll
  const yScale = (log ? scaleLog() : scaleLinear()).domain(valueAxis);
  const named_ = s => pick(raw.seriesLabels, undefined, { col: s.m, row: s.sample, data });
  let turned = false, wrapped = null;
  const catHigh = textHeight(catSize, catFont), most = (cell?.full ?? area.height) * (cat.maxMarginFactor ?? 25) / 100; // most: how much of the height the names below may take
  // The last value of an axis along the bottom needs room for half of its text, as far as that reaches over the end.
  const overhang = (ticks, say, size, family, [a, b], length) => { const t = ticks.at(-1); return t === undefined ? 0 : Math.max(0, textWidth(say(t), size, family) / 2 - (b - t) / (b - a || 1) * length); };
  if (flat) {
    limit = Math.max(20, width * (cat.maxMarginFactor ?? 25) / 100 - 10);
    // Measured: Desktop makes room for this text as if it were bold.
    if (showCat) plot.left = Math.min(limit + 20.5, Math.ceil(Math.max(0, ...names.map(n => textWidth(n, catSize, catFont, true)))) + 10) + catTitleRoom;
    if (showVal) plot.bottom = textHeight(valSize, valFont) + 9 + valTitleRoom;
    if (cell?.last !== undefined) { plot.left = cell.left + cell.pad; plot.right = cell.pad + 6.5; plot.bottom = cell.last ? cell.bottom : cell.air; } // 6.5: for half of the last value
    if (sliders.category) plot.left += 15.5;
    const space = height - plot.top - plot.bottom;
    if (!scalar && count > fits(space)) { // more bars than fit: scroll, as Desktop does, with whole bars in view
      height += space / long(fits(space)) * long(count) - space;
      width -= 13; // the scroll bar
      fixed_ = least * (1 - inner);
      if (showVal) foot = plot.bottom;
    }
    round(sideward(width - plot.left));
    yScale.domain(valueAxis);
    if (showVal && !cell) {
      const steps = ticksOf(yScale, sideward(width - plot.left), log), say = axisText(steps, yUnits, log);
      if (!showCat && steps.length) plot.left = Math.max(plot.left, textWidth(say(steps[0]), valSize, valFont) / 2 - (steps[0] - valueAxis[0]) / (valueAxis[1] - valueAxis[0] || 1) * width); // half of the first value, when no names stand there
      plot.right = steps.length ? textWidth(say(steps.at(-1)), valSize, valFont) / 2 : 0; // half of the last value, wherever it stands
    }
  } else {
    const sideTitle = showVal && !right ? valTitleRoom : 0, levelRoom = levels ? (categories.length - 1) * (catSize * lineHeight + 4) : 0, full = height, basic = catHigh + 9 + catTitleRoom + levelRoom, half = Math.max(9, Math.ceil(textHeight(valSize, valFont) / 2) + 1); // half: of the highest and of the lowest value

    if (showCat) plot.bottom = basic; else if (showVal && !cell) plot.bottom = half;
    let scrolls = false;
    // The width of the value labels and the height of the category labels depend on each other.
    for (let pass = 0; pass < 2; pass++) {
      const tall = height - plot.top - plot.bottom;
      round(climb(), pass ? [...valueAxis] : extent); yScale.domain(valueAxis); // as Desktop does it: what is rounded once is rounded again, with the steps for the room that the names leave
      if (secondary) [secondAxis[0], secondAxis[1]] = domain(pass ? [...secondAxis] : lineValues, sec.secStart, sec.secEnd, { steps: climb() });
      plot.left = plot.right = 0;
      if (showVal) {
        const steps = ticksOf(yScale, climb(), log);
        if (!cell && steps.length) plot.top = Math.max(9, half - (log ? 0 : (valueAxis[1] - steps.at(-1)) / (valueAxis[1] - valueAxis[0] || 1) * tall));
        const wide = Math.max(...steps.map(axisText(steps, yUnits, log)).map(t => textWidth(t, valSize, valFont)), 0) + 11 + valTitleRoom;
        if (right) plot.right = wide; else plot.left = wide;
      }
      if (showSec) { const { ticks, say } = second(); plot.right = Math.max(...ticks.map(t => textWidth(say(t), secSize, valFont)), 0) + 11 + (secTitle ? secTitleSize * lineHeight + 4 : 0); }
      const label = pick(o.seriesLabels);
      if (!scatter && !cell) plot.right += Math.min(width * 0.3, Math.max(0, ...lineSeries.filter(s => named_(s).show === true).map(s => textWidth(s.name, pt(label.textSize ?? label.fontSize ?? 9), font(label.fontFamily)) + (label.enableBackground ? 21.5 : 20))));
      if (cell?.last !== undefined) {
        plot.left = cell.left + cell.pad; plot.right = cell.pad;
        plot.bottom = cell.last ? cell.bottom : cell.air - (showVal && ticksOf(yScale, climb(), log)[0] === valueAxis[0] ? 0 : 9.5);
        rise = full - plot.top - plot.bottom;
      }
      if (sliders.value) plot.left += 15.5;
      if (pad && showCat && !cell) { const { ticks, say } = across_(width - plot.left - plot.right - 2 * pad); if (ticks.length) { const [a, b] = across, half = t => textWidth(say(t), catSize, catFont) / 2; plot.right = Math.max(plot.right, half(ticks.at(-1)) - pad + 1.5); plot.left = Math.max(plot.left, half(ticks[0]) - pad + 5.5 - (ticks[0] - a) / (b - a || 1) * (width - plot.left - plot.right - 2 * pad)); } }
      if (scatter || scalar) continue;
      const view_ = width - plot.left - plot.right;
      if (count > fits(view_)) { scrolls = true; points = false; }
      const bar = scrolls && cell?.last !== false ? 13 : 0; height = full - bar; // the scroll bar. Of small multiples only the axis below has one
      if (cell?.last !== undefined && scrolls) { plot.bottom = Math.max(1, plot.bottom - bar); turned = true; angle = 90; }
      if (!showCat) continue;
      // Names that do not fit next to each other slant, or go over several lines when most of them show as many letters that way. The numbers here are measured in Desktop, the rule is the one of Microsoft's public axis code.
      const first = outer + (points ? 0 : (slots - count + 1 - inner) / 2), widths = names.map(n => textWidth(n, catSize, catFont)), stepNow = () => (width - plot.left - plot.right) / long(scrolls ? fits(view_) : slots), room_ = () => 0.9 * (width - plot.left - plot.right) / slots - 4.4;
      if (!cell?.last && cell?.last !== undefined) continue;
      turned = false; wrapped = null; if (cell?.last === undefined) plot.bottom = basic;
      if (!widths.some(w => w > (scrolls ? stepNow() - 5 : room_()))) continue;
      if (scrolls) { turned = true; angle = 90; if (cell?.last === undefined) plot.bottom = Math.min(most, Math.max(...names.map(n => textWidth(n, catSize, catFont, true)))) + 9.2 + catTitleRoom + levelRoom; continue; }
      const free = room_(), lines = names.map(n => wrap(n, free, catSize, catFont, Math.max(1, Math.floor(most / catHigh)))), letters = list => list.join(' ').replaceAll('…', '').length;
      const slanted = i => fitting(names[i], Math.min((plot.left + (i + first) * stepNow() - 10) / COS, most / SIN), catSize, catFont);
      turned = names.some((n, i) => widths[i] > free && !/\s/.test(n)) || lines.filter((l, i) => letters(l) >= slanted(i)).length < Math.floor(count / 2);
      if (turned) {
        const over = Math.max(...widths.map((w, i) => { const at = (i + first) / long(slots); return at < 1 ? (sideTitle + 14.6 + w * COS + catHigh * SIN - at * (width - plot.right)) / (1 - at) : 0; })); // no name reaches over the left edge, but the values give way by 45 pixels at the most
        plot.left = Math.max(plot.left, Math.min(sideTitle + 45, over));
        if (!cell?.last) plot.bottom = Math.min(most + 14, Math.max(...names.map(n => textWidth(n, catSize, catFont, true))) * SIN + catHigh * COS + 14.5) + catTitleRoom + levelRoom;
      } else {
        wrapped = lines;
        if (points) { const half = (width - plot.left - plot.right) / slots * 0.45; plot.left = Math.max(plot.left, sideTitle + 10 + Math.min(35, half)); plot.right = Math.max(plot.right, half + 1 - outer * stepNow()); } // the first and the last name have their whole room
        if (!cell?.last) plot.bottom = Math.max(...lines.map(l => l.length)) * catHigh + 14 + catTitleRoom + levelRoom;
      }
    }
    if (scrolls) { // the value axes stay in place, whole columns are in view
      const seen = width - plot.left - plot.right;
      side = { left: plot.left, right: plot.right };
      width += seen / long(fits(seen)) * long(count) - seen;
      fixed_ = least * (1 - inner);
    }
    if (scatter && showCat) {
      const length = width - plot.left - plot.right;
      if (fields[xIndex]?.type !== 'dateTime' && !spots) { const { ticks, say } = across_(length); plot.right += xLog ? textWidth(say(ticks.at(-1)), catSize, catFont) / 2 + 6 : Math.max(airy ? 16 : 0, overhang(ticks, say, catSize, catFont, across, length)); }
    }
  }
  plot.width = width - plot.left - plot.right; plot.height = height - plot.top - plot.bottom;

  // Value labels outside the bars need room: the longest bar ends before the label, not at the edge.
  const labels = pick(raw.labels?.map(e => e), undefined, { data }), totals = pick(o.totals);
  const stackTotals = stacks && !percent && !waterfall && totals.show === true;
  // The labels have the unit of their axis, K or M, also when that axis is not shown.
  const ticksNow = () => ticksOf(yScale, flat ? sideward(width - plot.left - plot.right) : climb(), log), firstUnit = log ? { unit: 1 } : unitOf(ticksNow()), secondUnit = secondary ? unitOf(second().ticks) : firstUnit;
  const label_ = (value, l, format, { unit, fine }) => display(value, { format, units: l.labelDisplayUnits || unit, precision: l.labelPrecision ?? (l.labelDisplayUnits || /%/.test(format ?? '') ? undefined : fine) });
  const labelText = (l, value, r, m, more = {}) => {
    const own = r?.['f' + m], units = l.labelDisplayUnits ?? (own ? 1 : 0); // a format that a measure gives itself is used as it is, unless the report sets a unit
    const given = l.dynamicLabelValue ?? (value === null || value === undefined ? '' : own && units === 1 ? display(value, { format: own, units }) : label_(value, l, own ?? fields[m]?.format, more.second ? secondUnit : firstUnit));
    return !percent && typeof r?.['p' + m] === 'number' && r['t' + m] && l.labelDisplayUnits === 1 && l.labelPrecision === undefined && l.dynamicLabelValue === undefined ? r['t' + m] : given;
  };
  const length = flat ? plot.width : plot.height;
  const outside = labels.show === true && !stacked && hasBars && !/Inside/.test(labels.labelPosition ?? '');
  const totalText = n => display(n, { format: valueFormat, units: totals.labelDisplayUnits || firstUnit.unit, precision: totals.labelPrecision });
  if (view.value) { const [a, b] = valueAxis, at = s => log ? 10 ** (Math.log10(a) + (Math.log10(b) - Math.log10(a)) * s) : a + (b - a) * s; [valueAxis[0], valueAxis[1]] = view.value.map(at); }
  else if (val.end === undefined && !log && !percent && !cell && (stackTotals || outside) && length > 40) {
    const l = stackTotals ? totals : labels, size = pt(l.fontSize ?? 9);
    const need = flat ? Math.max(0, ...(stackTotals ? tops.map(t => textWidth(totalText(t.total), size, font(l.fontFamily))) : bars.map(b => textWidth(labelText(labels, b.value, b.r, b.s.m), size, font(l.fontFamily))))) + 9 : combo ? size * lineHeight + 12.2 : size + 12.3; // in a combo chart a label has a box of its own
    // Only what a round end of the axis does not already leave free.
    if (need < length * 0.6) { if (highest > 0) valueAxis[1] = Math.max(valueAxis[1], valueAxis[0] + (highest - valueAxis[0]) * length / (length - need)); if (lowest < 0 && val.start === undefined) valueAxis[0] = Math.min(valueAxis[0], lowest * length / (length - need)); }
  }
  const height0 = () => room.height, invert = val.invertAxis === true, startY = plot.top + plot.height, endX = plot.left + plot.width;
  yScale.domain(valueAxis).range(flat ? (invert ? [endX, plot.left] : [plot.left, endX]) : invert ? [plot.top, startY] : [startY, plot.top]);
  // The marker of the highest point stays inside the plot.
  if (hasLines && !hasBars && !cell && !invert) {
    const m = pick(raw.lineStyles), tip = m.showMarker === true ? (pt(m.markerSize ?? 5) + 1) / 2 - (yScale(Math.max(...valuesOf(firstLines))) - plot.top) : 0;
    if (tip > 0) yScale.range([startY, plot.top + tip]);
  }
  const y2Scale = secondary && scaleLinear().domain(secondAxis).range([startY, plot.top]);
  const reversed = cat.invertAxis === true;
  const xScale = across && (xLog ? scaleLog() : isDate || fields[xIndex]?.type === 'dateTime' ? scaleUtc() : scaleLinear()).domain(across).range(flat ? [plot.top, startY] : reversed ? [endX, plot.left] : [plot.left, endX]);

  // How large the bubbles are: by their area, between sizes that depend on the room.
  const areaOf = areaIn(plot.width, plot.height);
  if (airy) {
    const most = (sizeField === undefined ? 6.5 : Math.sqrt(areaOf(Math.max(...sizes, 0)) / Math.PI)) * grow(pick(o.bubbles).bubbleSize), limited = (axis, k) => (k ? axis.end : axis.start) !== undefined;
    for (const [scale, list, axis] of [[yScale, numbers, val], [spots ? null : xScale, all.map(xOf), cat]]) {
      const known = scale ? list.filter(n => typeof n === 'number' && Number.isFinite(scale(n))) : [];
      if (!known.length || axis === val && view.value || axis === cat && view.category) continue;
      const ends = [Math.min(...known), Math.max(...known)];
      for (let pass = 0; pass < 3; pass++) scale.range(scale.range().map((edge, k) => { const inward = Math.sign(scale.range()[1 - k] - edge), outer = scale === yScale ? (k ? plot.top : startY) : (k ? endX : plot.left); return invert || reversed || limited(axis, k) ? edge : outer + inward * Math.max(0, most - Math.abs(scale(ends[k]) - edge)); }));
    }
  }

  // Category positions: the middle of every band.
  const span = flat ? plot.height : plot.width;
  let step = span / long(slots), centre;
  if (scalar) {
    const at = groups.map(g => position(g[0].r)), gaps = at.slice(1).map((a, i) => a - at[i]).filter(Boolean);
    const gap = gaps.length ? Math.min(...gaps) : isDate ? 864e5 : 1, whole = span / ((at.length ? (at.at(-1) - at[0]) / gap : 0) + 1 + 2 * outer), edge = hasBars && !pad ? whole * outer : pad;
    step = Math.min(hasBars && !pad ? whole : Infinity, (span - 2 * edge) / ((across[1] - across[0]) / gap || 1));
    // Half a bar on both sides of the first and the last value.
    if (edge) { const [a, b] = xScale.range(), side = Math.sign(b - a) * edge; xScale.range([a + side, b - side]); }
    centre = n => xScale(at[n]);
  } else centre = n => (flat ? plot.top : plot.left) + step * (points ? n + (long(count) - count + 1) / 2 : outer + n + (slots - count) / 2 + (1 - inner) / 2);
  const layout = pick(o.layout), gap = (layout.clusteredGapSize ?? 0) / (layout.clusteredGapOverlaps ? -100 : 100), beside = stacked ? 1 : Math.max(1, barSeries.length);
  // Desktop makes bars a little thinner than their share of the axis, and starts them at the beginning of that share.
  const share_ = scalar || ribbon ? step * (1 - inner) : fixed_ ?? span / (slots + 2 * outer) * (1 - inner), begin = scalar || slots === 1 && !outer ? -share_ / 2 : -step * (1 - inner) / 2;
  const thick = Math.max(1, share_ / (beside + (beside - 1) * gap));
  const offset = s => begin + (stacked ? 0 : barSeries.indexOf(s) * thick * (1 + gap));

  const slide = [
    sliders.value && (flat ? { of: 'value', x: plot.left, y: height0() - 6.5, length: plot.width } : { of: 'value', x: 8, y: plot.top, length: plot.height, upright: true }),
    sliders.category && (flat ? { of: 'category', x: 8, y: plot.top, length: room.height - plot.top - plot.bottom, upright: true } : { of: 'category', x: plot.left + pad, y: height0() - 6.5 - (graded && !onTop ? 42 : 0), length: (side ? room.width - side.left - side.right : plot.width) - 2 * pad }),
  ].filter(Boolean);
  // Bars that scroll are in view as a whole: where an edge would show a part of the next one it shows nothing. 13: the scroll bar.
  const part = fixed_ && !flat && hasBars ? Math.max(0, outer - inner) * step : 0, hide = fixed_ && flat ? `inset(0 0 ${step * 0.25}px 0)` : part > 0 ? `polygon(0 0, calc(100% - ${part}px) 0, calc(100% - ${part}px) calc(100% - 13px), 100% calc(100% - 13px), 100% 100%, 0 100%)` : undefined;
  const chart = { extent, spans, second: lineValues, categories: groups.map(g => g[0].r), side, slide, tall, hulls: [], width, height, foot, hide, plot, legend: { ...room, items, title: title_, show: showLegend }, grid: [], bars: [], areas: [], lines: [], points: [], errors: [], texts: [], references: [], cut: scatter && pick(o.bubbles).preventOverflow !== true, clip: scalar || scatter || log || val.start !== undefined || val.end !== undefined || !!view.value };
  if (graded) { const size = pt(l_.fontSize ?? 9), format = scale_.format ?? fields[measures[0]]?.format, say = n => display(n, { format, units: unitOf([0, graded.high / 5, graded.high]).unit, precision: /%/.test(format ?? '') ? undefined : 2 }); chart.scale = { y: onTop ? 0 : room.height - (scale_.$scale.length > 2 ? 39 : 24), low: say(graded.low), middle: scale_.$scale.length > 2 && say(scale_.$scale[1].at ?? (graded.low + graded.high) / 2), high: say(graded.high), colors: scale_.$scale.map(s => s.color), size, family: font(l_.fontFamily), color: l_.labelColor ?? SOFT }; }
  const box = (from, to, at, w) => { const [a, b] = [yScale(from), yScale(to)].sort((x, y) => x - y); const long = from === to ? 0 : waterfall ? b - a : Math.max(1, b - a), start = b - a < 1 && (flat ? to < from : to >= from) ? b - long : a; // a value too small to see is still one pixel
    return flat ? { x: start, y: at, width: long, height: w } : { x: at, y: start, width: w, height: long }; };
  const inset = layout.stackedGapSize ?? 0, floor = log ? valueAxis[0] : 0;
  const styleOf = (s, r) => pick(s.line ? lineColors : barColors, undefined, { col: s.m, row: r, data });

  if (ribbon) { // the bands between two neighbours, behind the columns; after a click in another chart they join the marked shares
    const top = b => yScale(b.lit === undefined ? b.to : b.upTo);
    for (const s of barSeries) {
      const mine = bars.filter(b => b.s === s);
      mine.slice(1).forEach((b, n) => {
        const a = mine[n];
        if (b.at !== a.at + 1) return;
        const air = (pick(o.layout).ribbonGapSize ?? 0) / 2, x1 = centre(a.at) + begin + thick + air, x2 = centre(b.at) + begin - air, xm = (x1 + x2) / 2;
        chart.areas.push({ color: alpha(s.color, pick(o.ribbonBands).fillTransparency ?? 70), d: `M${x1},${top(a)}C${xm},${top(a)} ${xm},${top(b)} ${x2},${top(b)}L${x2},${yScale(b.from)}C${xm},${yScale(b.from)} ${xm},${yScale(a.from)} ${x1},${yScale(a.from)}Z` });
      });
    }
  }
  // A label can hold a title, the value and a detail, each in its own look.
  // In a 100 % chart the share is the detail, which is shown by default, and the value is not.
  const partsOf = (l, value, share) => [l.enableTitleDataLabel === true && { text: l.dynamicLabelTitle, color: l.titleColor, bold: l.titleBold ?? /semibold/i.test(l.titleFontFamily ?? ''), size: l.titleFontSize && pt(l.titleFontSize) },
    ...(share === undefined ? [l.enableValueDataLabel !== false && { text: value }, l.enableDetailDataLabel === true && { text: l.dynamicLabelDetail, color: l.detailColor, size: l.detailFontSize && pt(l.detailFontSize), bold: false }]
      : [l.enableValueDataLabel === true && { text: value, size: pt(9) }, l.enableDetailDataLabel !== false && { text: l.dynamicLabelDetail ?? display(share, { format: '0.00%', precision: l.detailLabelPrecision ?? l.labelPrecision }), color: l.detailColor, size: pt(l.detailFontSize ?? l.fontSize ?? 9), family: font(l.detailFontFamily ?? l.fontFamily), bold: l.detailBold ?? l.bold, gap: 3.6 }])].filter(p => p && (p.text ?? '') !== '').map(p => ({ ...p, text: String(p.text) }));
  // A label takes the first of its places that is free, and is left out when there is none.
  const taken = [], put = (places, wide, high, label, room) => { const at = placeLabel(taken, places.map(([x, y]) => ({ x, y })), { width: wide, height: high }, room); if (at) chart.texts.push({ ...label, x: at.x, y: at.y, anchor: 'middle' }); };
  // Reference lines, with their shaded side and their label.
  const free_ = label => { const w = textWidth(label.text, label.size, label.family), side = label.anchor === 'end' ? -1 : 1; return placeLabel(taken, [{ x: label.x + side * w / 2, y: label.y }], { width: w, height: label.size * 0.9 }) && label; }; // a label that would cover another one is left out
  const reference = (list, onValue) => {
    for (const l of (raw[list] ?? []).map(e => fill(e, data)).map(e => !e.value?.$stat ? e : { ...e, value: statistic(e.value, series.filter(s => e.col === undefined || s.m === e.col).flatMap(s => s.line ? (tracks[s.k] ?? []).map(t => t.y) : bars.filter(b => b.s === s).map(b => b.value))) })) {
      if (l.show === false || typeof l.value !== 'number' && !(typeof l.value === 'string' && isDate)) continue;
      const scale = onValue ? yScale : xScale;
      if (!scale) continue;
      const value = typeof l.value === 'string' ? Date.parse(l.value) : l.value, at = scale(value), upright = onValue === flat, [lo, hi] = upright ? [plot.left, endX] : [plot.top, startY];
      if (!Number.isFinite(at)) continue;
      const inside = at >= lo - 1 && at <= hi + 1, clamp = Math.max(lo, Math.min(hi, at));
      const forward = scale.range()[1] > scale.range()[0], after = (l.shadeRegion === 'after') === forward;
      const shade = l.shadeShow && (upright ? { x: after ? clamp : plot.left, y: plot.top, width: Math.max(0, after ? endX - clamp : clamp - plot.left), height: Math.max(0, plot.height) } : { x: plot.left, y: after ? clamp : plot.top, width: Math.max(0, plot.width), height: Math.max(0, after ? startY - clamp : clamp - plot.top) });
      const number = typeof l.value === 'string' ? new Date(value).toLocaleDateString('en-US', { timeZone: 'UTC' }) : display(value, { format: percent ? '0%' : fields[onValue ? l.col ?? yIndex ?? barSeries[0]?.m : xIndex >= 0 ? xIndex : single]?.format, precision: l.dataLabelDecimalPoints, units: l.dataLabelDisplayUnits || 1 });
      const text = l.dataLabelText === 'Name' ? l.displayName : l.dataLabelText === 'ValueAndName' ? `${l.displayName}: ${number}` : number;
      const size = pt(l.dataLabelFontSize ?? 9), family = font(l.dataLabelFontFamily), under = l.dataLabelVerticalPosition === 'under' || upright && l.dataLabelVerticalPosition === 'over', onRight = l.dataLabelHorizontalPosition === 'right';
      chart.references.push({
        front: l.position === 'front', shade: shade && { ...shade, fill: alpha(l.shadeColor ?? l.lineColor, l.shadeTransparency ?? 50) },
        line: inside ? { ...(upright ? { x1: at, x2: at, y1: plot.top, y2: startY } : { x1: plot.left, x2: endX, y1: at, y2: at }), stroke: alpha(l.lineColor ?? '#000000', l.transparency ?? 50), strokeWidth: l.width ?? 1, strokeDasharray: DASH[l.style ?? 'dashed'] } : { strokeWidth: 0 },
        label: inside && l.dataLabelShow && text && free_({ text, size, family, color: l.dataLabelColor ?? SOFT, ...(upright
          ? { x: at + (onRight ? 7.5 : -7.5), anchor: onRight ? 'start' : 'end', y: under ? startY - size : plot.top + size }
          : { x: onRight ? endX - 3 : plot.left, anchor: onRight ? 'end' : 'start', y: Math.max(plot.top + 7.5, at + (under ? size * 0.87 : -size * 0.87)) }) }),
      });
    }
  };
  reference('y1AxisReferenceLine', true); reference('xAxisReferenceLine', false); reference('referenceLine', true);
  const barLabel = (b, rect, color) => {
    const l = pick(raw.labels, undefined, { col: b.s.m, row: b.r, data });
    if (l.show !== true || l.showSeries === false) return;
    const parts = partsOf(l, labelText(l, b.value, b.r, b.s.m), percent ? b.to - b.from : undefined), several = parts.length > 1 || percent || parts[0]?.color, many = l.labelContentLayout ? l.labelContentLayout === 'MultiLine' : percent && !flat;
    if (!parts.length) return;
    const text = parts.map(p => p.text).join('  '), size = percent ? Math.max(...parts.map(p => p.size)) : pt(l.fontSize ?? 9), family = font(l.fontFamily), wides = parts.map(p => textWidth(p.text, p.size ?? size, p.family ?? family)), w = percent ? many ? Math.max(...wides) : sum(wides) + 3.6 * (parts.length - 1) : textWidth(text, size, family), negative = b.value < 0, along = flat ? rect.width : rect.height, need = flat ? w + 8 : size * lineHeight;
    let where = l.labelPosition && l.labelPosition !== 'Auto' ? l.labelPosition : stacked ? 'InsideCenter' : 'OutsideEnd';
    if (where === 'OutsideEnd' && !stacked && !negative && (flat ? endX - rect.x - rect.width : rect.y - plot.top + 9) < need && along > need && (flat || w < rect.width) && !l.labelPosition) where = 'InsideEnd';
    if (/Inside/.test(where) && !l.labelOverflow && stacked && (along < (flat ? w + 4.5 : size * lineHeight * (many ? parts.length : 1) + 0.3) || !flat && w + 2 > rect.width)) return;
    const fixed = l.color ?? (/Inside/.test(where) ? '#FFFFFF' : SOFT);
    const end = where === 'OutsideEnd' || (!/Inside/.test(where));
    let x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    if (flat) {
      if (end) x = negative ? rect.x - 8 - w / 2 : rect.x + rect.width + 8 + w / 2;
      else if (where === 'InsideEnd') x = negative ? rect.x + 8 + w / 2 : rect.x + rect.width - 8 - w / 2;
      else if (where === 'InsideBase') x = negative ? rect.x + rect.width - 8 - w / 2 : rect.x + 8 + w / 2;
    } else if (end) y = negative ? rect.y + rect.height + 8 + size * 0.5 : Math.max(size * 0.66, rect.y - 8 - size * 0.5 - (many ? (parts.length - 1) * size * lineHeight : 0));
    else if (where === 'InsideEnd') y = negative ? rect.y + rect.height - 6 - size * 0.5 : rect.y + 6 + size * 0.5;
    else if (where === 'InsideBase') y = negative ? rect.y + 6 + size * 0.5 : rect.y + rect.height - 6 - size * 0.5;
    const back = l.enableBackground ?? (combo ? true : undefined);
    put([[x, percent && many ? y - (parts.length - 1) * size * lineHeight / 2 : y]], w, size, { text, ...(several && (many ? { lines: parts } : { parts })), size, family, color: alpha(fixed, l.labelTransparency), bold: l.bold, italic: l.italic, boxed: combo, background: back ? alpha(l.backgroundColor ?? '#ffffff', l.backgroundTransparency ?? (combo ? 30 : 90)) : undefined });
  };
  // On an axis of dates or numbers only some of the labels are drawn, more of them the higher the label density of the report is.
  const densityOf = s => pick(raw.labels, undefined, { col: s.m, data }).labelDensity ?? 50;
  const tellingOf = (s, values) => scalar && densityOf(s) < 100 ? telling(values, 4 + Math.floor(densityOf(s) / 100 * Math.max(0, Math.ceil(span / 40) - 4))) : null;
  const drawn = [], within = n => Math.max(valueAxis[0], Math.min(valueAxis[1], n)); // a border is drawn where the axis cuts the bar
  for (const b of bars) {
    const s = styleOf(b.s, b.r), rect = box(within(b.from || (stacked ? 0 : floor)), within(b.to), centre(b.at) + offset(b.s), thick), color = s.fill ?? b.s.color;
    // The gap between stacked parts comes off the side where the part touches the one before it.
    if (stacked && inset && b.from) { if (flat) { rect.x += inset / 2; rect.width -= inset / 2; } else rect.height -= inset / 2; }
    if (stacked && inset && Math.abs(b.to - (b.value < 0 ? tops[b.at].down : tops[b.at].up)) > 1e-9) { if (flat) rect.width -= inset / 2; else { rect.y += inset / 2; rect.height -= inset / 2; } }
    // A border is drawn inside the bar.
    if (s.borderShow) { const w = s.borderSize ?? 1; rect.x += w / 2; rect.y += w / 2; rect.width -= w; rect.height -= w; }
    rect.width = Math.max(0, rect.width); rect.height = Math.max(0, rect.height);
    chart.bars.push({ ...rect, color: alpha(color, s.fillTransparency), i: b.i, m: b.s.m, radius: layout.cornerRadius, whole: b.lit !== undefined, ...(s.borderShow && { stroke: s.borderColor ?? color, strokeWidth: s.borderSize ?? 1 }) });
    if (b.lit === undefined) drawn.push([b, { ...rect }, color]);
    else if (b.lit !== null) {
      const front = box(within(b.from || (stacked ? 0 : floor)), within(b.upTo), centre(b.at) + offset(b.s), thick);
      chart.bars.push({ ...front, color: alpha(color, s.fillTransparency), i: b.i, m: b.s.m, radius: layout.cornerRadius });
      drawn.push([{ ...b, r: b.r.part, value: b.lit, to: b.upTo }, front, color]);
    }
  }
  // Series by series: the first one keeps its labels where two would touch.
  for (const s of barSeries) { const mine = drawn.filter(d => d[0].s === s), chosen = tellingOf(s, groups.map((_, at) => mine.find(d => d[0].at === at)?.[0].value)); for (const d of mine) if (!chosen || chosen.has(d[0].at)) barLabel(...d); }
  if (stackTotals) for (const t of tops) if (t.i !== undefined) {
    const size = pt(totals.fontSize ?? 9), text = totalText(t.total), end = yScale(t.total < 0 ? t.down : t.up);
    chart.texts.push({ text, size, family: font(totals.fontFamily), color: totals.color ?? SOFT, bold: totals.bold, ...(flat ? { x: end + 8, y: centre(t.at), anchor: 'start' } : { x: centre(t.at), y: end - 8 - size * 0.5, anchor: 'middle' }) });
  }
  if (waterfall) steps.forEach((s, n) => {
    const colors = sentiment(o, theme), color = colors[s.total ? 'Total' : s.other ? 'Other' : s.value < 0 ? 'Decrease' : 'Increase'], rect = box(Math.max(valueAxis[0], s.from), Math.max(valueAxis[0], s.to), centre(n) + begin, thick);
    chart.bars.push({ ...rect, color, i: s.i, m: measures[0] });
    if (steps[n + 1]) chart.grid.push({ x1: centre(n) + begin, x2: centre(n + 1) + begin, y1: yScale(s.to), y2: yScale(s.to), stroke: '#B3B0AD', strokeWidth: 1 });
    if (labels.show !== true) return;
    // Above a step up and below a step down, moved onto the bar where that leaves no room.
    const size = pt(labels.fontSize ?? 9), family = font(labels.fontFamily), text = label_(s.value, labels, valueFormat, firstUnit), below = s.value < 0 && rect.y + rect.height + 10 + size <= startY;
    put([[rect.x + rect.width / 2, below ? rect.y + rect.height + 10 + size / 2 : Math.max(plot.top + 5, rect.y - 7.5 - size / 2)]], textWidth(text, size, family), size, { text, size, family, color: labels.color ?? SOFT });
  });

  // Lines and areas.
  const ends = [], shaded = areas || pick(raw.lineStyles).areaShow === true; // Desktop ignores an area that is set for one line only
  for (const s of lineSeries) {
    const style = pick(raw.lineStyles, undefined, { col: s.m, row: s.sample, data }), scale = onSecond(s) ? y2Scale : yScale, track = tracks[s.k] ?? [];
    const way = scalar ? track.filter(p => !empty(groups[p.at])) : track; // on an axis of dates or numbers a line goes straight over an empty place, as in Desktop
    const chosen = tellingOf(s, track.map(p => p.y));
    const curve = { smooth: curveMonotoneX, step: { stepBefore: curveStepBefore, stepAfter: curveStepAfter }[style.stepInterpolation ?? style.interpolationStep] ?? curveStep }[style.lineChartType] ?? (style.interpolation === 'smooth' ? curveMonotoneX : curveLinear);
    const x = p => centre(p.at), defined = p => p.y !== null;
    const strong = style.strokeWidth ?? 3, colour = style.strokeColor && style.strokeShow === undefined ? s.color : s.color;
    if (shaded && (areas || style.areaShow !== false)) {
      const base = scale(Math.max(0, scale.domain()[0]));
      chart.areas.push({ color: alpha(pick(raw.areaStyles ?? [], undefined, { col: s.m }).fill ?? s.color, style.areaTransparency ?? styleOf(s).transparency ?? 60), d: areaShape().defined(defined).x(x).y0(p => stacked ? scale(p.from) : base).y1(p => scale(p.y)).curve(curve)(way) });
    }
    if (strong > 0) chart.lines.push({ d: lineShape().defined(defined).x(x).y(p => scale(p.y)).curve(curve)(way), color: alpha(colour, style.transparency), width: strong, dash: DASH[style.lineStyle], round: style.lineStyle === 'dotted' });
    for (const [n, p] of way.entries()) if (p.y !== null) {
      const m = pick(raw.lineStyles, undefined, { col: s.m, row: p.r, data }), lone = way[n - 1]?.y == null && way[n + 1]?.y == null;
      const marked = (m.showMarker === true || (lone && strong > 0)) && m.markerSize !== 0, r = marked ? (pt(m.markerSize ?? 5) + 1) / 2 : 0;
      const shape = m.markerShape ?? 'circle';
      if (marked) chart.points.push({ x: x(p), y: scale(p.y), i: p.i, m: s.m, r, shape, ...(shape !== 'circle' && mark(shape, r)), color: m.markerColor ?? styleOf(s, p.r).fill ?? s.color, ...(m.markerBorderShow && { stroke: m.markerBorderColor ?? '#ffffff', strokeWidth: m.markerBorderWidth ?? 1 }) });
      const l = pick(raw.labels, undefined, { col: s.m, row: p.r, data });
      if (l.show === true && l.showSeries !== false && (p.value ?? '') !== '' && (!chosen || chosen.has(p.at))) {
        const size = pt(l.fontSize ?? 9), parts = partsOf(l, labelText(l, p.value, p.r, s.m, { second: onSecond(s) }), percent ? p.y - p.from : undefined), many = l.labelContentLayout === 'MultiLine', more = (many ? parts.length - 1 : 0) * size * lineHeight, family = font(l.fontFamily), wide = many ? Math.max(...parts.map(q => textWidth(q.text, size, family))) : textWidth(parts.map(q => q.text).join('  '), size, family), across = Math.max(wide / 2 + 1, Math.min(width - wide / 2 - 1, x(p)));
        const high = combo ? size * lineHeight + 2 : size, above = [across, scale(p.y) - 8 - r - high / 2 - more], below = [across, scale(p.y) + 8 + r + high / 2], // in a combo chart a label has a box of its own
          places = l.labelPosition === 'Under' ? [below] : l.labelPosition === 'Above' || scalar && densityOf(s) === 100 ? [above] : isLow(way[n - 1]?.y, p.y, way[n + 1]?.y) ? [below, above] : [above, below];
        if (parts.length) put(places, wide, high, { ...(many ? { lines: parts } : { parts }), size, family, color: l.color ?? SOFT, bold: l.bold, boxed: combo, background: l.enableBackground !== false && (l.backgroundColor || combo) ? alpha(l.backgroundColor ?? '#ffffff', l.backgroundTransparency ?? (combo ? 30 : 90)) : undefined }, l.labelPosition === 'Above' ? {} : { top: plot.top - 0.7, bottom: startY });
      }
    }
    // Numbers that are text, such as a label measure on the second axis, sit on the columns.
    if (combo) for (const p of track) if (typeof p.value === 'string' && p.value) { const l = pick(raw.labels, undefined, { col: s.m, row: p.r, data }), size = pt(l.fontSize ?? 9); if (l.show === true) chart.texts.push({ x: x(p), y: yScale(tops[p.at].up) - 8 - size / 2, text: p.value, size, family: font(l.fontFamily), color: l.color ?? s.color, anchor: 'middle' }); }
    const label = named_(s), last = (side ? track.slice(0, fits(room.width - side.left - side.right)) : track).findLast(defined); // ponytail: the name stays beside the last point that is in view at the start, also after scrolling
    if (label.show === true && last) ends.push({ x: x(last), y: scale(last.y), text: s.name, size: pt(label.textSize ?? label.fontSize ?? 9), family: font(label.fontFamily), color: label.seriesMatchColor ? s.color : label.seriesColor ?? s.color, lead: label.leaderLines, back: label.enableBackground && alpha(label.backgroundColor ?? '#E1DFDD', label.backgroundTransparency ?? 30) });
  }
  // Straight lines through the points of a series, or of all series together.
  const place = p => scalar ? position(groups[p.at][0].r) : p.at, spot = x => scalar || scatter ? xScale(x) : centre(x);
  for (const t of pick(o.trend).show === true ? [pick(raw.trend, undefined, { data })] : []) {
    const drawn_ = scatter ? series.map(s => ({ s, points: data.rows.filter(r => legendField === undefined || r['p' + legendField] === s.key).map(r => [xOf(r), r['p' + yIndex]]).filter(p => p.every(n => typeof n === 'number')).sort((a, b) => a[0] - b[0]) })) : [...lineSeries.map(s => ({ s, points: (tracks[s.k] ?? []).filter(p => typeof p.y === 'number').map(p => [place(p), p.y]) })), ...(flat || stacked ? [] : barSeries.map(s => ({ s, points: bars.filter(b => b.s === s).map(b => [place(b), b.value]) })))];
    for (const { s, points } of t.combineSeries === false || drawn_.length === 1 ? drawn_ : [{ s: null, points: drawn_.flatMap(d => d.points).sort((a, b) => a[0] - b[0]) }]) {
      const ends_ = points.length > 1 && trendOf(points), scale = s && onSecond(s) ? y2Scale : yScale;
      if (ends_ && ends_.every(([x, y]) => Number.isFinite(scale(y)) && Number.isFinite(spot(x)))) chart.lines.push({ d: 'M' + ends_.map(([x, y]) => `${spot(x)},${scale(y)}`).join('L'), color: alpha(t.lineColor ?? s?.color ?? theme.dataColors[0], t.transparency ?? (scatter ? 0 : 50)), width: t.width ?? 2, dash: DASH[t.style ?? 'dashed'] });
    }
  }
  for (const { s, f, start, list } of ahead) {
    const scale = onSecond(s) ? y2Scale : yScale, way = [start, ...list], from = p => [p.low ?? p.y, p.high ?? p.y];
    if (f.bandAreaShow !== false) chart.hulls.push({ color: alpha(f.bandAreaMatchColor ? s.color : f.bandAreaColor ?? '#A6A6A6', f.bandAreaTransparency ?? 50), d: areaShape().x(p => xScale(p.x)).y0(p => scale(from(p)[0])).y1(p => scale(from(p)[1]))(way) });
    chart.lines.push({ d: lineShape().x(p => xScale(p.x)).y(p => scale(p.value ?? p.y))(way), color: alpha(f.lineColor ?? '#000000', f.strokeTransparency), width: f.width ?? 1, dash: DASH[f.style] });
  }
  // Names at the end of the lines: moved apart, with a leader line; what would land too far away is left out.
  let free = -Infinity;
  for (const { lead, ...e } of ends.sort((a, b) => a.y - b.y)) {
    const y = Math.max(e.y, free);
    if (y - e.y > e.size * 1.2) continue;
    free = y + e.size * (e.back ? 1.55 : 1.25);
    const { back, ...text } = e, at = back ? Math.max(endX, e.x) + 17 : e.x + 16;
    if (lead && !side) chart.lines.push({ d: `M${e.x + (back ? 6 : 3)},${e.y}L${at - (back ? 10 : 4)},${y}`, color: back ? SOFT : e.color, width: 1, free: true });
    chart.texts.push({ ...text, x: at, y, ...(back && { background: back }), ...(side && { side: 'right' }) });
  }
  if (lineSeries.length) chart.bands = groups.map((g, n) => ({ x: Math.max(plot.left, centre(n) - Math.max(step, 2) / 2), y: plot.top, width: Math.max(step, 2), height: Math.max(0, plot.height), i: g[0].i }));

  // Error bars, or a band between the lowest and the highest values of a line.
  for (const [s, { style, bounds }] of errorSets) if (s.line && style.shadeShow) {
    const scale = onSecond(s) ? y2Scale : yScale, list = (tracks[s.k] ?? []).filter(p => p.y !== null && p.r).map(p => [p, bounds(p.r, p.value)]).filter(([, z]) => z);
    chart.hulls.push({ color: alpha(style.shadeMatchSeriesColor === false && style.shadeColor || s.color, style.shadeTransparency ?? 70), d: areaShape().x(([p]) => centre(p.at)).y0(([, z]) => scale(z[0])).y1(([, z]) => scale(z[1])).curve(pick(raw.lineStyles, undefined, { col: s.m, row: s.sample, data }).lineChartType === 'smooth' ? curveMonotoneX : curveLinear)(list) });
  }
  for (const [s, e] of errorSets) for (const b of [...bars.filter(b => b.s === s), ...(tracks[s.k] ?? []).filter(p => p.y !== null)]) {
    const z = b.r && e.bounds(b.r, b.value);
    if (!z) continue;
    const { style } = e, w = style.barWidth ?? 1, scale = onSecond(s) ? y2Scale : yScale, at = s.line ? centre(b.at) : centre(b.at) + offset(s) + thick / 2, [a, c] = z.map(n => scale(n)).sort((x, y) => x - y);
    const color = style.barMatchSeriesColor !== true && style.barColor || (styleOf(s, b.r).fill ?? s.color), size = (pt(style.markerSize ?? 5) + 3) / 2, edge = style.barBorderSize ?? 1, rim = edge > 0 && { stroke: style.barBorderColor ?? '#ffffff', strokeWidth: edge * 2, style: { paintOrder: 'stroke' } };
    if (style.labelShow) {
      const text = z.map(n => display(style.labelFormat === 'relativePercentage' ? (b.value ? (n - b.value) / Math.abs(b.value) : 0) : style.labelFormat === 'relativeNumeric' ? n - b.value : n, { format: style.labelFormat === 'relativePercentage' ? '0%' : fields[s.m]?.format, units: style.labelFormat === 'relativePercentage' ? 1 : firstUnit.unit, precision: style.labelFormat === 'relativePercentage' ? undefined : firstUnit.fine }));
      const size = pt(style.labelFontSize ?? 9), look = { size, family: font(style.labelFontFamily), bold: style.labelBold, italic: style.labelItalic, color: style.labelMatchSeriesColor === true ? s.color : style.labelColor ?? SOFT, anchor: 'middle', background: style.labelBackground ? alpha(style.labelBackgroundColor ?? '#ffffff', style.labelBackgroundTransparency ?? 30) : undefined };
      const list = style.labelFormat === 'range' ? [[text.join(' - '), 1]] : [[text[1], 1], [text[0], -1]];
      for (const [text, way] of list) { const w = textWidth(text, size, look.family) / 2 + 8; chart.texts.push({ ...look, text, ...(flat ? { x: way > 0 ? c + w : a - w, y: at } : { x: at, y: way > 0 ? a - 12.5 : c + 14.5 }) }); }
    }
    const cap = (shape, r) => /Dash$/.test(shape ?? '') && style.barShow !== false ? { d: `M${-r},-1h${2 * r}v2h${-2 * r}z` } : mark(shape, r);
    chart.errors.push({
      bar: style.barShow !== false && { ...(flat ? { x: a, y: at - w / 2, width: c - a, height: w } : { x: at - w / 2, y: a, width: w, height: c - a }), fill: color, ...rim },
      dots: style.markerShow ? [a, c].map(n => { const { d, turn } = cap(style.markerShape, style.markerShape === 'shortDash' ? size / 2 : size), across = flat && /Dash$/.test(style.markerShape ?? '') ? 90 : 0; return { ...(style.barShow !== false && rim), d, transform: `translate(${flat ? `${n},${at}` : `${at},${n}`})${turn || across ? ` rotate(${(turn ?? 0) + across})` : ''}`, fill: style.markerColor ?? (style.barShow === false ? '#000000' : color) }; }) : [], // Desktop ignores the bar colour when the bar is off
    });
  }

  // Scatter points.
  if (scatter) {
    const markers = pick(o.markers), label = pick(o.categoryLabels), sum_ = i => sum(data.rows.map(r => r['p' + i] ?? 0));
    const shade = pick(o.plotAreaShading), slope = pick(o.ratioLine), corner = xScale && !xLog && !log && !spots && [across[1], valueAxis[1]];
    // The points above and below the line on which both values are the same.
    if (corner && shade.show === true && corner[0] > 0 && corner[1] > 0) {
      const at = (x, y) => `${xScale(x)},${yScale(y)}`, zero = [Math.max(0, across[0]), Math.max(0, valueAxis[0])], end = Math.min(...corner), start = Math.max(...zero);
      const cut = end > start ? [at(start, start), at(end, end)] : [];
      chart.hulls.push({ color: alpha(shade.upperShadingColor ?? '#DEEFFF', shade.transparency), d: `M${[at(zero[0], corner[1]), at(zero[0], zero[1]), ...(zero[0] < start ? [at(start, zero[1])] : []), ...cut, ...(corner[0] < corner[1] ? [at(corner[0], corner[1])] : [])].join('L')}Z` });
      chart.hulls.push({ color: alpha(shade.lowerShadingColor ?? '#F2F2F2', shade.transparency), d: `M${[at(corner[0], zero[1]), at(zero[0], zero[1]), ...(zero[1] < start ? [at(zero[0], start)] : []), ...cut, ...(corner[1] < corner[0] ? [at(corner[0], corner[1])] : [])].join('L')}Z` });
    }
    // From zero with the ratio of the two sums.
    if (corner && slope.show === true && sum_(xIndex)) {
      const per = sum_(yIndex) / sum_(xIndex), x = Math.max(0, across[0]);
      chart.references.push({ front: true, line: { x1: xScale(x), y1: yScale(x * per), x2: xScale(corner[0]), y2: yScale(corner[0] * per), stroke: alpha(slope.lineColor ?? SOFT, slope.transparency), strokeWidth: slope.width ?? 2, strokeDasharray: DASH[slope.style ?? 'dashed'] } });
    }
    const pts = data.rows.flatMap((r, n) => {
      const i = r.at ?? n;
      const px = xOf(r), py = r['p' + yIndex];
      if (typeof px !== 'number' || typeof py !== 'number' || (xLog && px <= 0) || (log && py <= 0)) return [];
      const x = xScale(px), y = yScale(py);
      if (x < plot.left - 1 || x > endX + 1 || y < plot.top - 1 || y > startY + 1) return [];
      const s = legendField === undefined ? series[0] : series.find(q => q.key === r['p' + legendField]), style = styleOf(s ?? {}, r), m = pick(raw.markers, undefined, { row: r, data }), b = pick(raw.bubbles, undefined, { row: r, data }), named = pick(raw.bubbles?.filter(e => e.match), undefined, { row: r, data });
      // Without a Size field, a series with settings of its own does not take over the general size.
      const own = grow(Object.keys(named).length && sizeField === undefined ? named.bubbleSize : b.bubbleSize), value = r['p' + sizeField];
      const rad = sizeField === undefined ? 6.5 * own : typeof value === 'number' ? Math.sqrt(areaOf(value) / Math.PI) * own : 0;
      const color = style.fill ?? s?.color ?? theme.dataColors[0], shape = b.markerShape ?? markers.markerShape ?? 'circle';
      return [{ x, y, r: rad, shape: shape === 'circle' ? 'circle' : shape, ...(shape !== 'circle' && mark(shape, rad)), color: pick(o.fillPoint).show === false ? 'none' : alpha(color, m.transparency ?? 15), i,
        // Desktop draws the edge of a bubble in its own full colour, unless the report says that the edge has another one.
        ...(m.borderShow !== false && pick(o.fillPoint).show !== false && { stroke: alpha(m.borderColorMatchFill === false && m.borderColor || color, m.borderTransparency), strokeWidth: m.borderWidth ?? 1 }), row: r }];
    });
    pts.sort(spots ? (a, b) => compare(a.row['p' + legendField], b.row['p' + legendField]) : (a, b) => b.r - a.r);
    chart.points = pts;
    if (raw.categoryLabels?.some(e => e.show === true) && categories.length) {
      const size = pt(label.fontSize ?? 9), family = font(label.fontFamily);
      for (const p of pts) {
        const own = pick(raw.categoryLabels, undefined, { row: p.row, data }), text = categories.map(i => p.row['t' + i]).join(' ');
        if (own.show === false || !text.trim()) continue;
        const w = textWidth(text, size, family), side = p.r + 2 + w / 2, high = p.r + 5 + size / 2;
        // ponytail: below the point, else above or beside it. Desktop also draws lines to labels that find no place nearby; here they are left out.
        const at = placeLabel(taken, [[0, high], [0, -high], [side, 0], [side, high], [-side, 0], [-side, high], [side, -high], [-side, -high]].map(([x, y]) => ({ x: p.x + x, y: p.y + y })).filter((at, n) => !n || !pts.some(q => q !== p && Math.abs(q.x - at.x) < w / 2 && Math.abs(q.y - at.y) < size / 2)), { width: w, height: size }, { left: plot.left, right: endX, top: plot.top, bottom: startY });
        if (!at) continue;
        chart.texts.push({ x: at.x, y: at.y, text, size, family, color: own.color ?? SOFT, anchor: 'middle', bold: label.bold, background: label.enableBackground ? alpha(label.backgroundColor ?? '#ffffff', label.backgroundTransparency ?? 90) : undefined });
      }
    }
  }

  // Axes.
  if (cell?.empty) { for (const k of ['bars', 'areas', 'lines', 'points', 'errors', 'hulls', 'references', 'texts']) chart[k] = []; delete chart.bands; } // a place without a chart shows its axis only
  const gridline = (axis, at, upright) => axis.gridlineShow !== false && !cell?.empty && chart.grid.unshift({ ...(upright ? { x1: at, x2: at, y1: plot.top, y2: startY } : { x1: plot.left, x2: endX, y1: at, y2: at }), stroke: alpha(axis.gridlineColor ?? '#E6E6E6', axis.gridlineTransparency), strokeWidth: axis.gridlineThickness ?? 1, strokeDasharray: DASH[axis.gridlineStyle] });
  const valText = { size: valSize, family: valFont, color: val.labelColor ?? SOFT, bold: val.bold, italic: val.italic }, catText = { size: catSize, family: catFont, color: cat.labelColor ?? SOFT, bold: cat.bold, italic: cat.italic };
  // In a grid of small multiples only the outer charts write down the axes.
  const placed = cell?.last !== undefined, atSide = !placed || cell.first && !cell.last, atFoot = !placed || cell.last /* which texts a small multiple or the axis below them shows */, edge = placed ? cell.end : endX, tellVal = showVal && (flat ? atFoot : atSide), tellCat = showCat && (flat ? atSide : atFoot), zoomed = sliders.value && !flat ? 15.5 : 0;
  const valueTicks = flat ? ticksOf(yScale, sideward(plot.width), log) : ticksOf(yScale, climb(), log), sayValue = axisText(valueTicks, yUnits, log);
  if (showVal) for (const t of valueTicks) {
    gridline(val, yScale(t), flat);
    if (tellVal) chart.texts.push(flat ? { ...valText, x: yScale(t), y: startY + 7 + valSize * 0.4, anchor: 'middle', text: sayValue(t), foot: true } : { ...valText, x: right ? edge + 10 : placed ? cell.left - 10 : plot.left - 10, y: yScale(t), anchor: right ? 'start' : 'end', text: sayValue(t), side: right ? 'right' : 'left' });
  }
  if (showSec && atSide) {
    const { ticks, say } = second(), look = { ...valText, size: secSize, color: sec.secLabelColor ?? SOFT, side: 'right' };
    for (const t of ticks) chart.texts.push({ ...look, x: edge + 10, y: y2Scale(t), text: say(t) });
    if (secTitle) chart.texts.push({ text: secTitle, size: secTitleSize, family: font(sec.secTitleFontFamily), color: sec.secTitleColor ?? INK, bold: sec.secTitleBold, italic: sec.secTitleItalic, anchor: 'middle', turn: -90, x: edge + 10 + Math.max(0, ...ticks.map(t => textWidth(say(t), secSize, valFont))) + 6 + secTitleSize / 2, y: plot.top + plot.height / 2, side: 'right' });
  }
  if (xScale) {
    const { ticks, say } = across_((flat ? plot.height : plot.width) - 2 * pad);
    for (const t of ticks) {
      if (showCat && cat.gridlineShow !== false && (scatter && !spots || hasBars)) gridline(cat, xScale(t), true);
      if (tellCat) chart.texts.push({ ...catText, ...(flat ? { x: plot.left - 8, y: xScale(t), anchor: 'end' } : { x: xScale(t), y: startY + 7 + catSize * 0.4, anchor: 'middle' }), text: say(t) });
    }
  } else if (tellCat) {
    let last = -Infinity;
    if (levels) for (let k = categories.length - 2, line = 0; k >= 0; k--, line++) { // the names of the upper levels, each below the middle of its group
      const same_ = g => JSON.stringify(categories.slice(0, k + 1).map(c => g[0].r['p' + c]));
      for (let from = 0, to; from < groups.length; from = to) {
        for (to = from + 1; to < groups.length && same_(groups[to]) === same_(groups[from]);) to++;
        const name = groups[from][0].r['t' + categories[k]] || '(Blank)', a = centre(from) - step / 2, b = centre(to - 1) + step / 2;
        chart.texts.push({ ...catText, x: (a + b) / 2, y: startY + plot.bottom - catTitleRoom - (categories.length - 1 - line) * (catSize * lineHeight + 1) + catSize * 0.3, anchor: 'middle', text: shorten(name, b - a, catSize, catFont), title: name, of: groups.slice(from, to).flat() });
      }
    }
    names.forEach((name, n) => {
      const at = centre(n);
      if (flat) { const text = textWidth(name, catSize, catFont) > limit + 2.5 ? shorten(name, limit, catSize, catFont) : name; chart.texts.push({ ...catText, x: (placed ? cell.left : plot.left) - 9, y: at, anchor: 'end', text, of: groups[n], title: text !== name ? name : undefined }); return; }
      if (turned && angle === 90) { chart.texts.push({ ...catText, x: at, y: startY + 7, anchor: 'end', turn: -90, text: shorten(name, Math.max(20, plot.bottom - 10 - catTitleRoom - (levels ? (categories.length - 1) * (catSize * lineHeight + 1) : 0)), catSize, catFont), of: groups[n], title: name }); return; }
      if (turned) { if (at - last < catSize * 1.1) return; last = at; const [x, y] = [at + (3 + catSize * 0.05) * SIN - catSize * COS / 2 - 5.5, startY + catSize * SIN / 2 + (3 + catSize * 0.05) * COS + 2.1]; chart.texts.push({ ...catText, x, y, anchor: 'end', turn: -35, text: shorten(name, Math.min((plot.bottom - 14 - catTitleRoom - (levels ? (categories.length - 1) * (catSize * lineHeight + 1) : 0)) / SIN + 0.5, (x - 1.5) / COS), catSize, catFont), of: groups[n], title: name }); return; }
      chart.texts.push({ ...catText, x: at, y: startY + (wrapped ? 13.5 + catSize / 2 : 7 + catSize * 0.4), anchor: 'middle', of: groups[n], ...(wrapped ? { lines: wrapped[n] } : { text: name }) });
    });
  }
  const axisTitle = (axis, text, below) => {
    const size = pt(axis.titleFontSize ?? 9), base = { text: shorten(text, below ? cell ? cell.wide : plot.width : plot.height, size, titleFont(axis)), size, family: titleFont(axis), color: axis.titleColor ?? SOFT, anchor: 'middle', bold: axis.titleBold, italic: axis.titleItalic };
    if (below) chart.texts.push({ ...base, x: plot.left + plot.width / 2, y: height - size * 0.5, foot: true });
    else { const x = right && !flat ? width - size * 0.6 : size * 0.6 + (flat ? sliders.category ? 15.5 : 0 : zoomed); chart.texts.push({ ...base, x, y: plot.top + plot.height / 2, turn: -90, ...(!flat && { side: right ? 'right' : 'left' }) }); }
  };
  if (catTitleRoom && tellCat) axisTitle(cat, catTitle, !flat);
  if (valTitleRoom && tellVal) axisTitle(val, valTitle, flat);


  const wall = pick(o.plotArea), url = wall.image?.image?.url && resource(report, wall.image.image.url);
  if (url && !cell?.empty) chart.image = { url, fit: wall.image.image.scaling, transparency: wall.transparency };
  return chart;
}

function domain(values, start, end, { log, whole, steps, air = 0, flat: flat_ }) {
  const list = values.filter(n => typeof n === 'number' && Number.isFinite(n) && (!log || n > 0));
  let low = Math.min(...list), high = Math.max(...list);
  if (!list.length) [low, high] = log ? [1, 10] : [0, 1];
  if (whole) [low, high] = [low < 0 ? -1 : 0, high > 0 || low >= 0 ? 1 : 0];
  else if (log) { low = 10 ** Math.floor(Math.log10(low)); high = 10 ** Math.ceil(Math.log10(high)); }
  else {
    if (low === high) [low, high] = flat_ && low ? [low - Math.abs(low) / 5, low + Math.abs(low) / 5] : [Math.min(0, low), Math.max(0, high)];
    if (steps) { const more = (high - low) * air; [low, high] = niceRange([low - more, high + more], steps); }
  }
  if (typeof start === 'number' && !(log && start <= 0)) low = start;
  if (typeof end === 'number') high = end;
  return high > low ? [low, high] : [low, low + 1];
}

function scalarDomain(at, axis, exact, steps) {
  const date = at[0] > 1e10, parse = x => typeof x === 'string' ? Date.parse(x) : x, [from, to] = exact ? [at[0], at.at(-1)] : niceRange([at[0], at.at(-1)], steps);
  const low = parse(axis.start) ?? from, high = parse(axis.end) ?? to;
  return high > low ? [low, high] : [low - (date ? 864e5 : 1), low + (date ? 864e5 : 1)];
}

function sentiment(o, theme) {
  const s = pick(o.sentimentColors);
  return { Increase: s.increaseFill ?? theme.good ?? '#1AAB40', Decrease: s.decreaseFill ?? theme.bad ?? '#D64550', Total: s.totalFill ?? theme.dataColors[0], Other: s.otherFill ?? theme.neutral ?? '#D9B300' };
}
