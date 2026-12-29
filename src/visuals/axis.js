// The rules by which Power BI Desktop divides an axis and gives labels a place, found by comparing its pictures with ours.
// No React in here, so that the tests can read it.

// The size of one step: 1, 2, 5 or 10 times a power of ten. The limits are those of d3 version 3, which Desktop still uses.
function stepOf(span, count) {
  const step = 10 ** Math.floor(Math.log10(span / count)), left = count / span * step;
  return left <= 0.15 ? step * 10 : left <= 0.35 ? step * 5 : left <= 0.75 ? step * 2 : step;
}
const clean = n => Number(n.toPrecision(12)); // 0.30000000000000004 -> 0.3

export function niceRange([low, high], count) {
  if (!(high > low)) return [low, high];
  const step = stepOf(high - low, count);
  return [clean(Math.floor(clean(low / step)) * step), clean(Math.ceil(clean(high / step)) * step)];
}

// The lines of a combo chart get an axis of their own when the ranges of columns and lines have less than a tenth in common.
export function apart(columns, lines) {
  const [[a, b], [c, d]] = [columns, lines].map(list => {
    const known = list.filter(Number.isFinite), low = Math.min(...known), high = Math.max(...known);
    return niceRange(low === high ? [Math.min(0, low), Math.max(0, high)] : [low, high], 3);
  });
  return (Math.min(b, d) - Math.max(a, c)) / (Math.max(b, d) - Math.min(a, c)) < 0.0999;
}

// The air beside the bars, as a part of one step, and the number of steps of the axis. On an axis of dates or numbers the air is always the same.
// On an axis of names the report can set it, and there is none when no axis is drawn at all. Without such a setting one or two bars are as thick as three would be.
export const airOf = (count, { scalar, set, drawn }) => ({ outer: scalar ? 0.4 : (set ?? (drawn ? 40 : 0)) / 100, slots: scalar || set !== undefined ? count : Math.max(3, count) });

function every([low, high], count) {
  if (!(high > low)) return [low];
  const step = stepOf(high - low, count), from = Math.ceil(clean(low / step)), to = Math.floor(clean(high / step));
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => clean((from + i) * step));
}
// Never more values than `most`, and at least two when a finer step gives them.
export function ticksIn(range, most) {
  let list = every(range, most);
  for (let n = most - 1; list.length > most && n > 0; n--) list = every(range, n);
  return list.length < 2 ? every(range, most + 1) : list;
}
// How many values fit beside an axis of this length.
export const upward = length => length < 75 ? 2 : length < 150 ? 3 : length < 300 ? 5 : 8, sideward = length => length < 300 ? 3 : length < 500 ? 5 : 8;

// Gives a label the first free place out of `places`, each { x, y } = its middle. Nothing free: the label is left out.
export function placeLabel(taken, places, { width, height }, { left = -Infinity, right = Infinity, top = -Infinity, bottom = Infinity } = {}) {
  for (const p of places) {
    const box = [p.x - width / 2, p.y - height / 2, p.x + width / 2, p.y + height / 2];
    if (box[0] < left || box[2] > right || box[1] < top || box[3] > bottom || taken.some(t => t[0] < box[2] && t[2] > box[0] && t[1] < box[3] && t[3] > box[1])) continue;
    taken.push(box);
    return p;
  }
  return null;
}

// The label of a line stands above its point, but below it where the line has a low point.
export function isLow(before, value, after) {
  const beside = [before, after].filter(n => typeof n === 'number');
  return beside.length > 0 && beside.every(n => n >= value) && beside.some(n => n > value);
}

// The unit of the values on an axis: the largest of T, bn and M in which the steps need no more than one decimal, or K for steps of whole thousands.
// fine: the decimals of the data labels, which show a tenth of a step.
const placesOf = step => Math.max(0, -Math.floor(clean(Math.log10(step))));
export function unitOf(ticks) {
  const end = Math.max(0, ...ticks.map(Math.abs)), step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : end;
  const unit = step > 0 ? [1e12, 1e9, 1e6, 1e3].find(u => u === 1e3 ? end >= u && step >= u : end >= u / 10 && placesOf(step / u) < 2) ?? 1 : 1;
  return unit === 1 ? { unit } : { unit, fine: Math.max(0, 1 - Math.floor(clean(Math.log10(step / unit)))) };
}

