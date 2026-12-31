'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon, Logo } from '../../Chrome.jsx';
import { Choice, Menu } from '../../Drop.jsx';
import { Ask, Security } from '../../Library.jsx';
import { post } from '../../post.js';

const admin = (action, input) => post('/api/admin', { action, ...input });

// Runs one change at a time and says how it went.
export function useWork() {
  const [state, set] = useState({}), router = useRouter();
  async function run(work, done = 'Saved.') { set({ busy: true }); try { await work(); set({ done }); router.refresh(); return true; } catch (e) { set({ error: e.message }); } }
  return [run, state.busy, <><p role="alert">{state.error}</p><p role="status">{state.done}</p></>];
}
const Form = ({ button = 'Save', done, work, children }) => {
  const [run, busy, says] = useWork();
  return <form className="fields" method="post" onSubmit={async e => { e.preventDefault(); const form = e.target; if (await run(() => work(Object.fromEntries(new FormData(form))), done)) for (const i of form.querySelectorAll('[type=password]')) i.value = ''; }}>{children}<div className="row"><button className="main" disabled={busy}>{button}</button>{says}</div></form>;
};

export const Profile = ({ name, email, role }) => (
  <Form work={f => post('/api/account', { name: f.name })}>
    <label>Name<input name="name" defaultValue={name} maxLength={100} autoComplete="name" required /></label>
    <label>Email<input value={email} readOnly /><small>Access to reports is tied to this address, so it cannot be changed here.</small></label>
    <label>Role<input value={role} readOnly /></label>
  </Form>);

export const Password = ({ email }) => (
  <Form button="Change password" done="Password changed. Your other devices are signed out." work={f => post('/api/auth/change-password', { currentPassword: f.current, newPassword: f.next, revokeOtherSessions: true })}>
    <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
    <label>Current password<input name="current" type="password" autoComplete="current-password" required /></label>
    <label>New password<input name="next" type="password" autoComplete="new-password" minLength={12} maxLength={200} required /><small>At least 12 characters.</small></label>
  </Form>);

export function Devices({ list }) {
  const [run, busy, says] = useWork(), out = signOut => run(() => post('/api/account', { signOut }), 'Signed out.');
  return <><h2>Where you are signed in</h2><ul className="people">{list.map(s => <li key={s.id}><span><b>{s.name}</b>Since {s.since}</span>{s.here ? <span className="state">This device</span> : <button type="button" className="main other" disabled={busy} onClick={() => out(s.id)}>Sign out</button>}</li>)}</ul>
    <div className="row">{list.length > 1 && <button type="button" className="main other" disabled={busy} onClick={() => out('others')}>Sign out all other devices</button>}{says}</div></>;
}

export function People({ list, me }) {
  const [run, busy, says] = useWork(), [gone, setGone] = useState(null);
  return <><div className="wide"><table className="list stack"><thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Since</th><th scope="col">Shared with them</th><th scope="col"><span className="unseen">Actions</span></th></tr></thead>
    <tbody>{list.map(u => <tr key={u.id}><td><b>{u.name}</b>{u.email}{!!u.blocked && <> <span className="tag">Switched off</span></>}{!u.emailVerified && <> <span className="tag">Address not confirmed</span></>}</td>
      <td>{u.id === me ? 'Administrator (you)' : <Choice label={`Role of ${u.name}`} value={u.role} disabled={busy} onChange={role => run(() => admin('role', { id: u.id, role }))} options={[['member', 'Member'], ['admin', 'Administrator']]} />}</td>
      <td data-label="Since">{u.createdAt}</td><td data-label="Shared with them:">{u.role === 'admin' ? 'Everything' : u.places}</td>
      <td>{u.id !== me && <Menu label={`More for ${u.name}`} summary={<Icon name="more" />}><button type="button" onClick={() => run(() => admin('block', { id: u.id, blocked: !u.blocked }))}>{u.blocked ? 'Switch on again' : 'Switch off account'}</button>
        <button type="button" className="red" onClick={() => setGone(u)}>Remove</button></Menu>}</td></tr>)}</tbody></table></div>{says}
    <p className="hint">To let someone in, open a workspace or a report and choose Share. They sign up with the address you enter there.</p>
    {gone && <Ask title={`Remove ${gone.name}?`} text={`The account ${gone.email} and everything shared with it are removed. This cannot be undone.`} button="Remove" danger run={() => admin('remove', { id: gone.id })} close={() => setGone(null)} />}</>;
}

