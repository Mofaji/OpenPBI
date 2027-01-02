'use client';
// Charts without axes: pie, donut, funnel, treemap, gauge, KPI and Gantt.
import { useState } from 'react';
import { hierarchy, treemap } from 'd3-hierarchy';
import { scaleLinear, scaleUtc } from 'd3-scale';
import { arc as arcShape, area as areaShape, pie as pieShape } from 'd3-shape';
import { placeLabel } from './axis.js';
import { Text } from './Cartesian.jsx';
import { Legend, legendRoom } from './Legend.jsx';
import { alpha, contrast, display, font, hues, INK, lineHeight, pick, pt, shorten, SOFT, textHeight, textWidth } from './style.js';

const role = (data, name) => data.fields.flatMap((f, i) => f.role === name && !f.closed ? [i] : []);
const colorOf = (raw, data, theme, r, col, k) => { const s = pick(raw.dataPoint, undefined, { col, row: r, data }); return s.fill ?? theme.dataColors[k % theme.dataColors.length]; };
// The place of every value of a field in its own order.
const places = (rows, i) => {
  const key = r => r['o' + i] ?? r['p' + i], list = [...new Map(rows.map(r => [r['p' + i], key(r)]))];
  return new Map(list.sort(([, a], [, b]) => a === b ? 0 : a === null ? -1 : b === null ? 1 : typeof a === 'string' ? a.localeCompare(b) : a - b).map(([v], k) => [v, k]));
};
const words = (l, more) => ({ size: pt(l.fontSize ?? 9), family: font(l.fontFamily), color: l.color ?? SOFT, bold: l.bold, italic: l.italic, ...more });

