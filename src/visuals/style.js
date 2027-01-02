// Formatting helpers shared by all visuals.
import { format as excelFormat } from 'numfmt';

// Desktop's rule for a value without a colour of its own: it keeps the place in the palette that it got when its field was first drawn, on every page and under every filter.
const seen = new WeakMap(); // theme of the open report -> field label -> value -> place
export function hues(theme, field, values) {
  if (!seen.has(theme)) seen.set(theme, new Map());
  const fields = seen.get(theme), places = fields.get(field) ?? new Map();
  fields.set(field, places);
  for (const v of values) if (!places.has(v)) places.set(v, places.size);
  return v => places.get(v) ?? 0;
}

// The colours of texts that the report gives none: those of its theme, set on the page.
export const INK = 'var(--page-ink, #252423)', SOFT = 'var(--page-soft, #605E5C)';
export const pt = size => size * 4 / 3; // Power BI stores points, the page is in pixels
export const alpha = (hex, transparency = 0) => !hex ? 'transparent' : transparency && /^#/.test(hex) ? hex.slice(0, 7) + Math.round(255 * (1 - transparency / 100)).toString(16).padStart(2, '0') : hex;
// A report can also name the web fonts of Power BI, wf_standard-font and its light form; they are DIN, which globals.css makes.
export const font = family => `${(family ?? 'Segoe UI').replace(/^'([^']+)'.*$/, '$1').replace(/^wf_standard-font(_light)?\b.*/, (_, light) => light ? 'DIN Light' : 'DIN')}, "Segoe UI", Selawik, sans-serif`.replace(/^([^'",]+ [^'",]*),/, '"$1",');
export const resource = (report, url) => typeof url !== 'string' ? undefined : url.startsWith('res:') ? `/api/reports/${report}/resources/${encodeURIComponent(url.slice(4)).replace(/[()']/g, c => '%' + c.charCodeAt(0).toString(16))}` // brackets and quotes would end the address in a style sheet
  : /^data:image\/svg\+xml(?!;base64)/i.test(url) ? url.replaceAll('#', '%23') // a plain # would end the address
  : /^(https:|data:image\/)/i.test(url) ? url : /^\s*<svg/i.test(url) ? 'data:image/svg+xml;utf8,' + encodeURIComponent(url) : undefined;

// What a visual says when the server did not send all its rows, or not all their values: a gap that says nothing looks like a fact.
export const cutNote = ({ more, lost, rows }, end = 'first', what = 'rows') => [more && `Showing the ${end} ${rows.length.toLocaleString('en-US')} ${what}.`, lost && 'Some values could not be calculated.'].filter(Boolean).join(' ');

// Where cards and buttons stand, as measured in Desktop. orientation 0: a grid, 1: one below the other, 2: side by side.
// across, down: how many are in view. The others come by scrolling, and the bar takes its own space.
export function arrange(count, orientation, across, down, gap, { width, height }) {
  const columns = (orientation === 1 ? 1 : orientation === 2 ? count : Math.min(count, across)) || 1, lines = Math.ceil(count / columns) || 1, beside = Math.min(columns, across) || 1, below = Math.min(lines, down) || 1;
  const w = (width - (lines > below ? 12 : 0) - gap * (beside - 1)) / beside, h = (height - (columns > beside ? 14 : 0) - gap * (below - 1)) / below;
  return { columns, w, h, style: { display: 'grid', gap, alignContent: 'start', gridTemplateColumns: `repeat(${columns}, ${w}px)`, gridAutoRows: `${h}px`, overflowX: columns > beside ? 'auto' : 'hidden', overflowY: lines > below ? 'auto' : 'hidden', scrollbarWidth: 'thin' } };
}

// The picture in a cell. An address on the web is loaded only when the model says that the field holds pictures: otherwise a line of data could make every reader's browser call a server of someone else.
export const pictureIn = (value, marked, report) => typeof value === 'string' && (/^(data:image\/|\s*<svg)/i.test(value) || (marked && /^https:\/\/\S+$/i.test(value))) ? resource(report, value) : undefined;
// A picture or the small line of a cell: nothing to put in a tooltip or a table of words.
export const wordless = (value, marked) => Array.isArray(value) || !!pictureIn(value, marked);

export const mix = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
// The lowest and the highest number of a column, worked out once for all its cells: a matrix can have 10,000 of them.
const reaches = new WeakMap(); // rows -> column -> [lowest, highest]
export function reach(rows, column) {
  if (!reaches.has(rows)) reaches.set(rows, new Map());
  const known = reaches.get(rows);
  if (!known.has(column)) known.set(column, rows.reduce(([low, high], { [column]: n }) => typeof n === 'number' ? [Math.min(low, n), Math.max(high, n)] : [low, high], [Infinity, -Infinity]));
  return known.get(column);
}
// Colour scale: stops at the lowest, middle and highest value, or at fixed values.
function scaled(value, stops, [low, high]) {
  if (typeof value !== 'number' || !stops.length) return undefined;
  const at = stops.map((s, i) => s.at ?? low + (high - low) * i / Math.max(1, stops.length - 1));
  if (stops.length < 2) return stops[0].color;
  // The middle decides between the two halves, as in Desktop: with a middle of 0 and only gains, even the smallest gain has nothing of the colour for losses.
  const i = stops.length > 2 && value >= at[1] ? 2 : 1;
  const part = (value - at[i - 1]) / ((at[i] - at[i - 1]) || 1);
  return part <= 0 ? stops[i - 1].color : part >= 1 ? stops[i].color : mix(stops[i - 1].color, stops[i].color, part);
}
const COMPARE = [(a, b) => a === b, (a, b) => a > b, (a, b) => a >= b, (a, b) => a < b, (a, b) => a <= b];
function holds(when, get) {
  if (when.op === 'And') return when.parts.every(p => holds(p, get));
  if (when.op === 'Or') return when.parts.some(p => holds(p, get));
  if (when.op === 'Not') return !holds(when.parts[0], get);
  if (when.op !== 'Comparison') return false;
  const left = get(when.left), right = when.right;
  return right === null || left === null || left === undefined ? when.sign === 0 && (left ?? null) === right : COMPARE[when.sign](left, right);
}

// What Power BI takes as a colour. Anything else in a row, such as url(...), could make every reader's browser call a server of someone else.
const COLOR = /^\s*(#[0-9a-f]{3,8}|[a-z]+|(rgb|hsl)a?\([\d\s.,%/]+\))\s*$/i;
// Replaces what depends on data by the value the server calculated, for the visual or for one row.
export function fill(value, data, row) {
  if (Array.isArray(value)) return value.map(v => fill(v, data, row));
  if (value === null || typeof value !== 'object') return value;
  if ('$color' in value) { const color = fill(value.$color, data, row); return typeof color === 'string' && COLOR.test(color) ? color : undefined; }
  if ('$rules' in value) return fill(value.$rules.find(r => holds(r.when, x => fill(x, data, row)))?.then ?? value.otherwise, data, row);
  if ('$f' in value) return row?.['t' + value.$f];
  if ('$b' in value) {
    const from = value.row ? row : data?.props, raw = from?.['b' + value.$b];
    if (value.$scale) return scaled(raw, value.$scale, value.row ? reach(data.rows, 'b' + value.$b) : [raw, raw]);
    if (value.short) return from && (typeof raw === 'number' ? { n: raw, ...value.short } : { n: raw ?? '', format: '', name: value.short.name });
    return value.text ? from && (from['x' + value.$b] ?? raw ?? '') : raw ?? undefined;
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, data, row)]));
}

export const same = (a, b) => a === b || (typeof a === 'string' && typeof b === 'string' && a.slice(0, 19) === b.slice(0, 19) && /^\d{4}-\d\d-\d\dT/.test(a));
// Two colours that take turns from row to row also run through the row headers of a matrix, and win over the colour of their own.
export const takesTurns = (values, name = 'backColor') => values.bandedRowHeaders !== false && values[name + 'Primary'] !== values[name + 'Secondary'];
// One format group for a state, a field and a data row: general entries first, the most specific last.
export function pick(list = [], state, { col, row, data } = {}) {
  const rank = e => (e.match ? 4 : 0) + (e.col !== undefined ? 2 : 0) + (e.id === undefined ? 0 : e.id === 'default' ? 0.25 : 0.5);
  const fits = e => (e.id === undefined || e.id === 'default' || e.id === state) && (e.col === undefined || e.col === col) && (!e.match || (row && Object.entries(e.match).every(([i, v]) => same(row['p' + i], v))));
  const out = {};
  for (const e of list.filter(fits).sort((a, b) => rank(a) - rank(b))) for (const [k, v] of Object.entries(data ? fill(e, data, row) : e))
    if (typeof v === 'string' && /Precision$/.test(k) && Number.isNaN(parseFloat(v))) delete out[k]; // 'Auto': no number of decimal places, and also not the one that is set for all
    else if (v !== undefined) out[k] = v;
  return out;
}

let canvas;
export function textWidth(text, size, family, bold) {
  const context = (canvas ??= document.createElement('canvas')).getContext('2d');
  context.font = `${bold ? '700 ' : ''}${size}px ${family}`;
  return context.measureText(text).width;
}
// How high a line of this font is: 1.33 times its size for Segoe UI, less for Consolas or Arial. Browsers, and so Desktop, take whole pixels above and below the foot of the letters.
const highs = {};
export function textHeight(size, family) {
  if (!highs[family]) { textWidth('', 100, family); const m = canvas.getContext('2d').measureText('x'); highs[family] = m.fontBoundingBoxAscent ? [m.fontBoundingBoxAscent / 100, m.fontBoundingBoxDescent / 100] : []; }
  const [up, down] = highs[family];
  return up ? Math.round(size * up) + Math.round(size * down) : size * lineHeight;
}
// On how many lines a browser writes a text: it breaks between words, and inside a word only when that is longer than a line.
export const linesIn = (text, room, size, family, bold) => String(text).split('\n').reduce((n, part) => {
  let line = '';
  for (const word of part.split(' ')) {
    const next = line && line + ' ' + word;
    if (next && textWidth(next, size, family, bold) <= room) { line = next; continue; }
    if (next) n++;
    n += Math.max(1, Math.ceil(textWidth(word, size, family, bold) / room)) - 1; line = word;
  }
  return n + 1;
}, 0);
// How many letters of a text fit, with "…" behind them when that are not all. Found by halving: a comment in a row can have thousands.
export function fitting(text, room, size, family) {
  if (textWidth(text, size, family) <= room) return text.length;
  let n = 0;
  for (let high = text.length; n < high;) { const mid = Math.ceil((n + high) / 2); if (textWidth(text.slice(0, mid) + '…', size, family) <= room) n = mid; else high = mid - 1; }
  return n;
}
export function shorten(text, room, size, family) {
  if (textWidth(text, size, family) <= room) return text;
  const n = fitting(text, room, size, family);
  return n ? text.slice(0, n).trimEnd() + '…' : '';
}
// Words over at most `max` lines; the last line is shortened.
export function wrap(text, room, size, family, max = 3) {
  const lines = [''];
  for (const word of String(text).split(/\s+/)) {
    const next = lines.at(-1) ? lines.at(-1) + ' ' + word : word;
    if (lines.at(-1) && lines.length < max && textWidth(next, size, family) > room) lines.push(word); else lines[lines.length - 1] = next;
  }
  return lines.map(l => shorten(l, room, size, family));
}

// In a small chart Desktop keeps the letters small, in steps by the smaller side of its room, as measured.
const SMALL = [[240, 9], [320, 12], [460, 16], [540, 24]];
export function limited(o, side, groups) {
  const most = SMALL.find(([below]) => side < below)?.[1];
  return most ? Object.fromEntries(Object.entries(o).map(([k, list]) => [k, groups.test(k) ? list.map(e => Object.fromEntries(Object.entries(e).map(([n, x]) => [n, /fontSize$/i.test(n) && x > most ? most : x]))) : list])) : o;
}

const SCALES = [[1e12, 'T'], [1e9, 'bn'], [1e6, 'M'], [1e3, 'K']];
export const decimals = (format, n) => format.replace(/0(\.[0#]+)?(?=[^0#]*$|[^0#.]*;)/g, '0' + (n ? '.' + '0'.repeat(n) : ''));
// Power BI writes no point after a number without its optional decimals, and no minus before a zero.
export const tidy = (text, format) => { const t = /\.#/.test(format) ? text.replace(/(\d)\.(?!\d)/, '$1') : text; return /^-[^1-9]*0[^1-9]*$/.test(t) ? t.slice(1) : t; };
// Three digits of a number decide whether it reaches a unit: 999,999 is written as 1M, not as 1,000K.
const reaches_ = (size, unit) => unit - size < 10 ** (Math.floor(Math.log10(size || 1)) - 3);
const try_ = (format, number) => { try { return tidy(excelFormat(format, number), format); } catch { return String(number); } };
// A number as a label: units 0 = automatic K, M, bn; 1 = none. reference: the value that decides the unit, such as the end of an axis.
// Without a precision a short number has the decimals of its format; loose: only those it needs.
// single, for an older card or a gauge: a number below 10,000 stays in full when its format has less than two decimals.
// early, for an axis: M begins at 0.1M. All this is as measured in Desktop, and as in Microsoft's formatting package for custom visuals.
export function display(value, { format, units = 0, precision, reference = value, loose, single, early } = {}) {
  if (value === null || value === undefined || typeof value === 'string') return value ?? '';
  const percent = /%/.test(format ?? ''), size = Math.abs(reference), full = single && size < 1e4 && format && !/\.[0#]{2}/.test(format);
  const scale = percent || full && !units || units === 1 ? null : SCALES.find(([unit]) => units ? unit === units : reaches_(size, early && unit > 1e3 ? unit / 10 : unit));
  if (!scale) {
    if (precision !== undefined && precision !== null) return try_(decimals(format && format !== 'General' ? format : '#,0', precision), value);
    return format && format !== 'General' ? try_(format, value) : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  const sign = /^[^0#;]*?([$€£¥₹])/.exec(format ?? '')?.[1] ?? '';
  const places = precision ?? (!loose && format && format !== 'General' ? /\.([0#]+)/.exec(format)?.[1].length ?? 0 : undefined);
  const text = Math.abs(value / scale[0]).toLocaleString('en-US', { minimumFractionDigits: places ?? 0, maximumFractionDigits: places ?? 2 });
  return (value < 0 && /[1-9]/.test(text) ? '-' : '') /* no -0.0M */ + sign + text + scale[1];
}

// Black or white, whichever can be read on this colour.
export function contrast(hex) {
  if (!/^#[0-9a-f]{6}/i.test(hex ?? '')) return '#252423';
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#252423' : '#FFFFFF';
}

export const VERTICAL = { top: 'flex-start', middle: 'center', bottom: 'flex-end' };
export const HORIZONTAL = { left: 'flex-start', right: 'flex-end', center: 'center' };
export const words = t => ({
  fontFamily: font(t.fontFamily), fontSize: pt(t.fontSize ?? 10), color: t.fontColor, fontWeight: t.bold ? 700 : 400, fontStyle: t.italic ? 'italic' : undefined, textDecoration: t.underline ? 'underline' : undefined,
  display: 'flex', alignItems: VERTICAL[t.verticalAlignment ?? 'middle'], justifyContent: HORIZONTAL[t.horizontalAlignment] ?? 'center', textAlign: t.horizontalAlignment ?? 'center',
  padding: `${t.topMargin ?? 0}px ${t.rightMargin ?? 0}px ${t.bottomMargin ?? 0}px ${t.leftMargin ?? 0}px`,
});
export const surface = (f, l) => ({
  background: f.show === false ? 'transparent' : alpha(f.fillColor, f.transparency),
  border: l.show === false || !l.weight ? 'none' : `${l.weight}px solid ${alpha(l.lineColor, l.transparency)}`,
});
// rectangleRoundedCurve is a share of the smaller side for "rounded" and pixels for "rounded by pixel".
export const radius = (s, width = 0, height = 0) => s.tileShape === 'oval' || s.tileShape === 'ellipse' ? '50%' : s.tileShape === 'pill' ? 999 : s.tileShape === 'rectangle' ? 0
  : s.tileShape === 'rectangleRounded' && s.rectangleRoundedCurve !== undefined && width ? Math.min(width, height) * s.rectangleRoundedCurve / 100
    : s.rectangleRoundedCurve ?? s.roundEdge ?? (s.tileShape === 'rectangleRounded' && width ? Math.min(width, height) * 0.22 : 0);
export const DASH = { dashed: '6 4', dotted: '1.5 3' };
export const lineHeight = 1.33;
