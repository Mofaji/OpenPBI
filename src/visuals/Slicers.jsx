'use client';
// All slicers. A choice is a list of rows [[value, ...]], a range { from, to } or a text { contains }.
import { useEffect, useRef, useState } from 'react';
import { above, branches, day, dayEnd, dayStart, dayText, period, toggle } from './choice.js';
import { arrange, contrast, cutNote, display, font, HORIZONTAL, INK, pick, pt, radius, resource, SOFT, surface, words } from './style.js';

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const useItems = data => { const at = data.fields.flatMap((f, i) => f.role === 'Values' && !f.closed ? [i] : []); return data.rows.map(r => { const texts = at.map(i => r['t' + i] || '(Blank)'); return { r, value: at.map(i => r['p' + i]), texts, text: texts.join(' › ') }; }); };

// The letters of a part: what the report says, or else the text class of the theme that Desktop uses for it.
const letters = (s, of) => ({ fontFamily: font(s.fontFamily ?? of?.fontFace), fontSize: pt(s.textSize ?? s.fontSize ?? of?.fontSize ?? 10) });

// Click = choose one. With multi-select allowed, Ctrl+click adds or removes, as in Power BI.
function choose(value, chosen, { singleSelect, strictSingleSelect } = {}, add) {
  const on = chosen.some(c => same(c, value));
  if (strictSingleSelect) return [value];
  if (singleSelect === true || (singleSelect === undefined && !add) || (singleSelect === false && !add)) return on && chosen.length === 1 ? [] : [value];
  return on ? chosen.filter(c => !same(c, value)) : [...chosen, value];
}

export function ButtonSlicer({ o, raw, data, chosen, onSelect, area, report, theme }) {
  const [over, setOver] = useState({}), items = useItems(data), list = Array.isArray(chosen) ? chosen : [];
  const layout = pick(o.layout), shape = pick(o.shapeCustomRectangle), label = data.fields.findIndex(f => f.role === 'Label'), grid = !layout.orientation, most = layout.maxTiles ?? 9;
  const places = arrange(items.length, layout.orientation ?? 0, grid ? layout.columnCount ?? 3 : most, grid ? layout.rowCount ?? 3 : most, layout.cellPadding ?? 8, area);
  const outline = l => l.lineColor && l.weight === undefined ? { weight: 1, ...l } : l;
  const fixed = layout.showFixedSize === true && layout.fixedWidth && layout.fixedHeight, w = fixed ? layout.fixedWidth : places.w, h = fixed ? layout.fixedHeight : places.h;
  return (
    <div className="fill" role="group" style={{ ...places.style, ...(fixed && { gridTemplateColumns: `repeat(${places.columns}, ${w}px)`, gridAutoRows: `${h}px` }) }}>
      {items.map(({ r, value, text }, i) => {
        const on = list.some(c => same(c, value)), state = on ? 'selected' : over[i] ?? 'default', set = s => () => setOver({ [i]: s }), at = { row: r, data };
        const ink = pick(raw.fillCustom, state, at).fillColor, words_ = { fontFamily: theme.text.title?.fontFace, horizontalAlignment: theme.classic ? 'left' : 'center', ...pick(raw.value, state, at), ...(on && !(raw.value ?? []).some(e => e.id === 'selected' && e.fontColor) && { fontColor: contrast(ink) }) }, l = pick(raw.label, state, at), padding = pick(raw.padding, state, at), image = pick(raw.image, state, at), url = image.show !== false && resource(report, image.image?.image?.url ?? image.image ?? image.imageData), accent = pick(raw.accentBar, state, at);
        return <button type="button" key={i} aria-pressed={on} aria-label={text} onClick={e => onSelect(choose(value, list, pick(o.selection), e.ctrlKey || e.metaKey))}
          onPointerEnter={set('hover')} onPointerLeave={set('default')} onPointerDown={set('press')} onPointerUp={set('hover')}
          style={{ ...words(words_), justifyContent: 'center', ...surface(pick(raw.fillCustom, state, at), outline(pick(raw.outline, state, at))), borderRadius: radius(shape, w, h), position: 'relative', overflow: 'hidden', whiteSpace: 'pre-wrap', gap: url ? image.padding ?? 6 : 0, flexDirection: image.position === 'Left' ? 'row' : image.position === 'Right' ? 'row-reverse' : 'column', alignItems: url && /^(Left|Right)$/.test(image.position) ? 'center' : HORIZONTAL[words_.horizontalAlignment] ?? 'center',
            padding: padding.paddingSelection === 'Custom' ? [padding.topMargin, padding.rightMargin, padding.bottomMargin, padding.leftMargin].map(n => Math.min(n ?? 0, h / 4) + 'px').join(' ') : theme.classic ? '0 12px' : 0 }}>
          {url && <img src={url} alt="" style={{ flex: words_.show === false ? 1 : 'none', minHeight: 0, maxWidth: '100%', objectFit: 'contain', ...(words_.show === false ? { width: '100%', height: '100%' } : image.position === 'Left' || image.position === 'Right' ? { width: `${image.imageAreaSize ?? 20}%`, maxHeight: '100%' } : { height: `${image.imageAreaSize ?? 40}%` }) }} />}
          {words_.show !== false && <span style={{ flex: words_.horizontalAlignment === 'left' && url ? 1 : undefined }}>{text}</span>}
          {label >= 0 && l.show !== false && <span style={{ order: l.position === 'aboveValue' ? -1 : undefined, fontFamily: font(l.fontFamily), fontSize: pt(l.fontSize ?? 9), color: l.fontColor, fontWeight: l.bold ? 700 : 400 }}>{r['t' + label]}</span>}
          {accent.show === true && <i style={{ position: 'absolute', background: accent.color, ...(accent.position === 'Bottom' ? { left: 0, right: 0, bottom: 0, height: accent.width ?? 2 } : { left: 0, top: 0, bottom: 0, width: accent.width ?? 2 }) }} />}
        </button>;
      })}
    </div>);
}

