'use client';
import { useEffect, useState } from 'react';
import { Logo, Name, ThemeSwitch } from '../Chrome.jsx';
import { post } from '../post.js';

const Password = ({ label = 'Password', fresh }) => <label>{label}<input name="password" type="password" autoComplete={fresh ? 'new-password' : 'current-password'} minLength={fresh ? 12 : undefined} maxLength={200} required />{fresh && <small>At least 12 characters.</small>}</label>;
const Code = () => <label>Code<input name="otp" className="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" maxLength={8} title="The 8 digits from the email" required autoFocus /></label>;
const SAY = { INVALID_OTP: 'This code is not right. Check the newest email, or ask for a new code.', OTP_EXPIRED: 'This code is too old. Ask for a new one.', TOO_MANY_ATTEMPTS: 'Too many wrong codes. Ask for a new one.', INVALID_EMAIL_OR_PASSWORD: 'The email or the password is not right.' };
const auth = (path, body) => post('/api/auth/' + path, body).catch(e => { throw Object.assign(new Error(SAY[e.code] ?? e.message), { code: e.code }); });

// Sign in, sign up, confirm the address with a code, and choose a new password.
export default function Account({ mailReady, invited }) {
  const [step, setStep] = useState('in'), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [left, setLeft] = useState(false);
  useEffect(() => { setLeft(location.search === '?bye'); if (location.search === '?new') setStep('up'); }, []);
  const go = (next, text = '') => { setStep(next); setError(''); setNote(text); };
  const enter = () => { location.href = '/'; };
  const sent = address => `If ${address} can be used here, an 8-digit code is on its way. It works for 10 minutes.`;
  const work = {
    in: async f => { try { await auth('sign-in/email', { email: f.email, password: f.password, rememberMe: f.remember === 'on' }); enter(); } catch (e) { if (e.code !== 'EMAIL_NOT_VERIFIED') throw e; go('confirm', sent(f.email)); } },
    up: async f => { await auth('sign-up/email', { name: f.name, email: f.email, password: f.password }); go('confirm', sent(f.email)); },
    // The server wants the password again, so that a code never confirms an account that somebody else made for this address.
    confirm: async f => { try { await auth('email-otp/verify-email', { email, otp: f.otp, password }); enter(); } catch (e) { throw e.code === 'INVALID_OTP' ? new Error('This code is not right. Check the newest email. If that one does not work either, go back and create the account again.') : e; } },
    forgot: async f => { await auth('email-otp/request-password-reset', { email: f.email }); go('reset', sent(f.email)); },
    reset: async f => { await auth('email-otp/reset-password', { email, otp: f.otp, password: f.password }); go('in', 'Your password is changed. Sign in with the new one.'); },
  };
  async function submit(event) {
    event.preventDefault();
    const f = Object.fromEntries(new FormData(event.target));
    if (f.email) setEmail(f.email);
    if (f.password) setPassword(f.password);
    setBusy(true); setError('');
    try { await work[step](f); } catch (e) { setError(e.message); }
    setBusy(false);
  }
  const again = async () => { setError(''); try { await (step === 'reset' ? auth('email-otp/request-password-reset', { email }) : auth('email-otp/send-verification-otp', { email, type: 'email-verification' })); setNote(sent(email)); } catch (e) { setError(e.message); } };
  const mail = <label>Email<input name="email" type="email" autoComplete="username" defaultValue={email} required autoFocus={step !== 'up'} /></label>;
  const [title, text, button] = {
    in: [left ? 'Bye.' : 'Sign in', left ? 'You are signed out. The reports will be here.' : null, 'Sign in'], up: ['Create an account', invited ? 'Use the address a report was shared with.' : null, 'Create account'],
    confirm: ['Check your email', null, 'Confirm'], forgot: ['Forgot your password?', 'We send a code to your email address.', 'Send code'], reset: ['Choose a new password', null, 'Change password'],
  }[step];
  return (
    <main className="login">
      <ThemeSwitch />
      <div className="stamp-shadow"><div className="stamp big"><div className="cover"><Logo /></div><p><Name /></p></div></div>
      <form method="post" key={step} onSubmit={submit}>
        <h1>{title}</h1>
        {(note || text) && <p className="soft" role="status">{note || text}</p>}
        {!mailReady && ['confirm', 'reset'].includes(step) && <p className="warn">This server does not send emails yet. An administrator sees your code under Settings, Sign-up and email, and can pass it on.</p>}
        {step === 'up' && <label>Name<input name="name" autoComplete="name" maxLength={100} required autoFocus /></label>}
        {['in', 'up', 'forgot'].includes(step) && mail}
        {['confirm', 'reset'].includes(step) && <Code />}
        {step === 'in' && <Password />}{['up', 'reset'].includes(step) && <Password fresh label={step === 'reset' ? 'New password' : undefined} />}
        {step === 'in' && <label className="check"><input name="remember" type="checkbox" defaultChecked />Keep me signed in for 7 days</label>}
        <button className="main" disabled={busy}>{busy ? 'One moment…' : button}</button>
        <p role="alert">{error}</p>
        <p className="links">
          {step === 'in' && <><button type="button" className="quiet" onClick={() => go('up')}>Create an account</button><button type="button" className="quiet" onClick={() => go('forgot')}>Forgot password</button></>}
          {['confirm', 'reset'].includes(step) && <button type="button" className="quiet" onClick={again}>Send a new code</button>}
          {step !== 'in' && <button type="button" className="quiet" onClick={() => go('in')}>Back to sign in</button>}
        </p>
      </form>
    </main>);
}
