// Runs what a viewer sees first on every page of a report, so that slow answers are ready. The website starts this after an import.
import { warm } from '../src/server/query.mjs';
import { getReport } from '../src/server/reports.mjs';

const report = await getReport(process.argv[2] ?? '');
if (!report) { console.error('Usage: node scripts/warm.mjs <report-id>'); process.exit(1); }
await warm(report);
process.exit();
