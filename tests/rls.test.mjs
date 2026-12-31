// Row-level security: nobody gets a row, a total or a picture of someone else's data.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DuckDBInstance } from '@duckdb/node-api';

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-rls-'));
Object.assign(process.env, { OPENPBI_DATA: DATA, SESSION_SECRET: 'x'.repeat(64) });
execFileSync(process.execPath, ['--no-warnings', 'scripts/demo.mjs', 'rls']);
const { getAuth } = await import('../src/server/auth.mjs');
const { act, mayCover, mayDraw, openFor, sharedWith, workspace } = await import('../src/server/library.mjs');
const { queryVisual, warm } = await import('../src/server/query.mjs');
const { getReport, saveCover, withOldAnswers } = await import('../src/server/reports.mjs');
const { openReport } = await import('../src/engine/engine.mjs');
const { all: rowsOf, db } = await import('../src/server/store.mjs');
await getAuth(); // makes the tables for accounts
after(() => { db().close(); try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* Windows keeps the open DuckDB file */ } });

const ID = 'sales-by-region', boss = { email: 'boss@example.com', admin: true }, person = name => ({ email: `${name}@example.com`, admin: false });
const PLACES = { Europe: ['Europe', 'Germany', 'France', 'Spain', 'Berlin', 'Lyon', 'Madrid'], Asia: ['Asia', 'India', 'Japan', 'Indonesia', 'Pune', 'Osaka', 'Jakarta'], Americas: ['Americas', 'Brazil', 'Canada', 'United States', 'Recife', 'Toronto', 'Denver'], Africa: ['Africa', 'Kenya', 'Egypt', 'Nigeria', 'Nairobi', 'Cairo', 'Lagos'] };
const seen = answer => Object.keys(PLACES).filter(r => PLACES[r].some(place => answer.includes(`"${place}"`)));
workspace(boss, 'general'); // finds the report on disk
for (const [name, roles] of Object.entries({ ana: ['Own region'], ben: ['Own region'], carl: ['Europe'], cleo: ['Europe', 'Americas'], dora: [], eli: ['Own region'] })) {
  await act(boss, { action: 'share', kind: 'report', id: ID, email: person(name).email, role: 'viewer' });
  await act(boss, { action: 'setRoles', id: ID, email: person(name).email, roles });
}
async function everything(report, state = {}) { // every visual of the report, as one text
  const parts = [];
  for (const visuals of Object.values(report.server)) for (const query of Object.values(visuals)) parts.push(JSON.stringify(await queryVisual(report, query, state)));
  return parts.join('\n');
}
const find = (report, title) => { for (const p of report.browser.pages) for (const v of p.visuals) if (JSON.stringify(v).includes(`"${title}"`)) return report.server[p.id][v.id]; };
const revenue = async (report, state) => (await queryVisual(report, find(report, 'Card'), state)).rows[0]?.p0 ?? null;

test('every visual shows a person only the rows of their roles, also after others filled the memory', async () => {
  const all = (await openFor(boss, ID)).report;
  await warm(all);
  assert.deepEqual(seen(await everything(all)), Object.keys(PLACES));
  const expected = { ana: ['Asia'], ben: ['Africa'], carl: ['Europe'], cleo: ['Europe', 'Americas'], eli: [] }; // eli has no line in the Person table
  for (const round of [1, 2]) for (const [name, regions] of Object.entries(expected)) assert.deepEqual(seen(await everything((await openFor(person(name), ID)).report)), regions, `${name}, round ${round}`);
  assert.deepEqual(seen(await everything((await openFor(boss, ID)).report)), Object.keys(PLACES));
});

// An answer is shared in the memory between people of one role, unless a formula asks who is looking. In JSON a line break is \n, and that n must not hide the function.
test('a line break or a tab before USERPRINCIPALNAME does not mix the rows of two people', async () => {
  for (const [id, space] of [['lines', '\n'], ['tabs', '\n\t']]) {
    const home = path.join(DATA, 'reports', id), file = path.join(home, 'v1', 'model.json');
    fs.cpSync(path.join(DATA, 'reports', ID), home, { recursive: true });
    for (const f of fs.readdirSync(path.join(home, 'v1'))) if (f.startsWith('answers')) fs.rmSync(path.join(home, 'v1', f));
    const model = JSON.parse(fs.readFileSync(file, 'utf8')), own = model.model.roles.find(r => r.name === 'Own region').tablePermissions[0];
    own.filterExpression = own.filterExpression.replace(' USERPRINCIPALNAME', space + 'USERPRINCIPALNAME');
    assert.ok(own.filterExpression.includes(space + 'USERPRINCIPALNAME'));
    fs.writeFileSync(file, JSON.stringify(model));
    workspace(boss, 'general');
    for (const name of ['ana', 'ben']) {
      await act(boss, { action: 'share', kind: 'report', id, email: person(name).email, role: 'viewer' });
      await act(boss, { action: 'setRoles', id, email: person(name).email, roles: ['Own region'] });
    }
    for (const [name, region] of [['ana', 'Asia'], ['ben', 'Africa']]) assert.deepEqual(seen(await everything((await openFor(person(name), id)).report)), [region], `${name}, ${id}`);
  }
});