// The dates on an axis: years or months in steps that leave no more than `most` values. Nothing for a range that is too short for this rule.
export function dateTicks([from, to], most) {
  // Measured: the steps between the round values around the whole range are counted, by the number of the year or the month.
  const count = Math.max(2, most), fits = (a, b, step) => Math.ceil(b / step) - Math.floor(a / step) <= count, days = (to - from) / 864e5, first = new Date(from).getUTCFullYear();
  const inside = at => { const out = []; for (let i = 0, t; (t = at(i)) <= to && out.length < 1000; i++) if (t >= from) out.push(t); return out; };
  if (days > 356 && days >= 180 * count) {
    const last = new Date(to).getUTCFullYear(), steps = [1, 2, 5, 10, 20, 50, 100], at = step => inside(i => Date.UTC((Math.floor(first / step) + i) * step, 0)), step = steps.find(s => fits(first, last, s)) ?? 100;
    return { ticks: at(step), say: t => String(new Date(t).getUTCFullYear()) };
  }
  if (days <= 60 || days <= 7 * count) return null;
  const start = new Date(from).getUTCMonth(), end = new Date(to).getUTCMonth() + 12 * (new Date(to).getUTCFullYear() - first), step = [1, 2, 3, 6].find(s => fits(start, end, s)) ?? 12;
  return { ticks: inside(i => Date.UTC(first, i * step)), say: t => new Date(t).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }) };
}

// Which points of a long line keep their label: the first, the last, the highest and the lowest, then the turning points that stand out most
// from their neighbours, then the others in their order. A line with very many turning points is smoothed first. Returns their places in the list.
// ponytail: fitted to charts of Desktop with 12 to 365 points, where 9 of 10 labels are the same.
export function telling(values, most) {
  const at = values.flatMap((v, i) => typeof v === 'number' ? [i] : []), y = at.map(i => values[i]), n = y.length;
  if (n <= most) return new Set(at);
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length, low = Math.min(...y), high = Math.max(...y), ends = [0, n - 1, y.indexOf(high), y.indexOf(low)];
  const turns = half => {
    const smooth = half ? y.map((_, i) => mean(y.slice(Math.max(0, i - half), i + half + 1))) : y, reach = Math.round(1.6 * half), out = new Set(ends);
    for (let i = 1; i < n - 1; i++) {
      const up = smooth[i] > smooth[i - 1] && smooth[i] >= smooth[i + 1];
      if (!up && !(smooth[i] < smooth[i - 1] && smooth[i] <= smooth[i + 1])) continue;
      let best = i; // the smoothed turning point goes to the highest or the lowest value beside it
      for (let j = Math.max(0, i - reach); j <= Math.min(n - 1, i + reach); j++) if (up ? y[j] > y[best] : y[j] < y[best]) best = j;
      out.add(best);
    }
    return [...out].sort((a, b) => a - b);
  };
  let list = turns(0);
  for (let half = 1; list.length > 4.3 * most && half < n / 4; half += Math.ceil(half / 8)) list = turns(half);
  const weight = new Map(list.map((a, k) => [a, mean([list[k - 1], list[k + 1]].filter(b => b !== undefined).map(b => Math.abs(y[a] - y[b]) / (high - low || 1) + Math.abs(a - b) / (n - 1)))]));
  return new Set([...new Set([...ends, ...list.sort((a, b) => weight.get(b) - weight.get(a)), ...y.keys()])].slice(0, most).map(i => at[i]));
}