const Header = ({ o, data, theme }) => {
  const h = pick(o.header), title = theme.text.title;
  return h.show !== false && <div style={{ flex: 'none', ...letters(h, title), lineHeight: 'normal', color: h.fontColor ?? title?.color ?? INK, background: h.background, fontWeight: h.bold ? 700 : 400, padding: '0 4px 2px 8px' }}>{h.text ?? data.fields.find(f => f.role === 'Values')?.label}</div>;
};

// Tiles in a grid that is filled downwards; the arrows bring the others into view.
// ponytail: 68 by 50 pixels is the least size measured in Desktop with short texts; it may depend on the longest text.
function Tiles({ count, width, height, children, ...rest }) {
  const box = useRef(null), [more, setMore] = useState([false, false]), columns = Math.ceil(count / Math.max(1, Math.floor(height / 50))), lines = Math.ceil(count / columns) || 1, shown = Math.max(1, Math.min(columns, Math.floor((width - 40) / 68)));
  const look = () => { const e = box.current; setMore([e.scrollLeft > 1, e.scrollLeft + e.clientWidth < e.scrollWidth - 2]); };
  useEffect(look, [count, shown]);
  const turn = side => more[side > 0 ? 1 : 0] && <button type="button" className={'bare turn' + (side < 0 ? ' back' : '')} aria-label={side > 0 ? 'Next' : 'Previous'} onClick={() => box.current.scrollBy({ left: side * box.current.clientWidth })}><svg aria-hidden width="9" height="16" viewBox="0 0 9 16" fill="none" stroke="currentColor"><path d={side > 0 ? 'm.5.5 7.5 7.5-7.5 7.5' : 'M8.5.5 1 8l7.5 7.5'} /></svg></button>;
  return <>{turn(-1)}<div {...rest} ref={box} className="tiles" onScroll={look} style={{ ...rest.style, '--shown': shown, '--lines': lines }}>{children}</div>{turn(1)}</>;
}

const Lens = () => <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M7 2a5 5 0 1 0 0 10A5 5 0 0 0 7 2ZM10.6 10.6 14 14" /></svg>;

