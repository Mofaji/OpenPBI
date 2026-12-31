'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Choice } from '../../Drop.jsx';
import { Ask, Dialog } from '../../Library.jsx';
import { When } from '../../Chrome.jsx';
import { post } from '../../post.js';
import { useWork } from './Forms.jsx';

const act = (action, input) => post('/api/github', { action, ...input });
const TOKEN = 'https://github.com/settings/personal-access-tokens/new';

function Form({ title, button, work, close, children }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), router = useRouter();
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try { await work(Object.fromEntries(new FormData(event.target))); router.refresh(); close(); } catch (e) { setError(e.message); setBusy(false); }
  }
  return <Dialog title={title} close={close}><form className="fields" onSubmit={submit}>{children}<p role="alert">{error}</p>
    <div className="row end"><button type="button" className="main other" onClick={close}>Cancel</button><button className="main" disabled={busy}>{busy ? 'Reading GitHub…' : button}</button></div></form></Dialog>;
}
const Token = ({ required }) => <label>Token<input name="token" type="password" autoComplete="off" required={required} spellCheck={false} /><small>{!required && 'Only for a private repository. '}<a href={TOKEN} target="_blank" rel="noopener">Make a fine-grained token</a> for this one repository, with Contents set to Read-only. It is kept encrypted on this server.</small></label>;

export function Repositories({ list, workspaces, web }) {
  const router = useRouter(), [open, setOpen] = useState(null), [run, busy, says] = useWork(), working = list.some(r => r.busy || r.projects.some(p => p.run));
  // While something runs, the page asks for news.
  useEffect(() => { if (!working) return; const timer = setInterval(() => router.refresh(), 1500); return () => clearInterval(timer); }, [working]);
  const go = (action, input, done) => run(async () => { try { await act(action, input); } finally { router.refresh(); } }, done);
  const see = (r, commit) => <a href={`${web}/${r.name}/commit/${commit}`} target="_blank" rel="noopener"><code>{commit.slice(0, 7)}</code></a>;
  const state = (r, p) => p.run ? <span role="status">{p.run}…</span> : !p.report ? (p.problem ?? 'Not published')
    : p.live ? <>{p.commit ? <>Shows commit {see(r, p.commit)}</> : 'Shows the file that was imported'}{!p.current && !p.last?.problem && '. A newer one waits'}</> : 'Not online yet';
  return <>
    {list.map(r => <section className="repo" key={r.id} aria-label={r.name}>
      <div className="row"><h2>{r.name}</h2><div className="actions"><button type="button" className="main other" disabled={busy || r.busy} onClick={() => go('fetch', { id: r.id }, 'Checked.')}>{r.busy ? 'Checking…' : 'Fetch now'}</button><button type="button" className="main other" onClick={() => setOpen({ token: r })}>Change token</button>
        <button type="button" className="main other" disabled={busy} onClick={() => setOpen({ leave: r })}>Disconnect</button></div></div>
      <p className="soft">Branch {r.branch}{r.commit && <>, commit {see(r, r.commit)}</>}. Publishes to {r.workspaceName ?? 'a workspace that is gone'}.{r.checked && <> Checked <When time={r.checked} />.</>}</p>
      {r.problem && <p className="warn">{r.problem}</p>}
      {r.projects.length ? <ul className="people">{r.projects.map(p => <li key={p.path}><span><b>{p.live ? <a href={`/r/${p.report}`}>{p.name}</a> : p.name}</b>{state(r, p)}{p.report && p.problem && <em>{p.problem}</em>}{p.rows > 0 && <em>New rows that decide who sees what <a href={`/settings/refresh/${p.report}`}>wait for your approval</a></em>}</span>
        {!p.report && !p.problem && <button type="button" className="main" disabled={busy} onClick={() => go('publish', { id: r.id, path: p.path }, '')}>Publish</button>}
        {p.report && <><a className="main other" href={`/settings/refresh/${p.report}`} aria-label={`Rows of ${p.name}`}>Rows</a><button type="button" className="main other" disabled={busy} onClick={() => go('unfollow', { id: r.id, report: p.report }, 'It no longer follows GitHub.')}>Stop following</button></>}
        {p.report && !p.run && (p.held || (!p.current && p.last?.problem)) && <div className="warn lines">{p.held || p.last.problem}{p.held && <div className="row"><a href={`${web}/${r.name}/${p.commit ? `compare/${p.commit}...` : 'commit/'}${r.commit}`} target="_blank" rel="noopener">Look at the changes</a><button type="button" className="main" disabled={busy} onClick={() => go('approve', { report: p.report, commit: r.commit }, '')}>Approve and publish</button></div>}</div>}</li>)}</ul>
        : r.commit && <p>There is no PBIP project in this branch. In Power BI Desktop, save the report as a project (.pbip) and push that folder.</p>}
    </section>)}
    <div className="row"><button type="button" className="main" onClick={() => setOpen({ add: true })}>Connect a repository</button>{says}</div>
    {open?.add && <Form title="Connect a repository" button="Connect" close={() => setOpen(null)} work={v => act('connect', v)}>
      <label>Repository<input name="name" required placeholder="owner/name" spellCheck={false} /></label>
      <label>Branch<input name="branch" placeholder="The main branch of the repository" spellCheck={false} /></label>
      <Token />
      <label>Workspace<Choice name="workspace" options={workspaces.map(w => [w.id, w.name])} /><small>A report with the same name in this workspace gets the new versions and gives its rows.</small></label></Form>}
    {open?.leave && <Ask title={`Disconnect ${open.leave.name}?`} text="The reports stay with the rows they have and no longer follow GitHub." button="Disconnect" danger run={() => act('disconnect', { id: open.leave.id })} close={() => setOpen(null)} />}
    {open?.token && <Form title={`Token for ${open.token.name}`} button="Save" close={() => setOpen(null)} work={v => act('token', { id: open.token.id, ...v })}><Token required /></Form>}
  </>;
}
