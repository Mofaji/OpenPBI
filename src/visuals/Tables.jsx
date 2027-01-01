'use client';
// Table and matrix.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { line as lineShape } from 'd3-shape';
import { alpha, cutNote, font, INK, mix, pick, pictureIn, pt, reach, SOFT, takesTurns } from './style.js';

const wrapOf = g => g.wordWrap === false ? 'nowrap' : 'pre-line';
// One line height for Segoe, in whole pixels as Desktop has it, so that a symbol from another font does not make its row higher.
const line = px => Math.round(px * 1.079) + Math.round(px * 0.251) + 'px';
const words = (g, size = 10) => ({ lineHeight: /^'*Segoe UI/.test(g.fontFamily ?? 'Segoe UI') ? line(pt(g.fontSize ?? size)) : undefined, fontFamily: font(g.fontFamily), fontSize: pt(g.fontSize ?? size), fontWeight: g.bold ? 700 : 400, fontStyle: g.italic ? 'italic' : undefined, textDecoration: g.underline ? 'underline' : undefined });
const compare = (a, b) => a === b ? 0 : a === null || a === undefined ? -1 : b === null || b === undefined ? 1 : a < b ? -1 : 1;

const LINK = /^(https?:\/\/|mailto:)/i, GOOD = { High: '#3E9A5B', Medium: '#E8C23A', Low: '#D64550' };
// The icons of Power BI's rules, by their name: a shape and High, Medium or Low. An icon of the report's own comes as a picture.
function Icon({ name, report }) {
  const url = pictureIn(name, true, report), [, shape, level] = /^(.*?)(High|Medium|Low)?\d*$/.exec(name ?? '') ?? [], color = GOOD[level] ?? SOFT;
  if (url) return <img src={url} alt="" style={{ width: 16, height: 16, objectFit: 'contain', flex: 'none' }} />;
  const turned = /Down/.test(name) || /Triangle/.test(shape) && level === 'Low' ? 180 : /Right|Side/.test(name) ? 90 : /Left/.test(name) ? 270 : 0;
  const d = /Triangle/.test(shape) ? (level === 'Medium' ? 'M2 6h12v4H2z' : 'M8 3l7 11H1z') : /Arrow/.test(shape) ? 'M8 2l5 6h-3v6H6V8H3z' : /Flag/.test(shape) ? 'M3 2h9l-2 3 2 3H4.500v6H3z' : /Diamond/.test(shape) ? 'M8 1l7 7-7 7-7-7z'
    : /Star/.test(shape) ? 'M8 1l2.100 4.700 5 .5-3.800 3.400 1.100 5L8 12l-4.400 2.600 1.100-5L.9 6.200l5-.5z' : /Symbol|Check|Cross/.test(shape) && level === 'High' ? 'M2 8l2-2 3 3 5-6 2 2-7 8z' : /Symbol|Cross/.test(shape) && level === 'Low' ? 'M4 2l4 4 4-4 2 2-4 4 4 4-2 2-4-4-4 4-2-2 4-4-4-4z' : 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2';
  return <svg role="img" aria-label={name} width="16" height="16" viewBox="0 0 16 16" style={{ flex: 'none' }}><path d={d} fill={color} stroke="#00000055" strokeWidth=".6" transform={turned ? `rotate(${turned} 8 8)` : undefined} /></svg>;
}
const Chain = () => <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#3B5BB5" strokeWidth="1.200"><circle cx="5.500" cy="7" r="3.200" /><rect x="7" y="5.500" width="7.500" height="5" rx="2.500" /></svg>;

// The small line or the small columns in a cell. points: [place, value]
function Small({ points, look }) {
  const w = 49, h = 18, values = points.map(p => p[1]).filter(n => typeof n === 'number');
  if (!values.length) return null;
  const columns = look.chartType === 'column', low = Math.min(...values, ...(columns ? [0] : [])), high = Math.max(...values, ...(columns ? [0] : [])), last = Math.max(1, ...points.map(p => p[0])), each = w / (last + 1);
  const x = p => columns ? p[0] * each : 1 + p[0] / last * (w - 2), y = n => high > low ? 1 + (high - n) / (high - low) * (h - 2) : h / 2, color = look.dataColor ?? '#118DFF', shown = points.filter(p => typeof p[1] === 'number');
  return <svg aria-hidden width={w} height={h} style={{ display: 'block' }}>{columns ? shown.map((p, i) => <rect key={i} x={x(p)} y={Math.min(y(p[1]), y(0))} width={Math.max(1, each - 0.5)} height={Math.max(1, Math.abs(y(p[1]) - y(0)))} fill={color} />)
    : <path d={lineShape().x(x).y(p => y(p[1]))(shown)} fill="none" stroke={color} strokeWidth={look.strokeWidth ?? 2} strokeLinejoin="round" />}</svg>;
}

// A cell: a picture when the value is one, a small line, a link, a bar behind the number when the column has data bars, else text.
// late: Desktop takes the width of a column from the first rows only (between 39 and 58, measured), and wraps what is longer further down.
function Cell({ value, text, image, web, grid, bar, all, report, late, icon, look, own = {} }) {
  if (Array.isArray(value)) return <Small points={value} look={look ?? {}} />;
  const to = own.webURL ?? (web ? value : undefined);
  if (typeof to === 'string' && LINK.test(to)) return <a href={to} target="_blank" rel="noopener noreferrer" title={to} style={web && own.urlIcon === true ? { display: 'block', textAlign: 'center', lineHeight: 0 } : undefined}>{web && own.urlIcon === true ? <Chain /> : text}</a>;
  if (icon?.value) { const mark = <Icon name={icon.value} report={report} />, place = { Top: 'flex-start', Middle: 'center', Bottom: 'flex-end' }[icon.verticalAlignment] ?? 'center'; return <div style={{ display: 'flex', gap: 4, alignItems: place, justifyContent: icon.layout === 'IconOnly' ? 'center' : undefined }}>{icon.layout !== 'After' && mark}{icon.layout !== 'IconOnly' && <span style={{ flex: 1 }}>{text}</span>}{icon.layout === 'After' && mark}</div>; }
  const url = pictureIn(value, image, report);
  if (url) return <img src={url} alt="" style={{ display: 'block', maxWidth: grid.imageWidth ?? 'none', height: grid.imageHeight ?? 75, objectFit: 'contain' }} />;
  if (bar && typeof value === 'number') {
    const low = Math.min(0, typeof bar.minValue === 'number' ? bar.minValue : all[0]), high = Math.max(0, typeof bar.maxValue === 'number' ? bar.maxValue : all[1]), span = (high - low) || 1, zero = -low / span * 100, w = Math.abs(value) / span * 100;
    // The bar is as high as the row; it begins at the edge of the cell and ends where the text ends.
    const from = Math.max(0, value < 0 ? zero - w : zero), pad = 'var(--row)';
    return <><i style={{ position: 'absolute', top: pad, bottom: pad, [bar.reverseDirection ? 'right' : 'left']: `calc((100% - 5px) * ${from / 100})`, width: `calc((100% - 5px) * ${Math.min(100, w) / 100})`, background: value < 0 ? bar.negativeColor ?? '#D64550' : bar.positiveColor ?? '#118DFF' }} />{!bar.hideText && <span style={{ position: 'relative' }}>{text}</span>}</>;
  }
  return late ? <div style={{ contain: 'inline-size' }}>{text}</div> : text;
}

// Below a table that lacks something. Small lines can be missing although every row is there.
function Lacks({ data, what, cells = data.more }) {
  const said = [cutNote(data, 'first', what), (cells || data.fields.some((f, i) => f.spark && data.rows.some(r => r['t' + i]))) && 'Cells with … were not loaded.'].filter(Boolean).join(' ');
  return said && <p>{said}</p>;
}

// The header and the total stay in view. The rows end where those begin, because a table without a background would let them show through.
function Scroll({ children }) {
  const box = useRef(), cut = () => { const b = box.current, t = b.firstChild, [above, below] = [b.scrollTop, t.offsetHeight - b.scrollTop - b.clientHeight].map(n => Math.max(0, n)); t.tBodies[0].style.clipPath = above || below ? `inset(${above}px 0 ${below}px)` : ''; };
  useLayoutEffect(cut);
  return <div ref={box} className="fill scroll" onScroll={cut}>{children}</div>;
}

// What the older themes, those before Fluent2, leave to the table itself: faint lines, little air, and the colour of the theme's text.
const gridOf = (grid, theme) => theme.classic ? { rowPadding: 1, gridHorizontal: true, gridHorizontalColor: '#F3F2F1', ...grid } : grid;
const headOf = (head, theme) => theme.classic ? { fontColor: theme.foreground, backColor: theme.background, ...head } : head;

// A column without a width of its own is one pixel wider than its longest text, on the side away from the text.
function lines(grid, fixed) {
  const row = grid.rowPadding ?? 0, line = (on, weight, color) => on === true ? `${weight ?? 1}px solid ${color ?? '#F0F0F0'}` : 'none';
  return align => ({ borderBottom: line(grid.gridHorizontal, grid.gridHorizontalWeight, grid.gridHorizontalColor), borderRight: line(grid.gridVertical, grid.gridVerticalWeight, grid.gridVerticalColor), padding: `${row}px ${fixed || align === 'right' ? 5 : 6}px ${row}px ${!fixed && align === 'right' ? 6 : 5}px`, '--row': `${row}px` });
}
// The look of a table whose colours nobody set: every second row a little darker, in the colour of the theme's text.
const stripes = theme => theme.classic ? { backColorPrimary: theme.background, backColorSecondary: mix(theme.background, theme.foreground, 0.08) } : { backColorSecondary: alpha(theme.foreground, 92) };
const striped = (values, theme) => { const color = values.fontColor ?? (theme.classic ? theme.foreground : theme.text.label?.color); return { ...stripes(theme), fontColorPrimary: color, fontColorSecondary: color, ...values }; };

export function Table({ v, o, raw, data, ui, report, area, theme }) {
  const size = theme.text.label?.fontSize;
  const head = headOf(pick(o.columnHeaders), theme), values = striped(pick(o.values), theme), grid = gridOf(pick(o.grid), theme), total = pick(o.total), columns = data.fields.map((f, i) => ({ ...f, i })).filter(f => f.role !== 'Tooltips');
  const col = (name, i) => pick(raw[name]?.filter(e => e.col === i), undefined, { col: i, data }), sums = data.levels?.[0]?.rows[0];
  const sorted = data.sort ?? v.sorted, { rows } = data; // the server sorts, because only it has all rows
  const align = (i, r) => col('columnFormatting', i).alignment?.toLowerCase() ?? (typeof (r ?? data.rows[0])?.['p' + i] === 'number' ? 'right' : 'left'), widths = columns.map(f => col('columnWidth', f.i).value), known = widths.reduce((s, w) => s + (w ?? 0), 0), fixed = widths.every(w => w !== undefined), base = lines(grid, fixed);
  // For one column Desktop only takes over what depends on the row, such as rules; fixed looks belong to columnFormatting.
  const byRow = (raw.values ?? []).map(e => e.match || e.col === undefined ? e : { col: e.col, ...Object.fromEntries(Object.entries(e).filter(([, x]) => x !== null && typeof x === 'object')) });
  const accent = grid.outlineColor ?? theme.tableAccent ?? INK; // the lines below the header and above the total
  const grow = head.columnAdjustment === 'growToFit' && known < area.width;
  return (
    <Scroll><table style={{ tableLayout: fixed ? 'fixed' : 'auto', width: fixed ? known : grow ? '100%' : 'max-content' }}>
      <colgroup>{widths.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
      <thead><tr>{columns.map(({ i, label }) => { const own = col('columnFormatting', i).styleHeader ? col('columnFormatting', i) : {}; return (
        <th key={i} scope="col" aria-sort={sorted?.field === i ? (sorted.descending ? 'descending' : 'ascending') : undefined} onClick={data.fields[i].spark ? undefined : () => ui.sort({ field: i, descending: sorted?.field === i ? !sorted.descending : typeof rows[0]?.['p' + i] === 'number' })}
          style={{ ...words(head, size), color: own.fontColor ?? head.fontColor, background: own.backColor ?? head.backColor, ...base(), borderBottom: `1px solid ${accent}`, whiteSpace: wrapOf(head), overflowWrap: head.wordWrap === false ? undefined : 'break-word', textAlign: (head.alignment ?? col('columnFormatting', i).alignment ?? 'left').toLowerCase() }}>{label}</th>); })}</tr></thead>
      <tbody>{rows.map((r, y) => <tr key={y} data-i={y} style={{ opacity: ui.isOn(y) ? undefined : 0.4 }}>{columns.map(({ i }) => {
        const own = pick(byRow.filter(e => e.col === i || e.match), undefined, { col: i, row: r, data }), alternate = y % 2 ? 'Secondary' : 'Primary', styled = pick(raw.columnFormatting?.filter(e => e.col === i), undefined, { col: i, row: r, data }), bar = styled.dataBars;
        return <td key={i} style={{ position: bar && 'relative', ...words({ ...values, ...own }, size), color: own.fontColor ?? styled.fontColor ?? values['fontColor' + alternate] ?? values.fontColor, background: own.backColor ?? styled.backColor ?? values['backColor' + alternate] ?? values.backColor, ...base(align(i, r)), ...(y === rows.length - 1 && { borderBottom: 'none' }), whiteSpace: wrapOf(values), overflowWrap: values.wordWrap === false ? undefined : 'break-word', textAlign: align(i, r) }}>
          <Cell value={r['p' + i]} text={r['t' + i]} image={data.fields[i].image} web={data.fields[i].web} grid={grid} bar={bar} all={bar && reach(data.rows, 'p' + i)} report={report} late={!fixed && y >= 50} icon={own.icon} look={data.fields[i].spark && col('sparklines', i)} own={{ urlIcon: values.urlIcon, webURL: own.webURL }} /></td>;
      })}</tr>)}</tbody>
      {sums && <tfoot><tr>{columns.map(({ i }, n) => <td key={i} style={{ ...words({ bold: true, fontSize: values.fontSize, ...total }, size), overflowWrap: 'break-word', color: total.fontColor ?? theme.text.label?.color, background: total.backColor ?? values.backColorPrimary, ...base(align(i)), borderBottom: 'none', borderTop: `1px solid ${accent}`, textAlign: align(i) }}>{'p' + i in sums ? <Cell value={sums['p' + i]} text={sums['t' + i]} image={data.fields[i].image} grid={grid} report={report} look={data.fields[i].spark && col('sparklines', i)} /> : n ? '' : total.label ?? 'Total'}</td>)}</tr></tfoot>}
    </table><Lacks data={data} cells={false} /></Scroll>);
}

const keyOf = (r, list) => JSON.stringify(list.map(i => r['p' + i]));
export function Matrix({ v, o, raw, data, ui, report, theme }) {
  const size = theme.text.label?.fontSize;
  const at = name => data.fields.flatMap((f, i) => f.role === name && !f.closed ? [i] : []), rowFields = at('Rows'), colFields = at('Columns'), valueFields = at('Values');
  const [closed, setClosed] = useState(() => new Set()), [opened, setOpened] = useState(() => new Set());
  const head = headOf(pick(o.columnHeaders), theme), side = headOf(pick(o.rowHeaders), theme), plainRows = side.legacyStyleDisabled === true, values = plainRows ? theme.classic ? { ...stripes(theme), fontColorPrimary: theme.foreground, fontColorSecondary: theme.foreground, ...pick(o.values) } : pick(o.values) : striped(pick(o.values), theme), grid = gridOf(pick(o.grid), theme), totals = pick(o.subTotals), rowTotal = pick(o.rowTotal), columnTotal = pick(o.columnTotal), base = lines(grid);
  const banded = takesTurns(values);
  // Tabular: every level has a column of its own, and a group ends with its total.
  const tabular = pick(o.general).layout === 'Tabular' && rowFields.length > 1, blank = pick(o.blankRows).showBlankRows === true, below = totals.rowSubtotalsPosition === 'Bottom';
  // Several values on the rows: each has a line of its own below the name of its group, or its name has a column when the layout is tabular. One value makes an ordinary matrix.
  const onRows = valueFields.length > 1 && (values.showOnRows === true || values.valuesOnRow === true), stacked = onRows && !tabular, sides = tabular ? rowFields.length + onRows : 1;
  const sums = i => !v.bare?.includes(i); // is there a total over the values of this field?
  const accent = `1px solid ${grid.outlineColor ?? theme.tableAccent ?? INK}`; // below the headers and beside the row headers
  const { cells, peers, places, rowTree, columns } = useMemo(() => {
    const peers = new Map(), cells = new Map(), all = [{ open: [...rowFields, ...colFields], rows: data.rows, more: data.more }, ...(data.levels ?? [])];
    for (const { open, rows, more } of all) { const rf = rowFields.filter(i => open.includes(i)), cf = colFields.filter(i => open.includes(i)); peers.set(rf.length + '/' + cf.length, { ...data, rows, more, last: rows.length && keyOf(rows.at(-1), rf) }); for (const r of rows) cells.set(keyOf(r, rf) + keyOf(r, cf), r); }
    const tree = (fields, total) => { const walk = (rows, depth, path) => depth >= fields.length ? [] : [...Map.groupBy(rows, r => r['p' + fields[depth]])].map(([value, list]) => ({ r: list[0], depth, path: [...path, value], text: list[0]['t' + fields[depth]] || '(Blank)', order: list[0]['o' + fields[depth]] ?? value, list }))
      .map(n => ({ ...n, by: total && v.sorted ? cells.get(JSON.stringify(n.path) + '[]')?.['p' + v.sorted.field] : undefined })).sort((a, b) => a.by !== undefined || b.by !== undefined ? compare(a.by, b.by) * (v.sorted.descending ? -1 : 1) : compare(a.order, b.order) * (v.sorted?.field === fields[depth] && v.sorted.descending ? -1 : 1)).map(n => ({ ...n, children: walk(n.list, depth + 1, n.path) })); return walk(data.rows, 0, []); };
    const leaves = nodes => nodes.flatMap(n => n.children.length ? [...leaves(n.children), ...(sums(colFields[n.depth + 1]) ? [{ ...n, total: true }] : [])] : [n]);
    return { cells, peers, places: new Map(data.rows.map((r, i) => [r, i])), rowTree: tree(rowFields, v.sorted && valueFields.includes(v.sorted.field)), columns: colFields.length ? leaves(tree(colFields, false)) : [{ path: [] }] };
  }, [data]);
  const startOpen = Math.max(0, rowFields.filter(i => data.fields[i].active).length - 1), isOpen = n => { const k = JSON.stringify(n.path); return n.depth < startOpen ? !closed.has(k) : opened.has(k); };
  const toggle = n => { const k = JSON.stringify(n.path), flip = set => { const next = new Set(set); if (!next.delete(k)) next.add(k); return next; }; if (n.depth < startOpen) setClosed(flip); else setOpened(flip); };
  const rows = [], put = n => rows.push(...(onRows ? valueFields.map((only, z) => ({ ...n, only, z, ...(stacked && { value: n.path.length > 0, text: data.fields[only].label, depth: n.path.length }) })) : [n]));
  const add = (nodes, above = []) => { for (const n of nodes) {
    const heads = [...above, n], open = n.children.length > 0 && isOpen(n), total = open && sums(rowFields[n.depth + 1]), first = !open || total && !tabular && !below; // first: its numbers come with its name, before its members
    if (!tabular && (stacked || !first)) rows.push({ ...n, heads, empty: true, sum: open });
    if (first) put({ ...n, heads, sum: open });
    if (open) add(n.children, heads);
    if (total && !first) put({ ...n, heads, sum: true, children: [], ...(!tabular && { depth: n.depth + 1, text: 'Total' }) });
    if (blank && !above.length) rows.push({ gap: true });
  } };
  add(rowTree);
  if (!rowFields.length) put({ path: [], depth: 0, text: '', children: [] });
  else if (sums(rowFields[0])) put({ total: true, path: [], depth: 0, text: totals.rowSubtotalsLabel ?? 'Total', children: [] });
  const isSum = n => n.total || n.sum, lasts = n => n.total && !tabular; // the last total stays in view, but not in the tabular layout
  const wide = colFields.length > 0 && sums(colFields[0]) ? [...columns, { path: [], total: true }] : columns, slots = onRows ? [null] : valueFields;
  const width = (i, row) => pick(raw.columnWidth?.filter(e => e.col === i || e.match && e.col === undefined), undefined, { col: i, row }).value, // of a value field, or of the column of one value
     formats = new Map(valueFields.map(i => [i, pick(raw.columnFormatting?.filter(e => e.col === i), undefined, { col: i, data })]));
  const th = (g, more) => ({ ...words(g, size), color: g.fontColor, background: g.backColor, ...base(), whiteSpace: wrapOf(g), textAlign: g.alignment?.toLowerCase() ?? 'left', ...more });
  // Rules that the report sets for the values only do not colour the totals, nor the rows of open groups.
  const plain = raw.values?.map(e => e.only ? Object.fromEntries(Object.entries(e).filter(([, x]) => x === null || typeof x !== 'object')) : e);
  // A colour scale compares only the cells of one level.
  const show = (n, c, i, y) => {
    const path = JSON.stringify(n.path), level = peers.get(n.path.length + '/' + c.path.length), r = n.empty ? undefined : cells.get(path + JSON.stringify(c.path)), own = pick((c.total || isSum(n) ? plain : raw.values)?.filter(e => e.col === i || e.col === undefined), undefined, { col: i, row: r, data: level ?? data }), extra = n.total ? pick(raw.rowTotal, undefined, { row: r, data }) : c.total && !c.path.length ? columnTotal : {}, format = formats.get(i);
    const lost = !r && !n.empty && level?.more && (data.scattered || level.last === path); // whole rows come first, so only the last one can lack something, unless the cells are sorted by value
    const alternate = y % 2 ? 'Secondary' : 'Primary', bar = format.dataBars, bold = c.total || isSum(n), align = format.alignment?.toLowerCase() ?? (typeof r?.['p' + i] === 'string' ? 'left' : 'right');
    return <td key={JSON.stringify(c.path) + c.total + i} data-i={places.get(r)} style={{ position: bar && 'relative', ...words({ bold, ...own, ...extra }, size), color: extra.fontColor ?? (n.total || c.total || theme.classic && bold ? theme.text.label?.color : undefined) ?? own.fontColor ?? values['fontColor' + alternate], background: extra.backColor ?? own.backColor ?? values['backColor' + alternate], ...base(align), whiteSpace: wrapOf(own), textAlign: align }}>
      <Cell value={r?.['p' + i]} text={lost ? '…' : r?.['t' + i] ?? ''} image={data.fields[i]?.image} web={data.fields[i]?.web} grid={grid} bar={!n.total && bar} all={bar && reach(data.rows, 'p' + i)} report={report} icon={own.icon} look={data.fields[i]?.spark && pick(raw.sparklines?.filter(e => e.col === i), undefined, { col: i, data })} own={own} /></td>;
  };
  const direction = v.sorted?.descending ? 'descending' : 'ascending', byRow = v.sorted && rowFields.includes(v.sorted.field) ? direction : undefined; // no arrow when the report saved no order
  const lone = (onRows || valueFields.length === 1) && colFields.length > 0; // one value needs no header of its own
  const low = d => lone && d === colFields.length - 1 ? { borderBottom: accent } : {};
  // The headers above the row headers: the name of every level when there is a column for each, else of the first.
  const corner = more => tabular ? <>{rowFields.map((i, k) => <th key={i} scope="col" aria-sort={k ? undefined : byRow} style={th(head, more)}>{data.fields[i].label}</th>)}{onRows && <th style={th(head, more)} />}</>
    : <th scope="col" aria-sort={byRow} style={th(head, more)}>{data.fields[rowFields[0]]?.label ?? ' '}</th>;
  const Fold = n => n.children.length > 0 && side.showExpandCollapseButtons !== false && <button type="button" className={plainRows ? 'bare fold new' : 'bare fold'} style={{ color: side.expandCollapseButtonsColor }} aria-expanded={isOpen(n)} aria-label={`${isOpen(n) ? 'Close' : 'Open'} ${n.text}`} onClick={() => toggle(n)}>{isOpen(n) ? '−' : '+'}</button>;
  const space = <i className="fold new" style={{ visibility: 'hidden' }} />; // the place of the sign, where there is none
  const line = (n, y) => { const stripe = n.total ? n.z ?? 0 : y; return n.gap ? <tr key={y}><td colSpan={99} style={{ ...words(side, size), ...base() }}>&nbsp;</td></tr> : (
    <tr key={y} style={{ opacity: n.r && !n.sum && !ui.isOn(places.get(n.r)) && !n.children.length ? 0.4 : undefined }}>
      {tabular ? rowFields.map((_, l) => { const h = n.heads?.[l], first = !n.z && (!h || rows[y - 1]?.heads?.[l]?.r !== h.r), told = h ? (first || side.repeatRowHeaders === true) && h.text : !n.z && (n.total ? !l : l === n.heads.length) && (n.total ? n.text : 'Total'), last = l === rowFields.length - 1 && !onRows; return (
        <th key={l} scope="row" style={th({ ...side, bold: n.total || !h || h.children.length > 0 && isOpen(h) || side.bold }, { paddingLeft: l < rowFields.length - 1 ? 5 : undefined, ...(last && { borderRight: accent }) })}>{l < rowFields.length - 1 && (h && first ? Fold(h) : (h || told) && space)}{told}</th>); })
        : <th scope="row" style={th({ ...side, backColor: banded ? values['backColor' + (stripe % 2 ? 'Secondary' : 'Primary')] : side.backColor, ...(isSum(n) && { bold: true }), ...(n.total && rowTotal) }, { paddingLeft: 5 + n.depth * (side.steppedLayoutIndentation ?? 10), borderRight: accent })}>{!n.value && Fold(n) || plainRows && (n.value || rowFields.length > 1 && !(stacked && n.total)) && space}{n.text}</th>}
      {tabular && onRows && <th scope="row" style={th({ ...side, bold: n.total || n.sum || side.bold }, { borderRight: accent })}>{data.fields[n.only].label}</th>}
      {wide.flatMap(c => (onRows ? [n.only ?? valueFields[0]] : valueFields).map(i => show(n, c, i, stripe)))}
    </tr>); };
  return (
    <Scroll><table className="matrix" style={{ width: 'max-content' }}>
      <colgroup>{Array.from({ length: sides }, (_, k) => <col key={k} style={{ width: k in rowFields ? width(rowFields[k]) : undefined }} />)}{wide.flatMap((c, k) => slots.map((i, s) => <col key={k + '.' + s} style={{ width: width(i ?? valueFields[0], c.total ? undefined : c.r) }} />))}</colgroup>
      <thead>
        {colFields.map((f, d) => <tr key={d}>{lone && d === colFields.length - 1 ? corner(low(d)) : <th scope="col" colSpan={sides} style={th(head, low(d))}>{rowFields.length > 0 && data.fields[f].label}</th>}
          {spans(wide, d, f, totals.columnSubtotalsLabel ?? 'Total').map((s, k) => <th key={k} scope="colgroup" colSpan={s.count * slots.length} style={th(s.total ? { ...head, bold: true } : head, low(d))}>{s.text}</th>)}</tr>)}
        {!lone && <tr>{corner({ borderBottom: accent })}{wide.flatMap((c, k) => slots.map(i => <th key={k + '.' + i} scope="col" aria-sort={v.sorted?.field === i && c.path.length === 0 ? direction : undefined} style={th(c.total ? { ...head, bold: true } : head, { borderBottom: accent })}>{i === null ? '' : data.fields[i].label}</th>))}</tr>}
      </thead>
      <tbody>{rows.filter(n => !lasts(n)).map(line)}</tbody>{rows.some(lasts) && <tfoot>{rows.filter(lasts).map(line)}</tfoot>}
    </table><Lacks data={data} what="values" /></Scroll>);
}
// Column headers of one level: neighbours below the same parents share a header, and a total stands below its group.
function spans(columns, depth, field, label) {
  const out = [];
  for (const c of columns) {
    const total = !!c.total && depth >= c.path.length, key = JSON.stringify(c.path.slice(0, depth + 1)) + total, last = out.at(-1);
    if (last?.key === key) last.count++; else out.push({ key, count: 1, total, text: !total ? c.r['t' + field] || '(Blank)' : depth === c.path.length ? label : '' });
  }
  return out;
}