// Power BI stops when a filter needs one value and finds two. A stand-in value in that place would pass a test such as "is not".
test('a role filter that finds several values for a person gives no rows at all', async () => {
  const from = path.join(DATA, 'reports', ID, 'v1'), rows = path.join(DATA, 'several'), model = JSON.parse(fs.readFileSync(path.join(from, 'model.json'), 'utf8')), own = model.model.roles.find(r => r.name === 'Own region').tablePermissions[0];
  fs.mkdirSync(rows);
  fs.copyFileSync(path.join(from, 'data.duckdb'), path.join(rows, 'data.duckdb'));
  const file = await DuckDBInstance.create(path.join(rows, 'data.duckdb')), con = await file.connect();
  await con.run(`INSERT INTO "Person" VALUES ('twice@example.com', 'Asia'), ('twice@example.com', 'Europe')`);
  con.closeSync(); file.closeSync();
  const mine = 'CALCULATE(VALUES(Person[Region]), Person[Email] = USERPRINCIPALNAME())', every = Object.keys(PLACES).sort();
  for (const [i, [filter, ana]] of [[`[Region] = ${mine}`, ['Asia']], [`[Region] <> ${mine}`, every.filter(r => r !== 'Asia')], [`IF(${mine} = "Asia", [Region] = "Asia", TRUE())`, ['Asia']]].entries()) {
    const dir = path.join(DATA, 'several' + i);
    fs.mkdirSync(dir);
    own.filterExpression = filter;
    fs.writeFileSync(path.join(dir, 'model.json'), JSON.stringify(model));
    const report = await openReport(dir, rows), regions = async user => (await report.as({ user, roles: ['Own region'] }).query('EVALUATE DISTINCT(Sales[Region])')).rows.flat().sort();
    assert.deepEqual(await regions('ana@example.com'), ana, filter);
    for (const again of [1, 2]) await assert.rejects(regions('twice@example.com'), /multiple values/, `${filter}, ${again}`);
    assert.deepEqual((await report.as({ unrestricted: true, user: 'twice@example.com' }).query('EVALUATE DISTINCT(Sales[Region])')).rows.flat().sort(), every);
    report.close();
  }
});

// The clock can give a filter a second value while the report is open.
test('a role filter that asks for the time is looked at again', async t => {
  const from = path.join(DATA, 'reports', ID, 'v1'), dir = path.join(DATA, 'shift'), model = JSON.parse(fs.readFileSync(path.join(from, 'model.json'), 'utf8')), own = model.model.roles.find(r => r.name === 'Own region').tablePermissions[0];
  fs.mkdirSync(dir);
  fs.copyFileSync(path.join(from, 'data.duckdb'), path.join(dir, 'data.duckdb'));
  const file = await DuckDBInstance.create(path.join(dir, 'data.duckdb')), con = await file.connect();
  await con.run(`ALTER TABLE "Person" ADD COLUMN "Since" TIMESTAMP DEFAULT TIMESTAMP '2020-01-01'`);
  await con.run(`INSERT INTO "Person" VALUES ('late@example.com', 'Asia', TIMESTAMP '2020-01-01'), ('late@example.com', 'Europe', now()::TIMESTAMP + INTERVAL 2 SECOND)`); // the engine asks for the time in UTC
  con.closeSync(); file.closeSync();
  model.model.tables.find(t => t.name === 'Person').columns.push({ name: 'Since', dataType: 'dateTime', sourceColumn: 'Since' });
  own.filterExpression = '[Region] <> CALCULATE(VALUES(Person[Region]), Person[Email] = USERPRINCIPALNAME(), Person[Since] <= NOW())';
  fs.writeFileSync(path.join(dir, 'model.json'), JSON.stringify(model));
  const report = await openReport(dir), regions = async () => (await report.as({ user: 'late@example.com', roles: ['Own region'] }).query('EVALUATE DISTINCT(Sales[Region])')).rows.flat().sort();
  assert.deepEqual(await regions(), Object.keys(PLACES).sort().filter(r => r !== 'Asia'));
  await new Promise(r => setTimeout(r, 2100));
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 60_000 }); // answers are kept for a minute at most
  await assert.rejects(regions(), /multiple values/);
  report.close();
});

