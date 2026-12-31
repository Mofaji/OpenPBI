'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { Icon, Logo, Postmark, ViewSwitch, When } from './Chrome.jsx';
import { Choice, Menu } from './Drop.jsx';
import { MAX_UPLOAD, post, PROJECT_FILE, upload } from './post.js';

const act = (action, input) => post('/api/library', { action, ...input });

export const Account = ({ name, email }) => (
  <Menu label={`Account of ${name}`} look="who" head={<><b>{name}</b>{email}</>} summary={<><i aria-hidden>{name.trim()[0].toUpperCase()}</i><span>{name}</span><Icon name="down" /></>}>
    <a href="/settings/profile">Profile and settings</a>
    <button type="button" onClick={() => post('/api/auth/sign-out').finally(() => { location.href = '/login?bye'; })}>Sign out</button>
  </Menu>);

export function Dialog({ title, close, children }) {
  const box = useRef(null);
  // Afterwards the keyboard is back where it was. A menu that opened the dialog is gone by then, so its button takes over.
  useEffect(() => {
    const on = document.activeElement, menu = on?.closest('.drop'), back = menu ? document.getElementById(menu.getAttribute('aria-labelledby')) : on;
    box.current.showModal();
    // The browser would mark the Close button. The first field is the better start, or Cancel in a question, or else the dialog itself.
    (box.current.querySelector('form :is(input:not([type=hidden]), button)') ?? box.current).focus();
    return () => back?.focus();
  }, []);
  // It is drawn at the end of the page, so the styles of the place it was opened from (the menu, a heading) do not reach it.
  return createPortal(<dialog ref={box} className="dialog" tabIndex={-1} aria-label={title} onClose={close} onClick={e => { if (e.target === box.current) box.current.close(); }}><header><h2>{title}</h2><button type="button" className="icon-button" aria-label="Close" onClick={() => box.current.close()}><Icon name="close" /></button></header>{children}</dialog>, document.body);
}

// One question, one button: a name to enter, a place to choose or something to confirm.
export function Ask({ title, text, label, value = '', choices, button, danger, run, close }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), router = useRouter();
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try { await run(new FormData(event.target).get('value')); router.refresh(); close(); } catch (e) { setError(e.message); setBusy(false); }
  }
  return (
    <Dialog title={title} close={close}><form onSubmit={submit}>
      {text && <p>{text}</p>}
      {choices ? <label>{label}<Choice name="value" defaultValue={value} options={choices} /></label>
        : label && <label>{label}<input name="value" defaultValue={value} maxLength={80} required autoFocus onFocus={e => e.target.select()} /></label>}
      <p role="alert">{error}</p>
      <div className="row end"><button type="button" className="main other" onClick={close}>Cancel</button><button className={danger ? 'main danger' : 'main'} disabled={busy}>{button}</button></div>
    </form></Dialog>);
}

export function AddWorkspace() {
  const [open, setOpen] = useState(false), router = useRouter();
  return <><button type="button" className="icon-button" aria-label="New workspace" title="New workspace" onClick={() => setOpen(true)}><Icon name="plus" /></button>
    {open && <Ask title="New workspace" label="Name" button="Create" run={async name => { const { id } = await act('addWorkspace', { name }); router.push(`/w/${id}`); }} close={() => setOpen(false)} />}</>;
}

// The question before a report is deleted. after: what happens on the screen then.
export const removal = (r, after) => ({ title: `Delete ${r.name}?`, text: 'Nobody can open it any more. You can restore it for 30 days, under Deleted reports in its workspace. After that its files leave the disk.', button: 'Delete', danger: true, run: async () => { await act('removeReport', { id: r.id }); after(); } });

