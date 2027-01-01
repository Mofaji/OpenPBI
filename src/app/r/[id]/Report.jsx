'use client';
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { starts } from '../../../visuals/choice.js';
import { isGone, Page } from '../../../visuals/Page.jsx';
import { font, pt, wordless } from '../../../visuals/style.js';
import { Brand, Icon, ThemeSwitch, When } from '../../Chrome.jsx';
import { Choice, Menu } from '../../Drop.jsx';
import { Ask, Dialog, removal, Security, Share } from '../../Library.jsx';
import { takeCover } from './cover.js';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

// The open page lives in the address (#page-id), so links, Back and bookmarks of the browser work.
const useHash = () => useSyncExternalStore(
  notify => { addEventListener('hashchange', notify); return () => removeEventListener('hashchange', notify); },
  () => location.hash.slice(1), () => '');

// Whether the browser's step back stays in this report. A browser that cannot tell goes back anyway.
const inside = () => {
  if (!window.navigation?.entries) return true;
  const before = navigation.entries()[navigation.currentEntry.index - 1];
  return !!before && new URL(before.url).pathname === location.pathname;
};

const STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4], percent = z => Math.round(z * 100) + '%';

// Someone who can edit may look at the report as a person in a role sees it. The report starts afresh each time.
export default function Viewer(props) {
  const [as, setAs] = useState(null);
  return <Report key={JSON.stringify(as)} {...props} cover={props.cover || !!as} as={as} setAs={setAs} />;
}

function ViewAs({ roles, setAs, close }) {
  const [error, setError] = useState('');
  function submit(event) {
    event.preventDefault();
    const data = new FormData(event.target), chosen = data.getAll('role'), user = data.get('user').trim();
    if (!chosen.length) return setError('Choose at least one role.');
    setAs({ roles: chosen, ...(user && { user }) });
  }
  return (
    <Dialog title="View as a role" close={close}><form className="fields" onSubmit={submit}>
      <fieldset className="choice"><legend className="unseen">Roles</legend>{roles.map(r => <label key={r}><input type="checkbox" name="role" value={r} /><span><b>{r}</b></span></label>)}</fieldset>
      <label>As this person<input name="user" type="email" placeholder="name@company.com" /><small>For roles that look at the email address. Empty means your own.</small></label>
      <p role="alert">{error}</p>
      <div className="row end"><button type="button" className="main other" onClick={close}>Cancel</button><button className="main">View</button></div>
    </form></Dialog>);
}

