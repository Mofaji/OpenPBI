'use client';
// Maps without a map service: country and state shapes come with OpenPBI, so no address leaves the computer.
import { useRef, useState } from 'react';
import { geoAlbersUsa, geoCentroid, geoMercator, geoNaturalEarth1, geoPath } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import states from 'us-atlas/states-10m.json';
import world from 'world-atlas/countries-110m.json';
import { placeLabel } from './axis.js';
import { mark, Text } from './Cartesian.jsx';
import { Legend, legendRoom } from './Legend.jsx';
import { alpha, contrast, font, hues, lineHeight, pick, pt, textWidth } from './style.js';

const plain = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z ]/g, '').replace(/^the /, '').trim();
const ALSO = { 'united states': 'united states of america', usa: 'united states of america', us: 'united states of america', uk: 'united kingdom', 'great britain': 'united kingdom', england: 'united kingdom', uae: 'united arab emirates', 'czech republic': 'czechia', korea: 'south korea', 'republic of korea': 'south korea', 'russian federation': 'russia', 'democratic republic of the congo': 'dem rep congo', 'ivory coast': 'cte divoire', 'viet nam': 'vietnam', 'north macedonia': 'macedonia', turkiye: 'turkey', 'dominican republic': 'dominican rep', 'bosnia and herzegovina': 'bosnia and herz', burma: 'myanmar' };
const shapes = (atlas, key) => new Map(feature(atlas, atlas.objects[key]).features.map(f => [plain(f.properties.name), f]));
const COUNTRIES = shapes(world, 'countries'), STATES = shapes(states, 'states');
const find = (list, name) => list.get(plain(name)) ?? list.get(ALSO[plain(name)]);