function Choices({ items, list, o, onSelect, name, tiles, width, height, panel, modern, theme, note }) {
  const [find, setFind] = useState(''), [open, setOpen] = useState(() => new Set()), rule = pick(o.selection), single = rule.strictSingleSelect === true || rule.singleSelect !== false, shown = find ? items.filter(i => i.text.toLowerCase().includes(find.toLowerCase())) : items;
  const s = modern ? { padding: 6, ...pick(o.items), ...pick(o.value, 'default') } : pick(o.items), { title, lightLabel, largeLightLabel } = theme.text, of = modern ? { fontSize: title?.fontSize } : tiles ? lightLabel : largeLightLabel;
  const look = on => ({ ...(!tiles && { padding: `${s.padding ?? 4}px 8px` }), lineHeight: 'normal', ...letters(s, of), color: s.fontColor ?? (tiles ? of?.color ?? SOFT : theme.foreground ?? INK), fontWeight: s.bold ? 700 : undefined, background: tiles ? on ? s.selectedColor ?? '#333333' : s.background ?? theme.background : s.background, ...(tiles && s.outlineStyle < 2 && { borderColor: `${s.outlineStyle ? 'var(--outline, #605e5c)' : 'transparent'} transparent transparent` }) }); // outline 0: none, 1: a line on top
  const Box = tiles ? Tiles : 'div', levels = !tiles && items[0]?.value.length > 1, rows = items.map(i => i.value), isOpen = path => !!find || open.has(JSON.stringify(path));
  const flip = path => setOpen(set => { const next = new Set(set), k = JSON.stringify(path); if (!next.delete(k)) next.add(k); return next; });
  // A row of a list with one level goes through the same rules as one with several.
  const lines = levels ? branches(shown, isOpen) : shown.map(i => ({ path: i.value, text: i.text }));
  // ponytail: a list that the server cut off has no "all", because its last values are not known here.
  const everything = rows.length > 0 && rows.every(r => list.some(c => above(c, r)));
  return <>
    {(pick(o.general).selfFilterEnabled === true || panel && items.length > 20) && <label className="search" style={{ ...letters(s, of), color: s.fontColor }}><Lens /><input type="search" placeholder="Search" aria-label="Search the list" value={find} onChange={e => setFind(e.target.value)} /></label>}
    <Box role={single ? 'radiogroup' : 'group'} aria-label={name} {...(tiles ? { count: shown.length, width, height, style: { '--outline': pick(o.general).outlineColor } } : { className: 'choices' + (modern ? ' modern' : '') + (single && (modern || rule.strictSingleSelect) ? ' round' : '') /* square marks also where only one value can be chosen, as in Desktop */ })}>
      {rule.selectAllCheckboxEnabled === true && !single && !note && <label style={{ ...look(false), ...(levels && { marginLeft: 22 }) }}><input type="checkbox" checked={everything} onChange={() => onSelect(everything ? [] : [...new Map(rows.map(r => [JSON.stringify(r[0]), [r[0]]])).values()])} /><span>Select all</span></label>}
      {lines.map(({ path, text, more }, i) => { const on = list.some(c => above(c, path)), some = !on && list.some(c => above(path, c)), at = (path.length - 1) * (s.steppedLayoutIndentation ?? 12); return (
        <label key={levels ? JSON.stringify(path) : i} style={{ ...look(on), ...(tiles && on && { color: '#fff' }), ...(levels && { marginLeft: at + (more ? 0 : 22) }) }} className={on ? 'on' : undefined}>
          <input type={single ? 'radio' : 'checkbox'} name={single ? name : undefined} checked={on} data-some={some || undefined} onChange={() => onSelect(rule.strictSingleSelect ? [path] : toggle(list, path, rows, single))} onClick={() => { if (single && on && !rule.strictSingleSelect) onSelect([]); }} /><span>{text}</span>
          {/* After the box, because a click on the text of a label goes to the first control in it. */}
          {more && <button type="button" className="bare branch" aria-expanded={isOpen(path)} aria-label={`${isOpen(path) ? 'Close' : 'Open'} ${text}`} onClick={e => { e.preventDefault(); flip(path); }}><svg aria-hidden width="7" height="12" viewBox="0 0 7 12" fill="none" stroke="currentColor" strokeWidth="1.1"><path d="m1 1 5 5-5 5" /></svg></button>}</label>); })}
    </Box>{note && <p className="cut">{note}</p>}</>;
}

export function Slicer({ v, o, data, chosen, onSelect, alt, raise, area, theme }) {
  const modern = v.type === 'listSlicer', mode = v.type === 'textSlicer' ? 'Text' : modern ? (pick(o.data).dropdownMode ? 'Dropdown' : 'Basic') : pick(o.data).mode ?? 'Basic', items = useItems(data), list = Array.isArray(chosen) ? chosen : [];
  const field = data.fields.find(f => f.role === 'Values'), name = alt || field?.label || 'Slicer', date = field?.type === 'dateTime', more = { modern, theme, note: cutNote(data, 'first', 'values') };
  const body = mode === 'Dropdown' ? <Dropdown {...{ o, items, list, onSelect, name, raise, label: field?.label, ...more }} />
    : mode === 'Text' ? <Find {...{ chosen, onSelect, name, o, theme, label: field?.label }} />
      : mode === 'Relative' ? <Relative {...{ o, chosen, onSelect, name, theme }} />
        : v.range && items.length ? <Range {...{ mode, o, items, chosen, onSelect, name, date, theme, format: field?.format }} />
          : mode === 'Single' && items.length ? <Single {...{ o, items, chosen, onSelect, name, date, ...more }} />
            : <div className="scroll" style={{ flex: 1, minHeight: 0, position: 'relative' }}><Choices {...{ items, list, o, onSelect, name: name + v.id, tiles: pick(o.general).orientation === 1 || mode === 'Tile', width: area.width, height: area.height, ...more }} /></div>;
  return <div className="fill slicer" role="group" aria-label={name}>{v.type === 'slicer' && <Header {...{ o, data, theme }} />}{body}</div>;
}

