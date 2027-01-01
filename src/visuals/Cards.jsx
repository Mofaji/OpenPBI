'use client';
// Card, new card and multi-row card.
import { area as areaShape, curveLinear, curveMonotoneX, curveStep, line as lineShape } from 'd3-shape';
import { alpha, DASH, display, font, lineHeight, pick, pt, radius, resource, surface, VERTICAL } from './style.js';

const say = (r, i, field, s, blank = '(Blank)', late) => {
  const value = r?.['p' + i];
  if (value === null || value === undefined) return r?.['t' + i] || (s.showBlankAs ?? blank); // "…" when it could not be calculated
  return typeof value === 'string' || (s.labelDisplayUnits === 1 && s.labelPrecision === undefined) || field?.type === 'dateTime' ? r['t' + i] : display(value, { format: field?.format, units: s.labelDisplayUnits ?? 0, precision: s.labelPrecision, late });
};

export function Card({ v, o, data, theme }) {
  const l = pick(o.labels), c = pick(o.categoryLabels), callout = theme.text.callout ?? {}, at = data.fields.findIndex(f => f.role === 'Values');
  return (
    <div className="fill card" data-i={0} style={{ whiteSpace: pick(o.wordWrap).show === false ? 'nowrap' : 'pre-wrap' }}>
      <div style={{ fontFamily: font(l.fontFamily ?? callout.fontFace), fontSize: pt(l.fontSize ?? callout.fontSize ?? 27), color: l.color ?? callout.color, fontWeight: l.bold ? 700 : 400, fontStyle: l.italic ? 'italic' : undefined }}>{say(data.rows[0], at, data.fields[at], l) || '(Blank)'}</div>
      {c.show !== false && <div style={{ fontFamily: font(c.fontFamily), fontSize: pt(c.fontSize ?? 12), color: c.color, fontWeight: c.bold ? 700 : 400 }}>{data.fields[at]?.label}</div>}
    </div>);
}