// Another engine can give another number for the same question.
test('answers that an older engine kept on disk are not used', async () => {
  const copy = id => { const v1 = path.join(DATA, 'reports', id, 'v1'); fs.cpSync(path.join(DATA, 'reports', ID), path.join(v1, '..'), { recursive: true }); for (const f of fs.readdirSync(v1)) if (f.startsWith('answers')) fs.rmSync(path.join(v1, f)); return v1; };
  const older = copy('older'), newer = copy('newer'), line = JSON.stringify({ dax: 'EVALUATE ROW("v", 1)', rows: [[2]] }) + '\n';
  fs.writeFileSync(path.join(older, 'answers.jsonl'), line);
  assert.deepEqual(withOldAnswers(), ['older']);
  const { answers, cache } = await getReport('older');
  assert.deepEqual([cache.size, fs.existsSync(path.join(older, 'answers.jsonl')), withOldAnswers()], [0, false, []]);
  fs.writeFileSync(path.join(newer, path.basename(answers)), line);
  assert.equal((await getReport('newer')).cache.size, 1);
});

// "A published version never changes, so an answer stays right" is not true for a formula that asks for the date or the time.
test('an answer that depends on the date or the time is asked again later, and never kept on disk', async t => {
  const from = path.join(DATA, 'reports', ID, 'v1'), dir = path.join(DATA, 'clock'), file = path.join(dir, 'answers.jsonl'), model = JSON.parse(fs.readFileSync(path.join(from, 'model.json'), 'utf8'));
  fs.mkdirSync(dir);
  fs.copyFileSync(path.join(from, 'data.duckdb'), path.join(dir, 'data.duckdb'));
  // Direct, through another measure, and in a filter.
  model.model.tables[0].measures.push({ name: 'Time', expression: 'NOW()' }, { name: 'Age', expression: 'YEAR([Time]) - 2000' }, { name: 'Until today', expression: 'CALCULATE(COUNTROWS(Sales), Sales[Date] <= TODAY())' }, { name: 'Fixed', expression: 'COUNTROWS(Sales)' });
  fs.writeFileSync(path.join(dir, 'model.json'), JSON.stringify(model));
  const engine = await openReport(dir), minute = 60_000, start = Date.UTC(2026, 11, 31, 23, 50, 10);
  t.mock.timers.enable({ apis: ['Date'], now: start });
  // The browser may keep it until midnight, half a second closer after the question, but never for less than a minute.
  for (const [name, later, lasts] of [['Time', minute, minute], ['Age', minute, minute], ['Until today', 10 * minute, 589_500], ['Fixed', null, undefined]]) {
    let asked = 0;
    // Every answer takes long enough to be one that is kept on disk, and belongs to everybody.
    const slow = { ...engine, personal: false, as: who => ({ query: async (...question) => { asked++; const answer = await engine.as(who).query(...question); t.mock.timers.tick(500); return answer; } }) };
    const report = { engine: slow, cache: new Map(), answers: file, who: { unrestricted: true } }, query = { type: 'card', fields: [{ measure: name }], filters: [], slicers: [], bindings: [], sort: [], limit: 1 };
    t.mock.timers.setTime(start);
    for (const again of [1, 2]) assert.equal((await queryVisual(report, query)).lasts, lasts, `${name}: how long the browser may keep it`);
    assert.equal(asked, 1, `${name}: the second question a moment later has its answer already`);
    t.mock.timers.setTime(start + (later ?? 365 * 24 * 60 * minute));
    await queryVisual(report, query);
    assert.equal(asked, later ? 2 : 1, name);
  }
  engine.close();
  assert.deepEqual(fs.readFileSync(file, 'utf8').trim().split('\n').map(line => /\[(\w+)\]/.exec(JSON.parse(line).dax)[1]), ['Fixed']);
});

test('totals are the totals of the own rows', async () => {
  const all = (await openFor(boss, ID)).report, slicer = Object.values(all.server).flatMap(Object.values).flatMap(q => q.slicers).find(s => s.fields[0].column === 'Region');
  for (const [name, region] of [['ana', 'Asia'], ['carl', 'Europe']]) {
    const own = await revenue((await openFor(person(name), ID)).report);
    const query = { ...find(all, 'Card'), slicers: [slicer] };
    assert.equal(own, (await queryVisual(all, query, { selections: { [slicer.key]: [[region]] } })).rows[0].p0);
    assert.ok(own < await revenue(all));
  }
});

