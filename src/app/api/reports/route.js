import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { bodyOf, filesOf } from '../../../server/body.mjs';
import { publish, workspaceRole } from '../../../server/library.mjs';
import { prepare } from '../../../server/refresh.mjs';
import { UserError } from '../../../server/reports.mjs';
import { DATA } from '../../../server/store.mjs';
import { guarded } from '../../../server/session.js';
import { MAX_UPLOAD, PROJECT_FILE } from '../../post.js';

// The files of a project, each under its path inside the project folder.
async function saveProject(request, folder) {
  for (const [name, bytes] of await filesOf(request, MAX_UPLOAD, 'The project is larger than 100 MB.')) {
    const parts = name.split('/'), target = path.join(folder, name);
    if (!PROJECT_FILE.test(name) || /[\\:\0]/.test(name) || parts.length > 20 || parts.some(p => !p || p === '.' || p === '..')) throw new UserError('The project contains a file that does not belong there.');
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, bytes);
  }
}

// An upload takes memory, disk and a process, so each person has one at a time.
const uploading = globalThis.__openpbiUploading ??= new Set();

// Body: the PBIX itself (?name=Sales.pbix), or a form with the files of a PBIP project (?name=Sales). ?workspace= and ?folder= say where it goes.
export const POST = guarded(async (request, { user }) => {
  const query = new URL(request.url).searchParams, name = query.get('name') ?? '', workspace = query.get('workspace') ?? '';
  if (workspaceRole(user, workspace) !== 'editor') return Response.json({ error: 'You cannot publish in this workspace.' }, { status: 403 });
  const project = request.headers.get('content-type')?.startsWith('multipart/form-data');
  if (!(project ? name : /\.pbix$/i.test(name)) || name.length > 200 || !request.body) return Response.json({ error: 'Choose a .pbix file or a project folder.' }, { status: 400 });
  if (uploading.has(user.email)) return Response.json({ error: 'Your other upload is still running.' }, { status: 429 });
  uploading.add(user.email);
  const inbox = path.join(DATA, 'inbox'), file = path.join(inbox, `upload-${crypto.randomUUID()}${project ? '' : '.pbix'}`);
  const tidy = () => fs.promises.rm(file, { recursive: true, force: true, maxRetries: 3 }).catch(e => console.error('Not deleted:', e)).finally(() => uploading.delete(user.email));
  try {
    fs.mkdirSync(inbox, { recursive: true });
    if (project) await saveProject(request, file);
    else await pipeline(Readable.fromWeb(bodyOf(request, MAX_UPLOAD, 'The file is larger than 100 MB.').body), fs.createWriteStream(file));
  } catch (e) {
    await tidy();
    return Response.json({ error: problem(e) }, { status: e instanceof UserError ? e.status ?? 422 : 500 });
  }
  // The file is here. From now on the answer is one line of JSON for each step, and { id } or { error } at the end.
  return new Response(new ReadableStream({ async start(out) {
    const send = line => { try { out.enqueue(new TextEncoder().encode(JSON.stringify(line) + '\n')); } catch { /* the browser went away; the import goes on */ } };
    send({ text: 'Reading the file', percent: 0 });
    try {
      const { id } = await publish(user, file, name.replace(/\.pbix$/i, '').trim(), { workspace, folder: query.get('folder') }, send);
      prepare(id);
      await tidy(); // before the answer, because the next file of this person may follow at once
      send({ id });
    } catch (e) { await tidy(); send({ error: problem(e) }); }
    try { out.close(); } catch { /* already closed */ }
  } }), { headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' } });
});

function problem(e) {
  if (e instanceof UserError) return e.message;
  console.error('Import failed:', e);
  return 'This file could not be read.';
}