export function Pie({ v, o, raw, data, theme, area, ui }) {
  const category = role(data, 'Category')[0], measures = role(data, 'Y'), place = category === undefined ? undefined : hues(theme, data.fields[category].label, data.rows.map(r => r['p' + category]));
  const slices = category === undefined ? measures.map((m, k) => ({ name: data.fields[m].label, value: data.rows[0]?.['p' + m], text: data.rows[0]?.['t' + m], i: 0, m, color: colorOf(raw, data, theme, data.rows[0], m, k) }))
    : data.rows.map((r, i) => ({ name: r['t' + category] || '(Blank)', value: r['p' + measures[0]], text: r['t' + measures[0]], i, m: measures[0], color: colorOf(raw, data, theme, r, measures[0], place(r['p' + category])) }));
  for (const s of slices) { const part = data.rows[s.i]?.part; if (part !== undefined) s.lit = part?.['p' + s.m] ?? null; } // the share a click in another visual marks
  const shown = slices.filter(s => s.value > 0), total = shown.reduce((s, x) => s + x.value, 0) || 1;
  const show = pick(o.legend).show !== false, items = [...new Map(slices.map(s => [s.name, { ...s, off: !ui.isOn(s.i) }])).values()], title = category === undefined ? undefined : data.fields[category].label, room = legendRoom({ show, o, area, items, title });
  const l = pick(o.labels), size = pt(l.fontSize ?? 9), family = font(l.fontFamily), outside = l.show !== false && l.position !== 'inside';
  // The rule of Desktop: the pie leaves more room for its labels the taller its place is.
  const share = 2 + 1 / (1 + Math.exp(5 - 5 * room.height / room.width)), turn = (pick(o.slices).startAngle ?? 0) * Math.PI / 180, r = Math.max(4, Math.min(room.width, room.height) / share * 0.8), taken = [];
  const inner = v.type === 'donutChart' ? r * (pick(o.slices).innerRadiusRatio ?? 60) / 100 : 0;
  const arc = arcShape().innerRadius(inner).outerRadius(r), point = pick(o.dataPoint), centre = pick(o.centerValue ?? []);
  // The value in the middle is the one of the whole, which for an average is not the sum of the slices. Only the chosen slices are added up.
  const on = shown.filter(s => ui.isOn(s.i)), whole = measures.length === 1 && on.length === shown.length && data.levels?.[0]?.rows[0], middle = whole ? (whole.part === undefined ? whole : whole.part)?.['p' + measures[0]] ?? null : on.reduce((sum, s) => sum + (s.lit === undefined ? s.value : s.lit ?? 0), 0);
  const text = slice => {
    const s = { ...slice, value: slice.lit ?? slice.value }, value = display(s.value, { format: data.fields[s.m]?.format, units: l.labelDisplayUnits ?? 0, precision: l.labelPrecision, reference: Math.max(...shown.map(x => x.value)) }), off = !ui.isOn(slice.i), share = off ? '0%' : display(s.value / total, { format: '0%', precision: l.percentageLabelPrecision ?? 2 }).replace(/(\.\d*?)0+%$/, '$1%').replace('.%', '%');
    const style = (l.labelStyle ?? 'Data value, percent of total').toLowerCase();
    const parts = (style === 'both' ? [s.name, !off && value] : [style.includes('category') && s.name, style.includes('data') && !off && value, style.includes('percent') && (style.includes('data') ? `(${share})` : share)]).filter(Boolean);
    return { one: [parts.join(' ')], two: [parts.slice(0, -1).join(' '), parts.at(-1) ?? ''], several: parts.length > 1 };
  };
  // The label goes beside the middle of its slice, else beside another part of the slice, over two lines when one is too long.
  const beside = a => {
    const { one, two, several } = text(a.data), middle = (a.startAngle + a.endAngle) / 2;
    const spot = (angle, lines) => {
      const at = q => [Math.sin(angle) * q, -Math.cos(angle) * q], right = Math.sin(angle) >= 0, [x1, y1] = at(r + 1.5), [x2, y2] = at(r + 9.5), x3 = x2 + (right ? 11 : -11), space = room.width / 2 - Math.abs(x3) - 7;
      return { d: `M${x1},${y1}L${x2},${y2}H${x3}`, x: x3 + (right ? 3 : -3), y: y2 - (lines.length - 1) * size * lineHeight / 2, y2, right, space, lines, wide: Math.max(...lines.map(t => textWidth(t, size, family))) };
    };
    const free = s => placeLabel(taken, [{ x: s.x + (s.right ? s.wide / 2 : -s.wide / 2), y: s.y2 }], { width: s.wide, height: size * s.lines.length }, { top: -room.height / 2, bottom: room.height / 2 });
    const angles = [middle, (a.startAngle + middle) / 2, (middle + a.endAngle) / 2];
    for (const lines of several ? [one, two] : [one]) for (const angle of angles) { const s = spot(angle, lines); if (s.wide <= s.space && free(s)) return s; }
    // Nothing fits: shortened, first where there is the most room.
    for (const lines of several ? [one, two] : [one]) for (const s of angles.map(angle => spot(angle, lines)).sort((a, b) => b.space - a.space)) {
      const short = { ...s, wide: Math.min(s.wide, s.space), lines: lines.map(t => shorten(t, s.space, size, family)) };
      if (short.lines[0]?.length > (lines === one && several ? two[0].length + 2 : 0) && free(short)) return short;
    }
    return null;
  };
  return (
    <Legend {...room} o={o} show={show} items={items} title={title}><svg width={room.width} height={room.height} aria-hidden>
      <g transform={`translate(${room.width / 2},${room.height / 2})`}>
        {pieShape().sort(null).startAngle(turn).endAngle(turn + 2 * Math.PI).value(s => s.value)(shown).map((a, k) => {
          const s = a.data, spot = l.show !== false && outside && beside(a);
          return <g key={k}>
            <path d={arc(a)} fill={s.color} stroke={point.borderShow ? point.borderColor ?? theme.background : undefined} strokeWidth={2 * (point.borderSize ?? 1)} opacity={s.lit === undefined && ui.isOn(s.i) ? undefined : 0.4} data-i={s.i} data-m={s.m} />
            {s.lit > 0 && <path d={arcShape().innerRadius(inner).outerRadius(Math.sqrt(inner * inner + (r * r - inner * inner) * Math.min(1, s.lit / s.value)))(a)} fill={s.color} data-i={s.i} data-m={s.m} />}
            {s.lit !== null && l.show !== false && (outside ? spot && <><path d={spot.d} fill="none" stroke="#A19F9D" /><Text {...words(l)} x={spot.x} y={spot.y} anchor={spot.right ? 'start' : 'end'} lines={spot.lines} /></>
              : a.endAngle - a.startAngle > 0.25 && <Text {...words(l, { color: l.color ?? contrast(s.color) })} x={arc.centroid(a)[0]} y={arc.centroid(a)[1]} anchor="middle" text={text(s).one[0]} />)}
          </g>;
        })}
        {inner > 0 && centre.show === true && <Text x={0} y={0} anchor="middle" size={pt(centre.fontSize ?? 24)} family={font(centre.fontFamily)} color={centre.color ?? theme.foreground ?? INK} text={display(middle, { format: data.fields[measures[0]]?.format, units: centre.labelDisplayUnits ?? 0 })} />}
      </g></svg></Legend>);
}