// A row of tiles, one for every value.
function Tiles({ cards, width, height, o, raw, data, theme, report, trend }) {
  const own = Object.assign({}, ...(raw.layout ?? []).filter(e => e.id === undefined)), layout = { ...pick(o.layout), cellPadding: 8, ...own }, refsAt = pick(raw.referenceLabelLayout), right = refsAt.position === 'right' && (raw.referenceLabel ?? []).some(e => e.value !== undefined);
  const gap = layout.cellPadding ?? 0, vertical = (layout.orientation ?? 0) === 1 || layout.style === 'Rows', columns = vertical ? 1 : Math.min(cards.length, layout.columnCount ?? cards.length) || 1, lines = Math.ceil(cards.length / columns) || 1;
  const w = (width - gap * (columns - 1)) / columns, h = (height - gap * (lines - 1)) / lines;
  return (
    <div style={{ width, height, flex: 'none', display: 'grid', gap, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridAutoRows: `${h}px`, overflow: 'hidden' }}>
      {cards.map(({ c, r, i }, k) => {
        const at = { col: c, row: r, data }, get = g => pick(raw[g], 'default', at);
        const value = get('value'), label = get('label'), padding = get('padding'), outline = get('outline'), back = get('fillCustom'), image = get('cardImage').show ? get('cardImage') : get('image'), divider = get('divider'), shape = get('shapeCustomRectangle'), accent = get('accentBar');
        const inside = padding.paddingSelection === 'Custom' || padding.leftMargin !== undefined ? [padding.topMargin, padding.rightMargin, padding.bottomMargin, padding.leftMargin].map(n => (n ?? 0) + 'px').join(' ') : `${padding.paddingUniform ?? layout.paddingUniform ?? 0}px`;
        const refs = [...new Set((raw.referenceLabel ?? []).filter(e => e.col === c && e.value !== undefined).map(e => e.id))].map(id => ({ id, order: raw.referenceLabel.find(e => e.id === id).order ?? 0, ...pick(raw.referenceLabel.filter(e => e.id === id || e.id === 'default'), id, at) })).sort((a, b) => a.order - b.order);
        const side = label.position !== 'aboveValue' && label.position !== undefined ? 'below' : 'above', align = value.horizontalAlignment ?? label.horizontalAlignment ?? 'left', cut = { overflow: 'hidden', textOverflow: 'ellipsis' };
        const caption = label.show !== false && <div style={{ fontFamily: font(label.fontFamily), fontSize: pt(label.fontSize ?? 10.5), color: label.fontColor, fontWeight: label.bold ? 700 : 400, textAlign: align, whiteSpace: label.textWrap === true ? 'pre-wrap' : 'pre', ...cut }}>{label.text ?? data.fields[c].label}</div>;
        const url = image.show !== false && resource(report, image.imageData ?? image.imageUrl ?? image.image?.image?.url), across = image.position === 'Left' || image.position === 'right' || image.position === 'Right';
        const alone = value.show === false && !caption && !refs.length;
        const picture = url && <img src={url} alt="" style={{ flex: 'none', objectFit: 'contain', ...(alone ? { width: '100%', height: '100%', objectFit: image.fit === 'Normal' ? 'scale-down' : 'contain' } : across ? { width: image.fixedSize === false && image.imageAreaSize ? `${image.imageAreaSize}%` : undefined, maxWidth: '50%', maxHeight: '100%' } : { maxWidth: '100%', height: image.imageHeight ?? `${image.imageAreaSize ?? 20}%` }) }} />;
        const line = trend >= 0 && data.rows.length > 1 && pick(raw.lineTrendVisual, undefined, at), stroke = line && (pick((raw.cartesianTrendVisual ?? []).map(e => ({ ...e, id: undefined })).filter(e => e.col === undefined || e.col === c || e.seriesColor === undefined), undefined, at).seriesColor ?? theme.dataColors[0]);
        const rule = divider.show !== false && `${divider.dividerWidth ?? 1}px solid ${alpha(divider.dividerColor ?? '#E6E6E6', divider.dividerTransparency)}`;
        const main = <>
          {side === 'above' && caption}
          {value.show !== false && <div style={{ fontFamily: font(value.fontFamily), fontSize: pt(value.fontSize ?? 27), lineHeight: refs.length && !right ? 1 : undefined, color: value.fontColor, fontWeight: value.bold ? 700 : 400, fontStyle: value.italic ? 'italic' : undefined, textAlign: align, whiteSpace: value.textWrap === false ? 'nowrap' : 'pre-wrap', ...cut }}>{say(r, c, data.fields[c], value, '--', true)}</div>}
          {side === 'below' && caption}</>;
        const extra = refs.map(ref => {
          const s = pick((raw.referenceLabelValue ?? []).map(e => e.col === c && e.id !== ref.id && e.id !== 'default' && e.id !== undefined ? { ...e, id: 'other' } : e), ref.id, at), t = pick(raw.referenceLabelTitle, ref.id, at);
          const text = ref.value?.format === undefined ? ref.value : display(ref.value.n, { format: ref.value.format, units: s.valueDisplayUnits ?? 0, precision: s.valuePrecision }), name = t.show !== false && (t.titleText ?? ref.value?.name);
          const shown = <span style={{ fontFamily: font(s.valueFontFamily), fontSize: pt(s.valueFontSize ?? 10.5), color: s.valueFontColor }}>{text}</span>;
          return <div key={ref.id} style={{ textAlign: align, whiteSpace: right ? 'pre' : 'pre-wrap', lineHeight: right ? lineHeight : 1, ...(right && { display: 'flex', justifyContent: 'space-between' }) }}>{name && <span title={right ? name : undefined} style={{ fontFamily: font(t.titleFontFamily), fontSize: pt(t.titleFontSize ?? 10.5), color: t.titleFontColor, ...(right && { ...cut, maxWidth: '50%' }) }}>{name}{right ? '' : ' '}</span>}{shown}</div>;
        });
        const accentBar = accent.show === true && <i style={{ position: 'absolute', background: accent.color, ...(accent.position === 'Bottom' ? { left: 0, right: 0, bottom: 0, height: accent.width ?? 2 } : accent.position === 'Top' ? { left: 0, right: 0, top: 0, height: accent.width ?? 2 } : { left: 0, top: 0, bottom: 0, width: accent.width ?? 2 }) }} />;
        const look = { ...surface({ ...back, show: back.show ?? layout.backgroundShow }, { ...outline, show: outline.show ?? false, weight: outline.weight ?? 1 }), borderRadius: radius(shape, w, h), ...(layout.style === 'Table' && k % columns && { borderLeft: '1px solid #E1DFDD' }), display: 'flex', minWidth: 0, position: 'relative', overflow: 'hidden' };
        const half = { flex: '1 1 0', minWidth: 0, minHeight: 0, padding: inside, display: 'flex', flexDirection: 'column', justifyContent: 'center' };
        // Extra values at the right, or a small chart below, take half of the tile.
        if (right || line) return (
          <div key={k} data-i={i} style={{ ...look, flexDirection: right ? 'row' : 'column' }}>
            <div style={half}>{main}</div>
            <div style={{ ...half, justifyContent: 'flex-start', gap: 2, ...(right ? { borderLeft: rule || undefined } : { borderTop: rule || undefined, justifyContent: 'flex-end' }) }}>{right ? extra : <Spark rows={data.rows} at={c} width={w - 32} height={Math.max(16, h / 2 - 30)} color={stroke} line={line} />}</div>
            {accentBar}
          </div>);
        return (
          <div key={k} data-i={i} style={{ ...look, padding: inside, flexDirection: across ? (image.position === 'Left' ? 'row' : 'row-reverse') : 'column', justifyContent: across ? undefined : VERTICAL[layout.alignment === 'top' ? 'top' : value.verticalAlignment ?? 'middle'] }}>
            {picture}
            {!alone && <div style={{ flex: across ? 1 : undefined, display: 'flex', flexDirection: 'column', alignSelf: across ? 'center' : undefined, minWidth: 0, paddingBottom: refs.length ? 24 : undefined /* measured: Desktop keeps this free under reference labels */ }}>
              <div style={{ minWidth: 0 }}>{main}</div>
              {refs.length > 0 && (rule ? <hr style={{ width: '100%', border: 0, borderTop: rule, margin: '6px 0' }} /> : <div style={{ height: refsAt.labelSpace }} />)}
              {refs.length > 0 && <div style={{ display: 'flex', flexDirection: refsAt.arrangement === 'columns' ? 'row' : 'column', gap: refsAt.arrangement === 'columns' ? 12 : 4 }}>{extra}</div>}
            </div>}
            {accentBar}
          </div>);
      })}
    </div>);
}