function Dropdown({ o, items, list, onSelect, name, raise, label, modern, theme, note }) {
  // A theme carries the looks of the newer slicer's box in the same group; the older slicer does not use them.
  const [open, setOpen] = useState(false), root = useRef(null), s = modern ? { ...pick(o.items), ...pick(o.value, 'default') } : pick(o.items), d = modern ? { borderColor: '#8A8886', accentBarShow: true, accentBarColor: SOFT, borderRadius: 4, ...pick(o.selectionBox) } : {}, single = pick(o.selection).strictSingleSelect === true || pick(o.selection).singleSelect !== false;
  const [up, setUp] = useState(false); // the list opens upwards when the page ends just below
  const flip = to => {
    const page = root.current?.closest('.page')?.getBoundingClientRect(), at = root.current?.getBoundingClientRect();
    if (to && page) setUp(page.bottom - at.bottom < 160 && at.top - page.top > page.bottom - at.bottom);
    setOpen(to); raise(to);
  };
  useEffect(() => {
    if (!open) return;
    const away = e => { if (!root.current?.contains(e.target)) flip(false); }, key = e => { if (e.key === 'Escape') { flip(false); root.current?.querySelector('button')?.focus(); } };
    addEventListener('pointerdown', away); addEventListener('keydown', key);
    root.current?.querySelector('input:checked, input')?.focus({ preventScroll: true });
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', key); };
  }, [open]);
  const text = !list.length ? modern ? d.placeholderText ?? `Select ${label}` : 'All' : list.length > 1 ? 'Multiple selections' : items.find(i => above(list[0], i.value))?.texts[list[0].length - 1] ?? String(list[0].at(-1) ?? '(Blank)'), plain = theme.text.lightLabel, ink = s.fontColor ?? (modern ? INK : plain?.color ?? SOFT);
  return (
    <div className="dropdown" ref={root}>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={`${name}: ${text}`} onClick={() => flip(!open)} style={{ ...letters(s, plain), lineHeight: 'normal', color: ink, background: s.background ?? (modern ? '#ffffff' : 'transparent'), border: `1px solid ${d.borderColor ?? '#EAEAEA'}`, ...(d.accentBarShow === true && { borderBottomColor: d.accentBarColor }), borderRadius: d.borderRadius ?? 0 }}>
        <span>{text}</span>{modern ? <svg aria-hidden width="10" height="6" viewBox="0 0 10 6" fill="none" stroke={ink}><path d="m.8.8 4.200 4.200L9.200.8" /></svg> : <svg aria-hidden width="1em" height=".57em" viewBox="0 0 14 8" fill="none" stroke={ink}><path d="m.5.75 6.5 6.5 6.5-6.5" /></svg>}</button>
      {open && <div className={up ? 'panel upward' : 'panel'} style={{ background: s.background ?? '#ffffff', borderColor: d.borderColor ?? '#C8C6C4' }}><Choices {...{ items, list, o, name: name + 'list', panel: true, modern, theme, note, onSelect: c => { onSelect(c); if (single) flip(false); } }} /></div>}
    </div>);
}

function Find({ chosen, onSelect, name, o, label, theme }) {
  const [text, setText] = useState(chosen?.contains ?? ''), s = pick(o.inputText), box = pick(o.inputTextBox);
  return <form className="find boxed" onSubmit={e => { e.preventDefault(); onSelect(text ? { contains: text } : []); }} style={{ borderColor: box.borderColor, background: box.backColor }}><input type="search" aria-label={name} placeholder={box.placeholder ?? `Enter ${label}`} value={text} onChange={e => { setText(e.target.value); if (!e.target.value) onSelect([]); }} style={{ ...letters(s, theme.text.label), color: s.fontColor }} /><button aria-label="Search" title="Search"><svg aria-hidden width="17" height="13" viewBox="0 0 17 13" fill="none" stroke="currentColor"><path d="M0 6.500h16M10.500 1 16 6.500 10.500 12" /></svg></button></form>;
}

