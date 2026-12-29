// Runs the query of every visual of one or more reports, as the website would, and keeps the slow answers for it.
//   node scripts/check-visuals.mjs [report-id ...]
import { getReport, listReports } from '../src/server/reports.mjs';
import { warm } from '../src/server/query.mjs';

let failed = 0;
for (const id of process.argv.length > 2 ? process.argv.slice(2) : listReports().map(r => r.id)) {
  const report = await getReport(id), started = Date.now();
  if (!report) { console.error(`Unknown report ${id}. Folder names are in data/reports.`); process.exit(1); }
  const name = Object.fromEntries(report.browser.pages.map(p => [p.id, p.name]));
  await warm(report, (page, visual, type, e) => { failed++; console.log(`  FAILED ${id} / ${name[page]} / ${type} ${visual}: ${e.message.slice(0, 300)}`); });
  const missing = report.browser.pages.flatMap(p => p.visuals.filter(v => v.unsupported).map(v => `${p.name}: ${v.type}`));
  console.log(`${id}: ${Object.values(report.server).flatMap(Object.keys).length} visuals with data in ${Date.now() - started} ms. Not supported: ${missing.join(', ') || 'none'}`);
}
process.exit(failed ? 1 : 0);