const percent = (share, precision) => display(share, { format: '0%', precision }).replace(/\.0+%$|(\.\d*[1-9])0+%$/, '$1%');
export function Funnel({ o, raw, data, theme, area, ui }) {
  const category = role(data, 'Category')[0], measures = role(data, 'Y');
  const parts = category === undefined ? measures.map(m => ({ name: data.fields[m].label, value: data.rows[0]?.['p' + m], text: data.rows[0]?.['t' + m], i: 0, m, r: data.rows[0] }))
    : data.rows.map((r, i) => ({ name: r['t' + category] || '(Blank)', value: r['p' + measures[0]], text: r['t' + measures[0]], i, m: measures[0], r }));
  for (const p of parts) if (p.r?.part !== undefined) p.lit = p.r.part?.['p' + p.m] ?? 0;
  const now = p => p?.lit ?? p?.value ?? 0; // with the share a click in another visual marks, the texts are about that share
  const c = pick(o.categoryAxis), bar = pick(o.percentBarLabel), first = now(parts[0]) || 1, most = Math.max(1e-12, ...parts.map(p => p.value ?? 0)), n = parts.length;
  // The rooms of Desktop: a bar with its gap gets 60 pixels at most. With less than 12 for each bar there are no texts, and the lines above and below the bars need as much as two and a half more.
  const cs = pt(c.fontSize ?? 9), family = font(c.fontFamily), bs = pt(bar.fontSize ?? 9), bh = textHeight(bs, font(bar.fontFamily)), low = area.height <= 12 * n, lines = bar.show !== false && area.height - 2 * bh > 12 * n + 18, named = c.show !== false && !low;
  const left = named ? Math.min(area.width / 4 + 5.5, Math.max(0, ...parts.map(p => textWidth(p.name, cs, family))) + 12) : 0, width = Math.max(1, area.width - left - 10), middle = left + 5 + width / 2;
  const all = lines ? Math.min(area.height - 2 * bh, 60 * n + 90) : Math.min(area.height, 60 * n), step = all / (n + (lines ? 1.4 : 0.1)), h = step * 0.9, top = (area.height - all) / 2 + step * (lines ? 0.75 : 0.1), beside = [];
  const edge = (y, share, up) => { const w = Math.max(2, width * share), d = step * 0.225; return <g key={y}><path d={`M${middle - w / 2},${y - d}v${2 * d}m0,${-d}H${middle + w / 2}m0,${-d}v${2 * d}`} fill="none" stroke="#C8C6C4" /><Text x={middle} y={up ? y - d - 5 - bs * 0.35 : y + d + 1.6 + bs * 0.65} anchor="middle" size={bs} family={font(bar.fontFamily)} color={bar.color ?? SOFT} text={percent(share * most / first, 1)} /></g>; };
  return (
    <svg width={area.width} height={area.height} aria-hidden>
      {lines && n > 0 && <>{edge(top - h / 2, now(parts[0]) / most, true)}{edge(top + (n - 1) * step + h * 1.5, now(parts.at(-1)) / most, false)}</>}
      {parts.map((p, k) => {
        const whole = Math.max(1, width * (p.value ?? 0) / most), w = Math.max(1, width * now(p) / most), y = top + k * step, color = pick(raw.dataPoint, undefined, { col: p.m, row: p.r, data }).fill ?? theme.dataColors[0];
        const own = pick(raw.labels, undefined, { row: p.r, data }), style = own.funnelLabelStyle ?? 'Data', value = p.lit === undefined && (p.r?.['f' + p.m] || own.labelDisplayUnits === 1 && own.labelPrecision === undefined) ? p.text : display(now(p), { format: data.fields[p.m]?.format, units: own.labelDisplayUnits ?? 0, precision: own.labelPrecision, reference: most });
        // The first bar has nothing to be a share of.
        const part = k > 0 && /percent of (first|previous)/i.exec(style)?.[1].toLowerCase(), of = part && percent(now(p) / ((part === 'first' ? first : now(parts[k - 1])) || 1), own.percentageLabelPrecision ?? 2);
        const text = !of ? value : style.includes('Data') ? `${value} (${of})` : of;
        // A value stands in its bar when that is large enough, else beside it, if it fits there and covers no other one.
        const size = pt(own.fontSize ?? 9), high = textHeight(size, font(own.fontFamily)), tw = textWidth(text, size, font(own.fontFamily)), end = own.labelPosition === 'OutsideEnd', inside = h + 0.01 >= high + 4 && tw + 8 <= w, x = middle + w / 2 + 8, at = y + h / 2, out = end ? x + tw <= area.width : !inside;
        const shown = own.show !== false && !low && (out ? x + tw <= area.width && at >= high / 2 && !beside.some(b => at - b.at < (high + b.high) / 2 && x < b.end && b.x < x + tw) : inside); if (shown && out) beside.push({ x, end: x + tw, at, high });
        return <g key={k}>
          {p.lit !== undefined && <rect x={middle - whole / 2} y={y} width={whole} height={h} fill={color} opacity={0.4} data-i={p.i} data-m={p.m} />}
          <rect x={middle - w / 2} y={y} width={w} height={h} fill={color} opacity={ui.isOn(p.i) ? undefined : 0.4} data-i={p.i} data-m={p.m} />
          {named && <Text x={2} y={at} size={cs} family={family} color={c.color ?? c.labelColor ?? SOFT} text={shorten(p.name, cs / 14 * (area.width * 0.32 + 4.85), cs, family)} title={p.name} />}
          {shown && <Text {...words(own, { color: own.color ?? (out ? SOFT : contrast(color)) })} x={out ? x : end ? middle + w / 2 - 8 : middle} y={at} anchor={out ? 'start' : end ? 'end' : 'middle'} text={text} />}
        </g>;
      })}
    </svg>);
}

