'use client';
// The decomposition tree, as Power BI Desktop draws it and as it works there. Its rules are in tree.js.
import { useLayoutEffect, useRef, useState } from 'react';
import { cutNote, display, font, pick, pt, same, shorten } from './style.js';
import { barOf, layout, open, remove, resolve, split, start, swap } from './tree.js';

const GREY = '#BDBDBD', SOFT = '#616161';
// The text a little into the paper: Desktop mixes 8% of the text colour into the background for empty bars and lines.
const pale = (front, back) => '#' + [1, 3, 5].map(i => Math.floor(parseInt(back.slice(i, i + 2), 16) * 0.92 + parseInt(front.slice(i, i + 2), 16) * 0.08).toString(16).padStart(2, '0')).join('');
const button = (label, press) => ({ role: 'button', tabIndex: 0, 'aria-label': label, style: { cursor: 'pointer' }, onClick: e => { e.stopPropagation(); press(e.currentTarget); }, onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); press(e.currentTarget); } } });

export function Tree({ v, o, raw, data, ui, theme, area }) {
  const value = data.fields.findIndex(f => f.role === 'Analyze'), fields = data.fields.flatMap((f, i) => f.role === 'ExplainBy' ? [i] : []), measure = data.fields[value], number = r => r['p' + value];
  const [state, setState] = useState(() => ui.memo['tree ' + v.id] ?? { ...v.tree, starts: {} }), box = useRef(null), drag = useRef(null), level = ui.useLevels();
  const change = next => { ui.memo['tree ' + v.id] = next; setState(next); ui.menu(null); if (ui.chosen) ui.select(v.id, []); };
  const tree = pick(o.tree), bars = pick(o.dataBars), names = pick(o.categoryLabels), numbers = pick(o.dataLabels), title = pick(o.levelHeader), analysis = pick(o.analysis);
  const look = (g, part, size) => ({ fontFamily: font(g[part + 'FontFamily'] ?? theme.text.label?.fontFace), fontSize: pt(g[part + 'FontSize'] ?? size), fontWeight: g[part + 'Bold'] ? 700 : 400, fontStyle: g[part + 'Italic'] ? 'italic' : undefined, textDecoration: g[part + 'Underline'] ? 'underline' : undefined });
  const name = look(names, 'categoryLabel', 9), figure = look(numbers, 'dataLabel', 9), head = look(title, 'levelTitle', 12), sub = look(title, 'levelSubtitle', 9), subtitles = title.showSubtitles !== false;
  const at = layout({ height: area.height, density: tree.density, percent: bars.dataBarWidthPercent, names: name.fontSize, values: figure.fontSize, subtitles, subtitle: sub.fontSize, responsive: tree.responsiveLayout !== false, most: tree.barsPerLevel });
  const front = theme.foreground ?? '#252423', back = theme.background ?? '#FFFFFF', accent = tree.accentColor ?? theme.dataColors[0], faint = pale(front, back), line = tree.connectorDefaultColor ?? faint, text = names.categoryLabelFontColor ?? front;

  let error, cut;
  const { levels } = state, { shown, busy } = state.folded ? { shown: [] } : resolve(state, fields, { rowsOf: (field, point) => { const answer = level({ open: [field], ...(Object.keys(point).length && { point }) }); error ??= answer.error; if (answer.more || answer.lost) cut = answer; return answer.error ? [] : answer.rows; }, number, relative: analysis.aiMode === 'relative' });
  const used = new Set([...levels.map(l => l.field), ...shown.map(l => l.field)]), free = fields.filter(f => !used.has(f)), said = r => {
    const from = ui.marked ? r.part : r;
    return !from ? '' : numbers.dataLabelDisplayUnits === undefined && numbers.dataLabelPrecision === undefined ? from['t' + value] : display(from['p' + value], { format: from['f' + value] ?? measure.format, units: numbers.dataLabelDisplayUnits ?? 1, precision: numbers.dataLabelPrecision });
  };
  const choose = (at, items) => { const b = at.getBoundingClientRect(); ui.menu({ x: b.left + b.width / 2, y: b.top + b.height / 2, items }); };
  const ways = (k, picked) => [...(analysis.aiEnabled !== false ? [['High value', () => change(split(state, k, picked, { ai: 'high' }))], ['Low value', () => change(split(state, k, picked, { ai: 'low' }))], null] : []), ...free.map(f => [data.fields[f].label, () => change(split(state, k, picked, { field: f }))])];

  // Every bar: its place, its row, and what a click does. The first is the total.
  const chosen = ui.chosen, x = k => 25 + (k + 1) * at.column, nodes = [], links = [], arrows = [], total = data.rows[0] ?? {};
  nodes.push({ key: 'root', x: x(-1), y: at.root, row: total, all: [number(total)], text: measure.label, on: levels.length > 0 && !state.folded, lit: true, k: -1, press: () => levels.length && change({ ...state, folded: !state.folded, path: [] }), point: {}, lines: [] });
  let from = nodes[0];
  for (const [k, now] of shown.entries()) {
    const { field, rows, found, point } = now, last = k === levels.length - 1, here = k + ':' + JSON.stringify(point), first = state.starts[here] ?? start(rows.length, at.rows, Math.max(0, now.at, found)), all = rows.flatMap(r => [number(r), r.part && number(r.part)]).filter(n => typeof n === 'number');
    const to = { topNode: number(total), parentNode: number(from.row) }[bars.dataBarScalingType], top = at.first(rows.length), shift = by => { const next = { ...state, starts: { ...state.starts, [here]: first + by } }; ui.memo['tree ' + v.id] = next; setState(next); };
    let next = null;
    rows.forEach((row, i) => {
      const own = row['p' + field], picked = { field, value: own }, mine = { ...point, [field]: own }, whole = chosen && Object.keys(chosen).length === Object.keys(mine).length && Object.entries(mine).every(([f, q]) => same(chosen[f], q));
      const lit = !!chosen && Object.entries(mine).every(([f, q]) => f in chosen && same(chosen[f], q)), on = i === now.at || lit || last && i === found;
      const node = { key: k + ':' + JSON.stringify(mine), x: x(k), y: top + (i - first) * at.step, row, all, to, text: row['t' + field] || '(Blank)', on, lit, k, picked, point: mine, lines: [[data.fields[field].label, row['t' + field] || '(Blank)']], label: data.fields[field].label, plus: last && free.length > 0,
        // A click on another branch opens it. A click on the open branch, or on a bar of the last level, filters the page; a second one ends that.
        press: () => !last && i !== now.at ? change({ ...open(state, k, picked), starts: { ...state.starts, [here]: first } }) : !last && tree.defaultClickAction === 'toggle' ? change({ ...state, path: state.path.slice(0, k) }) : (ui.menu(null), ui.select(v.id, whole ? [] : [mine])) };
      if (i === now.at) next = node;
      if (i < first || i >= first + at.rows) return;
      nodes.push(node);
      links.push({ key: node.key, on, lit, dash: on && i === found, d: (([x0, y0, x1, y1]) => `M${x0},${y0} C${tree.connectorType === 'round' ? x0 : (x0 + x1) / 2},${y0} ${(x0 + x1) / 2},${y1} ${x1},${y1}`)([from.x + at.bar - 1, from.y + 5, node.x, node.y + 5]) });
    });
    const middle = x(k) + at.bar / 2, bottom = top + (Math.min(rows.length, at.rows) - 1) * at.step;
    if (first > 0) arrows.push({ key: k + 'up', x: middle, y: top - 22.5, up: true, press: () => shift(-1) });
    if (first + at.rows < rows.length) arrows.push({ key: k + 'down', x: middle, y: bottom + at.nameY + at.valueY + 24.5, press: () => shift(1) });
    from = next;
  }
  const lowest = Math.max(...nodes.map(n => n.y)) + 75, wide = Math.max(area.width, (levels.length + 1) * at.column + 50), high = lowest > area.height + 5 ? lowest : area.height;
  useLayoutEffect(() => { if (box.current && high > area.height) box.current.scrollTop = 5; }, [high > area.height]);
  const colors = row => pick(raw.dataBars, undefined, { data: { ...data, rows: [row] }, row }), spots = ui.spots;
  spots.clear();
  for (const n of nodes) spots.set(n.key, { point: n.point, lines: [...n.lines, [measure.label, n.row['t' + value]], ...(n.row.part ? [['Highlighted', n.row.part['t' + value]]] : []), ...data.fields.flatMap((f, i) => f.role === 'Tooltips' ? [[f.label, n.row['t' + i]]] : [])] });

  const pull = e => {
    if (e.pointerType !== 'mouse' || e.button) return;
    const node = box.current, scale = node.getBoundingClientRect().width / node.offsetWidth || 1, begin = [e.clientX, e.clientY, node.scrollLeft, node.scrollTop];
    drag.current = null;
    const move = m => { if (Math.hypot(m.clientX - begin[0], m.clientY - begin[1]) > 3) drag.current = true; if (drag.current) { node.scrollLeft = begin[2] - (m.clientX - begin[0]) / scale; node.scrollTop = begin[3] - (m.clientY - begin[1]) / scale; } };
    const end = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', end); };
    addEventListener('pointermove', move); addEventListener('pointerup', end);
  };
  return (
    <div ref={box} className="tree" style={{ scrollPaddingTop: at.head }} aria-busy={busy || undefined} onPointerDown={pull} onClickCapture={e => { if (drag.current) { e.stopPropagation(); drag.current = null; } }}>
      <div style={{ position: 'relative', width: wide, height: high }}>
        <div className="tree-head" style={{ height: at.head, background: title.levelHeaderBackgroundColor ?? back }}><svg width={wide} height={at.head}>
          {levels.map((level, k) => {
            const now = shown[k], field = now?.field ?? level.field, label = field === undefined ? level.ai === 'low' ? 'Low value' : 'High value' : data.fields[field].label, opened = now && now.at >= 0 ? now.rows[now.at]['t' + field] || '(Blank)' : '', others = free;
            const advice = now?.found >= 0 && (now.at >= 0 && now.at !== now.found ? `The recommended ${label} isn't currently selected.` : `${measure.label} is ${analysis.aiMode === 'relative' ? 'noticeably ' : ''}${level.ai === 'low' ? analysis.aiMode === 'relative' ? 'low' : 'lowest' : analysis.aiMode === 'relative' ? 'high' : 'highest'} when ${label} is ${now.rows[now.found]['t' + field] || '(Blank)'}`);
            return <g key={k} transform={`translate(${x(k)},25)`}>
              {level.locked ? <g stroke={accent} fill="none" strokeWidth="1.1"><title>Level locked</title><rect x="-17" y="-5" width="10" height="7.500" rx="1" /><path d="M-15,-5v-2.500a3,3 0 0 1 6,0v2.500" /></g>
                : level.ai && <g stroke={accent} fill="none" strokeWidth="1.1"><title>{advice || label}</title><rect x="-18" y="-12" width="14" height="18" fill="transparent" stroke="none" /><path d="M-13.500,0v-1.500c0,-1.500 -2.500,-2.500 -2.500,-5a4,4 0 0 1 8,0c0,2.500 -2.500,3.500 -2.500,5v1.500zM-13,2.300h3" /></g>}
              <text {...(!level.locked && others.length ? button(`${label}, choose another field`, el => { const b = el.getBoundingClientRect(); ui.menu({ x: b.left, y: b.bottom + 6, items: others.map(f => [data.fields[f].label, () => change(swap(state, k, f))]) }); }) : {})} fill={title.levelTitleFontColor ?? front} style={{ ...head, cursor: !level.locked && others.length ? 'pointer' : undefined }}><title>{label}</title>{shorten(label, at.bar - 11, head.fontSize, head.fontFamily) || '…'}</text>
              {!level.locked && <text x={at.bar - 11} y="2" fontSize="20" fill={GREY} {...button(`Remove ${label}`, () => change(remove(state, k)))}><title>Remove level</title>×</text>}
              {subtitles && opened && <text y={22 + Math.round(sub.fontSize - 12)} fill={title.levelSubtitleFontColor ?? SOFT} style={sub}><title>{opened}</title>{shorten(opened, at.bar, sub.fontSize, sub.fontFamily) || '…'}</text>}
              <rect y="5" width={at.bar} height="2" fill={accent} />
            </g>;
          })}
        </svg></div>
        <svg width={wide} height={high} style={{ position: 'absolute', left: 0, top: 0 }}>
          {links.map(l => <path key={l.key} d={l.d} fill="none" stroke={l.on ? accent : line} strokeWidth={l.on ? 1.5 : 1} strokeDasharray={l.dash ? 2 : undefined} opacity={chosen && !l.lit ? 0.4 : 1} />)}
          {nodes.map(n => {
            const own = colors(n.row), color = number(n.row) < 0 ? own.negativeBarColor ?? own.positiveBarColor ?? theme.dataColors[0] : own.positiveBarColor ?? theme.dataColors[0], bar = barOf(number(n.row), n.all, at.bar, n.to), part = ui.marked && barOf(n.row.part ? number(n.row.part) : 0, n.all, at.bar, n.to), say = said(n.row);
            return <g key={n.key} data-k={n.key} transform={`translate(${n.x},${n.y})`} opacity={chosen && !n.lit ? 0.4 : 1} {...button(`${n.on ? 'Selected path. ' : ''}${n.label ? n.label + ' ' : ''}${n.text}${n.k < 0 ? ' ' : `. ${measure.label} `}${say}.`, n.press)}>
              <rect width={at.bar} height="10" fill={bars.dataBarBackgroundColor ?? faint} stroke={n.on ? '#C7C7C7' : undefined} />
              <rect x={bar.x} width={bar.width} height="10" fill={color} opacity={ui.marked ? 0.4 : 1} />
              {part && <rect x={part.x} width={part.width} height="10" fill={color} />}
              {bar.middle && <rect x={at.bar / 2} y="-2" width="1" height="14" fill={SOFT} />}
              <text x="5" y={at.nameY} fill={text} style={{ ...name, ...(n.on && { fontWeight: 700 }) }}>{shorten(n.text, at.bar, name.fontSize, name.fontFamily) || '…'}</text>
              <text x="5" y={at.nameY + at.valueY} fill={numbers.dataLabelFontColor ?? SOFT} style={figure}>{say && (shorten(say, at.bar, figure.fontSize, figure.fontFamily) || '…')}</text>
              <rect width={at.bar} height="38" fill="transparent" />
            </g>;
          })}
          {nodes.filter(n => n.plus || n.k < 0 && !levels.length && free.length).map(n => <text key={n.key} x={n.x + at.bar + 5} y={n.y + 10} fontSize="20" fill={GREY} {...button(`Split ${n.text} further`, el => choose(el, ways(n.k, n.picked)))}><title>Choose how to split your data</title>+</text>)}
          {arrows.map(a => <g key={a.key} transform={`translate(${a.x},${a.y})`} {...button(a.up ? 'Scroll up' : 'Scroll down', a.press)}><title>{a.up ? 'Scroll up' : 'Scroll down'}</title><rect x="-10" y="-8" width="20" height="16" fill="transparent" /><path d={a.up ? 'M-7,3.500 0,-3.500 7,3.500' : 'M-7,-3.500 0,3.500 7,-3.500'} fill="none" stroke={GREY} strokeWidth="1.800" /></g>)}
        </svg>
        {error ? <p role="alert" style={{ position: 'absolute', left: 25, top: at.head, margin: 0 }}>{error}</p> : cut && <p className="cut" style={{ position: 'absolute', left: 25, top: at.head }}>{cutNote(cut)}</p>}
      </div>
    </div>);
}
