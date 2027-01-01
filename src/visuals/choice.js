// The choices of slicers: lists with levels and periods relative to today. No React in here, so that the tests can read it.

// a is b, or a level above it: ['Kitchen'] is above ['Kitchen', 'Drinks'].
export const above = (a, b) => a.length <= b.length && a.every((x, i) => x === b[i]);

// Chooses a value, or takes it out. rows: every full path in the list; single: one value at a time.
export function toggle(list, path, rows, single) {
  const over = list.find(c => above(c, path));
  if (single) return over && list.length === 1 && over.length === path.length ? [] : [path];
  if (!over) return [...list.filter(c => !above(path, c)), path];
  // A value below a chosen one goes: the others beside it stay.
  const rest = [];
  for (let n = over.length; n < path.length; n++) for (const r of rows) {
    const next = r.slice(0, n + 1);
    if (above(path.slice(0, n), next) && next[n] !== path[n] && !rest.some(c => c.length === next.length && above(c, next))) rest.push(next);
  }
  return [...list.filter(c => c !== over), ...rest];
}

// A slicer that must have a value and was saved without one starts with the first of its list, as in Desktop. firsts: slicer key -> that value, [] for an empty list.
// What it filters waits until the value is known, also the next slicer of this kind: it chooses among what the first one leaves.
export function starts(visuals, selections, firsts, gone = () => false) {
  const none = v => { const choice = selections[v.slicerKey] ?? v.selected; return v.forced && Array.isArray(choice) && !choice.length; };
  const open = visuals.filter(v => none(v) && !firsts[v.slicerKey] && !gone(v)).sort((a, b) => a.tab - b.tab);
  return {
    selections: { ...selections, ...Object.fromEntries(visuals.filter(v => none(v) && firsts[v.slicerKey]).map(v => [v.slicerKey, firsts[v.slicerKey]])) },
    waits: v => { const at = open.findIndex(s => s.id === v.id); return (at < 0 ? open : open.slice(0, at)).some(s => v.slicers?.includes(s.slicerKey)); },
  };
}

// Lines of a list with levels: [{ path, text, more, r }], the levels below only of what is open.
export function branches(items, isOpen) {
  const out = [], walk = (list, n) => {
    for (const same of Map.groupBy(list, i => i.value[n]).values()) {
      const path = same[0].value.slice(0, n + 1), more = n + 1 < same[0].value.length;
      out.push({ path, text: same[0].texts[n], more });
      if (more && isOpen(path)) walk(same, n + 1);
    }
  };
  walk(items, 0);
  return out;
}

const DAY = 864e5, iso = d => new Date(d).toISOString();
// "Last 12 months" -> { from, to } in whole days. today: a date at midnight, UTC.
export function period({ relativeRange: way = 'Last', relativePeriod: unit = 'Days', relativeDuration: n = 1 }, today, withToday = true) {
  const whole = /^Calendar /.test(unit), kind = unit.replace('Calendar ', ''), t = new Date(today), [y, m, d] = [t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()];
  const move = (y, m, d, by) => kind === 'Years' ? Date.UTC(y + by, m, d) : kind === 'Months' ? Date.UTC(y, m + by, d) : Date.UTC(y, m, d + by * (kind === 'Weeks' ? 7 : 1));
  const start = kind === 'Years' ? [y, 0, 1] : kind === 'Months' ? [y, m, 1] : kind === 'Weeks' ? [y, m, d - t.getUTCDay()] : [y, m, d];
  let from, until; // until: the day after the last one
  if (way === 'This') [from, until] = [Date.UTC(...start), move(...start, 1)];
  else if (!(n > 0)) return [];
  else if (whole) [from, until] = way === 'Last' ? [move(...start, -n), Date.UTC(...start)] : [move(...start, 1), move(...start, n + 1)];
  else if (way === 'Last') { const end = Date.UTC(y, m, d + (withToday ? 1 : 0)), e = new Date(end); [from, until] = [move(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate(), -n), end]; }
  else { const begin = Date.UTC(y, m, d + (withToday ? 0 : 1)), b = new Date(begin); [from, until] = [begin, move(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate(), n)]; }
  return { from: iso(from), to: iso(until - 1) };
}
export const day = x => Math.floor(Date.parse(/Z$/.test(x) ? x : x + (x.includes('T') ? 'Z' : 'T00:00:00Z')) / DAY);
export const dayText = n => { const d = new Date(n * DAY); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`; };
export const dayStart = n => iso(n * DAY), dayEnd = n => iso((n + 1) * DAY - 1);
