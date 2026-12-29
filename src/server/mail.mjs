// Email through the SMTP server the administrator entered. Without one, messages are written to data/outbox, and administrators see the codes in Settings.
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { DATA, one, setting, unseal } from './store.mjs';

export const mailReady = () => !!setting('smtp')?.host;
export const siteUrl = () => (process.env.PUBLIC_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');

const folder = path.join(DATA, 'outbox'), DAY = 86400_000;
const written = file => fs.statSync(path.join(folder, file)).mtimeMs;

// The codes people wait for, newest first. A new code for the same address replaces the one before.
export function codes() {
  if (mailReady() || !fs.existsSync(folder)) return [];
  const found = new Map();
  for (const file of fs.readdirSync(folder).sort().reverse()) {
    const until = written(file) + 600_000;
    if (until < Date.now()) break;
    const [, to, what, code] = /^To: (.+)\nSubject: Your (password )?code: (\d{8})\n/.exec(fs.readFileSync(path.join(folder, file), 'utf8')) ?? [];
    if (to && !found.has(to) && (what || !one('SELECT 1 AS yes FROM user WHERE email = ? AND emailVerified = 1', to))) found.set(to, { to, code, reset: !!what, until });
  }
  return [...found.values()];
}

export async function sendMail(to, subject, text, smtp = setting('smtp')) {
  if (!smtp?.host) {
    fs.mkdirSync(folder, { recursive: true });
    for (const file of fs.readdirSync(folder)) if (written(file) < Date.now() - DAY) fs.rmSync(path.join(folder, file), { force: true });
    fs.writeFileSync(path.join(folder, `${new Date().toISOString().replace(/\D/g, '')}.txt`), `To: ${to}\nSubject: ${subject}\n\n${text}\n`, { mode: 0o600 });
    return;
  }
  const port = Number(smtp.port), local = /^(localhost|127\.)/.test(smtp.host);
  await nodemailer.createTransport({
    host: smtp.host, port, secure: port === 465, requireTLS: port !== 465 && !local, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 20_000,
    ...(smtp.user && { auth: { user: smtp.user, pass: smtp.password ? unseal(smtp.password) : '' } }),
  }).sendMail({ from: smtp.from, to, subject, text });
}
