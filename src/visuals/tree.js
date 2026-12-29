// The rules of the decomposition tree, measured in Power BI Desktop (December 2026). Drawn by Tree.jsx.
import { same } from './style.js';

const DENSITY = { dense: [48, 32], default: [60, 50], sparse: [72, 86] }; // from one bar to the next below it, and the space to the next level

// Where everything stands. Sizes in pixels; most: the number of bars of a level when the tree does not follow its height.
export function layout({ height, density, percent = 100, names = 12, values = 12, subtitles = true, subtitle = 12, responsive = true, most = 10 }) {
  const [high, gap] = DENSITY[density] ?? DENSITY.default, nameY = 24 + Math.round(names - 12), valueY = 14 + Math.round(values - 12), step = high + nameY - 24 + valueY - 14;
  const bar = Math.max(1, 130 * percent / 100), head = subtitles ? 57 + Math.round(subtitle - 12) : 40;
  const rows = responsive ? Math.max(3, Math.floor((height - head - 50) / step)) : Math.max(1, most);
  const root = responsive ? (head + Math.max(height, head + 3 * step + 85)) / 2 - 22.5 : height / 2 - 5;
  return { step, nameY, valueY, bar, head, rows, root, column: bar + gap, first: count => Math.max(root - (Math.min(count, rows) - 1) / 2 * step, responsive ? -Infinity : head + 31.5) };
}

// The first bar to show, so that the given one stands in the middle where the ends allow it.
export const start = (count, rows, at = 0) => Math.max(0, Math.min(at - Math.floor(rows / 2), count - rows));

// High value and Low value: of all fields, the one with the most extreme value. Relative: the value that stands out most from the average of its own field.
// splits: [{ field, rows }], number: row -> its value
export function best(splits, low, relative, number) {
  let found = null;
  for (const { field, rows } of splits) {
    const list = rows.filter(r => typeof number(r) === 'number'), mean = list.reduce((s, r) => s + number(r), 0) / list.length;
    for (const row of list) { const score = (relative ? (number(row) - mean) / (Math.abs(mean) || 1) : number(row)) * (low ? -1 : 1); if (!found || score > found.score) found = { field, row, score }; }
  }
  return found;
}

// How long a bar is and where it starts. all: the values of its level, marked shares too; to: the value a full bar stands for, when that is not the largest of the level.
export function barOf(value, all, width, to) {
  if (typeof value !== 'number') return { x: 0, width: 0 };
  const middle = all.some(n => n < 0);
  if (value < 0 && !middle) return { x: 0, width: 0 };
  const room = middle ? width / 2 : width, full = Math.abs(to ?? all.reduce((m, n) => Math.max(m, Math.abs(n)), 0)) || 1, long = Math.min(room, Math.abs(value) / full * room);
  return { x: middle ? value < 0 ? room - long : room : 0, width: long, middle };
}

// The state: levels [{ field } or { ai: 'high' | 'low' }, locked], and the open bar of each level: path [{ field, value }].
export const open = (state, k, pick) => ({ ...state, path: Object.assign([...state.path], { [k]: pick }) }); // what is open further down stays open where it exists
export const split = (state, k, pick, level) => ({ ...state, levels: [...state.levels, level], path: k < 0 ? [] : open(state, k, pick).path.slice(0, k + 1) });
export const remove = (state, k) => { const levels = state.levels.filter((_, i) => i !== k); return { ...state, levels, path: state.path.filter((_, i) => i !== k).slice(0, Math.max(0, levels.length - 1)) }; };
export const swap = (state, k, field) => ({ ...state, levels: state.levels.map((l, i) => i === k ? { field } : l), path: state.path.slice(0, k) });

// What stands on the screen, from left to right. rowsOf(field, point): the rows of a level, or undefined while they are on their way.
// Each level: its field, its rows, the open bar (at), and for High and Low value the bar they found (found).
export function resolve({ levels, path }, fields, { rowsOf, number, relative }) {
  const out = [], point = {}, fixed = new Set(levels.map(l => l.field)), used = new Set();
  for (const [k, level] of levels.entries()) {
    let field = level.field, rows, found = -1;
    if (level.ai) {
      const splits = fields.filter(f => !fixed.has(f) && !used.has(f)).map(f => ({ field: f, rows: rowsOf(f, { ...point }) }));
      if (splits.some(s => !s.rows)) return { shown: out, busy: true };
      const top = best(splits, level.ai === 'low', relative, number);
      if (!top) return { shown: out };
      ({ field } = top); ({ rows } = splits.find(s => s.field === field)); found = rows.indexOf(top.row);
    } else rows = rowsOf(field, { ...point });
    if (!rows) return { shown: out, busy: true };
    used.add(field);
    const pick = path[k], picked = pick?.field === field ? rows.findIndex(r => same(r['p' + field], pick.value)) : -1, last = k === levels.length - 1, at = last ? -1 : picked >= 0 ? picked : found;
    out.push({ ...level, field, rows, found, at, point: { ...point } });
    if (at < 0) return { shown: out };
    point[field] = rows[at]['p' + field];
  }
  return { shown: out };
}
