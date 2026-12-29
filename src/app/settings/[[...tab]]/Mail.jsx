'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Choice } from '../../Drop.jsx';
import { When } from '../../Chrome.jsx';
import { post } from '../../post.js';
import { useWork } from './Forms.jsx';

const admin = (action, input) => post('/api/admin', { action, ...input });
const Out = ({ to, children }) => <a href={to} target="_blank" rel="noopener">{children}</a>;

// Checked in December 2026. user and password: [label, help].
const SERVICES = {
  gmail: { name: 'Gmail', host: 'smtp.gmail.com', port: 587, user: ['Gmail address'], password: ['App password', 'The 16 letters from step 2, without spaces. Your normal password does not work.'], sameSender: true,
    about: 'Best without a domain of your own. About 500 emails a day.', steps: [<>Turn on 2-Step Verification in your <Out to="https://myaccount.google.com/security">Google account</Out>.</>, <>Open <Out to="https://myaccount.google.com/apppasswords">App passwords</Out> and make one with the name OpenPBI.</>, 'Enter your Gmail address and that password here.'] },
  brevo: { name: 'Brevo', host: 'smtp-relay.brevo.com', port: 587, user: ['Login', 'Shown on the page with the SMTP key.'], password: ['SMTP key', 'Not your Brevo password and not an API key.'],
    about: 'Free for 300 emails a day.', steps: [<>Make a free account at <Out to="https://www.brevo.com">brevo.com</Out>.</>, 'Add the address the emails come from under Senders, and confirm it.', <>Open <Out to="https://app.brevo.com/settings/keys/smtp">SMTP and API</Out> and generate an SMTP key.</>, 'Enter the login, the key and the sender here.'] },
  resend: { name: 'Resend', host: 'smtp.resend.com', port: 465, fixed: 'resend', password: ['API key', 'It starts with re_.'],
    about: 'Needs a domain of your own.', steps: [<>Make an account at <Out to="https://resend.com">resend.com</Out>.</>, <>Add your domain under <Out to="https://resend.com/domains">Domains</Out> and enter the records it shows where you manage the domain.</>, <>Make an <Out to="https://resend.com/api-keys">API key</Out> that may send.</>, 'Enter the key and a sender with your domain here.'] },
  microsoft: { name: 'Microsoft 365', host: 'smtp.office365.com', port: 587, user: ['Email address'], password: ['Password'], sameSender: true,
    about: 'Microsoft switches off sending with a password by default from the end of December 2026. Choose another service if you can.', steps: ['Ask your Microsoft 365 administrator to allow SMTP AUTH with a password for one mailbox.', 'Enter that mailbox and its password here.'] },
  other: { name: 'Another email server', user: ['User name'], password: ['Password'],
    about: 'Any server that speaks SMTP, such as the one of your company or web host.', steps: ['Ask who runs it for the server name, port, user name and password.', 'Enter them here. Port 587 or 465 is encrypted.'] },
};

// How codes reach people: by email, or read out by an administrator.
export function Mail({ smtp, ready, codes, email }) {
  const router = useRouter(), [run, busy, says] = useWork(), [chosen, setChosen] = useState(() => smtp.host ? Object.keys(SERVICES).find(k => SERVICES[k].host === smtp.host) ?? 'other' : 'gmail');
  const s = SERVICES[chosen], saved = smtp.host && smtp.host === (s.host ?? smtp.host) ? smtp : {};
  // Someone may be waiting for a code at this moment.
  useEffect(() => { if (ready) return; const timer = setInterval(() => router.refresh(), 5000); return () => clearInterval(timer); }, [ready]);
  async function submit(event) {
    event.preventDefault();
    const form = event.target, f = Object.fromEntries(new FormData(form));
    if (await run(() => admin('smtp', { host: s.host ?? f.host, port: s.port ?? f.port, user: s.fixed ?? f.user, password: f.password, from: s.sameSender ? f.user : f.from }), `Saved. A test email is on its way to ${email}.`)) form.elements.password.value = '';
  }
  return <>
    <h2>How people get their code</h2>
    <p>Everyone who signs up or forgets a password has to enter an 8-digit code. It proves that the address is theirs.</p>
    {ready ? <p>Codes and invitations are sent by email through <b>{smtp.host}</b>, from {smtp.from}.</p> : <>
      <p><b>Without an email service</b>, codes appear here and you pass them on, for example by phone. That is enough for a small team.</p>
      {codes.length ? <ul className="people codes" aria-live="polite">{codes.map(c => <li key={c.to}><span><b>{c.to}</b>{c.reset ? 'New password' : 'New account'}, works until <When time={c.until} as="clock" /></span><code>{c.code}</code></li>)}</ul>
        : <p className="soft nobody">Nobody is waiting for a code.</p>}</>}

    <h2>{ready ? 'Email service' : 'Send codes by email'}</h2>
    <form className="fields" method="post" onSubmit={submit}>
      <label>Service<Choice value={chosen} onChange={setChosen} options={Object.entries(SERVICES).map(([id, { name }]) => [id, name])} /><small>{s.about}</small></label>
      <ol>{s.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
      {!s.host && <div className="pair"><label>Server<input name="host" defaultValue={saved.host} required placeholder="smtp.example.com" spellCheck={false} /></label><label>Port<input name="port" type="number" min="1" max="65535" defaultValue={saved.port ?? 587} required /></label></div>}
      {!s.fixed && <label key={chosen + 'user'}>{s.user[0]}<input name="user" type={s.sameSender ? 'email' : 'text'} defaultValue={saved.user} required={!!s.host} autoComplete="off" spellCheck={false} />{s.user[1] && <small>{s.user[1]}</small>}</label>}
      <label key={chosen + 'password'}>{s.password[0]}<input name="password" type="password" required={!!s.host && !saved.saved} autoComplete="new-password" placeholder={saved.saved ? 'Saved. Type to replace it.' : ''} /><small>{s.password[1]} Kept encrypted on this server.</small></label>
      {!s.sameSender && <label key={chosen + 'from'}>Sender<input name="from" defaultValue={saved.from} required placeholder="reports@example.com" spellCheck={false} /></label>}
      <div className="row"><button className="main" disabled={busy}>{busy ? 'Sending a test email…' : 'Test and save'}</button>
        {ready && <button type="button" className="main other" disabled={busy} onClick={() => run(() => admin('smtp', { host: '', port: 587, user: '', password: '', from: '' }), 'Email is off. Codes appear here again.')}>Stop using email</button>}</div>
      {says}
    </form></>;
}
