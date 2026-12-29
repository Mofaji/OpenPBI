'use client';
// Shapes, buttons, text, pictures and navigators.
import { useState } from 'react';
import { alpha, font, HORIZONTAL, pick, pt, radius, resource, SOFT, surface, words } from './style.js';

// Corner points in percent of the box; rectangles, ovals, pills and lines are drawn with CSS.
const POLYGONS = {
  triangleIsoc: '50% 0,100% 100%,0 100%', triangleRight: '0 0,100% 100%,0 100%', triangle: '50% 0,100% 100%,0 100%', pentagon: '50% 0,100% 38%,82% 100%,18% 100%,0 38%', hexagon: '25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%',
  parallelogram: '20% 0,100% 0,80% 100%,0 100%', trapezoid: '20% 0,80% 0,100% 100%,0 100%', diamond: '50% 0,100% 50%,50% 100%,0 50%',
  arrow: '0 25%,60% 25%,60% 0,100% 50%,60% 100%,60% 75%,0 75%', arrowChevron: '0 0,66% 0,100% 50%,66% 100%,0 100%,34% 50%', arrowPentagon: '0 0,67% 0,100% 50%,67% 100%,0 100%', speechbubbleRectangle: '0 0,100% 0,100% 91%,25% 91%,12.5% 100%,12.5% 91%,0 91%',
};
POLYGONS.chevronArrow = POLYGONS.arrowChevron; POLYGONS.pentagonArrow = POLYGONS.arrowPentagon;
// Shapes whose corners keep their form when the box is wider than high; x and y are the size of a corner in percent.
const CORNERED = {
  octagon: (x, y) => `${x} 0,${100 - x} 0,100 ${y},100 ${100 - y},${100 - x} 100,${x} 100,0 ${100 - y},0 ${y}`,
  tabCutCorner: (x, y) => `0 0,${100 - x} 0,100 ${y},100 100,0 100`, tabCutTopCorners: (x, y) => `${x} 0,${100 - x} 0,100 ${y},100 100,0 100,0 ${y}`,
};
const HEART = 'M50 14C42 -3 0 -8 0 32C0 62 40 82 50 100C60 82 100 62 100 32C100 -8 58 -3 50 14Z';
// How far down the text of a shape begins: beside a point there is no room for it.
const LOWER = { triangle: 56, triangleIsoc: 56, triangleRight: 40, pentagon: 26 };

export function Shape({ o, area }) {
  const text = pick(o.text), shape = pick(o.shape), outline = pick(o.outline), look = pick(o.fill), turn = pick(o.rotation).angle ?? pick(o.rotation).shapeAngle ?? 0, short = Math.min(area.width, area.height) || 1;
  const cut = (shape.tileShape === 'octagon' ? 0.32 : 0.25) * short * 100, polygon = CORNERED[shape.tileShape]?.(cut / (area.width || 1), cut / (area.height || 1)) ?? POLYGONS[shape.tileShape], drawn = polygon || shape.tileShape === 'heart';
  // A shape that is turned a little gets smaller, so that it stays inside its box.
  const rad = turn * Math.PI / 180, [c, s] = [Math.abs(Math.cos(rad)), Math.abs(Math.sin(rad))], fits = turn % 90 ? Math.min(1, area.width / (area.width * c + area.height * s), area.height / (area.width * s + area.height * c)) : 1;
  const turned = turn && turn % 360 ? `rotate(${turn}deg)${fits < 1 ? ` scale(${fits})` : ''}` : undefined;
  const label = text.show && text.text;
  if (shape.tileShape === 'line') {
    const { width: w, height: h } = area, reach = Math.abs(Math.cos(turn * Math.PI / 180)) * w + Math.abs(Math.sin(turn * Math.PI / 180)) * h;
    return <svg aria-hidden width={w} height={h} style={{ display: 'block', overflow: 'visible' }}><line x1={w / 2 - reach / 2} x2={w / 2 + reach / 2} y1={h / 2} y2={h / 2} transform={turn ? `rotate(${turn} ${w / 2} ${h / 2})` : undefined} stroke={alpha(outline.lineColor ?? '#000000', outline.transparency)} strokeWidth={outline.show === false ? 0 : outline.weight ?? 1} /></svg>;
  }
  // A quarter turn: drawn with width and height exchanged, so that it fills the same box.
  if (Math.abs(turn) % 180 === 90 && area.width !== area.height) return (
    <div style={{ position: 'absolute', width: area.height, height: area.width, left: (area.width - area.height) / 2, top: (area.height - area.width) / 2, transform: `rotate(${turn}deg)` }}>
      <Shape o={{ ...o, rotation: [] }} area={{ width: area.height, height: area.width }} /></div>);
  const curve = short * 0.25, round = shape.tileShape === 'tabRoundCorner' ? `0 ${curve}px 0 0` : shape.tileShape === 'tabRoundTopCorners' && `${shape.tabRoundCornerTopLeft ?? shape.tabRoundCornerTop ?? 10}% ${shape.tabRoundCornerTopRight ?? shape.tabRoundCornerTop ?? 10}% 0 0`;
  const corner = round ? round : shape.tileShape === 'rectangleRoundedByPixel' && ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].some(k => shape['rectangleRoundedCurve' + k] !== undefined)
    ? ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(k => (shape['rectangleRoundedCurve' + k] ?? shape.rectangleRoundedCurve ?? 0) + 'px').join(' ') : radius(shape, area.width, area.height);
  const paint = { fill: look.show === false ? 'none' : alpha(look.fillColor, look.transparency), stroke: outline.show === false ? 'none' : alpha(outline.lineColor, outline.transparency), strokeWidth: outline.weight ?? 1, vectorEffect: 'non-scaling-stroke' };
  if (drawn) return (
    <div className="fill" style={{ position: 'relative' }}>
      <svg className="fill" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden style={{ position: 'absolute', overflow: 'visible', transform: turned }}>
        {polygon ? <polygon points={polygon.replace(/%/g, '')} {...paint} /> : <path d={HEART} {...paint} />}</svg>
      {label && <div className="fill" style={{ ...words(text), position: 'relative', ...(LOWER[shape.tileShape] && { paddingTop: area.height * LOWER[shape.tileShape] / 100 }) }}>{label}</div>}
    </div>);
  return <div className="fill" style={{ ...surface(look, outline), borderRadius: corner, transform: turned, ...(label && { ...words(text), whiteSpace: 'pre-wrap' }) }}>{label}</div>;
}

