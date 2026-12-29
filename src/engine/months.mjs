// DATEADD and SAMEPERIODLASTYEAR at the end of a calendar. Power BI moves a month as a whole when every date that the calendar has of it is
// selected, so the last month of a calendar that ends on May 7 becomes the whole of the other May. dax-sql 0.4 does this only for one unbroken
// range of dates; for the same month of several years it moves May 1 to 7 and leaves out the rest.
import { Ctx } from '../../node_modules/dax-sql/src/context.js'; // these are not among its public parts
import { TABLE } from '../../node_modules/dax-sql/src/functions/index.js';
import { calendarArg } from '../../node_modules/dax-sql/src/functions/calendar.js';
import { unitArg } from '../../node_modules/dax-sql/src/functions/scalar.js';
import * as ir from '../../node_modules/dax-sql/src/ir.js';
import { isDateKey } from '../../node_modules/dax-sql/src/model.js';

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