export function Treemap({ o, raw, data, theme, area, ui }) {
  const group = role(data, 'Group')[0], details = role(data, 'Details')[0], measures = role(data, 'Values');
  const cells = group === undefined ? measures.map((m, k) => ({ name: data.fields[m].label, k, value: data.rows[0]?.['p' + m], i: 0, m })) : data.rows.map((r, i) => ({ name: r['t' + group] || '(Blank)', sub: details === undefined ? undefined : r['t' + details], value: r['p' + measures[0]], i, m: measures[0], r }));
  const sum = list => list.reduce((s, c) => s + Math.max(0, c.value ?? 0), 0);
  const groups = [...Map.groupBy(cells, c => c.name)].sort(([, a], [, b]) => sum(b) - sum(a)), place = group === undefined ? undefined : hues(theme, data.fields[group].label, groups.map(([, list]) => list[0].r['p' + group])), items = groups.map(([name, list]) => ({ name, i: list[0].i, color: colorOf(raw, data, theme, list[0].r, list[0].m, group === undefined ? list[0].k : place(list[0].r['p' + group])) }));
  const show = pick(o.legend).show === true, room = legendRoom({ show, o, area, items }), l = pick(o.categoryLabels), d = pick(o.labels), ls = pt(l.fontSize ?? 9), ds = pt(d.fontSize ?? 9), family = font(l.fontFamily), white = l.color ?? '#FFFFFF', most = Math.max(...cells.map(c => c.value ?? 0));
  const lit = n => n.data.r?.part === undefined ? undefined : n.data.r.part?.['p' + n.data.m] ?? 0; // the share a click in another visual marks
  const say = n => display(lit(n) ?? n.data.value, { format: data.fields[n.data.m]?.format, units: d.labelDisplayUnits ?? 0, precision: d.labelPrecision, reference: most });
  const root = treemap().size([room.width, room.height]).paddingInner(details === undefined ? 2 : 0)(hierarchy({ children: groups.map(([name, list], k) => ({ name, color: items[k].color, children: list })) }).sum(x => Math.max(0, x.value ?? 0)).sort((a, b) => b.value - a.value));
  return (
    <Legend {...room} o={o} show={show} items={items}><svg width={room.width} height={room.height} aria-hidden>
      {root.leaves().map((n, k) => {
        const w = n.x1 - n.x0, h = n.y1 - n.y0, inside = details !== undefined;
        // One line at the bottom: the value, with the name of the detail in front of it.
        const line = [inside && l.show !== false && n.data.sub, d.show === true && say(n)].filter(Boolean).join(' ');
        return <g key={k}><rect x={n.x0} y={n.y0} width={w} height={h} fill={n.parent.data.color} stroke={inside ? '#FFFFFF80' : undefined} opacity={lit(n) === undefined && ui.isOn(n.data.i) ? undefined : 0.4} data-i={n.data.i} data-m={n.data.m} />
          {lit(n) > 0 && <rect x={n.x0} y={n.y1 - h * Math.min(1, lit(n) / n.data.value)} width={w} height={h * Math.min(1, lit(n) / n.data.value)} fill={n.parent.data.color} data-i={n.data.i} data-m={n.data.m} />}
          {!inside && l.show !== false && h > ls * 1.5 && <Text x={n.x0 + 4.6} y={n.y0 + ls} size={ls} family={family} color={white} text={shorten(n.data.name, w - 9, ls, family)} />}
          {line && h > (inside ? ds * 1.9 : (ls + ds) * 1.5) && <Text {...words(d, { color: white })} x={n.x0 + 4.6} y={n.y1 - ds * 0.8} text={shorten(line, w - 9, ds, font(d.fontFamily))} />}</g>;
      })}
      {details !== undefined && l.show !== false && root.children?.map((n, k) => n.y1 - n.y0 > ls * 3 && <Text key={k} x={n.x0 + 4.6} y={n.y0 + ls} size={ls} family={family} color={white} text={shorten(n.data.name, n.x1 - n.x0 - 9, ls, family)} />)}</svg></Legend>);
}

// How large the arc of a gauge is, and where it stands. The ends of its scale are written beside its foot, or below it when that leaves room for a larger arc. All numbers are measured in Desktop.
// ends: how wide the two texts are, line: how high. mark: the text of the target, { angle, wide, up }, up: how far it reaches over its line.
function arcIn({ width, height }, ends, line, mark) {
  const box = (r, under) => { // from the middle of the foot
    const beside = ends && !under, far = mark && (r + 5) * Math.sin(mark.angle), rise = mark && Math.max((r + 5) * Math.cos(mark.angle), beside ? line : 0), side = k => r + (beside ? ends[k] + 10 : 0);
    return { r, under, far, rise, left: Math.max(side(0), mark?.angle <= 0 ? mark.wide + 5 - far : 0), right: Math.max(side(1), mark?.angle > 0 ? mark.wide + 5 + far : 0), top: Math.max(r, mark ? rise + mark.up + (beside ? 8.5 : 6) : 0), bottom: beside ? 5 : ends ? line + 10.6 : 0 };
  };
  const [one, two] = [false, true].map(under => { let [a, b] = [0, width]; for (let i = 0; i < 30; i++) { const r = (a + b) / 2, { left, right, top, bottom } = box(r, under); if (left + right <= width && top + bottom <= height) a = r; else b = r; } return box(a, under); });
  const best = two.r > one.r + 0.01 ? two : one;
  return { ...best, cx: (width - best.left - best.right) / 2 + best.left, foot: (height - best.top - best.bottom) / 2 + best.top };
}

