// Accounts and sessions, by Better Auth on our own database. Nothing leaves this server except the emails with codes.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api';
import { getMigrations } from 'better-auth/db/migration';
import { getIP } from '@better-auth/core/utils/ip';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { count, forget, over } from './limits.mjs';
import { sendMail, siteUrl } from './mail.mjs';
import { brand, db, log, one, run, saveSetting, setting, signUpRule } from './store.mjs';

const scrypt = promisify(crypto.scrypt), COST = { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 };

// 's2:salt:hash'. Hashes without 's2:' come from the first local version of OpenPBI.
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `s2:${salt.toString('hex')}:${(await scrypt(password.normalize('NFKC'), salt, 64, COST)).toString('hex')}`;
}
export async function checkPassword(password, stored) {
  const parts = stored.split(':'), strong = parts[0] === 's2', [salt, hash] = parts.slice(-2).map(h => Buffer.from(h, 'hex'));
  return crypto.timingSafeEqual(strong ? await scrypt(password.normalize('NFKC'), salt, 64, COST) : await scrypt(password, salt, 64), hash);
}

// A browser that signed in to an account keeps a mark for that address, signed by this server. It gives no access. It only makes its attempts count apart from those of strangers, so they cannot lock the owner out.
const MARK = 'openpbi.device', sign = (id, email) => crypto.createHmac('sha256', process.env.SESSION_SECRET).update(`device ${id} ${email}`).digest('base64url');
function deviceOf(ctx, email) {
  const [id, given = ''] = (ctx.getCookie(MARK) ?? '').split('.'), right = sign(id, email);
  return given.length === right.length && crypto.timingSafeEqual(Buffer.from(given.padEnd(right.length).slice(0, right.length), 'latin1'), Buffer.from(right, 'latin1')) ? id : null;
}
// Events for one email address in 15 minutes: 5 from one place, and more from all places together. One place also gets 30 codes for all addresses together. -> [key, highest number]
const LIMITS = { 'sign-in': [50, 'Too many failed attempts. Try again in 15 minutes.'], code: [20, 'Too many codes were asked for. Try again in 15 minutes.'] };
const keysOf = (ctx, kind, email) => {
  const device = deviceOf(ctx, email), place = (ctx.headers && getIP(ctx.headers, ctx.context.options)) ?? 'unknown';
  return device ? [[`${kind} ${email} ${device}`, 5]] : [[`${kind} ${email} ${place}`, 5], [`${kind} ${email}`, LIMITS[kind][0]], ...(kind === 'code' ? [[`place ${place}`, 30]] : [])];
};
const isOver = (ctx, kind, email) => keysOf(ctx, kind, email).some(([key, max]) => over(key, max));
const stop = (ctx, kind, email) => { if (isOver(ctx, kind, email)) throw new APIError('TOO_MANY_REQUESTS', { message: LIMITS[kind][1] }); };
const note = (ctx, kind, email) => { for (const [key] of keysOf(ctx, kind, email)) count(key); };

// The password somebody typed for this address at sign-up, as long as the address is not confirmed.
const pending = email => one("SELECT a.password FROM user u JOIN account a ON a.userId = u.id AND a.providerId = 'credential' WHERE u.email = ? AND u.emailVerified = 0", email)?.password;
const NOBODY = `s2:${'00'.repeat(16)}:${'00'.repeat(64)}`; // takes as long to check as a real one
const invited = email => !!one('SELECT 1 AS yes FROM access WHERE email = ?', email);
const MAILS = {
  'email-verification': ['Your code', 'to finish signing up'],
  'forget-password': ['Your password code', 'to choose a new password'],
};

