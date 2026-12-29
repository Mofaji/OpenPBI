import { z } from 'zod';
import { jsonOf } from '../../../server/body.mjs';
import { guarded } from '../../../server/session.js';
import { run } from '../../../server/store.mjs';

const Body = z.union([z.object({ name: z.string().trim().min(1).max(100) }).strict(), z.object({ signOut: z.string().max(100) }).strict()]);

// The signed-in person's own name, and signing out their other devices.
export const POST = guarded(async (request, { user }) => {
  const { success, data } = Body.safeParse(await jsonOf(request));
  if (!success) return Response.json({ error: 'Enter a name of at most 100 characters.' }, { status: 400 });
  if (data.name) run('UPDATE user SET name = ?, updatedAt = ? WHERE id = ?', data.name, new Date().toISOString(), user.id);
  else run('DELETE FROM session WHERE userId = ? AND (id = ? OR (? = ? AND id != ?))', user.id, data.signOut, data.signOut, 'others', user.session);
  return Response.json({ ok: true });
});
