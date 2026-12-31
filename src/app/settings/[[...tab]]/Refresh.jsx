'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Choice } from '../../Drop.jsx';
import { Ask, Dialog } from '../../Library.jsx';
import { When } from '../../Chrome.jsx';
import { post } from '../../post.js';
import { useWork } from './Forms.jsx';

const act = (action, input) => post('/api/refresh', { action, ...input });

// A connection, new or saved. It is saved only when it works.
function Connection({ kinds, value = {}, close, done }) {
  const [kind, setKind] = useState(value.kind ?? 'mssql'), [busy, setBusy] = useState(false), [error, setError] = useState(''), k = kinds[kind], c = value.config ?? {};
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try { const { id } = await act('saveSource', { ...(value.id && { id: value.id }), kind, ...Object.fromEntries(new FormData(event.target)) }); done(id); close(); } catch (e) { setError(e.message); setBusy(false); }
  }
  return (
    <Dialog title={value.id ? `Connection ${value.name}` : 'New connection'} close={close}><form className="fields" onSubmit={submit}>
      <label>Kind<Choice value={kind} onChange={setKind} options={Object.entries(kinds).map(([id, { name }]) => [id, name])} /><small>{k.hint}</small></label>
      <label>Name<input name="name" defaultValue={value.name} maxLength={80} required placeholder="Sales database" /></label>
      {kind === 'files' ? <label>Folder or web address<input name="folder" defaultValue={c.folder} required placeholder="C:\Data\Sales" spellCheck={false} /><small>Queries can read the files in this folder and nothing else on the computer.</small></label> : <>
        <div className="pair"><label>Server<input name="host" defaultValue={c.host} required placeholder="db.example.com" spellCheck={false} /></label><label>Port<input key={kind} name="port" type="number" min="1" max="65535" defaultValue={value.kind === kind ? c.port ?? k.port : k.port} required /></label></div>
        <label>Database<input name="database" defaultValue={c.database} required spellCheck={false} /></label>
        <label>User name<input name="user" defaultValue={c.user} autoComplete="off" required={kind !== 'mssql'} spellCheck={false} /><small>Use an account that can only read. OpenPBI never needs to write.</small></label>
        <label>Password<input name="password" type="password" autoComplete="new-password" placeholder={value.saved ? 'Saved. Type to replace it.' : ''} /><small>Kept encrypted on this server.</small></label>
        <label>Encryption<Choice key={kind} name="tls" defaultValue={c.tls ?? (k.unchecked ? 'trust' : 'verify')} options={[...(k.unchecked ? [] : [['verify', 'Encrypted, server checked']]), ['trust', 'Encrypted, server not checked'], ['off', 'Not encrypted']]} />
          <small>{k.unchecked ? 'The SQL Server connector cannot check yet that it talks to the right server. Over the internet, use a VPN.' : 'Choose "not checked" when your server has a certificate it made itself, and only on your own network.'}</small></label></>}
      <p role="alert">{error}</p>
      <div className="row end"><button type="button" className="main other" onClick={close}>Cancel</button><button className="main" disabled={busy}>{busy ? 'Connecting…' : 'Test and save'}</button></div>
    </form></Dialog>);
}

export function Connections({ kinds, list }) {
  const [open, setOpen] = useState(null), [gone, setGone] = useState(null), [, busy, says] = useWork(), router = useRouter();
  const place = s => s.kind === 'files' ? s.config.folder : `${kinds[s.kind].name}, ${s.config.host}, ${s.config.database}`;
  return <>{list.length ? <ul className="people">{list.map(s => <li key={s.id}><span><b>{s.name}</b>{place(s)}</span>
    <button type="button" className="main other" onClick={() => setOpen(s)}>Change</button><button type="button" className="main other" disabled={busy} onClick={() => setGone(s)}>Remove</button></li>)}</ul> : <p>No connections yet.</p>}
    <div className="row"><button type="button" className="main" onClick={() => setOpen({})}>Add connection</button>{says}</div>
    {gone && <Ask title={`Remove ${gone.name}?`} text="Its password is deleted here. The database is not touched." button="Remove" danger run={() => act('removeSource', { id: gone.id })} close={() => setGone(null)} />}
    {open && <Connection kinds={kinds} value={open} close={() => setOpen(null)} done={() => router.refresh()} />}</>;
}

