// A PBIP project without its saved data: the TMDL text files (or model.bim) -> the same model.json and sources.json that extractor/extract.py makes from a file with data.
import fs from 'node:fs';
import path from 'node:path';
import { tmdlToTmsl } from 'dax-sql/formats/tmdl.js';

export class Refused extends Error {} // the message is for the user
const TYPES = new Set(['string', 'int64', 'double', 'dateTime', 'decimal', 'boolean']);
const text = x => [x ?? ''].flat().join('\n');
const defined = o => JSON.parse(JSON.stringify(o));
// Power BI reads these words in any case, the parser only the way Desktop writes them. A role, a filter or a relationship it passed over would show people too much.
const WORDS = Object.fromEntries(['role', 'relationship', 'table', 'model', 'calculationGroup', 'defaultMode', 'mode', 'tablePermission', 'columnPermission', 'metadataPermission', 'modelPermission', 'filterExpression', 'fromColumn', 'toColumn', 'fromCardinality', 'toCardinality', 'isActive', 'crossFilteringBehavior', 'securityFilteringBehavior', 'joinOnDateBehavior'].map(w => [w.toLowerCase(), w]));
const spelled = s => s.replace(/^\uFEFF/, '').replace(/^(?:role|relationship|table|model)(?=[ \t]+[^\s=])|^[ \t]+(?:(?:table|column)Permission(?=[ \t]+\S)|calculationGroup(?=[ \t]*$)|\w+(?=[ \t]*:))/gim, m => m.replace(/\w+/, w => Object.hasOwn(WORDS, w.toLowerCase()) ? WORDS[w.toLowerCase()] : w));
// The same counts for the values of settings, and for names. The first value that is known is the one that Power BI takes when nothing is written, and any other stops the import.
const low = s => String(s).toLowerCase(), setting = (value, known, refuse) => known.find(k => low(k) === low(value ?? known[0])) ?? refuse();
const byName = (list, what) => { const found = new Map(); for (const x of list) { if (found.has(low(x.name))) throw new Refused(`${what} ${x.name} stands in this model twice, which is not supported.`); found.set(low(x.name), x); } return found; };

export function readModel(folder) {
  const bimFile = path.join(folder, 'model.bim'), root = path.join(folder, 'definition');
  if (fs.existsSync(bimFile)) return convert(JSON.parse(fs.readFileSync(bimFile, 'utf8').replace(/^\uFEFF/, '')));
  if (!fs.existsSync(root)) throw new Refused('The model of this project has no definition folder.');
  const files = fs.readdirSync(root, { recursive: true }).map(String).filter(f => /\.tmdl$/i.test(f) && !/^cultures[\\/]/i.test(f));
  const texts = files.sort().map(f => spelled(fs.readFileSync(path.join(root, f), 'utf8'))), bim = tmdlToTmsl(texts);
  // The parser passes over user-defined functions. They are written like a shared expression, so it reads them as one.
  bim.model.functions = texts.flatMap(t => t.split(/^(?=\S)/m).filter(part => /^function[ \t]/i.test(part))).flatMap(part => tmdlToTmsl(['model Model\n', part.replace(/^function/i, 'expression')]).model.expressions);
  return convert(bim);
}

