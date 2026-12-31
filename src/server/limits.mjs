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

// Work with the same key runs one after the other, also when the one before it failed.
const turns = globalThis.__openpbiTurns ??= new Map();
export function inTurn(key, work) {
  const turn = (turns.get(key) ?? Promise.resolve()).then(work, work), done = () => { if (turns.get(key) === turn) turns.delete(key); };
  turns.set(key, turn);
  turn.then(done, done);
  return turn;
}

// The website does all its work in one thread. With `await pause(person)` between the pieces of long work for one person, everybody else gets their turns after every 30 ms of it.
const began = globalThis.__openpbiBegan ??= new Map(); // person -> when work for them began in this round of the event loop
const others = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); }; // a request takes several rounds. When nobody else is there, twenty of them take no time.
export function pause(person) {
  if (!began.has(person)) { began.set(person, performance.now()); setImmediate(() => began.delete(person)); }
  else if (performance.now() - began.get(person) > 30) return inTurn(`pause ${person}`, others); // all the work of this person waits together
}

// The same for a page, which is made after the code that asks for it: resolves when the page before it was sent to this person, so they have one in memory and not a hundred.
// onSent(done) gets the function to call when this one was sent. One that hangs holds up the next for a few seconds.
export function afterSent(person, onSent, most = 5000) {
  const sent = new Promise(onSent);
  return new Promise(go => { inTurn(`page ${person}`, async () => { await others(); go(); await Promise.race([sent, new Promise(late => setTimeout(late, most).unref())]); }); });
}

// Everybody shares the memory of the website, so what one person has under way takes a limited part of it: questions without an answer, and the rows for them.
// work(add): add(bytes) counts until the work has ended, and stops it when it is too much. An estimate, as for the answers that are kept.
const MOST = 200e6, held = globalThis.__openpbiHeld ??= new Map(); // person -> bytes
export async function holding(person, work) {
  let own = 0, ended = false;
  const change = bytes => { const all = (held.get(person) ?? 0) + bytes; if (all) held.set(person, all); else held.delete(person); return all; };
  const add = bytes => {
    if (ended) return;
    own += bytes;
    if (change(bytes) > MOST) throw Object.assign(new Error('More data than the website can hold for one person'), { code: own > MOST ? 'LARGE' : 'BUSY' });
  };
  try { return await work(add); } finally { ended = true; change(-own); }
}
