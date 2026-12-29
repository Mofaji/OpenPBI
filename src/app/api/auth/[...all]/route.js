import { getAuth, OPEN_PATHS } from '../../../../server/auth.mjs';
import { bodyOf } from '../../../../server/body.mjs';
import { UserError } from '../../../../server/reports.mjs';

export async function POST(request, { params }) {
  if (!OPEN_PATHS.has((await params).all.join('/'))) return Response.json({ error: 'Not found.' }, { status: 404 });
  try {
    const body = await bodyOf(request, 1e5).arrayBuffer();
    return await (await getAuth()).handler(new Request(request.url, { method: 'POST', headers: request.headers, ...(body.byteLength && { body }) }));
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: 413 });
    console.error('Sign-in service failed:', e.code ?? e.name);
    return Response.json({ error: 'This did not work. If an email had to be sent, the email settings may be wrong.' }, { status: 500 });
  }
}