// The value of a line that is worked out from the points of a series.
export function statistic({ $stat: kind, k }, values) {
  const list = values.filter(n => typeof n === 'number').sort((a, b) => a - b), n = list.length;
  if (!n) return undefined;
  if (kind === 'min') return list[0];
  if (kind === 'max') return list[n - 1];
  if (kind === 'avg') return list.reduce((a, b) => a + b, 0) / n;
  const at = (kind === 'median' ? 0.5 : Math.min(1, Math.max(0, k))) * (n - 1), low = Math.floor(at); // a percentile that lies between two values is worked out from both
  return list[low] + (list[Math.ceil(at)] - list[low]) * (at - low);
}

// The straight line with the smallest squared distance to the points [x, y]: its values at the first and the last x.
export function trendOf(points) {
  const n = points.length, mx = points.reduce((s, p) => s + p[0], 0) / n, my = points.reduce((s, p) => s + p[1], 0) / n;
  const spread = points.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  if (n < 2 || !spread) return null;
  const slope = points.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / spread;
  return [points[0][0], points.at(-1)[0]].map(x => [x, my + slope * (x - mx)]);
}

// Exponential smoothing with a trend and, when the series repeats itself, a season: the next `ahead` values with the range they fall in.
// The weights are those with the smallest error on a coarse grid. ponytail: Desktop does not publish how it chooses its weights, so its values can differ by some percent.
export function forecastOf(values, { ahead = 10, skip = 0, confidence = 0.95, season } = {}) {
  const y = values.slice(0, values.length - skip), n = y.length;
  if (n < 4 || y.some(v => typeof v !== 'number')) return null;
  const line = trendOf(y.map((v, i) => [i, v])), flat = y.map((v, i) => v - (line[0][1] + (line[1][1] - line[0][1]) * i / (n - 1))), power = flat.reduce((s, v) => s + v * v, 0) || 1;
  const like = lag => flat.slice(lag).reduce((s, v, i) => s + v * flat[i], 0) / power;
  let m = season ?? 0;
  if (!m) { let best = 0.3; for (let lag = 2; lag <= n / 2; lag++) if (like(lag) > best && like(lag) >= like(lag - 1) && like(lag) >= like(lag + 1)) { best = like(lag); m = lag; } }
  const run = (a, b, g) => {
    const s = m ? Array.from({ length: m }, (_, i) => { const list = flat.filter((_, j) => j % m === i); return list.reduce((x, z) => x + z, 0) / list.length; }) : [0];
    let level = line[0][1], slope = (line[1][1] - line[0][1]) / (n - 1), error = 0;
    level -= slope;
    for (let i = 0; i < n; i++) {
      const k = m ? i % m : 0, e = y[i] - (level + slope + s[k]);
      error += e * e; level += slope + a * e; slope += a * b * e; if (m) s[k] += g * (1 - a) * e;
    }
    return { level, slope, s, error, a, b, g };
  };
  let best;
  for (const a of [0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9]) for (const b of [0, 0.05, 0.1, 0.3]) for (const g of m ? [0, 0.1, 0.3, 0.5] : [0]) { const r = run(a, b, g); if (!best || r.error < best.error) best = r; }
  const { level, slope, s, a, b, g } = best, sigma = Math.sqrt(best.error / Math.max(1, n - m - 4)), z = normal((1 + confidence) / 2), out = [];
  let spread = 1;
  for (let h = 1; h <= ahead + skip; h++) {
    const value = level + slope * h + (m ? s[(n + h - 1) % m] : 0), wide = z * sigma * Math.sqrt(spread);
    out.push({ value, low: value - wide, high: value + wide });
    spread += (a * (1 + b * h) + (m && h % m === 0 ? g * (1 - a) : 0)) ** 2;
  }
  return out;
}
// The point below which this share of a normal distribution lies (found by halving).
function normal(p) {
  let low = -8, high = 8;
  const below = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = Math.exp(-x * x / 2) * 0.3989423, q = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - q : q; };
  for (let i = 0; i < 60; i++) { const mid = (low + high) / 2; if (below(mid) < p) low = mid; else high = mid; }
  return (low + high) / 2;
}