const Calendar = ({ size = 14 }) => <svg aria-hidden width={size} height={size} viewBox="0 0 14 14" fill="none" stroke="currentColor"><rect x="1.500" y="1.500" width="11" height="11" rx="2.500" /><path d="M1.500 5h11M4 7.500h1M6.500 7.500h1M9 7.500h1M4 10h1M6.500 10h1" /></svg>;
// A date or number that can be typed, and for a date the calendar of the browser.
function Box({ value, date, format, label, off, look, theme, onPick }) {
  const show = n => date ? dayText(n) : display(n, { format, units: 1 }), [text, setText] = useState(show(value));
  useEffect(() => setText(show(value)), [value]);
  const done = () => { const n = date ? day(new Date(Date.parse(text + ' UTC') || NaN).toString() === 'Invalid Date' ? '' : new Date(Date.parse(text + ' UTC')).toISOString()) : Number(text.replace(/[^\d.-]/g, '')) / (/%/.test(format ?? '') ? 100 : 1); if (text && Number.isFinite(n)) onPick(n); else setText(show(value)); };
  return <span className={date ? 'box date' : 'box'} style={{ ...letters(look, theme.text.smallLabel), color: look.fontColor ?? theme.text.smallLabel?.color ?? INK, background: look.background }}>
    <input type="text" inputMode={date ? undefined : 'decimal'} aria-label={label} value={text} disabled={off} onChange={e => setText(e.target.value)} onBlur={() => text !== show(value) && done()} onKeyDown={e => { if (e.key === 'Enter') done(); }} />
    {date && <i><Calendar /><input type="date" tabIndex={-1} aria-hidden disabled={off} value={dayStart(value).slice(0, 10)} onChange={e => e.target.value && onPick(day(e.target.value))} /></i>}</span>;
}

// With "responsive" off Desktop keeps the boxes on one line, and the slider has narrow handles.
const rangeOf = o => pick(o.general).responsive === false ? 'range stiff' : 'range';

// From one value to another. The slider and the boxes work in numbers; a date is the number of its day.
function Range({ mode, o, items, chosen, onSelect, name, date, format, theme }) {
  const number = x => date ? day(x) : x, [low, high] = [items[0], items.at(-1)].map(i => number(i.value[0])), limit = n => Math.max(low, Math.min(high, n));
  const from = Array.isArray(chosen) ? chosen[0]?.[0] : chosen?.from, to = Array.isArray(chosen) ? chosen[0]?.[0] : chosen?.to, saved = [from === undefined ? low : limit(number(from)), to === undefined ? high : limit(number(to))], key = saved.join();
  const [at, setAt] = useState(saved), [open, setOpen] = useState(false), whole = date || Number.isInteger(low) && Number.isInteger(high);
  useEffect(() => setAt(saved), [key]);
  const s = pick(o.slider), input = pick(o.numericInputStyle), picker = mode === 'RelativeDatePicker', sides = mode === 'Before' ? [1] : mode === 'After' ? [0] : [0, 1], part = n => high > low ? (n - low) / (high - low) * 100 : 0;
  const send = ([a, b]) => { const range = { ...(sides.includes(0) && a > low && { from: date ? dayStart(a) : a }), ...(sides.includes(1) && b < high && { to: date ? dayEnd(b) : b }) }; onSelect(Object.keys(range).length ? range : []); };
  const move = (side, n) => { const next = [...at]; next[side] = limit(n); if (next[0] > next[1]) next[1 - side] = next[side]; setAt(next); return next; };
  const boxes = <div className="boxes">{[0, 1].map(side => <Box key={side} value={at[side]} date={date} format={format} label={`${name}: ${side ? 'to' : 'from'}`} off={!sides.includes(side)} look={input} theme={theme} onPick={n => send(move(side, n))} />)}</div>;
  return (
    <div className={rangeOf(o)}>
      {picker ? <div className="picked"><button type="button" aria-expanded={open} aria-label="Choose dates" onClick={() => setOpen(!open)}><Calendar size={18} /></button>{open ? boxes : <span>{at[0] === low && at[1] === high ? 'No filters applied' : at.map(dayText).join(' - ')}</span>}</div> : boxes}
      {s.show !== false && <div className="track" style={{ '--color': s.color ?? (theme.classic ? SOFT : INK), '--rest': s.secondaryLineColor ?? '#C8C6C4', '--from': (sides.includes(0) ? part(at[0]) : 0) + '%', '--to': (sides.includes(1) ? part(at[1]) : 100) + '%' }}><i />
        {sides.map(side => <input key={side} type="range" min={low} max={high} step={whole ? 1 : (high - low) / 1000 || 1} aria-label={`${name}: ${side ? 'to' : 'from'}`} aria-valuetext={date ? dayText(at[side]) : String(at[side])} value={at[side]} onChange={e => move(side, Number(e.target.value))} onPointerUp={() => send(at)} onKeyUp={() => send(at)} />)}
      </div>}
    </div>);
}