export function CardNew(props) {
  const { o, data, area } = props, callouts = data.fields.flatMap((f, i) => f.role === 'Data' ? [i] : []), trend = data.fields.findIndex(f => f.role === 'TrendVisualCategory'), split = data.fields.findIndex(f => f.role === 'Rows');
  if (split < 0) // With a trend line the rows are its points; the callout comes as a row of its own.
    return <Tiles {...props} trend={trend} width={area.width} height={area.height} cards={callouts.map(c => ({ c, r: trend >= 0 ? data.levels?.[0]?.rows[0] ?? data.rows.findLast(r => r['p' + c] !== null) : data.rows[0], i: 0 }))} />;
  // Small multiples: a group of tiles for every value, in a row, in a column or in a grid.
  const m = pick(o.smallMultiplesLayout), head = pick(o.smallMultiplesHeader), gap = m.cellPadding ?? 12, n = data.rows.length, way = m.orientation ?? 0, size = pt(head.fontSize ?? 12), beside = /Left|Right/.test(m.headerPosition ?? 'Top');
  const columns = way === 1 ? 1 : Math.min(n, m.columnCount ?? 3) || 1, lines = way === 2 ? 1 : Math.min(Math.ceil(n / columns), m.rowCount ?? 3) || 1, scrolls = way === 2 ? n > columns : Math.ceil(n / columns) > lines;
  const w = (area.width - gap * (columns - 1) - (scrolls && way !== 2 ? 12 : 0)) / columns, h = (area.height - gap * (lines - 1) - (scrolls && way === 2 ? 14 : 0)) / lines, strip = Math.ceil(size * 1.36) + (beside ? (head.leftMargin ?? 12) - 1 : 8);
  return (
    <div className="fill" style={{ display: 'grid', gap, alignContent: 'start', overflowX: way === 2 ? 'auto' : 'hidden', overflowY: way === 2 ? 'hidden' : 'auto', gridTemplateRows: way === 2 ? `${h}px` : undefined, gridAutoRows: `${h}px`, ...(way === 2 ? { gridAutoFlow: 'column', gridAutoColumns: `${w}px` } : { gridTemplateColumns: `repeat(${columns}, ${w}px)` }) }}>
      {data.rows.map((r, i) => (
        <div key={i} data-i={i} style={{ display: 'flex', minWidth: 0, flexDirection: { Left: 'row', Right: 'row-reverse', Bottom: 'column-reverse' }[m.headerPosition] ?? 'column' }}>
          <div style={{ flex: 'none', [beside ? 'width' : 'height']: strip, display: 'flex', alignItems: 'center', justifyContent: beside ? 'flex-start' : { center: 'center', right: 'flex-end' }[head.horizontalAlignment] ?? 'flex-start', ...(!beside && { paddingLeft: head.leftMargin ?? 12 }), fontFamily: font(head.fontFamily), fontSize: size, fontWeight: head.bold ? 700 : 400, color: head.fontColor, background: head.backgroundShow ? head.backgroundColor : undefined }}>
            <span title={r['t' + split]} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...(beside && { writingMode: 'vertical-rl', transform: 'rotate(180deg)' }) }}>{r['t' + split] || '(Blank)'}</span></div>
          <Tiles {...props} trend={-1} width={beside ? w - strip : w} height={beside ? h : h - strip} cards={callouts.map(c => ({ c, r, i }))} />
        </div>))}
    </div>);
}

