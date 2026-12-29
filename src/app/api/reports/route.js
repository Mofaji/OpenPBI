import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { bodyOf } from '../../../server/body.mjs';
import { publish, workspaceRole } from '../../../server/library.mjs';
import { prepare } from '../../../server/refresh.mjs';
import { UserError } from '../../../server/reports.mjs';
import { DATA } from '../../../server/store.mjs';
import { guarded } from '../../../server/session.js';
import { MAX_UPLOAD, PROJECT_FILE } from '../../post.js';

// The files of a project, each under its path inside the project folder.
async function saveProject(request, folder) {
  for (const [name, file] of await bodyOf(request, MAX_UPLOAD, 'The project is larger than 100 MB.').formData()) {
    if (typeof file === 'string' || !PROJECT_FILE.test(name) || /[\\:\0]/.test(name) || name.split('/').some(p => !p || p === '.' || p === '..')) throw new UserError('The project contains a file that does not belong there.');
    const target = path.join(folder, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.from(await file.arrayBuffer()));
  }
}

// Body: the PBIX itself (?name=Sales.pbix), or a form with the files of a PBIP project (?name=Sales). ?workspace= and ?folder= say where it goes.
export const POST = guarded(async (request, { user }) => {
  const query = new URL(request.url).searchParams, name = query.get('name') ?? '', workspace = query.get('workspace') ?? '';
  if (workspaceRole(user, workspace) !== 'editor') return Response.json({ error: 'You cannot publish in this workspace.' }, { status: 403 });
  const project = request.headers.get('content-type')?.startsWith('multipart/form-data');
  if (!(project ? name : /\.pbix$/i.test(name)) || name.length > 200 || !request.body) return Response.json({ error: 'Choose a .pbix file or a project folder.' }, { status: 400 });
  const inbox = path.join(DATA, 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  const file = path.join(inbox, `upload-${crypto.randomUUID()}${project ? '' : '.pbix'}`);
  try {
    if (project) await saveProject(request, file);
    else await pipeline(Readable.fromWeb(bodyOf(request, MAX_UPLOAD, 'The file is larger than 100 MB.').body), fs.createWriteStream(file));
  } catch (e) {
    fs.rmSync(file, { recursive: true, force: true });
    return Response.json({ error: problem(e) }, { status: e instanceof UserError ? e.status ?? 422 : 500 });
  }
  // The file is here. From now on the answer is one line of JSON for each step, and { id } or { error } at the end.
  return new Response(new ReadableStream({ async start(out) {
    const send = line => { try { out.enqueue(new TextEncoder().encode(JSON.stringify(line) + '\n')); } catch { /* the browser went away; the import goes on */ } };
    send({ text: 'Reading the file', percent: 0 });
    try {
      const { id } = await publish(user, file, name.replace(/\.pbix$/i, '').trim(), { workspace, folder: query.get('folder') }, send);
      prepare(id);
      send({ id });
    } catch (e) { send({ error: problem(e) }); }
    fs.rmSync(file, { recursive: true, force: true });
    try { out.close(); } catch { /* already closed */ }
  } }), { headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' } });
});

function problem(e) {
  if (e instanceof UserError) return e.message;
  console.error('Import failed:', e);
  return 'This file could not be read.';
}
