// What dax-sql 0.7.0 calculates differently from Power BI Desktop, put right.
// These are not its public parts. So package.json names its exact version, and each repair has a test that fails when a part of dax-sql moves.
import { Compiler } from '../../node_modules/dax-sql/src/compiler.js';
import { Ctx } from '../../node_modules/dax-sql/src/context.js';
import { calendarArg } from '../../node_modules/dax-sql/src/functions/calendar.js';
import { TABLE } from '../../node_modules/dax-sql/src/functions/index.js';
import { unitArg } from '../../node_modules/dax-sql/src/functions/scalar.js';
import * as ir from '../../node_modules/dax-sql/src/ir.js';
import { Lowerer } from '../../node_modules/dax-sql/src/lower.js';
import { isDateKey, relSide } from '../../node_modules/dax-sql/src/model.js';
import { conjuncts, free, made, mapKids, refsOf } from '../../node_modules/dax-sql/src/passes/decorrelate.js';
import { fuseApplies } from '../../node_modules/dax-sql/src/passes/fuse-applies.js';
import { ownRows } from '../../node_modules/dax-sql/src/passes/own-rows.js';
import * as P from '../../node_modules/dax-sql/src/plan.js';

const { scalar, allSelected, filterArg, blankRowRels } = Compiler.prototype, { query, source, table1 } = Lowerer.prototype;

// 1. Dates in a calculation. Power BI takes the day number of a date in -date, DIVIDE, the functions in NUMBERS, a sum or a deviation of durations, and beside a number in IF, SWITCH and COALESCE.
const isDate = x => x.t === 'date' || x.t === 'datetime', dayNumber = x => isDate(x) ? ir.fn('date_serial', [x], 'double', { strict: true }) : x;
const NUMBERS = new Set(['MOD', 'QUOTIENT', 'POWER', 'SQRT', 'LN', 'LOG', 'LOG10']), DEVIATIONS = new Set(['STDEVX.S', 'VARX.S']);
// Marks an argument whose date is read as a number. Not "times 1": the functions write their argument several times, so a query with a few of them became ten times as long.
const number = a => a.k === 'empty' ? a : { k: 'number', of: a };
const mixed = list => list.some(isDate) && list.every(x => isDate(x) || ir.isNum(x.t) || x.t === 'blank');
// In a text, Power BI rounds a time to its nearest second. dax-sql cuts it off, so an average of 15:32:59.8 was 15:32 and not 15:33.
const toSecond = x => x.t !== 'datetime' ? x : ir.kase([[ir.fn('isblank', [x], 'bool', { nn: true }), ir.BLANK]], ir.fn('serial_date', [ir.op('div', ir.fn('int', [ir.op('add', ir.op('mul', dayNumber(x), ir.lit(86400)), ir.lit(0.5, 'double'))], 'int', { strict: true }), ir.lit(86400))], 'datetime', { strict: true }), 'datetime');
const timeText = x => x.k === 'case' ? { ...x, w: x.w.map(([test, v]) => [test, timeText(v)]), e: timeText(x.e) } : x.k === 'fn' && /format_date$/.test(x.name) ? { ...x, a: [toSecond(x.a[0]), ...x.a.slice(1)] } : x;
// The deviation of a fixed decimal number is one as well: four decimals.
const deviates = x => x.k === 'agg' ? x.arg?.t === 'decimal' : x.k === 'case' && deviates(x.e);

// 2. RANKX(ALL('Date'[Date]), [x]) in rows by date. dax-sql ranks among the rows of the table only. A date takes the place of every filter on its calendar, so Power BI ranks among all dates, also below a slicer on the month.
function wholeCalendar(compiler, ast, env) {
  const [all] = ast.args, column = all?.fn === 'ALL' && all.args.length === 1 && all.args[0].table && compiler.model.findColumn(all.args[0].table, all.args[0].name), replaced = new Set();
  if (column) compiler.replaceColumn(replaced, column);
  return env.ctx.level && env.ctx.filters.some(f => f.cols.some(c => c !== column && replaced.has(c))) ? { ...env, ctx: env.ctx.remove(() => false) } : env; // the same filters, without the shortcut
}