export function Gauge({ o, raw, data, theme, area }) {
  const r0 = data.rows[0] ?? {}, get = name => { const i = role(data, name)[0]; return i === undefined ? undefined : r0['p' + i]; }, at = role(data, 'Y')[0], format = data.fields[at]?.format;
  const axis = pick(o.axis), value = get('Y') ?? 0, low = get('MinValue') ?? axis.min ?? 0, target = get('TargetValue') ?? axis.target, high = get('MaxValue') ?? axis.max ?? (/%/.test(format ?? '') ? 1 : value > 0 ? value * 2 : 1);
  const l = pick(o.labels), t = pick(o.target), c = pick(o.calloutValue), p = pick(raw.dataPoint, undefined, { row: r0, data }), ls = pt(l.fontSize ?? 9), ends = [low, high].map(n => display(n, { format, units: l.labelDisplayUnits ?? 0, precision: l.labelPrecision, reference: n || high, single: true }));
  const angle = n => -Math.PI / 2 + Math.PI * Math.max(0, Math.min(1, (n - low) / ((high - low) || 1))), say = (n, more) => display(n, { format, single: true, ...more });
  const aimed = target !== undefined && target !== null, ta = aimed && angle(target), ts = pt(t.fontSize ?? 9), goal = aimed && t.show !== false && area.width >= 150 && say(target, { units: t.labelDisplayUnits ?? 0, precision: t.labelPrecision }), up = (size, family) => 0.81 * textHeight(size, font(family)); // up: of the letters above their line
  const { r, under, cx, foot: cy, far, rise } = arcIn(area, l.show !== false && ends.map(e => textWidth(e, ls, font(l.fontFamily))), textHeight(ls, font(l.fontFamily)), goal && { angle: ta, wide: textWidth(goal, ts, font(t.fontFamily)), up: up(ts, t.fontFamily) });
  const inner = r * 0.7, arc = (a, b) => arcShape()({ innerRadius: inner, outerRadius: r, startAngle: a, endAngle: b }), dir = q => [cx + Math.sin(ta) * q, cy - Math.cos(ta) * q];
  // The value has the size that suits the hole of the arc, whatever size the report asks for, as in Desktop.
  const told = say(value, { units: c.labelDisplayUnits ?? 0, precision: c.labelPrecision }), face = font(c.fontFamily ?? 'DIN Light'), cs = Math.min(inner * 0.5, inner * 1.3 / (textWidth(told, 100, face) / 100));
  return (
    <svg width={area.width} height={area.height} aria-hidden data-i={0}><g transform={`translate(${cx},${cy})`}><path d={arc(-Math.PI / 2, Math.PI / 2)} fill={p.backgroundFill ?? '#C8C6C4'} /><path d={arc(-Math.PI / 2, angle(value))} fill={p.fill ?? theme.dataColors[0]} /></g>
      {aimed && <line x1={dir(inner)[0]} y1={dir(inner)[1]} x2={dir(r)[0]} y2={dir(r)[1]} stroke={p.target ?? theme.dataColors[1] ?? INK} strokeWidth="2" />}
      {goal && <Text x={cx + far} y={cy - rise - ts * 0.35} anchor={ta > 0 ? 'start' : 'end'} {...words(t)} text={goal} />}
      {l.show !== false && ends.map((e, k) => <Text key={k} x={cx + (k ? 1 : -1) * (under ? r : r + 5)} y={cy + (under ? 4 + up(ls, l.fontFamily) : 0) - ls * 0.35} anchor={k === +under ? 'end' : 'start'} {...words(l)} text={e} />)}
      {c.show !== false && <Text x={cx} y={cy - inner * 0.1 - cs * 0.35} anchor="middle" size={cs} family={face} color={c.color ?? SOFT} text={told} />}
    </svg>);
}

const Sign = ({ state }) => <svg role="img" aria-label={{ good: 'Good', neutral: 'Neutral', bad: 'Bad' }[state]} width="13" height="18" fill="none" stroke="currentColor" strokeWidth="2" style={{ flex: 'none' }}>
  {state === 'neutral' ? <circle cx="5.5" cy="7.5" r="3.7" fill="currentColor" stroke="none" /> : <path d={state === 'good' ? 'm1 9.2 4 3.8 7.5-7.5' : 'M5.5 3v9M5.5 13.5v2'} />}</svg>;