// Two pages of one dialog: give someone access to a report or a workspace, or (manage) see and change who has it.
export function Share({ kind, id, name, manage = false, close }) {
  const [list, setList] = useState(null), [note, setNote] = useState(''), [error, setError] = useState(''), [roles, setRoles] = useState(false), [all, setAll] = useState(manage);
  const load = () => act('people', { kind, id }).then(setList, e => setError(e.message));
  useEffect(() => { load(); }, []);
  async function change(action, input, done) { setError(''); setNote(''); try { const result = await act(action, { kind, id, ...input }); await load(); setNote(done?.(result) ?? ''); } catch (e) { setError(e.message); } }
  function add(event) {
    event.preventDefault();
    const form = event.target, { email, role } = Object.fromEntries(new FormData(form));
    change('share', { email, role }, r => { form.reset(); return r.mailed ? `${email} got an email with the link.` : r.problem ?? `${email} has access. Send them the link below: no email was sent.`; });
  }
  // The button that was pressed is gone on the other page, so the dialog keeps the keyboard.
  const turn = to => event => { event.currentTarget.closest('dialog').focus(); setNote(''); setError(''); setAll(to); };
  if (roles) return <Security id={id} name={name} close={close} />;
  return (
    <Dialog title={all ? `Access to ${name}` : `Share ${name}`} close={close}>
      {!all && <form className="row" onSubmit={add}><label className="grow">Email<input name="email" type="email" required autoFocus placeholder="name@company.com" /></label><label>Can<Choice name="role" options={[['viewer', 'view'], ['editor', 'edit']]} /></label><button className="main">Share</button></form>}
      <p role="alert">{error}</p><p role="status">{note}</p>
      {list?.rls && <p className="warn">{kind === 'report' ? <>This report has row-level security. People who can view it see nothing until you put them in a role. <button type="button" className="quiet" onClick={() => setRoles(true)}>Choose roles</button></> : 'Reports with row-level security stay closed for people who can view, until you put them in a role. Choose Row-level security in the menu of the report.'}</p>}
      {all && !list && !error && <p className="soft">Loading…</p>}
      {all && list && <ul className="people">
        {!list.people.length && <li><span>{kind === 'report' ? 'This report is not shared with anyone directly.' : 'This workspace is not shared with anyone yet.'}</span></li>}
        {list.people.map(p => <li key={p.email}><span><b>{p.name ?? p.email}</b>{p.name ? p.email : 'Has not signed up yet'}</span>
          <Choice label={`Access of ${p.email}`} value={p.role} onChange={role => change('share', { email: p.email, role })} options={[['viewer', 'Can view'], ['editor', 'Can edit']]} />
          <button type="button" className="icon-button" aria-label={`Remove ${p.email}`} title="Remove" onClick={() => change('unshare', { email: p.email })}><Icon name="close" /></button></li>)}
        {list.above && <li><span><b>Workspace {list.above.name}</b>{list.above.count === 1 ? '1 person' : `${list.above.count} people`} with access to the workspace</span>{list.above.manage && <a href={`/w/${list.above.id}?access`}>Manage</a>}</li>}
        <li><span><b>Administrators</b>{list.admins.map(a => a.name).join(', ')}</span></li></ul>}
      {all && list && <div className="row"><button type="button" className="main other" onClick={turn(false)}><Icon name="plus" /> Add people</button></div>}
      {!all && list && <div className="row"><input className="grow" aria-label="Link" readOnly value={list.link} onFocus={e => e.target.select()} /><button type="button" className="main other" onClick={() => navigator.clipboard.writeText(list.link).then(() => setNote('Link copied. It works only for people with access.'), () => setError('Copy the link by hand.'))}><Icon name="link" /> Copy link</button></div>}
      {!all && list && <button type="button" className="quiet" onClick={turn(true)}>Manage access{list.people.length > 0 && ` (${list.people.length === 1 ? '1 person' : `${list.people.length} people`})`}</button>}
      {kind === 'workspace' && <p className="hint">People who can edit may publish, move and delete reports here, and share them.</p>}
    </Dialog>);
}

// Who is in which role of a report with row-level security.
export function Security({ id, name, close }) {
  const [list, setList] = useState(null), [error, setError] = useState('');
  useEffect(() => { act('security', { id }).then(setList, e => setError(e.message)); }, []);
  async function choose(person, role, on) {
    const roles = on ? [...person.roles, role] : person.roles.filter(r => r !== role), put = roles => setList(l => ({ ...l, people: l.people.map(p => p.email === person.email ? { ...p, roles } : p) }));
    setError(''); put(roles);
    try { await act('setRoles', { id, email: person.email, roles }); } catch (e) { put(person.roles); setError(e.message); }
  }
  return (
    <Dialog title={`Row-level security of ${name}`} close={close}>
      <p className="soft">A person sees the rows of all their roles together. The roles come from Power BI Desktop.</p>
      <p role="alert">{error}</p>
      {!list && !error && <p className="soft">Loading…</p>}
      {list && <><h3>People</h3>{list.people.length ? <ul className="people roles">{list.people.map(p => <li key={p.email}><span><b>{p.name ?? p.email}</b>{p.name && p.email}{!p.roles.length && <span className="tag">No role: sees nothing</span>}</span>
        <fieldset><legend className="unseen">Roles of {p.email}</legend>{list.roles.map(r => <label key={r.name}><input type="checkbox" checked={p.roles.includes(r.name)} onChange={e => choose(p, r.name, e.target.checked)} />{r.name}</label>)}</fieldset></li>)}</ul> : <p>Nobody has view access yet. Share the report first.</p>}
        <p className="hint">People who can edit the report, and administrators, see all rows.</p>
        <h3>Roles</h3><dl className="filters">{list.roles.map(r => <div key={r.name}><dt>{r.name}</dt>{r.filters.length ? r.filters.map(f => <dd key={f.table}>{f.table}: <code>{f.dax}</code></dd>) : <dd>No filter: sees all rows</dd>}{r.problem && <dd role="alert">{r.problem}</dd>}</div>)}</dl></>}
    </Dialog>);
}