Compiler.prototype.scalar = function (ast, env) {
  if (ast.k === 'number') return dayNumber(this.scalar(ast.of, env));
  if (ast.k === 'call' && NUMBERS.has(ast.fn)) ast = { ...ast, args: ast.args.map(number) };
  if (ast.k === 'call' && DEVIATIONS.has(ast.fn)) ast = { ...ast, args: ast.args.map((a, i) => i ? number(a) : a) };
  if (ast.k === 'call' && ast.fn === 'RANKX') env = wholeCalendar(this, ast, env);
  const x = scalar.call(this, ast, env);
  if (x.k === 'agg' && x.arg && isDate(x.arg) && /^(sum|std|var)/.test(x.fn)) { const total = { ...x, arg: dayNumber(x.arg), t: 'double' }; return x.fn === 'sum' ? ir.fn('serial_date', [total], 'datetime') : total; }
  if (ast.k === 'call' && ast.fn === 'FORMAT') return timeText(x);
  if (ast.k === 'call' && /^STDEVX?\.[PS]$/.test(ast.fn) && deviates(x)) return ir.fn('cast', [x, ir.lit('decimal')], 'decimal', { strict: true });
  if (x.k === 'op' && x.op === 'concat' && x.a.some(v => v.t === 'datetime')) return { ...x, a: x.a.map(toSecond) };
  if (x.k === 'case' && x.t === 'variant' && mixed([...x.w.map(([, v]) => v), x.e])) return { ...x, w: x.w.map(([test, v]) => [test, dayNumber(v)]), e: dayNumber(x.e), t: 'double' };
  if (x.k === 'fn' && x.name === 'coalesce' && x.t === 'variant' && mixed(x.a)) return { ...x, a: x.a.map(dayNumber), t: 'double' };
  const fix = x.k === 'op' ? x.op === 'neg' : x.k === 'fn' && x.name === 'divide';
  return fix && x.a.some(isDate) ? { ...x, a: x.a.map(dayNumber), t: 'double' } : x;
};

// 3. ALLSELECTED puts back what was chosen for the columns in the rows of a visual, or of an iterator.
// - A column that CALCULATE has filtered or cleared since then keeps that, as in "share of the selection, last year". dax-sql puts the choice back there as well.
// - A filter in KEEPFILTERS stays beside the choice. dax-sql drops it.
// - ALLSELECTED(column) as a table gives what a slicer leaves of a column that is not in the rows. dax-sql gives all its values.
Compiler.prototype.filterArg = function (ast, env, keep, ofVisual) {
  const actions = filterArg.call(this, ast, env, keep, ofVisual);
  return ast.fn === 'KEEPFILTERS' && !ofVisual ? actions.map(a => a.kind === 'filter' ? { ...a, filter: { ...a.filter, kept: true } } : a) : actions;
};
const origin = f => { let { src } = f; while (src?.k === 'distinct' || src?.k === 'project') ({ src } = src); return src ?? f; };
Compiler.prototype.allSelected = function (ctx, env, columns, all) {
  const last = c => env.shadows.findLast(s => s.cols.has(c)), on = (filters, c) => filters.filter(f => f.cols.includes(c)), rowOf = f => f.kind === 'bind' ? f.val.row : null;
  const changed = c => {
    const chosen = last(c), now = on(env.ctx.filters, c);
    if (!chosen) return false;
    if (!chosen.src) return !now.some(f => rowOf(f)?.kind === 'key'); // the rows of a visual filter their columns by this row
    const before = on(chosen.ctx.filters, c);
    return before.length > 0 && !now.length || now.some(f => !f.kept && rowOf(f) !== chosen.row && !before.some(b => origin(b) === origin(f)));
  };
  const known = [...new Set([...columns ?? env.shadows.flatMap(s => [...s.cols])])], own = new Set(known.filter(c => changed(c) || all && !last(c)));
  const kept = new Ctx((all ? env.ctx : ctx).filters.filter(f => f.kept && f.cols.some(c => known.includes(c) && !own.has(c)))).remove(c => all && !known.includes(c));
  const beside = found => kept.filters.reduce((x, f) => x.add(f), found);
  if (!own.size) return beside(allSelected.call(this, ctx, env, columns, all));
  const back = new Set([...known, ...columns ? [] : ctx.filters.filter(f => f.via).flatMap(f => f.cols)].filter(c => !own.has(c)));
  const shadows = env.shadows.map(s => [...s.cols].some(c => own.has(c)) && !s.src ? { ...s, cols: new Set([...s.cols].filter(c => !own.has(c))), ctx: s.ctx.remove(c => own.has(c)) } : s);
  return beside(allSelected.call(this, all ? env.ctx.remove(c => !own.has(c)) : ctx, { ...env, shadows }, back, false));
};

// 4. The blank row that a table has when other rows find no match in it, as in ALL(Product). Its key is empty. dax-sql takes a unique column for never empty, and so loses what belongs to that row.
// Everywhere else it looks at the key of the table and not at this word, so without the word it only compares so that an empty key finds the empty one.
Compiler.prototype.blankRowRels = function (table) {
  const from = blankRowRels.call(this, table), known = this.options.orphans;
  for (const { rel, one, many } of from) if (known?.(relSide(rel, one, many)) !== false) one.unique = false;
  return from;
};
// A table with this row hands it on to the tables on the one side of its relationships. In a one-to-one relationship dax-sql also hands it back over the same relationship. So a table without a gap had a blank row, and a slicer on it the choice "(Blank)".
Lowerer.prototype.hasOrphans = function (table) {
  const seen = new Set(), tests = [];
  const look = (t, by) => this.model.oneSides(t).some(({ rel, one, many }) => {
    const { key } = relSide(rel, one, many), known = this.hint(rel, one, many);
    if (rel === by || seen.has(key)) return false;
    seen.add(key);
    if (known === undefined) tests.push(this.orphanTest(one, many));
    return known || look(many.table, rel);
  });
  return look(table) ? P.TRUE : tests.length ? P.or(tests) : P.FALSE;
};

