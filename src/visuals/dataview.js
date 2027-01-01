// The rows of a visual in the shape that Power BI gives to a custom visual (a DataView). No React in here, so that the tests can read it.
// Names of tables, columns and measures stay on the server: a field is called f<number>.<its name on the page>.

const KINDS = { text: [1, 1], integer: [260, 4], number: [259, 3], dateTime: [519, 7], bool: [5, 5], none: [0, 0] };
const kindOf = (f, i, rows, decimals) => {
  if (f.type) return { string: 'text', dateTime: 'dateTime', boolean: 'bool', int64: 'integer' }[f.type] ?? 'number';
  const values = rows.map(r => r['p' + i]).filter(v => v !== null && v !== undefined), [v] = values;
  return typeof v === 'number' ? !decimals.includes(i) && values.every(Number.isInteger) ? 'integer' : 'number' : typeof v === 'boolean' ? 'bool' : typeof v === 'string' ? /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) ? 'dateTime' : 'text' : 'number';
};
// Dates have no time zone in Power BI: midnight in the data is midnight for the reader.
const local = v => { const [y, m, d, h, i, s] = String(v).split(/\D/).map(Number), ms = /\.(\d+)/.exec(v)?.[1]; const date = new Date(y, m - 1, d, h || 0, i || 0, s || 0, ms ? Math.round(Number('0.' + ms) * 1000) : 0); return y < 100 ? new Date(date.setFullYear(y)) : date; };
const unlocal = v => { const d = v instanceof Date ? v : new Date(v); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds())).toISOString(); };

// A model writes date formats as Visual Basic did (mmm = month, nn = minutes); a visual gets them as .NET writes them.
const NAMED = { 'general date': 'G', 'long date': 'D', 'short date': 'd', 'long time': 'T', 'short time': 't' };
export function netFormat(format) {
  const noon = /AM\/PM|t/i.test(format);
  let hour = false;
  return NAMED[format.toLowerCase()] ?? format.replace(/"[^"]*"|\\.|AM\/PM|-|([hnmsdy])\1*/gi, (t, letter, at) => {
    if (t === '-') return '\\-';
    if (!letter) return /^AM/i.test(t) ? 'tt' : t;
    const kind = letter.toLowerCase(), minutes = kind === 'n' || kind === 'm' && (hour || /^[^a-z]*s/i.test(format.slice(at + t.length)));
    hour = kind === 'h';
    if (kind === 'd' && t.length === 1) return '%d';
    return hour ? noon ? t.toLowerCase() : t.toUpperCase() : (minutes ? 'm' : kind === 'm' ? 'M' : kind).repeat(t.length);
  });
}