// Reports as stamps, or as lines of a list: the same elements, and globals.css draws them by data-view. places: every workspace and folder a report can move to.
export function Reports({ reports, places = [], from, children }) {
  const [ask, setAsk] = useState(null), [undo, setUndo] = useState(null), [note, setNote] = useState(null), router = useRouter(), close = () => setAsk(null);
  async function refresh(r) {
    const say = text => setNote({ text: `${r.name}: ${text}` }), ask = action => post('/api/refresh', { action, id: r.id });
    try {
      await ask('refresh');
      for (let s = { text: 'Starting', percent: 0 }; ; s = await ask('state')) {
        if (!s.text) { say(s.last?.failed ? 'the refresh failed. The data from before is still there.' : 'the data is new.'); return router.refresh(); }
        say(`${s.text}, ${s.percent}%`);
        await new Promise(ok => setTimeout(ok, 1000));
      }
    } catch (e) { say(e.message); }
  }
  const menu = r => {
    const here = places.some(([place]) => place.split('/')[0] === r.workspace), move = places.length > 1 && here;
    return <Menu label={`More for ${r.name}`} className="stamp-menu" summary={<Icon name="more" />}>
      <button type="button" onClick={() => setAsk({ share: r })}>Share</button>
      <button type="button" onClick={() => setAsk({ share: r, manage: true })}>Manage access</button>
      {r.roles.length > 0 && <button type="button" onClick={() => setAsk({ security: r })}>Row-level security</button>}
      {r.refreshable && <button type="button" onClick={() => refresh(r)}>Refresh now</button>}
      {r.admin && <a href={`/settings/refresh/${r.id}`}>Data refresh</a>}
      {r.removable && <button type="button" onClick={() => setAsk({ title: 'Rename report', label: 'Name', value: r.name, button: 'Rename', run: name => act('renameReport', { id: r.id, name }) })}>Rename</button>}
      {move && <button type="button" onClick={() => setAsk({ title: `Move ${r.name}`, label: 'To', value: `${r.workspace}/${r.folder ?? ''}`, choices: places, button: 'Move', run: place => act('moveReport', { id: r.id, workspace: place.split('/')[0], folder: place.split('/')[1] || null }) })}>Move</button>}
      {r.removable && <button type="button" className="red" onClick={() => setAsk(removal(r, () => setUndo(r)))}>Delete</button>}
    </Menu>;
  };
  return <>
    <ul className="stamps">{children}{reports.map(r => <li key={r.id}>
      <a className="stamp-shadow" href={`/r/${r.id}`}>
        <div className="stamp"><div className="cover">{r.cover ? <img src={`/api/reports/${r.id}/cover?${r.live}`} alt="" loading="lazy" /> : <Logo />}</div>
          <div className="caption"><h3>{r.name}</h3><span>{from ? r.workspaceName : `Version ${r.version}`}</span><span className="sent">Published <When time={r.published} as="day" /></span>{r.refreshed && <span className="line">Refreshed <When time={r.refreshed} /></span>}</div></div>
        <Postmark time={r.published} /></a>
      {r.role === 'editor' && menu(r)}</li>)}</ul>
    {ask?.share ? <Share kind="report" id={ask.share.id} name={ask.share.name} manage={ask.manage} close={close} /> : ask?.security ? <Security id={ask.security.id} name={ask.security.name} close={close} /> : ask && <Ask {...ask} close={close} />}
    {note && <p className="toast" role="status">{note.text}<button type="button" className="icon-button" aria-label="Close" onClick={() => setNote(null)}><Icon name="close" /></button></p>}
    {undo && <p className="toast" role="status">{undo.name} is deleted. <button type="button" onClick={async () => { await act('restoreReport', { id: undo.id }); setUndo(null); router.refresh(); }}>Undo</button><button type="button" className="icon-button" aria-label="Close" onClick={() => setUndo(null)}><Icon name="close" /></button></p>}
  </>;
}