// One value out of a list, with a slider: the slicer of a numeric parameter.
function Single({ o, items, chosen, onSelect, name, date, note, theme }) {
  const list = items.map(i => i.value[0]).filter(x => x !== null).sort((a, b) => a < b ? -1 : 1), saved = Array.isArray(chosen) && chosen[0] ? Math.max(0, list.findIndex(x => x >= chosen[0][0])) : 0, [at, setAt] = useState(saved), s = pick(o.slider), last = list.length - 1;
  useEffect(() => setAt(saved), [saved]);
  const near = n => list.reduce((best, x, i) => Math.abs((date ? day(x) : x) - n) < Math.abs((date ? day(list[best]) : list[best]) - n) ? i : best, 0), send = i => { setAt(i); onSelect([[list[i]]]); };
  return (
    <div className={rangeOf(o)}>
      <div className="boxes"><Box value={date ? day(list[at]) : list[at]} date={date} format={undefined} label={name} look={pick(o.numericInputStyle)} theme={theme} onPick={n => send(near(n))} /></div>
      {s.show !== false && <div className="track" style={{ '--color': s.color ?? (theme.classic ? SOFT : INK), '--rest': s.secondaryLineColor ?? '#C8C6C4', '--from': '0%', '--to': (last ? at / last * 100 : 0) + '%' }}><i />
        <input type="range" min="0" max={last} step="1" aria-label={name} aria-valuetext={String(date ? dayText(day(list[at])) : list[at])} value={at} onChange={e => setAt(Number(e.target.value))} onPointerUp={() => send(at)} onKeyUp={() => send(at)} /></div>}
      {note && <p className="cut">{note}</p>}
    </div>);
}

const PERIODS = ['Days', 'Weeks', 'Calendar Weeks', 'Months', 'Calendar Months', 'Years', 'Calendar Years'];
// "Last 12 months". Until somebody changes it, the report's own filter stays in force on the server.
function Relative({ o, chosen, onSelect, name, theme }) {
  const d = pick(o.data), [now, setNow] = useState({ relativeRange: d.relativeRange ?? 'Last', relativeDuration: d.relativeDuration ?? 1, relativePeriod: PERIODS.includes(d.relativePeriod) ? d.relativePeriod : '' }), t = new Date(), withToday = pick(o.dateRange).includeToday !== false, small = theme.text.smallLabel;
  const rangeOf = now => now.relativePeriod ? period({ ...now, relativeDuration: Number(now.relativeDuration) }, Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()), withToday) : [], range = rangeOf(now), set = change => { const next = { ...now, ...change }; setNow(next); onSelect(rangeOf(next)); };
  return <div className="relative" style={{ ...letters({}, small), color: small?.color ?? INK }}>
    <div><select aria-label={`${name}: direction`} value={now.relativeRange} onChange={e => set({ relativeRange: e.target.value })} style={{ flex: 30 }}>{['Last', 'Next', 'This'].map(x => <option key={x}>{x}</option>)}</select>
      {now.relativeRange !== 'This' && <input type="number" min="1" aria-label={`${name}: number`} value={now.relativeDuration} onChange={e => set({ relativeDuration: e.target.value })} style={{ flex: 19 }} />}
      <select aria-label={`${name}: unit`} value={now.relativePeriod} onChange={e => set({ relativePeriod: e.target.value })} style={{ flex: 51 }}>{!now.relativePeriod && <option value="">Select</option>}{PERIODS.map(x => <option key={x} value={x}>{x.replace(/^Calendar (.*)$/, '$1 (Calendar)')}</option>)}</select></div>
    <p><Calendar size={13} /> {range.from ? `${dayText(day(range.from))} - ${dayText(day(range.to))}` : 'No filters applied'}</p>
  </div>;
}
