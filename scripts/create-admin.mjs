// Asks for the admin email and password and writes them, hashed, to .env.local.
import crypto from 'node:crypto';
import fs from 'node:fs';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { hashPassword } from '../src/server/auth.mjs';

let muted = false;
const output = new Writable({ write(chunk, _, done) { if (!muted) process.stdout.write(chunk); done(); } });
const rl = readline.createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
async function ask(question, secret) {
  process.stdout.write(question);
  muted = secret;
  const { value = '' } = await lines.next();
  muted = false;
  if (secret) process.stdout.write('\n');
  return value;
}
const fail = message => { console.error(message); process.exit(1); };

const email = (await ask('Admin email: ', false)).trim();
if (!/^[^\s@"']+@[^\s@"']+$/.test(email)) fail('That is not an email address.');
const password = await ask('Password (at least 12 characters, not shown): ', true);
if (password.length < 12) fail('Use at least 12 characters.');
if (await ask('Password again: ', true) !== password) fail('The two passwords differ.');
rl.close();

const values = { ADMIN_EMAIL: email, ADMIN_PASSWORD_HASH: await hashPassword(password), SESSION_SECRET: process.env.SESSION_SECRET ?? crypto.randomBytes(32).toString('hex') };
const kept = fs.existsSync('.env.local') ? fs.readFileSync('.env.local', 'utf8').split(/\r?\n/).filter(l => l && !Object.keys(values).some(k => l.startsWith(k + '='))) : [];
fs.writeFileSync('.env.local', [...kept, ...Object.entries(values).map(([k, v]) => `${k}=${v}`)].join('\n') + '\n', { mode: 0o600 });
console.log('Saved to .env.local. Restart the website to use it: npm start');
