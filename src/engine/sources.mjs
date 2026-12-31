// Where tables can be loaded from, and what the Power Query text of a file tells about it. Extensions of DuckDB do the reading. The one for SQL Server is made by other people.
import { inflateRawSync } from 'node:zlib';

export const KINDS = {
  postgres: { name: 'PostgreSQL', hint: 'Also Supabase, Neon and Amazon RDS.', port: 5432, call: 'postgres_query', quote: s => `"${s.replaceAll('"', '""')}"` },
  mssql: { name: 'SQL Server', hint: 'Also Azure SQL. Leave the user name empty to sign in with the Windows account that runs OpenPBI. The connector is open-source code of other people, which the makers of DuckDB do not check. This server downloads it the first time you use it.', port: 1433, unchecked: true, call: 'mssql_scan', quote: s => `[${s.replaceAll(']', ']]')}]` },
  mysql: { name: 'MySQL', hint: 'Also MariaDB.', port: 3306, call: 'mysql_query', quote: s => '`' + s.replaceAll('`', '``') + '`' },
  files: { name: 'CSV, Excel or Parquet files', hint: 'A folder on the computer that runs OpenPBI, or a web address that starts with https://.', quote: s => `"${s.replaceAll('"', '""')}"` },
};
export const text = s => `'${String(s).replaceAll("'", "''")}'`;

// The statements that connect to a database under the name `as`. They hold the password: never log them.
// roots: a file with the certificates of the authorities to trust.
export function attach(kind, { host, port, database, user, tls }, password, as, roots) {
  const secret = values => `CREATE OR REPLACE SECRET ${as} (TYPE ${kind}, ${Object.entries(values).map(([k, v]) => `${k} ${typeof v === 'string' ? text(v) : v}`).join(', ')})`;
  const place = { host, port, database, user, password };
  if (kind === 'postgres') return [secret(place), `ATTACH ${text({ verify: `sslmode=verify-full sslrootcert='${roots}'`, trust: 'sslmode=require', off: 'sslmode=disable' }[tls] + ' connect_timeout=15')} AS ${as} (TYPE postgres, SECRET ${as}, READ_ONLY)`];
  if (kind === 'mysql') return [secret({ ...place, ssl_mode: { verify: 'verify_identity', trust: 'required', off: 'disabled' }[tls], ...(tls === 'verify' && { ssl_ca: roots }) }), `ATTACH '' AS ${as} (TYPE mysql, SECRET ${as}, READ_ONLY)`];
  // The connector for DuckDB 1.5.6 encrypts but never checks the certificate, so the form offers no such choice (`unchecked`).
  const how = tls === 'off' ? 'Encrypt=no' : 'Encrypt=yes;TrustServerCertificate=yes';
  if (user) return [secret({ ...place, use_encrypt: tls !== 'off' }), `ATTACH ${text(how)} AS ${as} (TYPE mssql, SECRET ${as}, READ_ONLY)`];
  return [`ATTACH ${text(`Server=${host},${port};Database=${database};Trusted_Connection=yes;${how}`)} AS ${as} (TYPE mssql, READ_ONLY)`];
}

// The texts below come from a file or a commit. So a process of its own reads them (readSources in pool.mjs), and each in a time that grows no faster than its length, up to a limit.
const LONG = 5e4;