const SAFE = /^(https?:|mailto:)/i;
const PATHS = {
  leftArrow: 'M9 2 1 10l8 8M1 10h18', rightArrow: 'm11 2 8 8-8 8M19 10H1', back: 'M9 2 1 10l8 8M1 10h18', reset: 'M4 10a6 6 0 1 0 2-4.5M4 3v4h4', information: 'M10 9v5M10 6v.5M10 1.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17',
  help: 'M10 1a9 9 0 1 0 0 18 9 9 0 0 0 0-18M7.4 7.8a2.6 2.6 0 1 1 3.7 2.4c-.8.4-1.1.9-1.1 1.8M10 13.7v1.5', qna: 'M3 4h14v9H9l-4 3v-3H3z', bookmark: 'M5 2h10v16l-5-4-5 4z', bookmarks: 'M5 2h10v16l-5-4-5 4z', drillthrough: 'M5 5h6v6H5zM9 9l6 6M15 11v4h-4', applyAllSlicers: 'm4 10 4 4 8-8', clearAllSlicers: 'M5 5l10 10M15 5 5 15',
};
// A visual that does something when clicked: a page, a bookmark, a web address, the page before, a drillthrough or the slicers.
export function useAction(link, ui) {
  const url = link?.type === 'WebUrl' && SAFE.test(link.webUrl ?? '') ? link.webUrl : undefined;
  if (link?.type === 'PageNavigation') return { href: `#${link.navigationSection}` };
  if (url) return { href: url, target: '_blank', rel: 'noopener noreferrer' };
  const drill = link?.type === 'Drillthrough' && ui.drillTarget(link.drillthroughSection);
  const onClick = { Bookmark: () => ui.bookmark(link.bookmark), Back: () => ui.follow({ type: 'Back' }), Drillthrough: drill || undefined, ClearAllSlicers: ui.clearSlicers, ApplyAllSlicers: () => {} }[link?.type];
  return { onClick };
}

export function Button({ o, alt, link, ui, area, report }) {
  const [state, setState] = useState('default');
  const action = useAction(link, ui), now = action.href || action.onClick || !link ? state : 'disabled';
  const text = pick(o.text, now), icon = pick(o.icon, now), shape = pick(o.shape), picture = icon.image && resource(report, icon.image.image?.url);
  const label = text.show !== false && text.text, apart = label && !icon.placement && PATHS[icon.shapeType] && !picture; // without a place of its own the icon stands where its alignment says, and the text at the right
  const drawn = icon.show !== false && (picture ? <img src={picture} alt="" style={{ maxWidth: '100%', maxHeight: '100%', width: icon.iconSize ? pt(icon.iconSize) * 0.75 : undefined, objectFit: 'contain' }} />
    : PATHS[icon.shapeType] && <svg aria-hidden width={icon.iconSize ?? 20} height={icon.iconSize ?? 20} viewBox="0 0 20 20" fill="none" stroke={icon.lineColor ?? SOFT} strokeWidth={(icon.lineWeight ?? 2) * 0.8} style={{ marginRight: icon.rightMargin ?? 0, flex: 'none', ...(apart && { position: 'absolute', margin: 0, top: '50%', translate: '0 -50%', ...{ left: { left: 12 }, right: { right: 12 } }[icon.horizontalAlignment] ?? { left: '50%', translate: '-50% -50%' } }) }}><path d={PATHS[icon.shapeType]} /></svg>);
  const props = {
    className: 'fill', title: (now === 'disabled' ? link?.disabledTooltip : link?.enabledTooltip) ?? link?.tooltip, 'aria-label': alt || undefined,
    onPointerEnter: () => setState('hover'), onPointerLeave: () => setState('default'), onPointerDown: () => setState('press'), onPointerUp: () => setState('hover'),
    style: { ...words(text), ...surface(pick(o.fill, now), pick(o.outline, now)), borderRadius: radius(shape, area.width, area.height), flexDirection: icon.placement === 'right' ? 'row-reverse' : icon.placement === 'top' ? 'column' : 'row', whiteSpace: 'pre-wrap', ...(apart && icon.show !== false && { position: 'relative', justifyContent: 'flex-end' }), ...(!label && { justifyContent: HORIZONTAL[icon.horizontalAlignment] ?? 'center', padding: 0 }) },
    children: <>{drawn}{label}</>,
  };
  if (action.href) return <a {...action} {...props} />;
  // A button without an action can still carry a tooltip, so it is not disabled when it has one.
  return <button type="button" onClick={action.onClick} disabled={!action.onClick && !props.title} aria-disabled={!action.onClick || undefined} {...props} />;
}