const inside = path => path.slice(path.indexOf('/') + 1); // without the name of the chosen folder

// Every useful file of a dropped folder, as [path, file].
async function walk(entry, path = '') {
  if (entry.isFile) return PROJECT_FILE.test(path) ? [[path, await new Promise((ok, no) => entry.file(ok, no))]] : [];
  if (/^(\.git|node_modules)$/.test(entry.name)) return [];
  const reader = entry.createReader(), all = [];
  for (let part; (part = await new Promise((ok, no) => reader.readEntries(ok, no))).length;) all.push(...part);
  return (await Promise.all(all.map(e => walk(e, path ? `${path}/${e.name}` : e.name)))).flat();
}

// A workspace, or one folder of it.
export function Workspace({ workspace: w, folder, places, access }) {
  const [state, setState] = useState({}), [over, setOver] = useState(false), [ask, setAsk] = useState(null), router = useRouter(), pbix = useRef(null), pbip = useRef(null), { busy, error, text, percent = 0 } = state;
  const edit = w.role === 'editor', close = () => setAsk(null), shown = w.reports.filter(r => folder ? r.folder === folder.id : !r.folder);
  useEffect(() => { if (access && edit) setAsk({ share: true, manage: true }); }, []); // a link from the access of a report
  // [name, body] of each report. A single one opens when it is ready; after several, the list shows them.
  async function publish(...reports) {
    const errors = [];
    let id;
    for (const [name, body] of reports) {
      const tell = step => setState({ busy: name, ...step });
      tell({ text: 'Uploading', percent: 0 });
      try {
        if ((body.size ?? [...body.values()].reduce((n, f) => n + f.size, 0)) > MAX_UPLOAD) throw new Error('This is larger than 100 MB.');
        ({ id } = await upload(`/api/reports?${new URLSearchParams({ name, workspace: w.id, ...(folder && { folder: folder.id }) })}`, body, tell));
      } catch (e) { errors.push(`${name}: ${e.message}`); }
    }
    setState({ error: errors.join('\n') });
    if (id && reports.length === 1) location.href = '/r/' + id; else if (id) router.refresh();
  }
  function project(name, files) {
    const reports = files.map(([path]) => /^([^/]+)\.Report\/definition\.pbir$/.exec(path)?.[1]).filter(Boolean);
    if (!reports.length) return setState({ error: `${name} has no Power BI project in it. Choose the folder that holds the .pbip file.` });
    publish(...reports.map(report => {
      const form = new FormData();
      // With several projects in one folder, each takes the model that has its own name.
      for (const [path, file] of files) if (reports.length === 1 || path.startsWith(`${report}.Report/`) || path.startsWith(`${report}.SemanticModel/`)) form.append(path, file);
      return [report, form];
    }));
  }
  const file = f => /\.pbix$/i.test(f.name) ? publish([f.name, f]) : setState({ error: /\.pbip$/i.test(f.name) ? 'A .pbip file is only a pointer. Choose the folder it is in.' : `${f.name} is not a PBIX file.` });
  async function drop(event) {
    event.preventDefault(); setOver(false);
    if (busy) return;
    const entry = event.dataTransfer.items[0]?.webkitGetAsEntry(), dropped = event.dataTransfer.files[0];
    if (!entry) return;
    if (entry.isFile) return file(dropped);
    try { project(entry.name, await walk(entry)); } catch { setState({ error: `${entry.name} could not be read. Try again.` }); }
  }
  const pick = use => event => { const files = [...event.target.files]; event.target.value = ''; if (files.length) use(files); };
  return (
    <section className={over ? 'place over' : 'place'} {...(edit && { onDragOver: e => { e.preventDefault(); setOver(true); }, onDragLeave: e => e.currentTarget.contains(e.relatedTarget) || setOver(false), onDrop: drop })}>
      <div className="top">
        <h1>{folder ? <><a href={`/w/${w.id}`}>{w.name}</a><i aria-hidden>/</i>{folder.name}</> : w.name}</h1>
        {(shown.length > 0 || (!folder && w.folders.length > 0)) && <ViewSwitch />}
        {edit && <div className="actions">
          {!folder && <button type="button" className="main other" onClick={() => setAsk({ share: true })}><Icon name="share" /> Share</button>}
          {!folder && <button type="button" className="main other" onClick={() => setAsk({ title: 'New folder', label: 'Name', button: 'Create', run: name => act('addFolder', { id: w.id, name }) })}><Icon name="folder" /> New folder</button>}
          <Menu label="Import" look="main" summary={<>Import <Icon name="down" /></>}>
            <button type="button" disabled={!!busy} onClick={() => pbix.current.click()}><Icon name="file" /><span><b>PBIX file</b>One report from Power BI Desktop</span></button>
            <button type="button" disabled={!!busy} onClick={() => pbip.current.click()}><Icon name="folder" /><span><b>PBIP folder</b>One project, or a folder with several</span></button>
            <a href="/settings/github"><Icon name="branch" /><span><b>GitHub</b>Follow a repository</span></a>
          </Menu>
          {!folder && <Menu label="More for this workspace" summary={<Icon name="more" />}>
            <button type="button" onClick={() => setAsk({ share: true, manage: true })}>Manage access</button>
            <button type="button" onClick={() => setAsk({ title: 'Rename workspace', label: 'Name', value: w.name, button: 'Rename', run: name => act('renameWorkspace', { id: w.id, name }) })}>Rename workspace</button>
            {w.id !== 'general' && <button type="button" className="red" onClick={() => setAsk({ title: `Delete ${w.name}?`, text: 'Move or delete its reports first. Its folders and the access people have to it are removed.', button: 'Delete', danger: true, run: async () => { await act('removeWorkspace', { id: w.id }); location.href = '/'; } })}>Delete workspace</button>}
          </Menu>}
          {folder && <Menu label="More for this folder" summary={<Icon name="more" />}>
            <button type="button" onClick={() => setAsk({ title: 'Rename folder', label: 'Name', value: folder.name, button: 'Rename', run: name => act('renameFolder', { id: folder.id, name }) })}>Rename folder</button>
            <button type="button" className="red" onClick={() => setAsk({ title: `Delete ${folder.name}?`, text: 'The reports in it are kept. They move up to the workspace.', button: 'Delete', danger: true, run: async () => { await act('removeFolder', { id: folder.id }); location.href = `/w/${w.id}`; } })}>Delete folder</button>
          </Menu>}
          <input ref={pbix} hidden type="file" accept=".pbix" onChange={pick(([f]) => file(f))} /><input ref={pbip} hidden type="file" webkitdirectory="" onChange={pick(files => project(files[0].webkitRelativePath.split('/')[0], files.map(f => [inside(f.webkitRelativePath), f]).filter(([path]) => PROJECT_FILE.test(path))))} />
        </div>}
      </div>
      <p role="alert">{error}</p>
      {!folder && w.folders.length > 0 && <ul className="folders">{w.folders.map(f => <li key={f.id}><a href={`/w/${w.id}?folder=${f.id}`}><Icon name="folder" /><span><b>{f.name}</b>{(n => n === 1 ? '1 report' : `${n} reports`)(w.reports.filter(r => r.folder === f.id).length)}</span></a></li>)}</ul>}
      {!shown.length && !busy ? <div className="empty"><Logo /><p>{edit ? 'No reports here yet. Drop a PBIX file or a PBIP folder on this page, or choose Import.' : 'No reports here yet.'}</p></div>
        : <Reports reports={shown} places={places}>{busy && <li><div className="stamp-shadow"><div className="stamp"><div className="cover busy"><Logo /></div><div className="caption full"><h3>{busy.replace(/\.pbix$/i, '')}</h3><progress max="100" value={percent} aria-label={`Import of ${busy}`} /><span className="far"><span>{text}</span><b>{Math.floor(percent)}%</b></span></div></div></div></li>}</Reports>}
      {!folder && w.deleted.length > 0 && <details className="deleted"><summary>Deleted reports ({w.deleted.length})</summary><ul className="people">{w.deleted.map(r => <li key={r.id}><span><b>{r.name}</b>Deleted <When time={r.deleted} as="day" />. Kept for 30 days.</span><button type="button" className="main other" onClick={() => act('restoreReport', { id: r.id }).then(() => router.refresh(), e => setState({ error: e.message }))}>Restore</button></li>)}</ul></details>}
      {ask?.share ? <Share kind="workspace" id={w.id} name={w.name} manage={ask.manage} close={close} /> : ask && <Ask {...ask} close={close} />}
    </section>);
}