export function SignUp({ rule }) {
  const [run, busy, says] = useWork();
  return <fieldset className="choice" disabled={busy}><legend>Who can make an account</legend>{[['invited', 'Only invited people', 'Addresses that a report or workspace was shared with.'], ['anyone', 'Anyone', 'They see nothing until something is shared with them.']].map(([id, title, text]) => <label key={id}><input type="radio" name="rule" defaultChecked={rule === id} onChange={() => run(() => admin('signUp', { rule: id }))} /><span><b>{title}</b>{text}</span></label>)}{says}</fieldset>;
}

export function Appearance({ name, own, logo }) {
  const [run, busy, says] = useWork(), file = useRef(null);
  const send = (body, done) => run(() => post('/api/brand', body), done);
  return <><p className="lead">Shown at sign-in, in the bar at the top, on the browser tab and in emails.</p>
    <div className="row brand-now"><span><Logo /></span>
      <button type="button" className="main" disabled={busy} onClick={() => file.current.click()}>Choose a logo</button>{logo && <button type="button" className="main other" disabled={busy} onClick={() => send(new Blob([]), 'The OpenPBI logo is back.')}>Use the OpenPBI logo</button>}
      <input ref={file} hidden type="file" accept=".svg,.png,.webp,.jpg,.jpeg" onChange={e => { const [f] = e.target.files; e.target.value = ''; if (f) send(f, 'Logo changed.'); }} />{says}</div>
    <p className="hint">A square SVG, PNG, WebP or JPEG up to 500 KB. It sits on the dark colour of the bar, so use one that is clear on a dark colour.</p>
    <Form key={name} work={f => admin('brand', { name: f.name })}><label>Name<input name="name" defaultValue={name} maxLength={40} required />{own && <small>Enter OpenPBI to go back to the original name.</small>}</label></Form></>;
}

const COLORS = [['#0d4a3a', 'Green'], ['#0b4a5c', 'Teal'], ['#1b4b8f', 'Blue'], ['#3d3a94', 'Indigo'], ['#6b2a63', 'Plum'], ['#8c2b34', 'Red'], ['#7d420f', 'Copper'], ['#33383f', 'Graphite']];
const shine = hex => [1, 3, 5].reduce((sum, at, i) => sum + [.2126, .7152, .0722][i] * (v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)(parseInt(hex.slice(at, at + 2), 16) / 255), 0);

// The colour of the whole website. The other shades are made from it at the top of globals.css.
export function Theme({ color }) {
  const saved = color ?? COLORS[0][0], [run, busy, says] = useWork(), [typed, setTyped] = useState(saved), valid = /^#[0-9a-f]{6}$/i.test(typed);
  function show(next) { setTyped(next); if (/^#[0-9a-f]{6}$/i.test(next)) document.documentElement.style.setProperty('--theme', next); }
  return <form className="fields theme" method="post" onSubmit={e => { e.preventDefault(); run(() => admin('theme', { color: typed }), 'Saved. Everyone sees this colour now.'); }}>
    <p className="lead">One colour for the whole website. The lighter and darker shades are made from it. Reports keep their own colours.</p>
    <fieldset className="colors"><legend>Colour</legend>{COLORS.map(([hex, name]) => <label key={hex}><input type="radio" name="color" checked={typed.toLowerCase() === hex} onChange={() => show(hex)} /><i style={{ background: hex }} />{name}</label>)}</fieldset>
    <label>Your own colour<span className="row own"><input type="color" aria-label="Pick a colour" value={valid ? typed.toLowerCase() : saved} onChange={e => show(e.target.value)} /><input aria-label="Colour code" value={typed} onChange={e => show(e.target.value.trim())} pattern="#[0-9a-fA-F]{6}" title="A # and six digits or letters, such as #0d4a3a" maxLength={7} spellCheck={false} required /></span>
      <small>{valid && shine(typed) > .18 ? 'This colour is light, so the bar and buttons use a darker shade of it. The text on them stays easy to read.' : 'Click the box for the picker, or enter the code of your company colour.'}</small></label>
    <div className="row"><button className="main" disabled={busy || !valid}>Save</button>{typed.toLowerCase() !== saved && <button type="button" className="main other" disabled={busy} onClick={() => show(saved)}>Undo</button>}{says}</div>
    <p className="hint">You see the colour at once, other people after you save. Light and dark mode stay everyone's own choice, in the bar at the top.</p>
  </form>;
}

export function Roles({ list }) {
  const [open, setOpen] = useState(null);
  return <><ul className="people">{list.map(r => <li key={r.id}><span><b>{r.name}</b>{r.roles.join(', ')}</span><button type="button" className="main other" onClick={() => setOpen(r)}>Choose people</button></li>)}</ul>
    {open && <Security id={open.id} name={open.name} close={() => setOpen(null)} />}</>;
}
