// node scripts/project.mjs <the .Report folder> <its .SemanticModel folder> <empty folder>: report/, model.json and sources.json of a project from GitHub, without rows.
import fs from 'node:fs';
import path from 'node:path';
import { readModel, Refused } from '../src/engine/tmdl.mjs';

const [, , report, model, out] = process.argv;
try {
  for (const part of ['definition', 'StaticResources', 'CustomVisuals']) if (fs.existsSync(path.join(report, part))) fs.cpSync(path.join(report, part), path.join(out, 'report', part), { recursive: true });
  const { bim, sources } = readModel(model);
  for (const [name, value] of [['model.json', bim], ['sources.json', { git: true, ...sources }]]) {
    const text = JSON.stringify(value, null, 1);
    if (text.length > 20e6) throw new Refused('The model of this project is larger than 20 MB, without its rows.'); // the website reads these files itself
    fs.writeFileSync(path.join(out, name), text);
  }
} catch (e) {
  if (!(e instanceof Refused)) throw e;
  console.error(`Refused: ${e.message}`);
  process.exit(2);
}
