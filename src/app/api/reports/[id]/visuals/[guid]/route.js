import fs from 'node:fs';
import { openFor } from '../../../../../../server/library.mjs';
import { pause } from '../../../../../../server/limits.mjs';
import { session } from '../../../../../../server/session.js';

// The code of a custom visual in a report, as text. Only the frame in public/visual.html runs it.
export async function GET(request, { params }) {
  const user = await session();
  if (!user) return new Response(null, { status: 401 });
  const { id, guid } = await params;
  const files = (await openFor(user, id))?.report?.packages;
  if (!files || !Object.hasOwn(files, guid)) return new Response(null, { status: 404 });
  await pause(user.email); // such a file can have 20 MB
  const { capabilities = {}, content, stringResources = {} } = JSON.parse(fs.readFileSync(files[guid], 'utf8').replace(/^\uFEFF/, ''));
  return Response.json({ js: content.js, css: content.css ?? '', capabilities, strings: stringResources['en-US'] ?? {} }, { headers: { 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
}