export function Kpi({ o, data, theme, area }) {
  const at = role(data, 'Indicator')[0], goals = role(data, 'Goal'), trend = role(data, 'TrendLine')[0], points = data.rows.filter(r => typeof r['p' + at] === 'number'), last = points.at(-1) ?? data.rows.at(-1) ?? {};
  const n = pick(o.indicator), g = pick(o.goals), s = pick(o.status), t = pick(o.trendline), value = last['p' + at], goal = goals.length ? last['p' + goals[0]] : undefined, format = data.fields[at]?.format;
  const way = (s.direction ?? 'Positive') === 'Positive' ? 1 : -1, units = n.indicatorDisplayUnits || 1 /* it chooses none by itself */, state = goals.length !== 1 || goal === undefined || goal === null ? 'neutral' : (value - goal) * way > 0 ? 'good' : value === goal ? 'neutral' : 'bad';
  const color = { good: s.goodColor ?? theme.good ?? '#1AAB40', neutral: s.neutralColor ?? theme.neutral ?? '#D9B300', bad: s.badColor ?? theme.bad ?? '#D64554' }[state], size = n.fontSize ? pt(n.fontSize) : Math.min(60, area.height * 0.3), gs = pt(g.fontSize ?? g.goalFontSize ?? 12), d = pick(o.lastDate);
  const x = scaleLinear().domain([0, Math.max(1, points.length - 1)]).range([0, area.width]), all = points.map(r => r['p' + at]), low = Math.min(...all), high = Math.max(...all), y = scaleLinear().domain([low, high > low ? high : low + 1]).range([area.height, 0]);
  const gap = goal ? (value - goal) / Math.abs(goal) : undefined, plus = gap > 0 ? '+' : '', distance = (g.distanceLabel ?? 'Percent').toLowerCase().split(', ').map(k => plus + (k === 'value' ? display(value - goal, { format, units, precision: g.labelPrecision, loose: true }) : display(gap, { format: '#,0.00%' }))).join(', ');
  // Without a goal there is nothing to judge: no colour and no sign. With several ones the value is neutral and no distance is named. The lines are as high as their letters, and the goal stands closer to the value than that: both measured in Desktop.
  const judged = goal !== undefined, face = font(n.fontFamily), goalFace = font(g.fontFamily), lift = Math.max(0.6 * gs, 10.5) - 0.81 * textHeight(gs, goalFace), far = g.showDistance !== false && goals.length === 1 && gap !== undefined && `(${distance})`;
  const aims = judged && [g.showGoal !== false && `${g.goalText ?? 'Goal'}: ${goals.map(k => display(last['p' + k], { format, units, precision: g.labelPrecision, loose: true })).join(', ')}`, far].filter(Boolean).join(' ');
  return (
    <div className="fill" style={{ position: 'relative' }} data-i={data.rows.indexOf(last)}>
      {t.show !== false && trend !== undefined && points.length > 1 && <svg width={area.width} height={area.height} aria-hidden style={{ position: 'absolute' }}><path d={areaShape().x((_, i) => x(i)).y0(area.height).y1(r => y(r['p' + at]))(points)} fill={judged ? color : SOFT} fillOpacity={(t.transparency ?? 20) / 100 /* the other way round in Desktop too */} /></svg>}
      <div style={{ position: 'relative', height: '100%', padding: '0 8px', display: 'flex', flexDirection: 'column', alignItems: { left: 'flex-start', right: 'flex-end' }[n.horizontalAlignment] ?? 'center', justifyContent: { top: 'flex-start', bottom: 'flex-end' }[n.verticalAlignment] ?? 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', fontFamily: face, fontSize: size, fontWeight: n.bold ? 700 : 400, color: n.fontColor ?? (judged ? color : INK), lineHeight: `${textHeight(size, face)}px` }}>{display(value, { format, units, precision: n.indicatorPrecision, loose: true })}{n.showIcon !== false && judged && <Sign state={state} />}</div>
        {aims && <div style={{ position: 'relative', top: lift, whiteSpace: 'nowrap', fontFamily: goalFace, fontSize: gs, lineHeight: `${textHeight(gs, goalFace)}px`, color: g.goalFontColor ?? g.fontColor ?? INK }}>{aims}</div>}
        {trend !== undefined && d.show === true && <div style={{ position: 'relative', top: aims ? lift : 0, fontFamily: font(d.lastDateFontFamily), fontSize: pt(d.fontSize ?? 9), color: d.lastDateFontColor ?? INK }}>{last['t' + trend]}</div>}
      </div>
    </div>);
}

const DAY = 864e5, STEPS = { hour: DAY / 24, day: DAY, week: 7 * DAY, month: 30 * DAY, quarter: 91 * DAY, year: 365 * DAY };
export function Gantt({ o, raw, data, theme, area, ui }) {
  const [shut, setShut] = useState([]); // groups the reader closed
  const get = name => role(data, name)[0], task = get('Task'), group = get('Category'), start = get('StartDate'), end = get('EndDate'), duration = get('Duration'), progress = get('Progress') ?? get('Completion'), legend = get('Legend'), extra = role(data, 'Columns');
  const time = x => typeof x === 'string' ? Date.parse(x) : typeof x === 'number' ? x : null;
  const tasks = data.rows.map((r, i) => { const a = time(r['p' + start]), b = end !== undefined ? time(r['p' + end]) : a !== null && duration !== undefined ? a + (r['p' + duration] ?? 0) * DAY : a; return { r, i, a, b }; });
  // With a category every group has a row of its own, with the values of the whole group.
  const groups = group === undefined ? [] : [...new Set(data.rows.map(r => r['p' + group]))].map(v => ({ v, r: data.levels?.[0]?.rows.find(r => r['p' + group] === v) ?? data.rows.find(r => r['p' + group] === v) }));
  if (groups.length) { const at = places(data.rows, group); groups.sort((x, y) => at.get(x.v) - at.get(y.v)); }
  const rows = group === undefined ? tasks : groups.flatMap(g => [{ head: true, ...g }, ...(shut.includes(g.v) ? [] : tasks.filter(t => t.r['p' + group] === g.v))]);
  const dates = tasks.some(x => typeof x.r['p' + start] === 'string'), known = tasks.filter(x => x.a !== null);
  const axis = pick(o.axis), tick = pick(o.axisTick), panel = pick(o.columnPanel), head = pick(o.columnHeaders), cell = pick(o.columnValue), line = pick(o.row), bar = pick(o.bar), stone = pick(o.milestone);
  const width = panel.width ?? Math.min(area.width - 100, 200 * (1 + extra.length)), ts = pt(tick.fontSize ?? 12), hs = pt(head.fontSize ?? 12), top = (axis.position ?? 'top') === 'top', tall = size => Math.ceil(size * 1.36);
  const heads = width > 0 && head.show !== false ? tall(hs) + (head.paddingTop ?? 4) + (head.paddingBottom ?? 4) : 0, ticksRoom = tick.show === false ? 0 : ts * lineHeight + 8, above = Math.max(heads, top ? ticksRoom : 0), below = top ? 0 : ticksRoom;
  const cs = pt(cell.fontSize ?? 12), thick = bar.height ?? 16, place = Math.max(0, area.height - above - below), step = Math.max(thick + 6, tall(cs) + (cell.paddingTop ?? 4) + (cell.paddingBottom ?? 4), Math.min(rows.length ? place / rows.length : 0, thick * 1.4)), height = step * rows.length, scrolls = height > place + 0.5;
  const low = Math.min(...known.map(x => x.a)), high = Math.max(...known.map(x => x.b ?? x.a)), chart = Math.max(10, area.width - width), scale = (dates ? scaleUtc() : scaleLinear()).domain(high > low ? [low, high] : [low || 0, (low || 0) + 1]).range([width + 10, width + chart - (scrolls ? 15 : 10)]);
  const columns = [task, ...extra].filter(i => i !== undefined), usual = head.defaultColumnWidth ?? (panel.width === undefined ? width / columns.length : 80), each = columns.map((c, k) => k ? (width - Math.max(usual, width - usual * extra.length)) / Math.max(1, extra.length) : extra.length ? Math.max(usual, width - usual * extra.length) : width);
  const perDay = chart / ((high - low) || 1) * DAY, unit = STEPS[axis.primaryUnit] ?? 0, every = dates && unit ? Math.max(1, Math.ceil(unit * 1 / ((high - low) / chart) >= 6 ? 1 : 6 / (unit / ((high - low) / chart)))) : 1;
  const auto = dates && !unit && known.length > 0; // no unit set: the name of every month, or of every year when the months are too narrow
  const spans = auto ? periods(low, high, perDay * 30 >= 60) : [];
  const grid = auto ? spans.slice(1).map(s => s.from) : dates && axis.primaryUnit === 'year' ? years(low, high, every) : scale.ticks(Math.max(2, chart / 80)), labelled = auto || dates && unit && unit * chart / ((high - low) || 1) < 30 ? [] : scale.ticks(Math.max(2, chart / 80)); // no labels where they do not fit their unit
  const hue = legend === undefined ? () => 0 : hues(theme, data.fields[legend].label, data.rows.map(r => r['p' + legend]));
  const left = each.map((_, k) => each.slice(0, k).reduce((s, w) => s + w, 0) + 5), toggle = v => setShut(shut.includes(v) ? shut.filter(x => x !== v) : [...shut, v]);
  const ticks = y => tick.show !== false && <>
    {labelled.map((t, i) => <Text key={i} x={scale(t)} y={y} anchor="middle" size={ts} family={font(tick.fontFamily)} color={tick.color ?? INK} text={dates ? scale.tickFormat(Math.max(2, chart / 80))(t) : display(+t, { units: 1 })} />)}
    {spans.map((s, i) => { const x1 = i ? scale(s.from) : width, x2 = i < spans.length - 1 ? scale(s.to) : area.width; return x2 - x1 > textWidth(s.name, ts, font(tick.fontFamily)) && <Text key={i} x={(x1 + x2) / 2} y={y} anchor="middle" size={ts} family={font(tick.fontFamily)} color={tick.color ?? INK} text={s.name} />; })}</>;
  return (
    <div className="fill" style={{ display: 'flex', flexDirection: 'column' }}>
      {above > 0 && <svg width={area.width} height={above} aria-hidden style={{ display: 'block', flex: 'none' }}>
        {heads > 0 && columns.map((c, k) => <Text key={c} x={left[k]} y={(head.paddingTop ?? 4) + tall(hs) / 2} size={hs} family={font(head.fontFamily)} color={head.color ?? INK} bold={head.bold} text={shorten(data.fields[c].label, each[k] - 8, hs, font(head.fontFamily))} />)}
        {top && ticks(above - 4 - ts * 0.6)}</svg>}
      <div className={scrolls ? 'scroll' : undefined} style={{ flex: '1 1 0', minHeight: 0 }}><svg width={area.width} height={Math.max(place, height)} style={{ display: 'block' }}>
        {rows.map((q, n) => q.head && <g key={n} role="button" tabIndex={0} aria-expanded={!shut.includes(q.v)} aria-label={q.r['t' + group] || '(Blank)'} style={{ cursor: 'pointer' }} onClick={e => { e.stopPropagation(); toggle(q.v); }} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(q.v); } }}>
          <rect x={0} y={n * step} width={area.width} height={step} fill={alpha(theme.dataColors[0], 90)} /><path d={`M7,${(n + 0.5) * step - 2.5}l4.5,4.5l4.5,-4.5`} transform={shut.includes(q.v) ? `rotate(-90 11.5 ${(n + 0.5) * step})` : undefined} fill="none" stroke="#605E5C" /></g>)}
        {axis.gridlineShow !== false && chart > 20 && grid.map((t, i) => <line key={i} x1={scale(t)} x2={scale(t)} y1={0} y2={Math.max(place, height)} stroke={axis.gridlineColor ?? '#E6E6E6'} />)}
        {width > 0 && columns.map((c, k) => <g key={c} style={{ pointerEvents: 'none' }}>{rows.map((q, n) => {
          const indent = k ? 0 : q.head ? 15 : group === undefined ? 14 : 31, text = q.head && !k ? q.r['t' + group] : q.r['t' + c]; // the names leave room for the arrow that opens a group
          return <Text key={n} x={left[k] + indent} y={(n + 0.5) * step} size={cs} family={font(cell.fontFamily)} color={cell.color ?? INK} text={shorten(text || (k ? '' : '(Blank)'), each[k] - 8 - indent, cs, font(cell.fontFamily))} title={text} />;
        })}</g>)}
        {line.dividerShow === true && rows.map((_, n) => <line key={n} x1={0} x2={area.width} y1={(n + 1) * step} y2={(n + 1) * step} stroke={line.dividerColor ?? '#E6E6E6'} />)}
        {rows.map(({ head, r, i, a, b }, n) => {
          if (head || a === null) return null;
          const own = pick(raw.bar, undefined, { row: r, data }), p = pick(raw.progress, undefined, { row: r, data }), l = pick(raw.labels, undefined, { row: r, data });
          const middle = (n + 0.5) * step, x = scale(a), base = (own.customizeColor !== false && own.color) || theme.dataColors[hue(r['p' + legend]) % theme.dataColors.length];
          // A task without an end is a milestone.
          if (b === null) return stone.show !== false && <path key={n} d={`M${x},${middle - 6}l6,6l-6,6l-6,-6Z`} fill={alpha(base, own.transparency)} opacity={ui.isOn(i) ? undefined : 0.4} data-i={i} />;
          const w = Math.max(2, scale(b) - x), y = middle - thick / 2;
          const share = progress === undefined ? 0 : Math.max(0, Math.min(1, (r['p' + progress] ?? 0) > 1 ? r['p' + progress] / 100 : r['p' + progress] ?? 0)), ph = thick * (p.relativeHeight ?? 100) / 100, ls = pt(l.fontSize ?? 9);
          const text = l.field ?? (progress !== undefined ? r['t' + progress] : r['t' + task]), where = l.position ?? 'InsideBase', inside = /Inside/.test(where), round = Math.min(own.cornerRadius ?? 2, thick / 2);
          return <g key={n} opacity={ui.isOn(i) ? undefined : 0.4}>
            <rect x={x} y={y} width={w} height={thick} rx={round} fill={alpha(base, own.transparency)} stroke={own.borderShow ? own.borderColor : undefined} strokeWidth={own.borderWidth} data-i={i} />
            {p.show !== false && share > 0 && <rect x={x} y={y + (thick - ph) / 2} width={Math.max(Math.min(ph, w), w * share)} height={ph} rx={Math.min(p.cornerRadius ?? round, ph / 2)} fill={(p.customizeColor !== false && p.color) ? alpha(p.color, p.transparency) : '#FFFFFF4D'} stroke={p.borderShow ? p.borderColor : undefined} style={{ pointerEvents: 'none' }} />}
            {l.show === true && text !== undefined && text !== '' && <Text x={inside ? (where === 'InsideEnd' ? x + w - 6 : where === 'InsideCenter' ? x + w / 2 : x + 8) : x + w + 6} anchor={where === 'InsideEnd' ? 'end' : where === 'InsideCenter' ? 'middle' : 'start'} y={y + thick / 2} size={ls} family={font(l.fontFamily)} color={l.color ?? (inside ? contrast(base) : INK)} text={inside ? shorten(String(text), w - 10, ls, font(l.fontFamily)) : String(text)} />}
          </g>;
        })}
      </svg></div>
      {below > 0 && <svg width={area.width} height={below} aria-hidden style={{ display: 'block', flex: 'none' }}>{ticks(below - ts * 0.7)}</svg>}
    </div>);
}
// The months or years between two moments, cut off at both.
function periods(low, high, months) {
  const out = [], d = new Date(low);
  for (let y = d.getUTCFullYear(), m = months ? d.getUTCMonth() : 0; Date.UTC(y, m) <= high && out.length < 200; months ? m++ : y++) {
    const from = new Date(Date.UTC(y, m)), to = new Date(months ? Date.UTC(y, m + 1) : Date.UTC(y + 1, 0));
    out.push({ from, to, name: months ? from.toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : String(from.getUTCFullYear()) });
  }
  return out;
}
function years(low, high, every) {
  const out = [];
  for (let y = new Date(low).getUTCFullYear(); Date.UTC(y, 0) <= high && out.length < 500; y += every) if (Date.UTC(y, 0) >= low) out.push(new Date(Date.UTC(y, 0)));
  return out;
}