export default function WorldMap({ v, o, raw, data, theme, area, ui }) {
  const [view, setView] = useState({ k: 1, x: 0, y: 0 }), drag = useRef(null); // zoomed with the buttons, moved with the pointer
  const role = (...names) => data.fields.findIndex(f => names.includes(f.role) && !f.closed), place = role('Category', 'Location'), series = role('Series', 'Legend'), size = role('Size'), lat = role('Y', 'Latitude'), long = role('X', 'Longitude'), value = role('Value', 'ColorSaturation', 'Gradient', 'Saturation');
  const states_ = v.type === 'shapeMap', filled = v.type === 'filledMap' || states_, usa = states_ && /usa\.states/.test(JSON.stringify(pick(o.shape).map ?? '')) || place >= 0 && data.rows.length > 0 && data.rows.filter(r => find(STATES, r['t' + place])).length > data.rows.length / 2, list = usa ? STATES : COUNTRIES, atlas = usa ? states : world, object = atlas.objects[usa ? 'states' : 'countries'];
  const names = series < 0 ? [] : [...new Map(data.rows.map(r => [r['t' + series], r['o' + series] ?? r['p' + series]]))].sort(([, a], [, b]) => a === b ? 0 : a === null || a < b ? -1 : 1).map(([name]) => name), measure = value >= 0 ? value : filled ? size : -1, all = data.rows.map(r => r['p' + measure]).filter(n => typeof n === 'number'), low = Math.min(...all), high = Math.max(...all);
  const first = name => data.rows.findIndex(r => r['t' + series] === name), hue = series < 0 ? () => 0 : hues(theme, data.fields[series].label, names.map(name => data.rows[first(name)]['p' + series]));
  const points = data.rows.map((r, i) => {
    const shape = place >= 0 && find(list, r['t' + place]), at = typeof r['p' + lat] === 'number' && typeof r['p' + long] === 'number' ? [r['p' + long], r['p' + lat]] : shape && geoCentroid(shape), k = hue(r['p' + series]);
    const own = pick(raw.dataPoint, undefined, { row: r, data }).fill, color = own ?? theme.dataColors[k % theme.dataColors.length], n = r['p' + measure];
    return { r, i, shape, at, color, strength: own === undefined && measure >= 0 && typeof n === 'number' && high > low ? 0.25 + 0.75 * (n - low) / (high - low) : 1 };
  }), placed = points.filter(p => filled ? p.shape : p.at);
  const items = names.map(name => ({ name, color: theme.dataColors[hue(data.rows[first(name)]['p' + series]) % theme.dataColors.length], i: first(name) })), show = names.length > 0 && pick(o.legend).show !== false, room = legendRoom({ show, o, area, items });
  const target = filled ? { type: 'FeatureCollection', features: placed.map(p => p.shape) } : { type: 'MultiPoint', coordinates: placed.map(p => p.at) }, margin = Math.min(30, room.width / 8, room.height / 8);
  const projection = usa ? geoAlbersUsa().fitExtent([[margin / 2, margin / 2], [room.width - margin / 2, room.height - margin / 2]], feature(atlas, object)) : (placed.length ? geoMercator() : geoNaturalEarth1()).fitExtent([[margin, margin], [room.width - margin, room.height - margin]], placed.length ? target : { type: 'Sphere' });
  if (!usa && projection.scale() > 4000) projection.scale(4000).center(placed[0].at).translate([room.width / 2, room.height / 2]);
  if (view.k !== 1 || view.x || view.y) { const [x, y] = projection.translate(), [cx, cy] = [room.width / 2, room.height / 2]; projection.scale(projection.scale() * view.k).translate([cx + (x - cx) * view.k + view.x, cy + (y - cy) * view.k + view.y]); }
  const controls = pick(o.mapControls), buttons = !states_ && (controls.showZoomButtons ?? controls.showNavigationControls) === true, moves = !states_ || view.k > 1, by = step => setView(w => { const k = Math.max(1, Math.min(32, w.k * step)); return k === 1 ? { k, x: 0, y: 0 } : { k, x: w.x * k / w.k, y: w.y * k / w.k }; });
  const path = geoPath(projection), sizes = data.rows.map(r => r['p' + size]).filter(n => typeof n === 'number'), most = Math.max(...sizes, 1e-9), least = Math.min(room.width, room.height), factor = 2 ** ((pick(o.bubbles).bubbleSize ?? 0) / 50), labels = pick(o.categoryLabels), missing = place < 0 ? 0 : data.rows.filter(r => r['p' + place] !== null && r['p' + place] !== '').length - placed.filter(p => p.r['p' + place] !== null && p.r['p' + place] !== '').length;
  const layer = v.type === 'azureMap' ? pick(o.bubbleLayer) : {}, radius = r => layer.bubbleRadius && size >= 0 ? Math.max(layer.minBubbleRadius ?? 0, Math.sqrt((r['p' + size] ?? 0) / most) * layer.bubbleRadius * 1.8) : size < 0 ? 6 * factor : Math.sqrt((r['p' + size] ?? 0) / most) * least * 0.07 * factor + 2;
  const bubbles = filled ? [] : placed.map(p => ({ ...p, q: projection(p.at), rad: radius(p.r) })).filter(p => p.q).sort((a, b) => b.rad - a.rad), blank = pick(o.defaultColors);
  // Names in boxes, the largest places first; one that finds no free place is left out.
  const ls = pt(labels.fontSize ?? 9), family = font(labels.fontFamily), taken = [], named = labels.show !== true || place < 0 ? [] : (filled ? placed.map(p => ({ ...p, q: projection(geoCentroid(p.shape)), rad: 0 })) : bubbles).flatMap(p => {
    const text = p.r['t' + place], w = text ? textWidth(text, ls, family) + 10 : 0, h = ls * lineHeight + 4;
    const at = text && p.q && placeLabel(taken, (filled ? [[0, 0]] : [[0, -p.rad - h / 2 - 1], [p.rad + w / 2 + 2, 0], [-p.rad - w / 2 - 2, 0], [0, p.rad + h / 2 + 1]]).map(([x, y]) => ({ x: p.q[0] + x, y: p.q[1] + y })), { width: w, height: h }, { left: 0, right: room.width, top: 0, bottom: room.height });
    return at ? [{ ...at, text, w, h, i: p.i }] : [];
  });
  return (
    <Legend {...room} o={o} show={show} items={items}><div style={{ position: 'relative', width: room.width, height: room.height, overflow: 'hidden' }}><svg width={room.width} height={room.height} aria-hidden style={{ background: states_ ? undefined : '#E8EEF2', display: 'block', ...(moves && { cursor: 'grab', touchAction: 'pan-y' }) }}
      onPointerDown={e => { drag.current = moves && e.button === 0 ? { x: e.clientX, y: e.clientY, from: view, scale: room.width / e.currentTarget.getBoundingClientRect().width } : null; }}
      onPointerMove={e => { const d = drag.current; if (!d || !(e.buttons & 1)) return; const x = (e.clientX - d.x) * d.scale, y = (e.clientY - d.y) * d.scale; if (d.moved || Math.hypot(x, y) > 4) { if (!d.moved) { d.moved = true; e.currentTarget.setPointerCapture(e.pointerId); } setView({ ...d.from, x: d.from.x + x, y: d.from.y + y }); } }}
      onClickCapture={e => { if (drag.current?.moved) { e.stopPropagation(); drag.current = null; } }}>
      <path d={path(feature(atlas, object))} fill={states_ ? blank.defaultShow === false ? 'none' : blank.defaultColor ?? '#C8C8C8' : '#F9F8F6'} /><path d={path(mesh(atlas, object))} fill="none" stroke={states_ ? blank.borderColor ?? '#FFFFFF' : '#C9CDD2'} strokeWidth={states_ ? blank.borderThickness ?? 1 : 0.7} />
      {filled ? placed.map(p => <path key={p.i} d={path(p.shape)} fill={p.color} fillOpacity={p.strength} stroke="#ffffff" strokeWidth="0.7" opacity={ui.isOn(p.i) ? undefined : 0.4} data-i={p.i} />)
        : bubbles.map(p => <path key={p.i} d={mark('circle', p.rad).d} transform={`translate(${p.q})`} fill={alpha(p.color, 25)} stroke={p.color} opacity={ui.isOn(p.i) ? undefined : 0.4} data-i={p.i} />)}
      {named.map(l => <g key={l.i} style={{ pointerEvents: 'none' }}><rect x={l.x - l.w / 2} y={l.y - l.h / 2} width={l.w} height={l.h} rx="2" fill={alpha(labels.backgroundColor ?? '#5B6470', labels.backgroundTransparency ?? 25)} />
        <Text x={l.x} y={l.y} anchor="middle" size={ls} family={family} color={labels.color ?? contrast(labels.backgroundColor ?? '#5B6470')} text={l.text} /></g>)}
    </svg>{buttons && <div className="zoom">{[['Zoom in', '+', 1.6], ['Zoom out', '−', 1 / 1.6]].map(([name, sign, step]) => <button key={sign} type="button" aria-label={name} title={name} onClick={e => { e.stopPropagation(); by(step); }}>{sign}</button>)}</div>}{missing > 0 && <p className="message low">{missing} {missing === 1 ? 'place is' : 'places are'} not on the map. Names other than countries and US states need latitude and longitude.</p>}</div></Legend>);
}