// 5. Speed. For imported data dax-sql drops the spaces at the end of every text it reads, and groups texts by their capital letters. A column of ours has no such spaces and one spelling for each text: Power BI saw to that in a file, and our loader after a refresh.
// A scan that is marked as trimmed is read as it is. That makes a grouping by text up to 15 times faster.
Lowerer.prototype.source = function (table) { const rows = source.call(this, table); return rows.k === 'scan' ? Object.assign(rows, { trimmed: true }) : rows; };

// 6. GENERATESERIES(1, LEN(s)) where s holds sums that depend on the row of the visual, as in many formulas for a number format. dax-sql stops there.
// It can do the same as one row with the sums, and beside it a series that reads them.
Lowerer.prototype.table1 = function (x, scope) {
  const rows = table1.call(this, x, scope), all = rows.from;
  if (x.k !== 'series' || !all.src || !free(all.src).size) return rows;
  const each = P.series(all.start, all.end, all.step, all.t, all.cols[0].name);
  return this.fromRel(P.projectAs(P.apply(all.src, each), [{ col: all.cols[0], expr: P.ref(each.cols[0]) }]), x.cols);
};

// 7. DATEADD and SAMEPERIODLASTYEAR at the end of a calendar. Power BI moves a month as a whole when every date that the calendar has of it is
// selected, so the last month of a calendar that ends on May 7 becomes the whole of the other May. dax-sql does this only for one unbroken
// range of dates; for the same month of several years it moves May 1 to 7 and leaves out the rest.
const move = (d, n, unit) => ir.fn('add_interval', [d, typeof n === 'number' ? ir.lit(n) : n, ir.lit(unit, 'string')], 'datetime', { strict: true });
const all_ = (...tests) => tests.reduce((a, b) => ir.op('and', a, b));
for (const name of ['DATEADD', 'SAMEPERIODLASTYEAR']) {
  const before = TABLE.get(name);
  TABLE.set(name, (c, args, env, ast) => {
    const moved = before(c, args, env, ast), last = name === 'SAMEPERIODLASTYEAR', unit = last ? 'year' : unitArg(args[2], name), col = moved.cols?.[0]?.lineage;
    if (!['month', 'quarter', 'year'].includes(unit) || moved.cols.length !== 1 || !col || !isDateKey(c.model, col) || calendarArg(c, args[0], env)) return moved; // other columns move as one range
    const scan = (t, x) => c.scan(t, x), n = last ? ir.lit(-1) : c.scalar(args[1], env);
    const every = ir.values(col.table, new Ctx([], env.ctx.mods), [col], scan), chosen = args[0].k === 'col' ? ir.values(col.table, c.transition(env), [col], scan) : c.table(args[0], env);
    const known = ir.rowOf(every, 'table'), end = ir.agg('max', every, known, ir.col(known, 0), 'datetime'), row = ir.rowOf(chosen, 'table');
    const lastTwo = ir.filter(chosen, row, ir.op('ge', ir.col(row, 0), move(end, -1, 'day'))), two = ir.rowOf(lastTwo, 'table'); // one date alone moves alone
    const r = ir.rowOf(every, 'table'), d = ir.col(r, 0), to = move(end, n, unit);
    const rest = ir.filter(every, r, all_(ir.op('gt', d, to), ir.op('le', d, ir.fn('end_of', [to, ir.lit('month', 'string')], 'datetime', { strict: true })), ir.op('eq', ir.agg('count0', lastTwo, two, ir.col(two, 0), 'int'), ir.lit(2))));
    return ir.distinct({ k: 'union', srcs: [moved, rest], cols: moved.cols, base: null });
  });
}

// 8. Speed. "The sales of this customer above their average" is one filter with two parts. dax-sql works out the average below the filter, before it knows
// the customer. So every sale met the average of every customer: 220 customers made 1 million sales into 220 million rows. With the match in a filter
// of its own below the comparison, a sale meets the average of its own customer only. (The two steps of dax-sql that need the filter whole run first.)
const matchFirst = r => {
  r = mapKids(r, matchFirst);
  if (r.k !== 'select') return r;
  const inside = made(r.src), outer = x => [...refsOf(x)].some(col => !inside.has(col)), late = [], early = [];
  const isMatch = c => (c.k === 'pop' && (c.op === 'eq' || c.op === 'key') || c.k === 'op' && c.op === 'eqs') && c.a.some(x => x.k === 'ref' && outer(x)) && !c.a.every(outer);
  let match = false;
  for (const c of conjuncts(r.pred)) if (isMatch(c)) match = !!early.push(c); else (outer(c) ? late : early).push(c);
  return match && late.length ? P.select(P.select(r.src, P.and(early)), P.and(late)) : r;
};
Lowerer.prototype.query = function (statement) {
  const asked = query.call(this, statement), plan = fuseApplies(ownRows(asked.plan));
  for (const d of plan.defs) d.rel = matchFirst(d.rel);
  return { ...asked, plan: matchFirst(plan) };
};
