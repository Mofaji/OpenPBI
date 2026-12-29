import { bodyOf } from '../../../../../server/body.mjs';
import { mayCover, mayDraw, openFor } from '../../../../../server/library.mjs';
import { readCover, saveCover } from '../../../../../server/reports.mjs';
import { guarded, session } from '../../../../../server/session.js';

export async function GET(request, { params }) {
  const user = await session(), { id } = await params;
  if (!user) return new Response(null, { status: 401 });
  const cover = mayCover(user, id) && readCover(id);
  return cover ? new Response(cover, { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' } }) : new Response(null, { status: 404 });
}

// The first editor whose browser shows a new version sends its picture. Later ones are ignored.
export const POST = guarded(async (request, { params, user }) => {
  const { id } = await params;
  if (!mayDraw(await openFor(user, id))) return Response.json({ error: 'Not found.' }, { status: 404 });
  return Response.json({ saved: saveCover(id, Buffer.from(await bodyOf(request, 1e6, 'The picture is too large.').arrayBuffer())) });
});