export function Textbox({ o, theme }) {
  return pick(o.general).paragraphs?.map((p, i) => (
    <p key={i} style={{ margin: 0, textAlign: p.horizontalTextAlignment }}>
      {(p.textRuns ?? []).map(({ value, textStyle: s = {}, url }, j) => {
        const style = { color: theme.classic ? theme.text.label?.color : undefined, ...s, fontFamily: font(s.fontFamily), fontSize: s.fontSize ?? '10.5pt', whiteSpace: 'pre-wrap' };
        return SAFE.test(url ?? '') ? <a key={j} href={url} target="_blank" rel="noopener noreferrer" style={style}>{value}</a> : <span key={j} style={style}>{value}</span>;
      })}
    </p>));
}

export function Picture({ o, alt, link, ui, report }) {
  const g = pick(o.general), i = pick(o.image), action = useAction(link, ui);
  const url = resource(report, i.sourceType === 'imageUrl' ? i.sourceUrl : i.sourceType === 'imageData' ? i.sourceField : i.sourceFile?.image?.url ?? g.imageUrl);
  const fit = { Fit: 'contain', Fill: 'fill', Normal: 'none' }[i.fit ?? pick(o.imageScaling).imageScalingType ?? 'Fit'] ?? 'contain';
  const img = url && <img className="fill" src={url} alt={alt || ''} style={{ objectFit: fit, display: 'block', objectPosition: fit === 'none' ? '0 0' : undefined }} />;
  return link ? action.href ? <a {...action} title={link.tooltip} className="fill">{img}</a> : <button type="button" className="fill bare" title={link.tooltip} onClick={action.onClick}>{img}</button> : img || null;
}

export function Navigator({ v, o, ui, area }) {
  const [over, setOver] = useState({});
  const layout = pick(o.layout), show = pick(o.pages), group = pick(o.bookmarks).bookmarkGroup ?? pick(o.general).bookmarkGroup;
  const items = v.type === 'pageNavigator' ? ui.pages.filter(p => (p.visible || (show.showHiddenPages === true && !p.tooltip) || (show.showTooltipPages === true && p.tooltip)) && pick(o.pages, p.id)[p.id] !== false && (o.pages ?? []).find(e => e.id === p.id)?.showPage !== false).map(p => ({ id: p.id, name: p.name, on: p.id === ui.page, href: `#${p.id}` }))
    : ui.bookmarks.filter(b => !group || b.group === group).map(b => ({ id: b.id, name: b.name, on: ui.lastBookmark === b.id, onClick: () => ui.bookmark(b.id) }));
  // 0: a grid, 1: one below the other, 2: side by side. The space between two buttons is that of both.
  const gap = 2 * (layout.cellPadding ?? 2.5), down = layout.orientation === 1, grid = layout.orientation === 0, columns = down ? 1 : grid ? layout.columnCount ?? Math.max(1, Math.floor((area.width + gap) / (100 + gap))) : items.length || 1, lines = Math.ceil(items.length / columns) || 1;
  const w = (area.width - gap * (columns - 1)) / columns, h = (area.height - gap * (lines - 1)) / lines, shape = pick(o.shape);
  return (
    <nav className="fill" aria-label={v.type === 'pageNavigator' ? 'Report pages' : 'Bookmarks'} style={{ display: 'grid', gap, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridAutoRows: h }}>
      {items.map(p => {
        const state = p.on ? 'selected' : over[p.id] ?? 'default', set = s => () => setOver({ [p.id]: s });
        const props = { key: p.id, onPointerEnter: set('hover'), onPointerLeave: set('default'), onPointerDown: set('press'), onPointerUp: set('hover'), style: { ...words({ ...pick(o.text, state), ...(p.on && !(o.text ?? []).some(e => e.id === 'selected' && e.fontColor) && { fontColor: '#FFFFFF' }) }), ...surface(pick(o.fill, state), pick(o.outline, state)), borderRadius: radius(shape, w, h), textDecoration: 'none', overflow: 'hidden' }, children: <span title={p.name} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span> };
        const { key, ...rest } = props;
        return p.href ? <a key={key} href={p.href} aria-current={p.on ? 'page' : undefined} {...rest} /> : <button key={key} type="button" aria-pressed={p.on} onClick={p.onClick} {...rest} />;
      })}
    </nav>);
}
