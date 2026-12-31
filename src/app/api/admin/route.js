import { z } from 'zod';
import { sendMail } from '../../../server/mail.mjs';
import { UserError } from '../../../server/reports.mjs';
import { jsonOf } from '../../../server/body.mjs';
import { guarded } from '../../../server/session.js';
import { log, one, run, saveSetting, seal, setting } from '../../../server/store.mjs';

const Id = z.string().max(80), text = max => z.string().trim().max(max);
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('role'), id: Id, role: z.enum(['admin', 'member']) }),
  z.object({ action: z.literal('block'), id: Id, blocked: z.boolean() }),
  z.object({ action: z.literal('remove'), id: Id }),
  z.object({ action: z.literal('signUp'), rule: z.enum(['anyone', 'invited']) }),
  z.object({ action: z.literal('smtp'), host: text(200).regex(/^[\w.-]*$/, 'Enter the server name only, such as smtp.example.com.'), port: z.coerce.number().int().min(1).max(65535), user: text(200), password: z.string().max(300), from: text(200) }),
  z.object({ action: z.literal('brand'), name: text(40).min(1, 'Enter a name.') }),
  z.object({ action: z.literal('theme'), color: z.string().regex(/^#[0-9a-f]{6}$/i, 'Enter a colour such as #0d4a3a.') }),
]);

const others = (user, id) => {
  if (id === user.id) throw new UserError('You cannot do this to your own account. Ask another administrator.');
  return one('SELECT email FROM user WHERE id = ?', id) ?? (() => { throw new UserError('This account no longer exists.'); })();
};
const work = {
  role: (user, { id, role }) => { const { email } = others(user, id); run('UPDATE user SET role = ? WHERE id = ?', role, id); log(user.email, `Made ${email} ${role === 'admin' ? 'an administrator' : 'a member'}`); },
  block: (user, { id, blocked }) => { const { email } = others(user, id); log(user.email, `Switched the account of ${email} ${blocked ? 'off' : 'on'}`); run('UPDATE user SET blocked = ? WHERE id = ?', Number(blocked), id); if (blocked) run('DELETE FROM session WHERE userId = ?', id); },
  remove: (user, { id }) => { const { email } = others(user, id); run('DELETE FROM user WHERE id = ?', id); run('DELETE FROM access WHERE email = ?', email); run('DELETE FROM member WHERE email = ?', email); run('DELETE FROM opened WHERE email = ?', email); log(user.email, `Removed the account of ${email}`); },
  signUp: (user, { rule }) => { saveSetting('signUp', rule); log(user.email, `Set sign-up to ${rule === 'anyone' ? 'anyone' : 'invited people only'}`); },
  // A server that does not work is not saved, or nobody could sign up any more.
  smtp: async (user, { action, password, ...rest }) => {
    if (rest.host && !z.email().safeParse(rest.from.replace(/^.*<(.+)>$/, '$1')).success) throw new UserError('Enter the address the emails come from.');
    // A password stays with the server it was entered for.
    const old = setting('smtp'), kept = old?.host === rest.host && old?.user === rest.user ? old?.password : undefined;
    const smtp = { ...rest, password: password ? seal(password) : kept };
    if (smtp.host) try { await sendMail(user.email, 'Test email', 'Email works. People now get their codes this way.', smtp); } catch (e) { throw new UserError(`The email server refused, so nothing was saved: ${String(e.response ?? e.code ?? e.message).slice(0, 200)}`); }
    saveSetting('smtp', smtp);
  },
  brand: (_, { name }) => { saveSetting('brand', { ...setting('brand'), name }); },
  theme: (_, { color }) => { saveSetting('brand', { ...setting('brand'), color: color.toLowerCase() }); },
};

export const POST = guarded(async (request, { user }) => {
  const { success, data, error } = Body.safeParse(await jsonOf(request));
  if (!success) return Response.json({ error: error.issues[0].message }, { status: 400 });
  await work[data.action](user, data);
  return Response.json({ ok: true });
}, { admin: true });
