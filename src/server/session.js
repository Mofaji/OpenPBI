import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuth, sameOrigin } from './auth.mjs';
import { UserError } from './reports.mjs';

// -> { id, name, email, role, session } | null. Read from the database every time, so signing someone out works at once.
export const session = cache(async () => {
  const found = await (await getAuth()).api.getSession({ headers: await headers() });
  if (!found || found.user.blocked || !found.user.emailVerified) return null;
  const { id, name, email, role } = found.user;
  return { id, name, email, role, admin: role === 'admin', session: found.session.id };
});

export async function requirePageSession() {
  return (await session()) ?? redirect('/login');
}

// Wraps a POST route: own origin, signed in, no stack traces to the browser.
export const guarded = (handler, { admin = false } = {}) => async (request, context) => {
  if (!sameOrigin(request)) return Response.json({ error: 'Request refused.' }, { status: 403 });
  const user = await session();
  if (!user) return Response.json({ error: 'Please sign in again.' }, { status: 401 });
  if (admin && !user.admin) return Response.json({ error: 'Only an administrator can do this.' }, { status: 403 });
  try { return await handler(request, { ...context, user }); } catch (e) {
    if (e.code === 'BUSY') return Response.json({ error: 'You asked for a lot at once. Wait a moment and try again.' }, { status: 429 });
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: e.status ?? 422 });
    throw e;
  }
};
