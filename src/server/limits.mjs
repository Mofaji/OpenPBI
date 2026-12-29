// How often something happened lately, such as failed sign-ins for one address.
// ponytail: counted in memory, for one server process. Move to the database when there are several.
const counts = globalThis.__openpbiCounts ??= new Map();
const recent = key => { const c = counts.get(key); return c && Date.now() < c.until ? c : null; };

export function count(key, minutes = 15) {
  const c = recent(key) ?? { n: 0, until: Date.now() + minutes * 60_000 };
  c.n++;
  counts.delete(key); counts.set(key, c); // to the end of the list
  if (counts.size > 100_000) counts.delete(counts.keys().next().value); // only the oldest goes, so a flood of new keys does not open everything again
}
export const over = (key, max) => (recent(key)?.n ?? 0) >= max;
export const forget = key => { counts.delete(key); };