// custom: from the definition, { twins: { number: the same field in an earlier role } }. o: the settings of the report, filled with the values of measures.
export function dataViewOf({ fields = [], rows = [], levels = [], decimals = [] }, { capabilities = {}, custom = {}, o = {}, marked = false }) {
  const mapping = capabilities.dataViewMappings?.[0] ?? {}, twins = custom.twins ?? {}, columns = [], at = {}; // at: field number -> column
  fields.forEach((f, i) => {
    const first = at[twins[i]];
    if (first) { first.roles[f.role] = true; at[i] = first; return; }
    const kind = kindOf(f, i, rows, decimals), [underlyingType, primitiveType] = KINDS[kind];
    columns.push(at[i] = { roles: { [f.role]: true }, displayName: f.label, queryName: `f${i}.${f.label}`, index: columns.length, ...(f.format && { format: kind === 'dateTime' ? netFormat(f.format) : f.format }), ...(!f.type && { isMeasure: true }),
      type: { underlyingType, extendedType: underlyingType, primitiveType, category: null, categoryString: f.image ? 'ImageUrl' : null, text: kind === 'text', numeric: kind === 'integer' || kind === 'number', integer: kind === 'integer', bool: kind === 'bool', dateTime: kind === 'dateTime', duration: false, binary: false, json: false, none: false, ...(kind === 'dateTime' && { temporal: { underlyingType } }), ...(f.image && { misc: { imageUrl: true } }) } });
  });
  const own = fields.map((_, i) => i).filter(i => !(i in twins)), number = new Map(own.map(i => [at[i], i])), inRole = role => columns.filter(c => c.roles[role]).map(c => number.get(c));
  const value = (r, i) => { const v = r?.['p' + i] ?? null; return v !== null && at[i].type.dateTime ? local(v) : v; };
  const source = i => { const f = rows.length && !fields[i].type ? rows.find(r => r['f' + i])?.['f' + i] : undefined; return f ? { ...at[i], format: f } : at[i]; }; // a format that a measure works out itself
  const isGroup = i => !!fields[i].type, pointOf = (r, list) => ({ point: Object.fromEntries(list.filter(isGroup).map(i => [i, r['p' + i] ?? null])) });
  const view = { metadata: { columns: own.map(source), objects: settings(o, capabilities) } };
  if (!Object.keys(view.metadata.objects).length) delete view.metadata.objects;
  if (!fields.length) return { view };
  const roles = part => part ? (part.select ?? [part]).flatMap(p => p.for?.in ?? p.bind?.to ?? []) : [];

  if (mapping.table) {
    // Measured: Power BI hands dates over as texts in a table, and in every category after the first.
    view.table = { columns: own.map(source), rows: rows.map(r => own.map(i => { const v = value(r, i); return v instanceof Date ? v.toISOString() : v; })), identity: rows.map(r => pointOf(r, own)) };
    return { view };
  }
  if (mapping.matrix) {
    const down = inRole(roles(mapping.matrix.rows)[0]), values = roles(mapping.matrix.values).flatMap(inRole), all = [{ open: down, rows }, ...levels];
    const cells = r => Object.fromEntries(values.map((i, k) => [k, { value: value(r, i), ...(k && { valueSourceIndex: k }) }]));
    const find = path => all.find(l => l.open.length === path.length)?.rows.find(r => path.every(([i, v]) => r['p' + i] === v));
    const branch = (part, path, depth) => {
      const total = find(path), i = down[depth], out = [];
      if (i !== undefined) for (const [v, list] of Map.groupBy(part, r => r['p' + i])) {
        const here = [...path, [i, v]], deeper = depth + 1 < down.length, shown = value(list[0], i);
        out.push({ level: depth, value: shown, levelValues: [{ value: shown, levelSourceIndex: 0 }], identity: { point: Object.fromEntries(here) }, ...(deeper ? { children: branch(list, here, depth + 1) } : { values: cells(list[0]) }) });
      }
      if (total) out.push({ level: depth, isSubtotal: true, values: cells(total) });
      return out;
    };
    view.matrix = { rows: { levels: down.map(i => ({ sources: [source(i)] })), root: { children: branch(rows, [], 0) } }, columns: { levels: [{ sources: values.map(source) }], root: { children: values.map((_, k) => ({ level: 0, ...(k && { levelSourceIndex: k }) })) } }, valueSources: values.map(source) };
    return { view };
  }
  if (mapping.single) view.single = { value: value(rows[0], inRole(mapping.single.role)[0]) };
  if (!mapping.categorical) return { view };

  const { categories, values: wanted } = mapping.categorical, across = roles(categories).flatMap(inRole).filter(isGroup), by = wanted?.group ? inRole(wanted.group.by).filter(isGroup)[0] : undefined, measures = [...new Set(roles(wanted?.group ?? wanted).flatMap(inRole).filter(i => !isGroup(i)))];
  const keyOf = r => JSON.stringify(across.map(i => r['p' + i] ?? null)), places = new Map(), first = [];
  const enter = r => { const k = keyOf(r); if (!places.has(k)) { places.set(k, places.size); first.push(r); } return places.get(k); };
  const order = by !== undefined && levels.find(l => l.open.length === across.length); // the categories by their own total, when the chart is sorted by a value
  const known = new Set(rows.map(keyOf));
  if (order) for (const r of order.rows) if (known.has(keyOf(r))) enter(r);
  if (across.length || by !== undefined) rows.forEach(enter);
  const count = across.length ? first.length : Math.min(1, rows.length), view_ = view.categorical = {};
  if (across.length) { const identity = first.map(r => pointOf(r, across)); view_.categories = across.map((i, n) => ({ source: source(i), values: first.map(r => value(r, i)).map(v => n && v instanceof Date ? v.toISOString() : v), identity })); }
  const list = [], groups = [], make = (i, part, extra, identity) => {
    const values = Array(count).fill(null), highlights = marked && Array(count).fill(null);
    part.forEach(r => { const k = across.length ? enter(r) : 0; values[k] = value(r, i); if (highlights) highlights[k] = r.part ? value(r.part, i) : null; });
    const numbers = values.filter(v => typeof v === 'number'), ends = numbers.length && across.length && by === undefined ? { minLocal: numbers.reduce((a, b) => Math.min(a, b)), maxLocal: numbers.reduce((a, b) => Math.max(a, b)) } : {};
    return list.push({ source: { ...source(i), ...extra }, values, ...ends, ...(highlights && { highlights }), ...(identity && { identity }) }) - 1;
  };
  if (by === undefined) { if (measures.length) groups.push({ values: measures.map(i => make(i, rows, {})) }); }
  else {
    const rank = r => r['o' + by] ?? r['p' + by], compare = (a, b) => { const [x, y] = [rank(a), rank(b)]; return x === y ? 0 : x === null ? -1 : y === null ? 1 : x < y ? -1 : 1; };
    for (const [name, part] of Map.groupBy([...rows].sort(compare), r => r['p' + by] ?? null)) { const identity = pointOf(part[0], [by]), shown = value(part[0], by); groups.push({ name: shown, identity, values: measures.map(i => make(i, part, { groupName: shown }, identity)) }); }
  }
  if (list.length) view_.values = list;
  if (by !== undefined) view.metadata.columns.push(...list.map(c => c.source));
  return { view, series: { groups, ...(by !== undefined && { source: source(by) }) } };
}