function Spark({ rows, at, width, height, color, line }) {
  const all = rows.map(r => r['p' + at]).filter(n => typeof n === 'number'), low = Math.min(0, ...all), high = Math.max(...all, low + 1e-9), curve = { linear: curveLinear, step: curveStep }[line.lineShape] ?? curveMonotoneX;
  const x = (_, i) => i / (rows.length - 1) * width, y = r => height - 2 - ((r['p' + at] ?? 0) - low) / (high - low) * (height * 0.7), defined = r => typeof r['p' + at] === 'number';
  return <svg aria-hidden width={width} height={height} style={{ flex: 'none', display: 'block' }}>
    {line.fillArea !== false && <path d={areaShape().curve(curve).defined(defined).x(x).y0(height).y1(y)(rows)} fill={alpha(color, line.fillAreaTransparency ?? 80)} />}
    <path d={lineShape().curve(curve).defined(defined).x(x).y(y)(rows)} fill="none" stroke={color} strokeWidth={line.lineWidth ?? 2} strokeDasharray={DASH[line.lineStyle]} /></svg>;
}

export function MultiRowCard({ o, data, theme }) {
  const card = pick(o.card), title = pick(o.cardTitle), label = pick(o.dataLabels), small = pick(o.categoryLabels), at = data.fields.flatMap((f, i) => f.role === 'Values' ? [i] : []), texts = at.filter(i => data.fields[i].type === 'string'), head = texts.length === 1 ? texts[0] : undefined, rest = at.filter(i => i !== head);
  const text = (s, size) => ({ fontFamily: font(s.fontFamily), fontSize: pt(s.fontSize ?? size), color: s.color, fontWeight: s.bold ? 700 : 400, overflowWrap: 'anywhere' });
  return (
    <div className="fill scroll">{data.rows.map((r, i) => (
      <div key={i} data-i={i} style={{ padding: '0 0 0 9px', marginBottom: card.cardPadding ?? 10, background: card.cardBackground, borderLeft: card.barShow !== false ? `${card.barWeight ?? 4}px solid ${card.barColor ?? theme.dataColors[0]}` : undefined, borderBottom: card.outline && card.outline !== 'None' ? `${card.outlineWeight ?? 1}px solid ${card.outlineColor ?? '#E6E6E6'}` : undefined }}>
        {head !== undefined && <div style={{ ...text(title, 11), marginBottom: 6 }}>{r['t' + head] || '(Blank)'}</div>}
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, max(80px, ${100 / Math.max(1, Math.min(6, rest.length))}%)), 1fr))` }}>{rest.map(c => <div key={c}><div style={text(label, 9)}>{r['t' + c] || '(Blank)'}</div>{small.show !== false && <div style={{ ...text(small, 9), lineHeight }}>{data.fields[c].label}</div>}</div>)}</div>
      </div>))}</div>);
}
