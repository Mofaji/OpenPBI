'use client';
import { useState } from 'react';
import { font, lineHeight, pick, pt, shorten, SOFT, textWidth } from './style.js';

const PLACES = /^((Top|Bottom)(Center|Right)?|(Left|Right)(Center)?)$/; // Desktop puts a legend with any other place, such as TopLeft, at the left side
// title: the name of the field whose values the legend shows. Desktop puts it in front unless the report turns it off.
// top: a legend at the side goes to the top, because the chart is narrow.
const settings = (o, title, top) => { const l = pick(o.legend), place = PLACES.test(l.position ?? 'Top') ? l.position ?? 'Top' : 'Left'; return { ...l, heading: l.showTitle !== false && (l.titleText ?? title), size: pt(l.fontSize ?? 9), family: font(l.fontFamily), place: top && /^(Left|Right)/.test(place) ? 'Top' : place }; };

// How much room the legend leaves for the chart.
export function legendRoom({ show, o, area, items, title, top }) {
  if (!show) return { width: area.width, height: area.height };
  const { size, family, place, heading } = settings(o, title, top);
  if (/^(Top|Bottom)/.test(place)) return { width: area.width, height: Math.max(20, area.height - size * lineHeight - 11.6), top };
  const wide = Math.min(area.width * 0.3, Math.max(heading ? textWidth(heading, size, family, true) - size : 0, ...items.map(i => textWidth(i.name, size, family))) + 23);
  return { width: Math.max(20, area.width - wide), height: area.height, side: wide };
}

// A dot, the marker of the series, or a piece of its line.
const Mark = ({ color, mark, line, dot, size }) => !mark && !line ? <i style={{ background: color, width: size, height: size }} />
  : <svg width={line ? 31 : size + 2} height={size + 2} viewBox={`${line ? -15.5 : -size / 2 - 1} ${-size / 2 - 1} ${line ? 31 : size + 2} ${size + 2}`} aria-hidden style={{ flex: 'none' }}>
    {line && <line x1="-15.5" x2="15.5" stroke={color} strokeWidth={Math.min(3, line.width)} strokeDasharray={line.dash} />}
    {mark ? <path d={mark.d} transform={`scale(${size / 10})${mark.turn ? ` rotate(${mark.turn})` : ''}`} fill={color} /> : dot && <circle r={size / 2.6} fill={color} />}</svg>;

export function Legend({ show, items, o, side, title, top: narrow, height, children }) {
  const [from, setFrom] = useState(0);
  if (!show) return children;
  const l = settings(o, title, narrow), top = /^(Top|Bottom)/.test(l.place), row = top ? undefined : l.size * lineHeight + 8;
  // A legend at the side that is too long shows some rows and an arrow to the next ones.
  const count = items.length + (l.heading ? 1 : 0), some = row && count * row > height - 12 ? Math.max(1, Math.round((height - 36) / row) - (l.heading ? 1 : 0)) : items.length, start = from < items.length ? from : 0;
  const list = (
    <ul className="legend" style={{ flexDirection: top ? 'row' : 'column', alignItems: top ? 'center' : 'flex-start', justifyContent: /Center/.test(l.place) ? 'center' : /Right/.test(l.place) && top ? 'flex-end' : 'flex-start', width: side, height: top ? l.size * lineHeight + 11.6 : undefined, fontSize: l.size, fontFamily: l.family, color: l.labelColor ?? SOFT, fontWeight: l.bold ? 700 : 400 }}>
      {l.heading && <li style={{ fontWeight: 700, height: row && row - 4 }}>{l.heading}</li>}
      {items.slice(start, start + some).map((it, i) => <li key={i} data-i={it.i} data-legend="" style={{ height: row, flex: row && 'none', opacity: it.off ? 0.5 : undefined }} title={it.name}><Mark {...it} size={l.size * 0.83} />{row ? textWidth(it.name, l.size, l.family) > side - 23 ? shorten(it.name, side - 30, l.size, l.family) : it.name : it.name}</li>)}
      {some < items.length && <li style={{ alignSelf: 'center', marginTop: 'auto' }}><button type="button" className="more" aria-label="More of the legend" onClick={e => { e.stopPropagation(); setFrom(start + some); }}><svg width="12" height="12" aria-hidden><path d={start + some < items.length ? 'M1,3.5h10l-5,5z' : 'M1,8.5h10l-5,-5z'} fill="currentColor" /></svg></button></li>}
    </ul>);
  return <div style={{ display: 'flex', flexDirection: top ? 'column' : 'row', width: '100%', height: '100%' }}>{/^(Bottom|Right)/.test(l.place) ? <>{children}{list}</> : <>{list}{children}</>}</div>;
}