test('asking for other rows by hand gives none', async () => {
  const { report } = await openFor(person('ana'), ID), chart = find(report, 'Follows the slicers'), bars = find(report, 'Stacked bar');
  const slicers = Object.values(report.server).flatMap(Object.values).flatMap(q => q.slicers), of = column => slicers.find(s => s.fields[0].column === column).key;
  const states = [{ selections: { [of('Region')]: [['Europe']] } }, { selections: { [of('Country')]: { contains: 'an' } } }, { cross: [{ query: bars, points: [{ 0: 'Europe' }] }] }, { from: { query: bars, points: [{ 0: 'Europe' }] } }, { selections: { [of('Region')]: [] } }];
  for (const state of states) assert.deepEqual(seen(JSON.stringify((await queryVisual(report, chart, state)).rows)).filter(r => r !== 'Asia'), [], JSON.stringify(state).slice(0, 80));
});

test('no role means closed, and only editors can look as someone else', async () => {
  assert.deepEqual(await openFor(person('dora'), ID), { locked: true });
  assert.equal(await openFor(person('nobody'), ID), null);
  for (const as of [{ roles: ['Europe'] }, { roles: ['Own region'], user: 'ben@example.com' }]) assert.equal(await openFor(person('ana'), ID, as), null);
  assert.equal(await openFor(boss, ID, { roles: ['Nope'] }), null);
  assert.equal(await openFor(boss, ID, { roles: [] }), null);
  assert.deepEqual(seen(await everything((await openFor(boss, ID, { roles: ['Own region'], user: 'ben@example.com' })).report)), ['Africa']);
  await assert.rejects(act(person('ana'), { action: 'setRoles', id: ID, email: 'ana@example.com', roles: ['Europe'] }), /permission/);
  await assert.rejects(act(person('ana'), { action: 'security', id: ID }), /permission/);
  await assert.rejects(act(boss, { action: 'setRoles', id: ID, email: 'ana@example.com', roles: ['Nope'] }), /no longer exists/);
  await act(boss, { action: 'setRoles', id: ID, email: 'ana@example.com', roles: ['Own region'] }); // as it was
  assert.deepEqual(rowsOf("SELECT by, what FROM log WHERE what LIKE 'Set the roles of ana@%'").slice(0, 1).map(l => [l.by, l.what]), [['boss@example.com', 'Set the roles of ana@example.com in the report "Sales by region" to Own region']]);
  const { report } = await openFor(boss, ID);
  await assert.rejects(queryVisual({ ...report, who: undefined }, find(report, 'Card')), /who asks/);
});

test('the picture with all rows is not shown to people who see some, and nothing of theirs is on disk', async () => {
  const picture = Buffer.concat([Buffer.from('RIFF0000WEBP'), Buffer.alloc(8)]);
  assert.ok(saveCover(ID, picture));
  assert.equal(mayCover(boss, ID), true);
  assert.equal(mayCover(person('ana'), ID), false);
  assert.equal(sharedWith(person('ana'))[0].cover, false);
  const folder = path.join(DATA, 'reports', ID, 'v1');
  for (const f of fs.readdirSync(folder)) if (f.startsWith('answers')) assert.ok(!/ana@example|Own region/.test(fs.readFileSync(path.join(folder, f), 'utf8')));
});

test('only an editor sends the picture, and not when everybody would see what a formula shows to one person', async () => {
  assert.equal(mayDraw(await openFor(boss, ID)), true); // only editors see the picture of a report with roles
  assert.equal(mayDraw(await openFor(person('ana'), ID)), false);
  assert.equal(mayDraw(await openFor(person('nobody'), ID)), false);
  assert.equal(mayDraw({ locked: true }), false);
  const found = (role, personal, roles = []) => ({ role, roles, report: { who: { unrestricted: true }, engine: { personal } } });
  assert.deepEqual([found('editor', false), found('viewer', false), found('editor', true), found('editor', true, ['North'])].map(mayDraw), [true, false, false, true]);
});

test('the list of roles, and a role that ends with the access', async () => {
  const list = await act(boss, { action: 'security', id: ID });
  assert.deepEqual(list.roles.map(r => [r.name, r.problem]), [['Europe', null], ['Americas', null], ['Own region', null]]);
  assert.deepEqual(list.people.find(p => p.email === 'cleo@example.com').roles, ['Americas', 'Europe']);
  await act(boss, { action: 'unshare', kind: 'report', id: ID, email: 'cleo@example.com' });
  await act(boss, { action: 'share', kind: 'workspace', id: 'general', email: 'cleo@example.com', role: 'viewer' });
  assert.deepEqual(await openFor(person('cleo'), ID), { locked: true });
});

