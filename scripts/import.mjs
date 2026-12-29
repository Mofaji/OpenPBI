// npm run import -- "path/to/report.pbix" "path/to/project.pbip" ...
import path from 'node:path';
import { warm } from '../src/server/query.mjs';
import { publish } from '../src/server/library.mjs';
import { getReport } from '../src/server/reports.mjs';
import { HOME } from '../src/server/store.mjs';

const files = process.argv.slice(2);
if (!files.length) { console.error('Usage: npm run import -- "path/to/report.pbix" "path/to/project.pbip" ...'); process.exit(1); }
for (const file of files) {
  try { const { id, live } = await publish({ admin: true }, path.resolve(file), path.basename(file, path.extname(file)), { workspace: HOME }); console.log(`${id} ${live}. Preparing slow visuals…`); await warm(await getReport(id)); }
  catch (e) { console.error(`${path.basename(file)}: ${e.message}`); process.exitCode = 1; }
}