// Asks how far the refresh is until it is done.
export function useRefresh(id, begin, done) {
  const [now, setNow] = useState(begin);
  useEffect(() => {
    if (!now) return;
    const timer = setTimeout(() => act('state', { id }).then(s => { if (s.text) setNow({ ...s }); else { setNow(null); done(s.last); } }, () => setNow({ ...now })), 1000);
    return () => clearTimeout(timer);
  }, [now]);
  return [now, setNow];
}

const count = n => n.toLocaleString('en-US');

// Which connection a table of the file most likely belongs to.
const match = (found, sources) => {
  if (!found) return null;
  const same = sources.filter(s => s.kind === found.kind && !s.repo), low = s => (s ?? '').toLowerCase().replaceAll('\\', '/').replace(/\/$/, '');
  return same.find(s => found.kind === 'files' ? low(s.config.folder) === low(found.place) : low(s.config.host) === low(found.host).split(/[,:]/)[0] && low(s.config.database) === low(found.database)) ?? (same.length === 1 ? same[0] : null);
};

export function Setup({ report: r, kinds, sources }) {
  const router = useRouter(), [run, busy, says] = useWork(), [add, setAdd] = useState(null), fresh = !r.tables.some(t => t.source);
  const first = () => Object.fromEntries(r.tables.map(t => [t.name, { source: t.source ?? (fresh && t.found?.sql && !t.found.more.length ? match(t.found, sources)?.id : null) ?? '', sql: t.sql ?? t.found?.sql ?? '' }]));
  const [tables, setTables] = useState(first), [every, setEvery] = useState(r.every), [at, setAt] = useState(r.at), [now, setNow] = useRefresh(r.id, r.run && { text: r.run.text, percent: r.run.percent }, () => router.refresh());
  // A connection that was added a moment ago is chosen for the tables it fits.
  useEffect(() => { if (fresh) setTables(old => { const start = first(); return Object.fromEntries(Object.entries(old).map(([n, t]) => [n, t.source ? t : { ...t, source: start[n].source }])); }); }, [sources.length]);
  const put = (name, change) => setTables(old => ({ ...old, [name]: { ...old[name], ...change } })), chosen = Object.entries(tables).filter(([, t]) => t.source);
  const save = () => { for (const [name, t] of chosen) if (!t.sql.trim()) throw new Error(`${name} has a connection but no query.`); return act('saveSetup', { id: r.id, every, at, tables: Object.fromEntries(chosen) }); };
  const wanted = [...new Map(r.tables.filter(t => t.found && !match(t.found, sources)).map(t => [`${t.found.kind} ${t.found.place}`, t.found])).values()], [last] = r.history;
  return <>
    <p className="lead">{last ? <>{last.problem ? 'The last refresh failed' : 'The data is from'} <When time={last.at} />.{last.problem && !r.first && ' People still see the data from before.'}</> : 'This report shows the data of its file.'}</p>
    {r.next && <p className="warn">{r.first ? 'This report is not online yet.' : 'A new version from GitHub waits.'} Give every table that needs it a query, then save and refresh.</p>}
    {last?.problem && <p className="warn lines">{last.problem}</p>}
    {r.held.length > 0 && !now && <section className="warn" aria-label="Rows that wait"><p>New rows from GitHub change who sees what. Until you approve them, {r.held.length === 1 ? 'this table keeps' : 'these tables keep'} the rows from before. All other tables go on.</p>
      {r.held.map(h => <div className="wide" key={h.hash}><table className="list"><caption>{h.name}: {count(h.added)} new, {count(h.removed)} gone</caption><thead><tr><th scope="col">Change</th>{h.columns.map(c => <th scope="col" key={c}>{c}</th>)}</tr></thead>
        <tbody>{h.rows.map((row, i) => <tr key={i}><td><b>{row.at(-1) > 0 ? 'New' : 'Gone'}</b></td>{row.slice(0, -1).map((v, j) => <td key={j}>{v ?? <i>empty</i>}</td>)}</tr>)}</tbody></table>{h.added + h.removed > h.rows.length && <p>Only the first {h.rows.length} changes are shown. Look at the file on GitHub for the others.</p>}</div>)}
      <div className="row"><button type="button" className="main" disabled={busy} onClick={() => run(async () => { await act('approveRows', { id: r.id, hashes: r.held.map(h => h.hash) }); setNow({ text: 'Starting', percent: 0 }); }, '')}>Approve {r.held.length === 1 ? 'these rows' : 'all these rows'}</button></div></section>}
    {now ? <div className="fields"><label>{now.text}<progress max="100" value={now.percent} /></label></div>
      : <div className="row"><button type="button" className="main" disabled={busy || (!chosen.length && !r.next)} onClick={() => run(async () => { await save(); await act('refresh', { id: r.id }); setNow({ text: 'Starting', percent: 0 }); }, '')}>Save and refresh now</button><button type="button" className="main other" disabled={busy} onClick={() => run(save)}>Save</button>{says}</div>}

    <h2>Schedule</h2>
    <div className="row"><label className="inline">Refresh <Choice value={every} onChange={setEvery} options={[['never', 'only by hand'], ['hour', 'every hour'], ['day', 'every day']]} /></label>{every === 'day' && <label className="inline">at <input type="time" value={at} required onChange={e => setAt(e.target.value)} /></label>}</div>
    <p className="hint">The clock of this server counts, and the website has to be running. A time it missed is made up for when it starts again.</p>

    <h2>Tables</h2>
    <p>The relationships and formulas stay as they are in the file. Each table gets its rows from one query. Power Query steps of the file are not run, so a query has to give the finished columns.</p>
    {wanted.map(f => <p className="warn" key={f.kind + f.place}>The file reads {kinds[f.kind].name === kinds.files.name ? 'files from' : kinds[f.kind].name} {f.place || 'an unknown place'}. <button type="button" className="quiet" onClick={() => setAdd({ kind: f.kind, name: f.kind === 'files' ? 'Files' : f.database ?? '', config: f.kind === 'files' ? { folder: f.place } : { host: f.host?.split(/[,:]/)[0], port: f.host?.split(/[,:]/)[1], database: f.database } })}>Add this connection</button></p>)}
    <ul className="queries">{r.tables.map(t => { const { source, sql } = tables[t.name], kind = sources.find(s => s.id === source)?.kind; return <li key={t.name}>
      <div className="row"><b>{t.name}</b><Choice label={`Rows of ${t.name}`} value={source} onChange={source => put(t.name, { source })} options={[['', r.first ? 'No rows yet' : 'Keep the rows it has'], ...sources.map(s => [s.id, s.name])]} /></div>
      {source ? <><textarea aria-label={`Query of ${t.name}`} value={sql} rows={Math.min(12, Math.max(2, sql.split('\n').reduce((n, line) => n + Math.ceil((line.length + 1) / 60), 0)))} spellCheck={false} placeholder={kind === 'files' ? "SELECT * FROM read_csv('sales.csv')" : 'SELECT * FROM sales'} onChange={e => put(t.name, { sql: e.target.value })} />
        <details><summary>Columns it has to give ({t.columns.length})</summary><p>{t.columns.join(', ')}</p></details></>
        : t.typed ? <p className="soft">Typed into the file. Nothing to refresh.</p> : t.reads.length > 0 && <p className="soft">Made from {t.reads.join(', ')} in Power Query. Without a query of its own it keeps the old rows.</p>}
      {t.found?.more.length > 0 && <p className="soft">Power Query also changes this table ({t.found.more.join(', ')}). {source ? 'Do the same in the query.' : 'Choose the connection yourself, and do the same in the query.'}</p>}
      {t.parts > 1 && <p className="soft">The file uses incremental refresh. Here the query loads all rows each time.</p>}</li>; })}</ul>

    {r.history.length > 0 && <><h2>Last refreshes</h2><div className="wide"><table className="list stack log"><thead><tr><th scope="col">When</th><th scope="col">Started by</th><th scope="col">Result</th></tr></thead>
      <tbody>{r.history.map(h => <tr key={h.at}><td><When time={h.at} /></td><td>{h.by ?? 'Schedule'}</td><td>{h.problem ? <><span className="tag">Failed</span> {h.problem.split('\n')[0]}</> 
        : Object.keys(h.rows ?? {}).length === 0 ? 'New design, rows kept' : `${count(Object.values(h.rows).reduce((a, b) => a + b, 0))} rows in ${Math.max(1, Math.round(h.ms / 1000))} s`}</td></tr>)}</tbody></table></div></>}
    {add && <Connection kinds={kinds} value={add} close={() => setAdd(null)} done={() => router.refresh()} />}
  </>;
}
