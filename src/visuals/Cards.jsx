'use client';
// Card, new card and multi-row card.
import { scaleLinear } from 'd3-scale';
import { area as areaShape, curveLinear, curveMonotoneX, curveStep, line as lineShape } from 'd3-shape';
import { alpha, arrange, DASH, display, font, lineHeight, pick, pt, radius, resource, surface, textHeight, VERTICAL } from './style.js';

const say = (r, i, field, s, blank = '(Blank)', single) => {
  const value = r?.['p' + i];
  if (value === null || value === undefined) return r?.['t' + i] || (s.showBlankAs ?? blank); // "…" when it could not be calculated
  return typeof value === 'string' || (s.labelDisplayUnits === 1 && s.labelPrecision === undefined) || field?.type === 'dateTime' ? r['t' + i] : display(value, { format: field?.format, units: s.labelDisplayUnits ?? 0, precision: s.labelPrecision, single });
};

export function Card({ v, o, data, theme }) {
  const l = pick(o.labels), c = pick(o.categoryLabels), callout = theme.text.callout ?? {}, at = data.fields.findIndex(f => f.role === 'Values');
  // Where the foot of the value and that of the name stand is measured in Desktop, with ten sizes of both. up: how far the letters of the value reach over their foot.
  const face = font(l.fontFamily ?? callout.fontFace), size = pt(l.fontSize ?? callout.fontSize ?? 27), small = pt(c.fontSize ?? 12), high = textHeight(size, face), up = 0.81 * high, named = c.show !== false;
  return (
    <div className="fill card" data-i={0} style={{ whiteSpace: pick(o.wordWrap).show === false ? 'nowrap' : 'pre-wrap', lineHeight: 'normal' }}><div style={{ position: 'relative', top: named ? 0.476 * size + 0.08 * small + 1.55 - up / 2 : 0.35 * size + high / 2 - up, maxWidth: '100%' }}>
      <div style={{ fontFamily: face, fontSize: size, color: l.color ?? callout.color, fontWeight: l.bold ? 700 : 400, fontStyle: l.italic ? 'italic' : undefined }}>{say(data.rows[0], at, data.fields[at], l, undefined, true) || '(Blank)'}</div>
      {named && <div style={{ marginTop: 0.25 * small + 8 - high + up, fontFamily: font(c.fontFamily), fontSize: small, color: c.color, fontWeight: c.bold ? 700 : 400 }}>{data.fields[at]?.label}</div>}
    </div></div>);
}