function convert({ model }) {
  const tables = [], sources = { parameters: Object.fromEntries((model.expressions ?? []).map(e => [e.name, text(e.expression)])), tables: {}, dateJoins: [] };
  if (!model.tables?.length) throw new Refused('The model of this project has no tables.');
  for (const t of model.tables) {
    if (t.calculationGroup) throw new Refused('Calculation groups are not supported yet.');
    for (const c of t.columns ?? []) if (c.type === 'calculated' || (!c.dataType && !c.sourceColumn)) c.expression = text(c.expression).trim() ? c.expression : 'BLANK()'; // a calculated column that was never filled in
    const [part] = t.partitions ?? [], calculated = part?.source?.type === 'calculated', columns = (t.columns ?? []).filter(c => c.type !== 'rowNumber');
    const other = () => { throw new Refused(`Only Import mode is supported. Table: ${t.name}.`); };
    for (const p of t.partitions ?? []) { setting(low(p.mode ?? 'default') === 'default' ? model.defaultMode : p.mode, ['import', 'default'], other); if (!['m', 'calculated', 'query', undefined].includes(p.source?.type)) other(); }
    const parameter = calculated && columns.some(c => c.extendedProperties); // a field parameter: the engine lists its fields from the expression
    tables.push(defined({
      name: t.name, isHidden: !!t.isHidden, dataCategory: t.dataCategory,
      columns: columns.map(c => {
        if (c.dataType && !TYPES.has(c.dataType)) throw new Refused(`Unsupported data type in ${t.name}[${c.name}] (${c.dataType}).`);
        const own = c.expression !== undefined && parameter;
        return { name: c.name, dataType: c.dataType, ...(own ? { type: 'calculated', expression: text(c.expression) } : { sourceColumn: c.name }), isHidden: !!c.isHidden, isKey: !!c.isKey, isNullable: c.isNullable !== false,
          formatString: c.formatString || undefined, sortByColumn: c.sortByColumn, dataCategory: c.dataCategory, extendedProperties: c.extendedProperties?.map(p => ({ name: p.name, type: p.type ?? 'string', value: typeof p.value === 'string' ? p.value : JSON.stringify(p.value) })) };
      }),
      ...(parameter && { partitions: [{ name: part.name, source: { type: 'calculated', expression: text(part.source.expression) } }] }),
      measures: (t.measures ?? []).map(m => ({ name: m.name, expression: text(m.expression), isHidden: !!m.isHidden, dataCategory: m.dataCategory, formatString: m.formatString || undefined, formatStringDefinition: m.formatStringDefinition ? { expression: text(m.formatStringDefinition.expression ?? m.formatStringDefinition) } : undefined })),
      hierarchies: t.hierarchies?.map(h => ({ name: h.name, isHidden: !!h.isHidden, levels: h.levels.map((l, i) => ({ name: l.name, ordinal: l.ordinal ?? i, column: l.column })) })),
    }));
    sources.tables[t.name] = { calculated, expression: text(part?.source?.expression ?? part?.source?.query), partitions: t.partitions?.length ?? 0,
      columns: columns.map(c => defined({ name: c.name, source: c.sourceColumn ?? c.name, expression: c.expression === undefined ? undefined : text(c.expression) })) };
  }
  const known = byName(tables, 'The table'), ends = new Map(tables.map(t => [low(t.name), new Map(t.columns.map(c => [low(c.name), [t.name, c.name]]))])), relationships = (model.relationships ?? []).map(r => {
    const refuse = why => { throw new Refused(`The relationship from ${r.fromTable}[${r.fromColumn}] to ${r.toTable}[${r.toColumn}] has a ${why}.`); }, odd = () => refuse('setting that is not supported');
    const [[fromTable, fromColumn], [toTable, toColumn]] = ['from', 'to'].map(side => ends.get(low(r[side + 'Table']))?.get(low(r[side + 'Column'])) ?? refuse('column that is not in the model'));
    if (setting(r.joinOnDateBehavior, ['dateAndTime', 'datePartOnly'], odd) === 'datePartOnly') sources.dateJoins.push([fromTable, fromColumn]);
    return { name: r.name, fromTable, fromColumn, toTable, toColumn, isActive: setting(r.isActive, ['true', 'false'], odd) === 'true', fromCardinality: setting(r.fromCardinality, ['many', 'one'], odd), toCardinality: setting(r.toCardinality, ['one', 'many'], odd),
      crossFilteringBehavior: setting(r.crossFilteringBehavior, ['oneDirection', 'bothDirections'], odd), securityFilteringBehavior: setting(r.securityFilteringBehavior, ['oneDirection', 'bothDirections', 'none'], odd) };
  });
  // Whatever a role hides has to stay hidden, so a kind of permission that is not known here stops the import.
  const roles = (model.roles ?? []).map(r => {
    setting(r.modelPermission ?? 'none', ['read', 'readRefresh'], () => { throw new Refused(`The role ${r.name} may not read the model, which is not supported.`); });
    for (const p of r.tablePermissions ?? []) if (low(p.metadataPermission ?? 'default') !== 'default' || p.columnPermissions?.length) throw new Refused('Object-level security is not supported yet.');
    for (const p of r.tablePermissions ?? []) if (!known.has(low(p.name))) throw new Refused(`The role ${r.name} filters the table ${p.name}, which is not in the model.`);
    byName(r.tablePermissions ?? [], `The filter of the role ${r.name} on`);
    return { name: r.name, modelPermission: 'read', tablePermissions: (r.tablePermissions ?? []).filter(p => text(p.filterExpression).trim()).map(p => ({ name: known.get(low(p.name)).name, filterExpression: text(p.filterExpression) })) };
  });
  byName(roles, 'The role');
  const functions = (model.functions ?? []).map(f => ({ name: f.name, expression: text(f.expression) }));
  return { bim: { model: { culture: model.culture ?? 'en-US', tables, relationships, roles, ...(functions.length && { functions }) } }, sources };
}