// The settings as Power BI writes them: a colour is { solid: { color } }.
function settings(o, capabilities) {
  const out = {};
  for (const [name, entries] of Object.entries(o)) {
    const all = Object.assign({}, ...entries.filter(e => e.id === undefined && e.col === undefined && !e.match)), types = capabilities.objects?.[name]?.properties;
    const kept = Object.entries(all).filter(([k, v]) => v !== undefined && types?.[k] && !types[k].type?.filter).map(([k, v]) => [k, types[k].type?.fill && typeof v === 'string' ? { solid: { color: v } } : v]);
    if (kept.length) out[name] = Object.fromEntries(kept);
  }
  return out;
}

// What a visual chose, from the frame: only values of fields that split its rows. All points have the same fields.
const plain = v => v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 4000);
export function pointsFrom(given, fields) {
  if (!Array.isArray(given)) return [];
  const read = p => p && typeof p === 'object' ? Object.fromEntries(Object.entries(p).filter(([k, v]) => /^\d{1,3}$/.test(k) && fields[k]?.type && plain(v))) : {};
  const all = new Map(given.slice(0, 1000).map(read).filter(p => Object.keys(p).length).map(p => [JSON.stringify(p), p])), [one] = all.values();
  return [...all.values()].filter(p => Object.keys(p).join() === Object.keys(one).join());
}

// A filter of Power BI's JSON form -> { field, choice } for a slicer of ours, or nothing. The target is a field of this visual, by our name or by the name on the page.
export function choiceFrom(filter, fields) {
  const { table, column } = filter?.target ?? {}, field = /^f\d{1,3}$/.test(table) ? Number(table.slice(1)) : fields.findIndex(f => f.type && f.label === column), f = fields[field];
  if (!f?.type) return undefined;
  const read = v => f.type === 'dateTime' && typeof v === 'string' ? Number.isNaN(Date.parse(v)) ? undefined : unlocal(v) : plain(v) ? v : undefined;
  if (filter.operator === 'In' && Array.isArray(filter.values) && filter.values.length <= 1000) { const values = filter.values.map(read); return values.includes(undefined) ? undefined : { field, choice: values.map(v => [v]) }; }
  if (!Array.isArray(filter.conditions) || !filter.conditions.length || filter.conditions.length > 2 || (filter.conditions.length > 1 && filter.logicalOperator !== 'And')) return undefined;
  const choice = {};
  for (const { operator, value } of filter.conditions) { const v = read(value), end = { GreaterThanOrEqual: 'from', LessThanOrEqual: 'to' }[operator]; if (v === undefined || v === null || !end || end in choice) return undefined; choice[end] = v; }
  return { field, choice };
}
// And back: what is chosen now, for the visual to show.
export function filterFrom(choice, field, f) {
  const target = { table: 'f' + field, column: f.label }, read = v => f.type === 'dateTime' && typeof v === 'string' ? local(v).toISOString() : v;
  if (Array.isArray(choice)) return choice.length ? { target, filterType: 1, operator: 'In', values: choice.map(([v]) => read(v)) } : undefined;
  const conditions = [['GreaterThanOrEqual', choice.from], ['LessThanOrEqual', choice.to]].filter(([, v]) => v !== undefined && v !== null).map(([operator, v]) => ({ operator, value: read(v) }));
  return conditions.length ? { target, filterType: 0, logicalOperator: 'And', conditions } : undefined;
}