// The cards of one visual or of one of its groups, one for every value.
function Tiles({ cards, width, height, o, raw, data, theme, report, trend }) {
  const own = Object.assign({}, ...(raw.layout ?? []).filter(e => e.id === undefined)), layout = { ...pick(o.layout), ...(!theme.classic && { cellPadding: 8 }), ...own }, outer = layout.paddingUniform ?? 0, refsAt = pick(raw.referenceLabelLayout), right = refsAt.position === 'right' && (raw.referenceLabel ?? []).some(e => e.value !== undefined);
  const { columns, w, h, style } = arrange(cards.length, own.orientation ?? 2, own.columnCount ?? (own.orientation === 0 ? 5 : cards.length), own.rowCount ?? 3, layout.cellPadding ?? 0, { width: width - 2 * outer, height: height - 2 * outer }); // outer: the air around all cards, 12 pixels in the themes before Fluent2
  return (
    <div style={{ width, height, flex: 'none', padding: outer, ...style }}>
      {cards.map(({ c, r, i }, k) => {
        const at = { col: c, row: r, data }, get = g => pick(raw[g], 'default', at);
        const value = get('value'), label = get('label'), padding = get('padding'), outline = get('outline'), back = get('fillCustom'), image = get('cardImage').show ? get('cardImage') : get('image'), divider = get('divider'), shape = get('shapeCustomRectangle'), accent = get('accentBar');
        const air = padding.paddingSelection === 'Custom' || padding.leftMargin !== undefined ? [padding.topMargin, padding.rightMargin, padding.bottomMargin, padding.leftMargin].map(n => n ?? 0) : Array(4).fill(padding.paddingUniform ?? 0), less = Math.min(1, Math.max(0, h - 2) / (air[0] + air[2] || 1)); // a card lower than its air would grow over the next one
        const inside = air.map((n, side) => n * (side % 2 ? 1 : less) + 'px').join(' '), apart = pick(raw.spacing, 'default', at).verticalSpacing ?? 2;
        const refs = [...new Set((raw.referenceLabel ?? []).filter(e => e.col === c && e.value !== undefined).map(e => e.id))].map(id => ({ id, order: raw.referenceLabel.find(e => e.id === id).order ?? 0, ...pick(raw.referenceLabel.filter(e => e.id === id || e.id === 'default'), id, at) })).sort((a, b) => a.order - b.order);
        const side = label.position !== 'aboveValue' && label.position !== undefined ? 'below' : 'above', align = value.horizontalAlignment ?? label.horizontalAlignment ?? 'left', cut = { overflow: 'hidden', textOverflow: 'ellipsis' };
        const caption = label.show !== false && <div style={{ lineHeight: refs.length ? undefined : 'normal', marginTop: side === 'below' && value.show !== false && !refs.length ? apart : undefined, fontFamily: font(label.fontFamily), fontSize: pt(label.fontSize ?? 10.5), color: label.fontColor, fontWeight: label.bold ? 700 : 400, textAlign: align, whiteSpace: label.textWrap === true ? 'pre-wrap' : 'pre', ...cut }}>{label.text ?? data.fields[c].label}</div>;
        const url = image.show !== false && resource(report, image.imageData ?? image.imageUrl ?? image.image?.image?.url), across = image.position === 'Left' || image.position === 'right' || image.position === 'Right';
        const alone = value.show === false && !caption && !refs.length;
        const picture = url && <img src={url} alt="" style={{ flex: 'none', objectFit: 'contain', ...(alone ? { width: '100%', height: '100%', objectFit: image.fit === 'Normal' ? 'scale-down' : 'contain' } : across ? { width: image.fixedSize === false && image.imageAreaSize ? `${image.imageAreaSize}%` : undefined, maxWidth: '50%', maxHeight: '100%' } : { maxWidth: '100%', height: image.imageHeight ?? `${image.imageAreaSize ?? 20}%` }) }} />;
        const line = trend >= 0 && data.rows.length > 1 && pick(raw.lineTrendVisual, undefined, at), stroke = line && (pick((raw.cartesianTrendVisual ?? []).map(e => ({ ...e, id: undefined })).filter(e => e.col === undefined || e.col === c || e.seriesColor === undefined), undefined, at).seriesColor ?? theme.dataColors[k % theme.dataColors.length]);
        const rule = divider.show !== false && `${divider.dividerWidth ?? 1}px solid ${alpha(divider.dividerColor ?? '#E6E6E6', divider.dividerTransparency)}`;
        const main = <>
          {side === 'above' && caption}
          {value.show !== false && <div style={{ fontFamily: font(value.fontFamily), fontSize: pt(value.fontSize ?? 27), lineHeight: !refs.length ? 'normal' : right ? undefined : 1, marginTop: side === 'above' && caption && !refs.length ? apart : undefined, color: value.fontColor, fontWeight: value.bold ? 700 : 400, fontStyle: value.italic ? 'italic' : undefined, textAlign: align, whiteSpace: value.textWrap === false ? 'nowrap' : 'pre-wrap', ...cut }}>{say(r, c, data.fields[c], value, '--')}</div>}
          {side === 'below' && caption}</>;
        const extra = refs.map(ref => {
          const s = pick((raw.referenceLabelValue ?? []).map(e => e.col === c && e.id !== ref.id && e.id !== 'default' && e.id !== undefined ? { ...e, id: 'other' } : e), ref.id, at), t = pick(raw.referenceLabelTitle, ref.id, at);
          const text = ref.value?.format === undefined ? ref.value : display(ref.value.n, { format: ref.value.format, units: s.valueDisplayUnits ?? 0, precision: s.valuePrecision }), name = t.show !== false && (t.titleText ?? ref.value?.name);
          const shown = <span style={{ fontFamily: font(s.valueFontFamily), fontSize: pt(s.valueFontSize ?? 10.5), color: s.valueFontColor }}>{text}</span>;
          return <div key={ref.id} style={{ textAlign: align, whiteSpace: right ? 'pre' : 'pre-wrap', lineHeight: right ? lineHeight : 1, ...(right && { display: 'flex', justifyContent: 'space-between' }) }}>{name && <span title={right ? name : undefined} style={{ fontFamily: font(t.titleFontFamily), fontSize: pt(t.titleFontSize ?? 10.5), color: t.titleFontColor, ...(right && { ...cut, maxWidth: '50%' }) }}>{name}{right ? '' : ' '}</span>}{shown}</div>;
        });
        const accentBar = accent.show === true && <i style={{ position: 'absolute', background: accent.color, ...(accent.position === 'Bottom' ? { left: 0, right: 0, bottom: 0, height: accent.width ?? 2 } : accent.position === 'Top' ? { left: 0, right: 0, top: 0, height: accent.width ?? 2 } : { left: 0, top: 0, bottom: 0, width: accent.width ?? 2 }) }} />;
        const look = { ...surface({ fillColor: theme.background, ...back, show: pick(raw.fillCustom?.filter(e => e.id === undefined), undefined, at).show /* Desktop does not read it from a state */ }, { ...outline, show: outline.show ?? true, weight: outline.weight ?? 1 }), borderRadius: radius(shape, w, h), ...(layout.style === 'Table' && k % columns && { borderLeft: '1px solid #E1DFDD' }), display: 'flex', minWidth: 0, position: 'relative', overflow: 'hidden' };
        const half = { flex: '0 0 50%', minWidth: 0, minHeight: 0, padding: inside, display: 'flex', flexDirection: 'column', justifyContent: 'center' };
        // Extra values at the right, or a small chart below, take half of the tile. In a low one the texts stay whole and use the padding, as in Desktop.
        if (right || line) return (
          <div key={k} data-i={i} style={{ ...look, flexDirection: right ? 'row' : 'column' }}>
            <div style={{ ...half, overflow: 'hidden' }}><div>{main}</div></div>
            <div style={{ ...half, justifyContent: 'flex-start', gap: 2, ...(right ? { borderLeft: rule || undefined } : { borderTop: rule || undefined, justifyContent: 'flex-end', padding: 16 }) }}>{right ? extra : h / 2 - 32 > 17 && <Spark rows={data.rows} at={c} width={w - 32} height={h / 2 - 32} color={stroke} line={line} />}</div>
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
  const m = pick(o.smallMultiplesLayout), head = pick(o.smallMultiplesHeader), size = pt(head.fontSize ?? 12), beside = /Left|Right/.test(m.headerPosition ?? 'Top');
  const { w, h, style } = arrange(data.rows.length, m.orientation ?? 0, m.columnCount ?? 3, m.rowCount ?? 3, m.cellPadding ?? 12, area), strip = Math.ceil(size * 1.36) + (beside ? (head.leftMargin ?? 12) - 1 : 8);
  return (
    <div className="fill" style={style}>
      {data.rows.map((r, i) => (
        <div key={i} data-i={i} style={{ display: 'flex', minWidth: 0, flexDirection: { Left: 'row', Right: 'row-reverse', Bottom: 'column-reverse' }[m.headerPosition] ?? 'column' }}>
          <div style={{ flex: 'none', [beside ? 'width' : 'height']: strip, display: 'flex', alignItems: 'center', justifyContent: beside ? 'flex-start' : { center: 'center', right: 'flex-end' }[head.horizontalAlignment] ?? 'flex-start', ...(!beside && { paddingLeft: head.leftMargin ?? 12 }), fontFamily: font(head.fontFamily), fontSize: size, fontWeight: head.bold ? 700 : 400, color: head.fontColor, background: head.backgroundShow ? head.backgroundColor : undefined }}>
            <span title={r['t' + split]} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...(beside && { writingMode: 'vertical-rl', transform: 'rotate(180deg)' }) }}>{r['t' + split] || '(Blank)'}</span></div>
          <Tiles {...props} trend={-1} width={beside ? w - strip : w} height={beside ? h : h - strip} cards={callouts.map(c => ({ c, r, i }))} />
        </div>))}
    </div>);
}

function Spark({ rows, at, width, height, color, line }) {
  const defined = r => typeof r['p' + at] === 'number', all = rows.filter(defined).map(r => r['p' + at]), curve = { linear: curveLinear, step: curveStep }[line.lineShape] ?? curveMonotoneX;
  const scale = scaleLinear([Math.min(...all), Math.max(...all)], [height, 0]).nice(Math.max(1, Math.floor(height / 30))), x = (_, i) => i / (rows.length - 1) * width, y = r => scale(r['p' + at]); // the axis of Desktop, which does not begin at zero
  return <svg aria-hidden width={width} height={height} style={{ flex: 'none', display: 'block', overflow: 'visible' }}>
    {line.fillArea === true && <path d={areaShape().curve(curve).defined(defined).x(x).y0(height).y1(y)(rows)} fill={alpha(color, line.fillAreaTransparency ?? 90)} />}
    <path d={lineShape().curve(curve).defined(defined).x(x).y(y)(rows)} fill="none" stroke={color} strokeWidth={line.lineWidth ?? 2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={DASH[line.lineStyle]} /></svg>;
}

export function MultiRowCard({ o, data, theme, area }) {
  const card = pick(o.card), title = pick(o.cardTitle), label = pick(o.dataLabels), small = pick(o.categoryLabels), at = data.fields.flatMap((f, i) => f.role === 'Values' ? [i] : []);
  // The only text is the title. A measure has no type, so its values tell; a date comes as a text too.
  const wordy = i => data.fields[i].type ? data.fields[i].type === 'string' : data.rows.some(r => typeof r['p' + i] === 'string' && !/^\d{4}-\d\d-\d\dT/.test(r['p' + i])), texts = at.filter(wordy), head = texts.length === 1 ? texts[0] : undefined, rest = at.filter(i => i !== head), bar = card.barShow === false ? 0 : card.barWeight ?? 4, air = bar && 10; // without the bar the texts begin at the edge
  const columns = Math.max(1, Math.min(rest.length, Math.floor(area.width / 120))), text = (s, size) => ({ lineHeight: 'normal', fontFamily: font(s.fontFamily), fontSize: pt(s.fontSize ?? size), color: s.color, fontWeight: s.bold ? 700 : 400, overflowWrap: 'anywhere' });
  return (
    <div className="fill scroll" style={{ overflowX: 'hidden' }}>{data.rows.map((r, i) => (
      <div key={i} data-i={i} style={{ padding: `${head === undefined ? 1 : 0}px 0 0 ${air}px`, marginBottom: card.cardPadding ?? 20, background: card.cardBackground, borderLeft: bar ? `${bar}px solid ${card.barColor ?? theme.dataColors[0]}` : undefined, borderBottom: card.outline && card.outline !== 'None' ? `${card.outlineWeight ?? 1}px solid ${card.outlineColor ?? '#E6E6E6'}` : undefined }}>
        {head !== undefined && <div style={{ ...text({ ...title, color: title.color ?? theme.dataColors[0] }, 11), marginBottom: rest.length ? 5 : 0, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{r['t' + head] || '(Blank)'}</div>}
        <div style={{ width: area.width - air - bar, display: 'grid', rowGap: 7, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>{rest.map(c => <div key={c} style={{ paddingRight: 20, minWidth: 0 }}><div style={text(label, 9)}>{r['t' + c] || '(Blank)'}</div>{small.show !== false && <div title={data.fields[c].label} style={{ ...text(small, 9), overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{data.fields[c].label}</div>}</div>)}</div>
      </div>))}</div>);
}