const options = () => ({
  database: db(), secret: process.env.SESSION_SECRET, baseURL: siteUrl(), telemetry: { enabled: false }, logger: { level: 'error' },
  trustedOrigins: siteUrl().startsWith('http://127.0.0.1') ? [siteUrl().replace('127.0.0.1', 'localhost')] : [],
  user: { additionalFields: { role: { type: 'string', defaultValue: 'member', input: false }, blocked: { type: 'boolean', defaultValue: false, input: false } } },
  emailAndPassword: { enabled: true, requireEmailVerification: true, minPasswordLength: 12, maxPasswordLength: 200, revokeSessionsOnPasswordReset: true, password: { hash: hashPassword, verify: ({ password, hash }) => checkPassword(password, hash) } },
  emailVerification: { autoSignInAfterVerification: true, sendOnSignIn: true },
  session: { expiresIn: 7 * 86400, disableSessionRefresh: true },
  rateLimit: { enabled: true, window: 60, max: 100 },
  advanced: { cookiePrefix: 'openpbi' },
  plugins: [emailOTP({
    overrideDefaultEmailVerification: true, sendVerificationOnSignUp: true, disableSignUp: true, storeOTP: 'hashed', otpLength: 8, expiresIn: 600, allowedAttempts: 5,
    async sendVerificationOTP({ email, otp, type }) {
      const [subject, use] = MAILS[type] ?? [];
      if (!subject) return;
      await sendMail(email, `${subject}: ${otp}`, `Your ${brand().name} code is ${otp}\n\nEnter it ${use}. It works for 10 minutes.\n\nIf you did not ask for this, ignore this email. Nobody can use your address without the code.`);
    },
  })],
  databaseHooks: {
    user: { create: { before: async user => {
      if (!user.name.trim() || user.name.length > 100) throw new APIError('BAD_REQUEST', { message: 'Enter your name.' });
      if (signUpRule() === 'invited' && !invited(user.email)) throw new APIError('FORBIDDEN', { message: 'Accounts are by invitation here. Ask an administrator to share a report with this address.' });
    } } },
    session: { create: { before: async session => {
      if (one('SELECT blocked FROM user WHERE id = ?', session.userId)?.blocked) throw new APIError('FORBIDDEN', { message: 'This account is switched off. Ask an administrator.' });
    } } },
  },
  hooks: {
    before: createAuthMiddleware(async ctx => {
      const email = typeof ctx.body?.email === 'string' ? ctx.body.email.trim().toLowerCase() : null;
      if (!email) return;
      if (email.length > 254) throw new APIError('BAD_REQUEST', { message: 'This is not an email address.' });
      if (ctx.path === '/sign-in/email') {
        stop(ctx, 'sign-in', email);
        // Signing in to an account that is not confirmed sends a code too.
        const stored = pending(email), { password } = ctx.body;
        if (stored && isOver(ctx, 'code', email) && typeof password === 'string' && password.length <= 200 && await checkPassword(password, stored)) stop(ctx, 'code', email);
      }
      if (ctx.path === '/email-otp/send-verification-otp' && ctx.body.type !== 'email-verification') throw new APIError('BAD_REQUEST', { message: 'Bad request.' });
      if (['/sign-up/email', '/email-otp/send-verification-otp', '/email-otp/request-password-reset'].includes(ctx.path)) {
        stop(ctx, 'code', email);
        note(ctx, 'code', email);
      }
      // Someone else may have typed this address before. An account that was never confirmed makes way for the new one, unless an administrator switched it off.
      // Its code goes with it.
      if (ctx.path === '/sign-up/email') { run('DELETE FROM user WHERE email = ? AND emailVerified = 0 AND blocked IS NOT 1', email); run('DELETE FROM verification WHERE identifier = ?', `email-verification-otp-${email}`); }
      // The code shows who owns the address, and the password shows that the account is the one they made. Without it, the newest code could confirm the account of a stranger who signed up a moment later.
      if (ctx.path === '/email-otp/verify-email') {
        const { password } = ctx.body, stored = pending(email), typed = typeof password === 'string' && password.length <= 200 ? password : '';
        if (!await checkPassword(typed, stored ?? NOBODY) || !stored) throw new APIError('BAD_REQUEST', { code: 'INVALID_OTP', message: 'Invalid OTP' });
      }
    }),
    after: createAuthMiddleware(async ctx => {
      const owner = ctx.context.newSession?.user.email;
      if (owner) { const id = crypto.randomUUID(); ctx.setCookie(MARK, `${id}.${sign(id, owner)}`, { httpOnly: true, sameSite: 'lax', secure: siteUrl().startsWith('https:'), path: '/', maxAge: 365 * 86400 }); }
      if (ctx.path !== '/sign-in/email' || typeof ctx.body?.email !== 'string') return;
      const email = ctx.body.email.trim().toLowerCase(), result = ctx.context.returned;
      if (!isAPIError(result)) forget(keysOf(ctx, 'sign-in', email)[0][0]);
      else if (result.statusCode === 401) note(ctx, 'sign-in', email);
      else if (result.body?.code === 'EMAIL_NOT_VERIFIED') note(ctx, 'code', email);
    }),
  },
});

export const getAuth = () => globalThis.__openpbiAuth ??= start().catch(e => { globalThis.__openpbiAuth = undefined; throw e; });
async function start() {
  const auth = betterAuth(options());
  await (await getMigrations(auth.options)).runMigrations();
  // The administrator from "npm run admin:create". Running that command again sets a new password.
  const { ADMIN_EMAIL, ADMIN_PASSWORD_HASH: hash } = process.env, email = ADMIN_EMAIL?.trim().toLowerCase();
  if (email && hash && setting('adminHash') !== hash) {
    const adapter = (await auth.$context).internalAdapter, known = one('SELECT id FROM user WHERE email = ?', email);
    if (known) run('DELETE FROM session WHERE userId = ?', known.id);
    const id = known?.id ?? crypto.randomUUID(), now = new Date().toISOString();
    if (!known) run('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, role, blocked) VALUES (?, ?, ?, 1, ?, ?, ?, 0)', id, email.split('@')[0], email, now, now, 'admin');
    else run("UPDATE user SET role = 'admin', blocked = 0, emailVerified = 1 WHERE id = ?", id);
    if (!known || !run("UPDATE account SET password = ? WHERE userId = ? AND providerId = 'credential'", hash, id)) await adapter.createAccount({ userId: id, providerId: 'credential', accountId: id, password: hash });
    saveSetting('adminHash', hash);
    log('npm run admin:create', `Made ${email} an administrator`);
  }
  return auth;
}

// The parts of Better Auth that our screens use. Everything else it can do stays closed.
export const OPEN_PATHS = new Set(['sign-up/email', 'sign-in/email', 'sign-out', 'change-password', 'email-otp/send-verification-otp', 'email-otp/verify-email', 'email-otp/request-password-reset', 'email-otp/reset-password']);

// Requests that change something must come from our own pages.
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  try { return !!origin && new URL(origin).host === request.headers.get('host'); } catch { return false; }
}
