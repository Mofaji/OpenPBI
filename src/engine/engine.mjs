// One report's engine: DAX in, rows out. Server only.
import fs from 'node:fs';
import path from 'node:path';
import { DuckDBInstance } from '@duckdb/node-api';
import { createCompiler } from 'dax-sql';
import { tmslToModel } from 'dax-sql/formats/tmsl.js';
import { Compiler } from '../../node_modules/dax-sql/src/compiler.js'; // not one of its public parts
import { fn } from '../../node_modules/dax-sql/src/ir.js';
import './months.mjs';

// dax-sql 0.4 and 0.5 leave a date as it is in three places where Power BI takes its day number: number - date, -date and DIVIDE.
const { scalar } = Compiler.prototype, isDate = x => x.t === 'date' || x.t === 'datetime', dayNumber = x => isDate(x) ? fn('date_serial', [x], 'double', { strict: true }) : x;
Compiler.prototype.scalar = function (...args) {
  const x = scalar.apply(this, args), fix = x.k === 'op' ? x.op === 'neg' || (x.op === 'sub' && !isDate(x.a[0])) : x.k === 'fn' && x.name === 'divide';
  return fix && x.a.some(isDate) ? { ...x, a: x.a.map(dayNumber), t: 'double' } : x;
};

// Four places where the SQL from dax-sql is stricter than Power BI, or does not run:
// - INT(TRUE()) becomes floor(BOOLEAN), which DuckDB refuses. Our macro casts first.
// - DuckDB can calculate both sides of IF(HASONEVALUE(x), VALUES(x), ...), so the "multiple values" error
//   of the unused side stops the query. For text we return a marker and raise the error only if it is in the answer.
// - ROUND of a number below 1E-294 multiplies by more than a DOUBLE can hold and gives NaN. Our macro stops at 1E300.
// - XIRR uses columns of several levels inside a lambda, and DuckDB 1.5 does not find them there. Subqueries calculate the same.
export const MULTIPLE = 'A table of multiple values was supplied where a single value was expected.', MARK = '\u0001multiple values';
export const adapt = sql => strict(sql.replaceAll(`CAST(error('${MULTIPLE}') AS VARCHAR)`, `'${MARK}'`));
// The same without the marker: every such error stops the query.
const strict = sql => sql
  .replaceAll('power(10e0, (14 -', 'pb_ten((14 -')
  .replace(/list_reduce\(list_transform\(flows, lambda f: f\.amount\*pow\(1\+\(\((.*?)\)-1\), -\(f\.dt-first_dt\)\/365\.0\)\), lambda p, q: p\+q\)/g, '(SELECT sum(u.f.amount*pow(1+(($1)-1), -(u.f.dt-first_dt)/365.0)) FROM (SELECT unnest(flows) AS f) AS u)')
  .replace(/list_position\(list_transform\(range\(1,64\), lambda j: ([^]*?) (<|>=) 0\), true\)/g, '(SELECT min(j) FROM (SELECT unnest(range(1,64)) AS j) AS steps WHERE $1 $2 0)')
  .replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|\bfloor\(/gi, m => /^floor/i.test(m) ? 'pb_floor(' : m);

// For numbers, dates and true/false no marker can be told from a value. So the query runs twice, with a very small and a very large value in that place.
// The same answer both times means that the unused side was the problem. Different answers mean that the error is real.
// ponytail: a formula that only asks whether the value equals something gets "no" where Desktop shows an error. It needs a compiler that skips the unused side.
const STAND = { BIGINT: ['-4611686018427387001', '4611686018427387001'], DOUBLE: ['-1.23456789e200', '1.23456789e200'], TIMESTAMP: ["'0123-04-05 06:07:08'", "'8765-04-03 02:01:00'"], DATE: ["'0123-04-05'", "'8765-04-03'"], BOOLEAN: ['true', 'false'] };
const stand = (sql, i) => sql.replace(/CAST\(error\('A table of multiple values was supplied where a single value was expected\.'\) AS (\w+)\)/g, (all, type) => STAND[type] ? `CAST(${STAND[type][i]} AS ${type})` : all);
// For a running total, such as SUMX(FILTER(t, t[Week] <= _week), ...), dax-sql compares the keys with a blank as the number 0. DuckDB refuses that for a date, so dates are compared by a number then.
const dated = sql => sql.replace(/(?<=ORDER BY |\(|= )COALESCE\((_c\d+), 0\)(?= (?:ASC|DESC) NULLS| = COALESCE\(_c\d+, 0\)\)|\))/g, 'COALESCE(pb_moment($1), 0)');
async function answer(con, sql) {
  const ask = async text => (await con.runAndReadAll(text)).getRowsJS();
  try { return await ask(sql); } catch (e) {
    if (/ (TIMESTAMP|DATE) and INTEGER_LITERAL in COALESCE/.test(e.message) && dated(sql) !== sql) return answer(con, dated(sql));
    if (!e.message.includes(MULTIPLE) || stand(sql, 0) === sql) throw e;
    const [a, b] = [await ask(stand(sql, 0)), await ask(stand(sql, 1))], plain = rows => JSON.stringify(rows, (_, v) => typeof v === 'bigint' ? `${v}n` : v);
    if (plain(a) !== plain(b)) throw e;
    return a;
  }
}

