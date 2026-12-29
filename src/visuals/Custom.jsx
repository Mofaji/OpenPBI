'use client';
// A custom visual: the report brings its own code. It runs in public/visual.html, a page that can reach neither this one nor any website.
// This side gives it its rows and settings, and takes nothing over from it without a check: every message may come from a hostile visual.
import { useEffect, useMemo, useRef, useState } from 'react';
import { choiceFrom, dataViewOf, filterFrom, pointsFrom } from './dataview.js';

const packages = new Map(); // the code, once per report and version
function packageOf(report, { guid, version }) {
  const url = `/api/reports/${report}/visuals/${guid}?v=${version}`;
  if (!packages.has(url)) { const wait = fetch(url).then(r => { if (!r.ok) throw new Error(); return r.json(); }); wait.catch(() => packages.delete(url)); packages.set(url, wait); }
  return packages.get(url);
}
const text = (v, most = 500) => String(typeof v === 'object' ? '' : v ?? '').slice(0, most);

export default function Custom({ v, o, data, theme, area, alt, ui, report }) {
  const { custom } = v, frame = useRef(null), line = useRef(null), [pack, setPack] = useState(null), [state, setState] = useState(''), hear = useRef(null), told = useRef([]); // state: '', 'ready', 'drawn', 'failed' or 'left'
  const width = Math.floor(area.width), height = Math.floor(area.height), fields = data?.fields ?? [];
  useEffect(() => { let here = true; packageOf(report, custom).then(p => here && setPack(p), () => here && setState('failed')); return () => { here = false; line.current?.close(); }; }, []);

  // The first page in the frame is ours, so the code goes to that one only. A second one means that the visual tried to go somewhere: the browser refuses that, and the visual ends.
  const start = () => {
    if (line.current) return setState('left');
    const { port1, port2 } = new MessageChannel();
    line.current = port1;
    frame.current.picture = () => new Promise(done => { frame.current.pictured = done; setTimeout(done, 3000); port1.postMessage({ picture: true }); }); // for cover.js
    port1.onmessage = e => { try { hear.current(e.data ?? {}); } catch { /* not a message of ours */ } };
    const { background, foreground, soft, good, bad, minimum, center, maximum, dataColors } = theme;
    frame.current.contentWindow.postMessage({ guid: custom.guid, js: pack.js, css: pack.css, strings: pack.strings, theme: { background, foreground, soft: soft ?? '#605E5C', good: good ?? '#1AAB40', bad: bad ?? '#D64554', minimum, center, maximum, dataColors } }, '*', [port2]);
  };

  // Drawing the page again, for a tooltip for example, is no news for the visual: `data` is a new object each time, its rows are not.
  const settings = JSON.stringify(o ?? {}), chosen = custom.slicers?.map(s => ({ ...s, choice: ui.selections[s.key] ?? s.chosen })), filters = JSON.stringify(chosen?.map(s => fields[s.field] && filterFrom(s.choice, s.field, fields[s.field])).filter(Boolean) ?? []);
  const shown = useMemo(() => pack && dataViewOf(data ?? {}, { capabilities: pack.capabilities, custom, o: JSON.parse(settings), marked: ui.marked }), [pack, data?.rows, data?.fields, settings, ui.marked]), sent = useRef(null);
  useEffect(() => {
    if (!shown || !state || !frame.current) return;
    const resized = sent.current?.shown === shown && sent.current.filters === filters;
    sent.current = { shown, filters };
    line.current.postMessage({ update: { viewport: { width, height, scale: 1 }, dataViews: [shown.view], series: shown.series ?? {}, jsonFilters: JSON.parse(filters), type: resized ? 4 : 2 } });
  }, [shown, filters, width, height, !!state]);

  // Another visual was clicked, or the page: this one forgets what was chosen in it.
  const mine = ui.cross?.visual === v.id, had = useRef(false);
  useEffect(() => { if (had.current && !mine) line.current?.postMessage({ cleared: true }); had.current = mine; }, [mine]);

  hear.current = m => {
    const at = p => { const box = frame.current.getBoundingClientRect(), k = box.width / width, n = x => Number.isFinite(x) ? x : 0; return { x: box.left + n(p?.x) * k, y: box.top + n(p?.y) * k }; };
    if (m.ready) return setState(s => s || 'ready');
    if (m.failed) return setState(s => s === 'drawn' ? s : 'failed');
    if (m.drawn) return setState(s => s === 'left' ? s : 'drawn');
    if (m.pressed) return ui.menu(null);
    if (m.picture) return frame.current.pictured?.(text(m.picture, 5e6));
    if (m.select) return ui.select(v.id, pointsFrom(m.select, fields));
    if (m.tip !== undefined) {
      if (!m.tip) return ui.tell(null);
      if (Array.isArray(m.tip.lines)) told.current = [m.tip.lines.slice(0, 50).flatMap(l => [...(l?.[0] ? [[text(l[0]), '']] : []), [text(l?.[1]), text(l?.[2], 4000)]]), pointsFrom(m.tip.points, fields)]; // without lines the pointer only moved on
      const [lines, points] = told.current;
      return ui.tell({ ...at(m.tip), lines, points: points ?? [] });
    }
    if (m.menu) { const { x, y } = at(m.menu), [point] = pointsFrom([m.menu.point], fields); return ui.open({ preventDefault() {}, currentTarget: frame.current, clientX: x, clientY: y }, point && { point }); }
    if (m.filter !== undefined && chosen) {
      const wish = m.filter && choiceFrom(m.filter, fields);
      if (m.filter && !chosen.some(s => s.field === wish?.field)) return;
      for (const s of chosen) if (s.field === wish?.field) ui.slice(s.key, wish.choice); else if (ui.selections[s.key] ?? s.chosen.length !== 0) ui.slice(s.key, []);
      return;
    }
    // A visual can write anything into an address, also what it was given to draw. So the reader sees it and decides.
    if (m.url && /^https?:\/\//i.test(m.url) && navigator.userActivation?.isActive !== false) { const url = new URL(text(m.url, 2000)).href; if (confirm(`This visual wants to open a page outside this website:\n\n${url}`)) open(url, '_blank', 'noopener'); return; }
    if (m.wheel) { const { x, y } = at(m.wheel); frame.current.dispatchEvent(new WheelEvent('wheel', { deltaY: Number(m.wheel.by) || 0, ctrlKey: true, clientX: x, clientY: y, bubbles: true, cancelable: true })); }
  };

  if (state === 'failed' || state === 'left') return <p className="message" role="alert">{custom.name}<br />{state === 'left' ? 'This custom visual tried to open another website, so it was stopped' : 'This custom visual could not be started'}</p>;
  return <iframe ref={frame} className="custom" title={alt || custom.name} src={pack ? '/visual.html' : undefined} sandbox="allow-scripts" referrerPolicy="no-referrer" onLoad={pack ? start : undefined} aria-busy={state !== 'drawn' || undefined} style={{ width, height }} />;
}