// As in Power BI: a blank from LOOKUPVALUE equals the blank key of rows without a match. The dialog has to say so.
const ORPHANS = ['orphan secret'];
test('roles reach related tables, ALL() does not lift them, and keys differ only in capitals', async () => {
  const dir = path.join(DATA, 'tenants');
  fs.mkdirSync(dir);
  const file = await DuckDBInstance.create(path.join(dir, 'data.duckdb')), con = await file.connect();
  await con.run(`CREATE TABLE "Tenant" AS SELECT * FROM (VALUES ('A1', 'Alpha'), ('B1', 'Beta')) t("Key", "Name")`);
  await con.run(`CREATE TABLE "User" AS SELECT * FROM (VALUES ('Ana@Example.com', 'A1'), ('ben@example.com', 'b1')) t("Email", "Key")`);
  await con.run(`CREATE TABLE "Deal" AS SELECT * FROM (VALUES ('a1', 'alpha secret', 1), ('A1', 'alpha two', 2), ('b1', 'beta secret', 40), ('B1', 'beta two', 80), ('Z9', 'orphan secret', 1000)) t("Key", "Note", "Amount")`);
  con.closeSync(); file.closeSync();
  const table = (name, columns, measures = []) => ({ name, columns: columns.map(c => ({ name: c, sourceColumn: c, dataType: c === 'Amount' ? 'int64' : 'string' })), measures });
  fs.writeFileSync(path.join(dir, 'model.json'), JSON.stringify({ model: { culture: 'en-US', tables: [table('Tenant', ['Key', 'Name']), table('User', ['Email', 'Key']), table('Deal', ['Key', 'Note', 'Amount'], [{ name: 'Total', expression: 'SUM(Deal[Amount])' }, { name: 'Of all', expression: 'CALCULATE([Total], ALL(Deal), ALL(Tenant))' }, { name: 'Who', expression: 'USERPRINCIPALNAME()' }])],
    relationships: [{ name: 'r', fromTable: 'Deal', fromColumn: 'Key', toTable: 'Tenant', toColumn: 'Key', isActive: true, fromCardinality: 'many', toCardinality: 'one', crossFilteringBehavior: 'oneDirection', securityFilteringBehavior: 'oneDirection' }],
    roles: [{ name: 'Tenant', modelPermission: 'read', tablePermissions: [{ name: 'Tenant', filterExpression: '[Key] = LOOKUPVALUE(User[Key], User[Email], USERPRINCIPALNAME())' }, { name: 'User', filterExpression: '[Email] = USERPRINCIPALNAME()' }] }] } }));
  const engine = await openReport(dir), ask = async (user, dax) => (await engine.as({ user, roles: ['Tenant'] }).query('EVALUATE ' + dax)).rows;
  assert.equal(engine.personal, true);
  for (const [user, notes, total] of [['ana@example.com', ['alpha secret', 'alpha two'], 3], ['ben@example.com', ['beta secret', 'beta two'], 120], ['eve@example.com', ORPHANS, 1000]]) {
    assert.deepEqual((await ask(user, 'VALUES(Deal[Note])')).flat().sort(), notes, user);
    assert.deepEqual((await ask(user, 'ROW("t", [Total], "a", [Of all], "w", [Who])')).map(r => r.map(v => typeof v === 'bigint' ? Number(v) : v)), [[total, total, user]], user);
    assert.equal((await ask(user, 'VALUES(User[Email])')).length, user === 'eve@example.com' ? 0 : 1);
    assert.equal(/orphan/.test(JSON.stringify(await ask(user, 'SUMMARIZECOLUMNS(Tenant[Name], Deal[Note])'))), user === 'eve@example.com');
  }
  const home = path.join(DATA, 'reports', 'tenants');
  fs.mkdirSync(home);
  fs.cpSync(path.join(DATA, 'reports', ID, 'v1', 'report'), path.join(dir, 'report'), { recursive: true });
  fs.cpSync(dir, path.join(home, 'v1'), { recursive: true });
  fs.writeFileSync(path.join(home, 'report.json'), JSON.stringify({ name: 'Tenants', live: 'v1', published: '2026-01-01T00:00:00Z' }));
  assert.deepEqual(workspace(boss, 'general').reports.find(r => r.id === 'tenants').roles, ['Tenant']); // read from the model when report.json does not have them
  assert.match((await act(boss, { action: 'security', id: 'tenants' })).roles[0].problem, /still sees some rows of Deal/);
  assert.throws(() => engine.as({ user: 'ana@example.com' }), /No role/);
});