// place: [address, name] of the workspace and folder it is in. roles: of its row-level security.
function Report({ id, name, refreshed, published, cover, definition, place, edit, removable, roles, as, setAs }) {
  const { pages, bookmarks, landing, theme } = definition;
  const hash = useHash(), visible = pages.filter(p => p.visible);
  const page = pages.find(p => p.id === hash && !p.tooltip) ?? pages.find(p => p.id === landing) ?? visible[0];
  const [selections, setSelections] = useState({}); // slicer key -> its choice
  const [firsts, setFirsts] = useState({}); // slicer key -> the first value of a slicer that must have one
  const [cross, setCross] = useState({}); // page -> { visual, points } chosen by a click
  const [origin, setOrigin] = useState({}); // page -> the data point it was opened from
  const [hidden, setHidden] = useState({}); // page/visual -> set by a report bookmark
  const [lastBookmark, setLast] = useState(''), [note, setNote] = useState(''), [menu, setMenu] = useState(null), [table, setTable] = useState(null);
  const memo = useRef({}), tips = useRef(null), tip = next => tips.current?.(next);

  const frame = useRef(null), [room, setRoom] = useState(null), [full, setFull] = useState(false);
  useBrowserLayoutEffect(() => {
    const fit = () => setRoom({ width: frame.current.clientWidth, height: frame.current.clientHeight });
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  // 'page', 'width' or a number. The report says how it starts; the reader's own choice stays for all pages.
  const [chosen, setZoom] = useState(null), [dialog, setDialog] = useState(null), zoom = chosen ?? (page.fit === 'ActualSize' ? 1 : page.fit === 'FitToWidth' ? 'width' : 'page');
  // Texts are measured to place them, so their fonts come before the first page.
  const [lettered, setLettered] = useState(false);
  useEffect(() => { Promise.allSettled(['DIN', '"DIN Light"', '"Segoe UI Bold"'].map(f => document.fonts.load('16px ' + f))).then(() => setLettered(true)); }, []);
  const scale = !room || !lettered ? 0 : zoom === 'page' ? Math.min(room.width / page.width, room.height / page.height) : zoom === 'width' ? room.width / page.width : zoom;
  const step = way => setZoom(way > 0 ? STEPS.find(z => z > scale + 0.005) ?? 4 : STEPS.findLast(z => z < scale - 0.005) ?? 0.1);
  // Ctrl and the wheel, or two fingers on a touchpad: the point under the pointer stays where it is.
  const hold = useRef(null), now = useRef(scale);
  now.current = scale;
  useEffect(() => {
    const box = frame.current, wheel = e => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const next = Math.min(4, Math.max(0.1, now.current * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) / 300))), page = box.firstElementChild.getBoundingClientRect(), room = box.getBoundingClientRect();
      hold.current = { x: (e.clientX - page.left) / page.width, y: (e.clientY - page.top) / page.height, left: e.clientX - room.left, top: e.clientY - room.top };
      now.current = next; setZoom(next);
    };
    box.addEventListener('wheel', wheel, { passive: false });
    return () => box.removeEventListener('wheel', wheel);
  }, []);
  useBrowserLayoutEffect(() => {
    const box = frame.current, h = hold.current;
    if (h) { box.scrollLeft = h.x * page.width * scale - h.left; box.scrollTop = h.y * page.height * scale - h.top; hold.current = null; }
  }, [scale]);

  useEffect(() => { tip(null); setMenu(null); document.title = `${page.name} · ${name}`; document.querySelector('.foot [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [page]);
  useEffect(() => { const away = () => setMenu(null), key = e => { if (e.key === 'Escape') { setMenu(null); tip(null); } }; addEventListener('click', away); addEventListener('keydown', key); return () => { removeEventListener('click', away); removeEventListener('keydown', key); }; }, []);
  useEffect(() => { const change = () => setFull(!!document.fullscreenElement); addEventListener('fullscreenchange', change); return () => removeEventListener('fullscreenchange', change); }, []);

  // The first visit to a new version makes its picture for the list, before anything is changed on the page.
  const covered = useRef(cover);
  useEffect(() => {
    if (covered.current || page !== (pages.find(p => p.id === landing) ?? visible[0]) || [selections, cross, hidden].some(o => Object.keys(o).length)) return;
    const timer = setInterval(() => {
      const node = frame.current?.querySelector('.page');
      if (!node || node.querySelector('[aria-busy=true]') || document.fonts.status !== 'loaded') return;
      clearInterval(timer); covered.current = true;
      takeCover(node, page.width, page.height, id).then(body => fetch(`/api/reports/${id}/cover`, { method: 'POST', body })).catch(() => {});
    }, 1000);
    return () => clearInterval(timer);
  }, [page, selections, cross, hidden]);

  function bookmark(bookmarkId) {
    const b = bookmarks.find(x => x.id === bookmarkId);
    if (!b) return setNote('This button opens a bookmark that is not in the report.');
    setHidden(h => ({ ...h, ...b.hidden }));
    if (Object.keys(b.set).length) setSelections(s => ({ ...s, ...b.set }));
    setLast(bookmarkId);
    setNote(b.filtersLeft ? 'This bookmark also changes filters of the page. OpenPBI leaves those as they are.' : '');
    if (b.page) location.hash = b.page;
  }
  const drill = (target, from) => { setOrigin(o => ({ ...o, [target]: from })); setCross(c => ({ ...c, [target]: undefined })); location.hash = target; };
  const uiFor = (shown, from) => { const { selections: made, waits } = starts(shown.visuals, selections, firsts, v => isGone(shown, hidden, v)); return {
    report: id, theme, pages, bookmarks, lastBookmark, selections: made, memo: memo.current, page: shown.id, cross: cross[shown.id], bookmark, drill,
    first: (key, choice) => setFirsts(f => f[key]?.length ? f : { ...f, [key]: choice }),
    // What a visual asks the server for; nothing yet while a slicer that filters it has no value.
    body: v => {
      if (waits(v)) return null;
      const mark = cross[shown.id], start = from ?? origin[shown.id];
      return { ...(as && { as }), page: shown.id, visual: v.id, selections: Object.fromEntries(v.slicers.filter(k => made[k] !== undefined).map(k => [k, made[k]])), ...(mark && mark.visual !== v.id && !v.off?.includes(mark.visual) && { cross: [mark] }), ...(start && { from: start }) };
    },
    slice: (key, choice) => setSelections(s => ({ ...s, [key]: choice })),
    clearSlicers: () => { setSelections(s => ({ ...s, ...Object.fromEntries(shown.visuals.flatMap(v => v.custom?.slicers?.map(s => s.key) ?? (v.slicerKey && !v.forced ? [v.slicerKey] : [])).map(key => [key, []])) })); setCross(c => ({ ...c, [shown.id]: undefined })); },
    select: (visual, points) => setCross(c => ({ ...c, [shown.id]: points.length ? { visual, points } : undefined })),
    // A drillthrough button works once a data point or a slicer value of the target's field is chosen.
    drillTarget: target => {
      const mark = cross[shown.id], source = mark && shown.visuals.find(v => v.id === mark.visual), way = source?.through?.find(t => t.page === target);
      if (way && mark.points.length === 1 && way.field in mark.points[0]) return () => drill(target, { page: shown.id, visual: source.id, selections: {}, points: [{ [way.field]: mark.points[0][way.field] }] });
      const slicer = shown.visuals.find(v => v.slicerKey && v.through?.some(t => t.page === target) && (made[v.slicerKey] ?? v.selected)?.length === 1), found = slicer?.through.find(t => t.page === target);
      return slicer && (() => drill(target, { page: shown.id, visual: slicer.id, selections: {}, points: [{ [found.field]: (made[slicer.slicerKey] ?? slicer.selected)[0][0] }] }));
    },
    follow: link => link.type === 'PageNavigation' ? location.hash = link.navigationSection : link.type === 'Bookmark' ? bookmark(link.bookmark) : link.type === 'Back' ? inside() && history.back() : /^https?:/i.test(link.webUrl ?? '') && window.open(link.webUrl, '_blank', 'noopener'),
    menu: m => { tip(null); setMenu(m); }, table: setTable, tip,
  }; };

  const index = visible.indexOf(page);
  return (
    <div className={full ? 'viewer full' : 'viewer'}>
      <header className="bar">
        <Brand small /><nav className="path" aria-label="Where this report is">{place.map(([href, text]) => <a key={href} href={href}>{text}</a>)}<h1 title={name}>{name}</h1></nav>
        <span className="fresh">{refreshed ? 'Last refresh' : 'Published'} <When time={refreshed ?? published} as="full" /></span>
        {edit && roles.length > 0 && <button type="button" className="main other" onClick={() => setDialog('as')}><Icon name="admin" /> View as</button>}
        {edit && <button type="button" className="main other" onClick={() => setDialog('share')}><Icon name="share" /> Share</button>}
        {edit && <Menu label="More for this report" summary={<Icon name="more" />}>
          <button type="button" onClick={() => setDialog('access')}>Manage access</button>
          {removable && <button type="button" className="red" onClick={() => setDialog('delete')}>Delete</button>}
        </Menu>}
        <ThemeSwitch />
      </header>
      {as && <p className="note" role="status">You see what {as.user ?? 'someone'} in {as.roles.length > 1 ? 'the roles' : 'the role'} <b>{as.roles.join(', ')}</b> sees. <button className="quiet" onClick={() => setAs(null)}>Show all rows</button> <button className="quiet" onClick={() => setDialog('roles')}>Who is in which role</button></p>}
      {note && <p className="note" role="status">{note} <button className="quiet" onClick={() => setNote('')}>Close</button></p>}
      <main ref={frame} aria-label={page.name} className={zoom === 'page' ? 'fit' : zoom === 'width' ? 'wide' : undefined} onClick={() => cross[page.id] && setCross(c => ({ ...c, [page.id]: undefined }))}>
        {scale > 0 && <div style={{ width: page.width * scale, height: page.height * scale, flex: 'none', margin: 'auto' }}><Page key={page.id} page={page} scale={scale} ui={uiFor(page)} hidden={hidden} /></div>}
      </main>
      {index < 0 && <p className="note" role="status">This page is not in the menu. <a href={`#${landing}`}>Back to the report</a></p>}
      <footer className="foot">
        <nav aria-label="Report pages">{visible.map(p => <a key={p.id} href={`#${p.id}`} aria-current={p === page ? 'page' : undefined}>{p.name}</a>)}</nav>
        <div className="zoom" role="group" aria-label="Zoom">
          <button type="button" className="icon-button" aria-label="Zoom out" title="Zoom out" disabled={scale <= 0.1} onClick={() => step(-1)}><Icon name="minus" /></button>
          <Choice label="Zoom" value={zoom} onChange={setZoom} options={[...[['page', 'Fit to page'], ['width', 'Fit to width']].map(([id, text]) => [id, zoom === id && scale ? `${text} (${percent(scale)})` : text]), ...(typeof zoom === 'string' || STEPS.includes(zoom) ? STEPS : [...STEPS, zoom].sort((a, b) => a - b)).map(z => [z, percent(z)])]} />
          <button type="button" className="icon-button" aria-label="Zoom in" title="Zoom in" disabled={scale >= 4} onClick={() => step(1)}><Icon name="plus" /></button>
          <button type="button" className="icon-button" aria-label={full ? 'Leave full screen' : 'Full screen'} title={full ? 'Leave full screen' : 'Full screen'} onClick={() => (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}><Icon name={full ? 'small' : 'full'} /></button>
        </div>
      </footer>
      {(dialog === 'share' || dialog === 'access') && <Share kind="report" id={id} name={name} manage={dialog === 'access'} close={() => setDialog(null)} />}
      {dialog === 'delete' && <Ask {...removal({ id, name }, () => { location.href = place.at(-1)[0]; })} close={() => setDialog(null)} />}
      {dialog === 'roles' && <Security id={id} name={name} close={() => setDialog(null)} />}
      {dialog === 'as' && <ViewAs roles={roles} setAs={setAs} close={() => setDialog(null)} />}
      <Tips show={tips} pages={pages} draw={(page, { key, from }) => <Page key={key} page={page} scale={1} ui={uiFor(page, from)} hidden={hidden} />} />
      {menu && <ul className="menu" role="menu" style={{ left: Math.min(menu.x, innerWidth - 240), top: Math.min(menu.y, innerHeight - 36 * menu.items.length - 16) }}>{menu.items.map((item, i) => item ? <li key={i} role="none"><button type="button" role="menuitem" autoFocus={!i} onClick={item[1]}>{item[0]}</button></li> : <li key={i} role="separator" />)}</ul>}
      {table && <DataTable {...table} close={() => setTable(null)} />}
    </div>
  );
}

// The tooltip keeps its place by itself. In the state of the report, every move of the pointer would draw the whole page again.
// show: gets the function that opens, moves or (with null) closes it. draw: makes a tooltip page.
function Tips({ show, pages, draw }) {
  const [tip, setTip] = useState(null), wait = useRef(0), page = tip?.page && pages.find(p => p.id === tip.page);
  useImperativeHandle(show, () => next => {
    clearTimeout(wait.current);
    if (!next) return setTip(null);
    if (tip?.key === next.key) return setTip({ ...tip, x: next.x, y: next.y });
    if (tip && !next.page) return setTip(next);
    // Wait for the pointer to rest before a tooltip page asks the server.
    wait.current = setTimeout(() => setTip(next), next.page ? 160 : 60);
  });
  const inside = useMemo(() => page ? draw(page, tip) : null, [page, tip?.key, draw]);
  return tip && (page || tip.lines) ? <Tip tip={tip}>{inside}</Tip> : null;
}

// Follows the pointer and stays inside the window.
function Tip({ tip, children }) {
  const box = useRef(null), [size, setSize] = useState(null), { look } = tip;
  useBrowserLayoutEffect(() => { const { offsetWidth, offsetHeight } = box.current; setSize({ w: offsetWidth, h: offsetHeight }); }, [tip.key]);
  const left = size && (tip.x + 16 + size.w > innerWidth ? Math.max(4, tip.x - 12 - size.w) : tip.x + 16), top = size && Math.max(4, Math.min(tip.y + 16, innerHeight - size.h - 4)), covers = size && left < tip.x && left + size.w > tip.x && top < tip.y;
  return (
    <div ref={box} role="tooltip" className={children ? 'tip page-tip' : 'tip'} style={{ left: left ?? 0, top: covers ? Math.max(4, tip.y - size.h - 12) : top ?? 0, visibility: size ? undefined : 'hidden',
      ...(!children && { background: look.background, color: look.valueFontColor, fontFamily: font(look.fontFamily), fontSize: look.fontSize ? pt(Number(look.fontSize)) : undefined }) }}>
      {children ?? <dl>{tip.lines.map(([label, value], i) => <div key={i}><dt style={{ color: look.titleFontColor }}>{label}</dt><dd>{value}</dd></div>)}</dl>}
    </div>);
}

function DataTable({ title, data, note, close }) {
  const box = useRef(null), columns = data.fields.map((f, i) => ({ ...f, i })).filter(f => !f.closed && !data.rows.some(r => wordless(r['p' + f.i], f.image)));
  useEffect(() => box.current.showModal(), []);
  return (
    <dialog ref={box} className="data" onClose={close} onClick={e => { if (e.target === box.current) box.current.close(); }}>
      <header><h2>{title}</h2><button type="button" className="quiet" onClick={() => box.current.close()}>Close</button></header>
      {note && <p>{note}</p>}
      <div><table><thead><tr>{columns.map(c => <th key={c.i} scope="col">{c.label}</th>)}</tr></thead><tbody>{data.rows.map((r, k) => <tr key={k}>{columns.map(c => <td key={c.i} className={typeof r['p' + c.i] === 'number' ? 'number' : undefined}>{r['t' + c.i]}</td>)}</tr>)}</tbody></table></div>
    </dialog>);
}