// What the Power Query texts of these tables tell -> table -> { rows: the SQL of rows that were typed into the file, typed: the text itself makes the rows, found: where it reads them, reads: the tables it uses }.
export function explain({ parameters, tables }, names) {
  let left = 20e6;
  return new Map(names.map(name => {
    const m = tables[name].expression, rows = typed(m)?.sql, found = rows ? null : suggest(m, parameters);
    if (rows && (left -= rows.length) < 0) throw Object.assign(new Error('The rows that are typed into its tables are larger than 20 MB.'), { code: 'SEMANTIC' });
    return [name, { rows, typed: !!rows || !found && /#table\s*\(|Table\.From(Rows|List|Records)\s*\(/.test(m.replace(/"(?:[^"]|"")*"/g, '""')), found, reads: [...namesIn(m)].filter(o => o !== name && Object.hasOwn(tables, o)) }];
  }));
}

// The names that an M expression uses: plain words, and those in #"...". What stands in other texts is not a name.
const namesIn = m => new Set(Array.from(m.matchAll(/#"((?:[^"]|"")*)"|"(?:[^"]|"")*"|[\p{L}\p{M}\p{N}_.]+/gu), ([word, quoted]) => quoted?.replaceAll('""', '"') ?? word));

// The value of an M expression made of texts, parameters and &, or null. left: how much may still be read, because a parameter can name others many times.
function known(expression, parameters, depth = 0, budget = { left: LONG }) {
  if ((budget.left -= expression.length + 1) < 0) return null;
  const parts = expression.match(/"(?:[^"]|"")*"|#"(?:[^"]|"")*"|&|[\w.]+|\S/g) ?? [];
  let out = '';
  for (const [i, p] of parts.entries()) {
    if (i % 2) { if (p === 'meta') break; if (p !== '&') return null; continue; }
    if (p.startsWith('"')) { out += p.slice(1, -1).replaceAll('""', '"'); continue; }
    const name = p.startsWith('#"') ? p.slice(2, -1) : p, value = Object.hasOwn(parameters, name) && depth < 5 ? known(parameters[name], parameters, depth + 1, budget) : null;
    if (value === null) return null;
    out += value;
  }
  return parts.length ? out : null;
}
// The arguments of the first call of an M function, as text.
function args(m, name) {
  const start = m.indexOf(name + '(');
  if (start < 0) return null;
  const out = [''];
  let deep = 0;
  for (const [t] of m.slice(start + name.length + 1).matchAll(/"(?:[^"]|"")*"|[^"]/g)) {
    if (!deep && t === ')') break;
    if (!deep && t === ',') { out.push(''); continue; }
    if ('([{'.includes(t)) deep++; else if (')]}'.includes(t)) deep--;
    out[out.length - 1] += t;
  }
  return out.map(a => a.trim());
}

// Rows that were typed into the file (Enter data, or #table with plain values) -> { sql } that gives them, or null when it is anything else.
export function typed(m) {
  const type = m.indexOf('type table ['), names = type < 0 ? [] : [...(/^type table \[([\s\S]*?)\]\s*[,)]/.exec(m.slice(type, type + LONG))?.[1] ?? '').matchAll(/(?:#"((?:[^"]|"")*)"|([\p{L}_][\p{L}\p{N}_. ]*))\s*(=?)/gu)].flatMap(([, a, b, is]) => is ? [a?.replaceAll('""', '"') ?? b.trim()] : []);
  let rows;
  const packs = [...m.matchAll(/Binary\.FromText\(\s*"([\w+/=]*)"\s*,\s*BinaryEncoding\.Base64/g)], packed = packs.length === 1 && ['Table.FromRows(', 'Json.Document(', 'Binary.Decompress(', 'Compression.Deflate'].every(f => m.includes(f)) && packs[0][1];
  if (packed) try { rows = JSON.parse(inflateRawSync(Buffer.from(packed, 'base64'), { maxOutputLength: 2e7 })); } catch { return null; }
  else {
    const list = args(m, '#table')?.[1];
    if (!list?.startsWith('{')) return null;
    rows = [];
    let row = null, sign = '';
    // Texts, numbers, dates, true, false and null. Anything else is a calculation, which is not done here.
    for (const [t, string, date, number, word, mark] of list.slice(1, -1).matchAll(/"((?:[^"]|"")*)"|#(?:date|datetime)\(([\d\s,.]+)\)|(\d+(?:\.\d+)?(?:e[+-]?\d+)?)|(true|false|null)\b|([{},-])|\/\/.*|\S/gi)) {
      if (t.startsWith('//')) continue;
      if (mark === '{') { if (row) return null; row = []; } else if (mark === '}') { if (!row) return null; rows.push(row); row = null; } else if (mark === ',') continue;
      else if (mark === '-') { sign = '-'; continue; }
      else if (!row || (string === undefined && !date && !number && !word)) return null;
      else row.push(string !== undefined ? string.replaceAll('""', '"').replaceAll('#(lf)', '\n').replaceAll('#(cr)', '\r').replaceAll('#(tab)', '\t') : date ? (([y, mo, d, h = 0, mi = 0, s = 0]) => `${y}-${mo}-${d} ${h}:${mi}:${s}`)(date.split(',').map(x => x.trim().padStart(2, '0'))) : number ? sign + number : word === 'null' ? null : word);
      sign = '';
    }
  }
  if (!names.length || !Array.isArray(rows) || rows.some(r => !Array.isArray(r) || r.length !== names.length)) return null;
  const row = r => `(${r.map(v => v === null ? 'NULL::VARCHAR' : text(v)).join(', ')})`, as = names.map(n => `"${n.replaceAll('"', '""')}"`).join(', ');
  const { more, renames } = steps((packed ? m.replace(packed, '') : m).replace(/#table|Table\.FromRows|Json\.Document|Binary\.\w+|BinaryEncoding\.\w+|Compression\.\w+/g, ''));
  if (more.length) return null;
  return { sql: `SELECT *${renames.map(([a, b]) => `, "${a.replaceAll('"', '""')}" AS "${b.replaceAll('"', '""')}"`).join('')} FROM (${rows.length ? `VALUES ${rows.map(row).join(', ')}` : `SELECT ${names.map(() => 'NULL::VARCHAR').join(', ')} WHERE false`}) AS typed(${as})` };
}

const PLAIN = /^(Csv\.Document|Excel\.Workbook|File\.Contents|Web\.Contents|Table\.(PromoteHeaders|TransformColumnTypes|RenameColumns|SelectColumns|RemoveColumns|ReorderColumns)|Sql\.Databases?|PostgreSQL\.Database|MySQL\.Database|Value\.NativeQuery|QuoteStyle\.\w+|ExtraValues\.\w+|(Int64|Currency|Percentage|Decimal|Number|Text|Date|DateTime|Time|Logical|Any)\.Type|MissingField\.\w+)$/;

// What a Power Query text does after reading: functions that change rows or values, and new names for columns.
// More than 20 changes of names are not read: then the query has to do them, and it is not used by itself.
const steps = (m, calls = [...m.matchAll(/Table\.RenameColumns\(/g)]) => ({
  more: [...(calls.length > 20 ? ['more than 20 times Table.RenameColumns'] : []), ...new Set(m.replace(/"(?:[^"]|"")*"/g, '""').match(/\b[A-Z]\w*\.[A-Z]\w+\b(?=\s*[(,)}]|$)/g) ?? [])].filter(f => !PLAIN.test(f)),
  renames: calls.slice(0, 20).flatMap(({ index }) => [...(args(m.slice(index, index + LONG), 'Table.RenameColumns')[1] ?? '').matchAll(/\{\s*"((?:[^"]|"")*)"\s*,\s*"((?:[^"]|"")*)"\s*\}/g)].map(([, a, b]) => [a.replaceAll('""', '"'), b.replaceAll('""', '"')])),
});

// Power Query is not run here. For a simple source its text says enough to write the query: -> { kind, place, sql, more } or null.
// more: functions of the file that change rows or values, which the query has to do itself.
export function suggest(m, parameters) {
  if (m.length > LONG) return null;
  const lit = x => x && known(x, parameters), web = args(m, 'Web.Contents'), below = /\bRelativePath\s*=\s*([^,\]]+)/.exec(web?.[1] ?? '')?.[1];
  const file = lit(args(m, 'File.Contents')?.[0]) ?? (below ? [lit(web[0]), lit(below)].every(Boolean) && `${lit(web[0]).replace(/\/?$/, '/')}${lit(below)}` : lit(web?.[0]));
  // A usual step after reading: empty texts in all columns become blanks.
  const blanks = /Table\.ReplaceValue\(\s*(?:#"[^"]*"|[\w.\p{L}]+)\s*,\s*""\s*,\s*null\s*,\s*Replacer\.ReplaceValue\s*,\s*Table\.ColumnNames\([^()]*\)\s*\)/gu;
  const { more, renames } = steps(m.includes('Csv.Document(') ? m.replace(blanks, '') : m);
  const select = (kind, from) => `SELECT *${renames.map(([a, b]) => `, ${KINDS[kind].quote(a)} AS ${KINDS[kind].quote(b)}`).join('')} FROM ${from}`;
  if (file) {
    const cut = Math.max(file.lastIndexOf('/'), /^https?:/i.test(file) ? -1 : file.lastIndexOf('\\')) + 1, name = file.slice(cut), place = file.slice(0, cut);
    if (m.includes('Excel.Workbook(')) {
      const sheet = /\[\s*Item\s*=\s*"((?:[^"]|"")*)"\s*,\s*Kind\s*=\s*"(\w+)"/.exec(m);
      return { kind: 'files', place, file: name, sql: select('files', `read_xlsx(${text(name)}${sheet?.[2] === 'Sheet' ? `, sheet = ${text(sheet[1].replaceAll('""', '"'))}` : ''}, header = true)`), more: sheet && sheet[2] !== 'Sheet' ? [`${sheet[2]} "${sheet[1]}" in the workbook`, ...more] : more };
    }
    const delimiter = /Delimiter\s*=\s*"((?:[^"]|"")*)"/.exec(m)?.[1];
    // As in Power Query, every value is a text first, and an empty one is an empty text and not a blank.
    if (m.includes('Csv.Document(')) return { kind: 'files', place, file: name, sql: select('files', `read_csv(${text(name)}, header = true, all_varchar = true, nullstr = '${blanks.test(m) ? '' : '\\N'}'${delimiter && delimiter !== ',' ? `, delim = ${text(delimiter === '#(tab)' ? '\\t' : delimiter)}` : ''})`), more };
    if (m.includes('Parquet.Document(')) return { kind: 'files', place, file: name, sql: select('files', `read_parquet(${text(name)})`), more: more.filter(f => f !== 'Parquet.Document') };
    return null;
  }
  for (const [call, kind] of [['Sql.Database', 'mssql'], ['Sql.Databases', 'mssql'], ['PostgreSQL.Database', 'postgres'], ['MySQL.Database', 'mysql']]) {
    const found = args(m, call);
    if (!found) continue;
    const host = lit(found[0]), database = call === 'Sql.Databases' ? /\{\s*\[\s*Name\s*=\s*"((?:[^"]|"")*)"/.exec(m)?.[1] : lit(found[1]);
    const own = /\bQuery\s*=\s*("(?:[^"]|"")*")/.exec(m)?.[1] ?? args(m, 'Value.NativeQuery')?.[1], query = own && lit(own)?.replaceAll('#(lf)', '\n').replaceAll('#(cr)', '').replaceAll('#(tab)', '\t');
    const item = /\[\s*(?:Schema\s*=\s*"((?:[^"]|"")*)"\s*,\s*)?Item\s*=\s*"((?:[^"]|"")*)"/.exec(m), q = KINDS[kind].quote;
    const sql = query ? (renames.length ? select(kind, `(${query}) AS source`) : query) : item ? select(kind, `${item[1] && kind !== 'mysql' ? q(item[1]) + '.' : ''}${q(item[2])}`) : '';
    return { kind, place: [host, database].filter(Boolean).join(' / '), host, database, sql, more };
  }
  return null;
}