// How long an answer stays right when its SQL asks for the time or the date, in milliseconds; undefined: always. The SQL shows it wherever the DAX has it: in a measure behind a measure, a function or the filter of a role.
// ponytail: a date counts for a quarter of an hour, because midnight falls on one in every time zone. Count to the midnight of the server when that asks slow measures too often.
const lasting = sql => /\bnow\(\)/i.test(sql) ? 60_000 : /\bcurrent_date\b/i.test(sql) ? 900_000 : undefined;

export async function macros(con) {
  await con.run('CREATE OR REPLACE TEMP MACRO pb_floor(x) AS floor(CAST(x AS DOUBLE))');
  await con.run('CREATE OR REPLACE TEMP MACRO pb_moment(x) AS coalesce(try_cast(x AS DOUBLE), epoch_us(try_cast(x AS TIMESTAMP)) + 2209161600000000)'); // from 30 December 1899, the blank date of DAX
  await con.run('CREATE OR REPLACE TEMP MACRO pb_ten(n) AS power(10e0, least(n, 300))');
}
// The named formats of a model, in the letters of the other formats.
const NAMED = { 'short date': 'm/d/yyyy', 'long date': 'dddd, mmmm d, yyyy', 'medium date': 'dd-mmm-yy', 'general date': 'm/d/yyyy h:mm:ss AM/PM', 'short time': 'h:mm AM/PM', 'long time': 'h:mm:ss AM/PM', 'medium time': 'hh:mm AM/PM', 'general number': 'General', currency: '$#,0.00', fixed: '0.00', standard: '#,0.00', percent: '0.00%', scientific: '0.00E+00' };
export const plainFormat = format => NAMED[format?.trim().toLowerCase()] ?? format;
// The user-defined functions of a model, written in front of a query. One that cannot be read is left out: only the formulas that use it fail then.
export function withFunctions(bim) {
  const written = f => `FUNCTION ${f.name} = ${[f.expression].flat().join('\n')}\n`, reads = createCompiler(tmslToModel({ model: { tables: [{ name: 'T', columns: [] }] } }), { tableSource: t => t.name });
  const all = (bim.model.functions ?? []).filter(f => { try { return reads.compileAll(`DEFINE ${written(f)}EVALUATE ROW("v", 1)`); } catch { return false; } }).map(written).join('');
  return dax => !all ? dax : /^\s*DEFINE\b/i.test(dax) ? dax.replace(/^\s*DEFINE\b/i, m => `${m} ${all}`) : `DEFINE ${all}${dax}`;
}
export const quote = name => '"' + name.replace(/"/g, '""') + '"';

// data: the folder of data.duckdb, when a refresh put newer data in another one.
export async function openReport(dir, data = dir) {
  const bim = JSON.parse(fs.readFileSync(path.join(dir, 'model.json'), 'utf8'));
  // Power BI exposes a measure's dynamic format string as a hidden measure '_<name> FormatString'.
  for (const x of bim.model.tables.flatMap(t => [...t.columns ?? [], ...t.measures ?? []])) if (x.formatString) x.formatString = plainFormat(x.formatString);
  for (const t of bim.model.tables) t.measures = (t.measures ?? []).flatMap(m => m.formatStringDefinition
    ? [m, { name: `_${m.name} FormatString`, expression: [m.formatStringDefinition.expression].flat().join('\n').replace(/\bSELECTEDMEASURE\s*\(\s*\)/gi, () => `[${m.name.replaceAll(']', ']]')}]`), isHidden: true }] : [m]);
  const model = tmslToModel(bim), full = withFunctions(bim);
  const roleNames = new Set((bim.model.roles ?? []).map(r => r.name));
  const db = await DuckDBInstance.create(path.join(data, 'data.duckdb'), { access_mode: 'READ_ONLY', memory_limit: '1GB', threads: '4' });
  const setup = await db.connect();
  await setup.run('SET enable_external_access = false');
  await setup.run('SET lock_configuration = true');
  // An imported table has DAX's blank row only when a fact refers to a key the table lacks. The compiler assumes it always does.
  const source = { tableSource: t => quote(t.name), columnNames: 'dax' };
  const check = createCompiler(model, source).factsCheck();
  const facts = check.sql ? check.read((await setup.runAndReadAll(check.sql)).getRowsJS()[0]) : undefined;
  for (const r of model.relationships ?? []) r.assumeIntegrity = facts?.orphans[`${r.name}|${r.from.table}|${r.from.column}`] === false;
  setup.closeSync();

  // Does any formula ask who is looking? Then an answer belongs to one person, also without roles.
  // No \b in front: in JSON a line break or a tab before the name is \n or \t, and that letter would hide it.
  const personal = /USER(NAME|PRINCIPALNAME|OBJECTID|CULTURE)\b|CUSTOMDATA\b/i.test(JSON.stringify(bim));
  // A filter of a role that needs one value and finds two for this person stops everything, as in Power BI. With the marker, "is not" would let all rows through.
  const checked = new Map(); // person and roles -> promise
  function sound(compiler, user, roles) {
    const key = JSON.stringify([user ?? null, [...roles].sort()]);
    if (!checked.has(key)) checked.set(key, (async () => {
      const filtered = new Set(bim.model.roles.filter(r => roles.includes(r.name)).flatMap(r => (r.tablePermissions ?? []).map(p => p.name)));
      for (const name of filtered) for (const { sql } of compiler.compileAll(full(`EVALUATE ROW("n", COUNTROWS('${name.replaceAll("'", "''")}'))`))) if (sql.includes(MULTIPLE)) {
        const con = await db.connect();
        try { await macros(con); await con.runAndReadAll(strict(sql)); } finally { con.closeSync(); }
      }
    })().catch(e => { if (!e.message.includes(MULTIPLE)) checked.delete(key); throw e; }));
    return checked.get(key);
  }

  // identity: { unrestricted: true } or { user, roles }. A model with roles never opens without one.
  function as(identity = {}) {
    const { unrestricted = false, user, roles = [] } = identity;
    if (roleNames.size && !unrestricted && !roles.length) throw new Error('No role assigned for this report');
    for (const r of roles) if (!roleNames.has(r)) throw new Error(`Unknown role: ${r}`);
    const compiler = createCompiler(model, {
      ...source, ...(facts && { facts }), ...(user ? { user } : {}), ...(roles.length && !unrestricted ? { roles } : {}),
    });
    return {
      compile: dax => compiler.compileAll(full(dax)),
      // One result per EVALUATE.
      async queryAll(dax, { timeout = 60000 } = {}) {
        const statements = compiler.compileAll(full(dax));
        if (roles.length && !unrestricted) await sound(compiler, user, roles);
        // The largest one that worked in 13 real reports has 2.1 million characters. DuckDB needs minutes just to read more.
        if (statements.some(s => s.sql.length > 3e6)) throw new Error('Interrupted: too large to calculate');
        const con = await db.connect();
        const timer = setTimeout(() => con.interrupt(), timeout);
        try {
          await macros(con);
          const results = [];
          for (const { sql, columns } of statements) {
            const rows = await answer(con, adapt(sql));
            if (rows.some(r => r.some(v => typeof v === 'string' && v.includes(MARK)))) throw new Error(MULTIPLE);
            results.push({ columns, rows, lasts: lasting(sql) });
          }
          return results;
        } finally { clearTimeout(timer); con.closeSync(); }
      },
      async query(dax, options) { return (await this.queryAll(dax, options))[0]; },
      describe: () => compiler.describe(),
    };
  }
  return { as, bim, personal, close: () => db.closeSync() };
}
