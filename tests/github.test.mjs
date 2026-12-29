// A pretend GitHub with a small shop: commits with a PBIP project and data files -> versions and rows. No network needed.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { gzipSync } from 'node:zlib';

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-github-')));
let files = {}, asked = [], commit = '';
const push = change => { files = { ...files, ...change }; for (const k in files) if (files[k] === null) delete files[k]; commit = crypto.createHash('sha1').update(JSON.stringify(files)).digest('hex'); };
const entry = (name, body, type = '0') => {
  const head = Buffer.alloc(512), data = Buffer.from(body);
  head.write(name.slice(0, 100)); head.write(data.length.toString(8).padStart(11, '0'), 124); head.write(type, 156); head.write('ustar', 257);
  return Buffer.concat([head, data, Buffer.alloc((512 - data.length % 512) % 512)]);
};
const pax = name => { const text = ` path=${name}\n`; let n = text.length + 2; while (String(n).length + text.length !== n) n = String(n).length + text.length; return entry('pax', n + text, 'x'); };
const tar = () => gzipSync(Buffer.concat([entry('g', '52 comment=x\n', 'g'), ...Object.entries(files).flatMap(([name, body]) => [pax('shop-abc/' + name), entry('cut', body)]), entry('shop-abc/../../evil.csv', 'a\n1'), entry('shop-abc/link.csv', '', '2'), Buffer.alloc(1024)]));
const server = http.createServer((request, answer) => {
  asked.push([request.url, request.headers.authorization, request.headers['if-none-match']]);
  const send = (status, body, headers) => { answer.writeHead(status, headers); answer.end(body); };
  if (request.headers.authorization !== 'Bearer good') return send(404, '{}');
  if (request.url === '/repos/me/shop') return send(200, JSON.stringify({ full_name: 'me/shop', default_branch: 'main' }));
  if (request.url === '/repos/me/shop/commits/main') return request.headers['if-none-match'] === `"${commit}"` ? send(304) : send(200, commit, { ETag: `"${commit}"` });
  if (request.url === `/repos/me/shop/tarball/${commit}`) return send(200, tar());
  send(404, '{}');
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
Object.assign(process.env, { OPENPBI_DATA: path.join(home, 'data'), SESSION_SECRET: 'test secret that is long enough for it', GITHUB_API: `http://127.0.0.1:${server.address().port}` });

const { act, inRepo, listRepos, sync } = await import('../src/server/github.mjs'), { act: actRefresh, describe, idle, measuresBehind } = await import('../src/server/refresh.mjs'), { getReport, readInfo } = await import('../src/server/reports.mjs'), { one, run } = await import('../src/server/store.mjs');
after(async () => { server.close(); server.closeAllConnections(); try { (await getReport('shop')).engine.close(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Windows may still hold a file */ } });

const admin = { admin: true, email: 'admin@example.com' };
const M = file => `\n\t\t\t\tlet\n\t\t\t\t    Source = Csv.Document(File.Contents("C:\\Work\\Shop\\data\\${file}"), [Delimiter = ",", Encoding = 65001]),\n\t\t\t\t    Promoted = Table.PromoteHeaders(Source)\n\t\t\t\tin\n\t\t\t\t    Promoted\n`;
const sales = (group = 'Large') => `table Sales\n\n\tmeasure Total = SUM(Sales[Amount])\n\n\tcolumn Product\n\t\tdataType: string\n\t\tsourceColumn: Product\n\n\tcolumn Units\n\t\tdataType: int64\n\t\tsourceColumn: Units\n\n\tcolumn Amount = Sales[Units] * RELATED(Product[Price])\n\n\tcolumn Group = IF([Amount] >= 10, "${group}", "Small")\n\n\tpartition Sales = m\n\t\tmode: import\n\t\tsource =${M('sales.csv')}`;
const model = {
  'shop/Shop.SemanticModel/definition/model.tmdl': 'model Model\n\tculture: en-US\n\nref table Sales\n',
  'shop/Shop.SemanticModel/definition/relationships.tmdl': 'relationship r\n\tfromColumn: Sales.Product\n\ttoColumn: Product.Name\n',
  'shop/Shop.SemanticModel/definition/tables/Sales.tmdl': sales(),
  'shop/Shop.SemanticModel/definition/tables/Product.tmdl': `table Product\n\n\tcolumn Name\n\t\tdataType: string\n\t\tisKey\n\t\tsourceColumn: Name\n\n\tcolumn Price\n\t\tdataType: double\n\t\tsourceColumn: Price\n\n\tpartition Product = m\n\t\tmode: import\n\t\tsource =${M('product.csv')}`,
  'shop/Shop.SemanticModel/definition/tables/Best.tmdl': 'table Best\n\n\tcolumn Name\n\t\tsourceColumn: [Name]\n\n\tcolumn Total\n\t\tsourceColumn: [Total]\n\n\tpartition Best = calculated\n\t\tmode: import\n\t\tsource = TOPN(1, SELECTCOLUMNS(Product, "Name", Product[Name], "Total", [Total]), [Total], DESC)\n',
  'shop/Shop.SemanticModel/definition/tables/Typed.tmdl': 'table Typed\n\n\tcolumn Size\n\t\tdataType: int64\n\t\tsourceColumn: Size\n\n\tpartition Typed = m\n\t\tmode: import\n\t\tsource = #table(type table [Size = Int64.Type], {{1}, {-2}, {null}})\n',
};
const rep = 'shop/Shop.Report/';
const report = {
  [rep + 'definition.pbir']: JSON.stringify({ version: '4.0', datasetReference: { byPath: { path: '../Shop.SemanticModel' } } }),
  [rep + 'definition/report.json']: '{}',
  [rep + 'definition/pages/pages.json']: JSON.stringify({ pageOrder: ['p'], activePageName: 'p' }),
  [rep + 'definition/pages/p/page.json']: JSON.stringify({ name: 'p', displayName: 'P', width: 1280, height: 720 }),
};
const rows = async table => (await (await getReport('shop')).engine.as({ unrestricted: true }).query(`EVALUATE ${table}`)).rows.map(r => r.map(v => typeof v === 'bigint' ? Number(v) : v));
const look = async (by = admin.email) => { await sync(id, by); await idle(); return listRepos()[0].projects[0]; };
let id;

test('a wrong token is explained, and a project is found', async () => {
  push({ ...model, ...report, 'shop/data/sales.csv': 'Product,Units\nMug,2\nLamp,1\n', 'shop/data/product.csv': 'Name,Price\nMug,4\nLamp,20\n', 'old/product.csv': 'x\n1\n', 'readme.md': 'hello' });
  await assert.rejects(act(admin, { action: 'connect', name: 'me/shop', branch: '', token: 'bad', workspace: 'general' }), /no repository me\/shop/);
  await assert.rejects(act(admin, { action: 'connect', name: 'https://evil.example/x', branch: '', token: '', workspace: 'general' }), /owner\/name/);
  await act(admin, { action: 'connect', name: 'https://github.com/me/shop.git', branch: '', token: 'good', workspace: 'general' });
  const [repo] = listRepos();
  id = repo.id;
  assert.deepEqual([repo.branch, repo.commit, repo.projects.map(p => p.path), JSON.stringify(repo).includes('good')], ['main', commit, ['shop/Shop.Report'], false]);
  const kept = fs.readdirSync(path.join(home, 'data', 'repos', id, commit), { recursive: true }).map(String);
  assert.ok(!kept.some(f => /evil|link|readme/.test(f)) && !fs.existsSync(path.join(home, 'data', 'evil.csv')));
});

test('the first version takes its rows from the files in the repository', async () => {
  await act(admin, { action: 'publish', id, path: 'shop/Shop.Report' });
  await idle();
  const [p] = listRepos()[0].projects;
  assert.deepEqual([p.last.problem, p.current, p.commit], [null, true, commit]);
  assert.deepEqual((await rows('Sales')).sort(), [['Lamp', 1, 20, 'Large'], ['Mug', 2, 8, 'Small']]);
  assert.deepEqual(await rows('Best'), [['Lamp', 20]]);
  assert.deepEqual((await rows('Typed')).flat().sort(), [-2, 1, null]);
  assert.equal((await getReport('shop')).engine.bim.model.tables.find(t => t.name === 'Best').columns[1].dataType, 'double');
});

test('new data files bring new rows into the same version', async () => {
  push({ 'shop/data/sales.csv': 'Product,Units\nMug,20\nLamp,1\n' });
  await look(null);
  assert.equal(readInfo('shop').live, 'v1');
  assert.deepEqual(await rows('Best'), [['Mug', 80]]);
  asked = [];
  await look(null);
  assert.deepEqual(asked.map(([url, , tag]) => [url, tag]), [['/repos/me/shop/commits/main', `"${commit}"`]]); // nothing new: one small question
});

test('a new design becomes a new version', async () => {
  push({ 'shop/Shop.SemanticModel/definition/tables/Sales.tmdl': sales('Big') });
  await look(null);
  assert.equal(readInfo('shop').live, 'v2');
  assert.deepEqual((await rows('DISTINCT(Sales[Group])')).flat().sort(), ['Big']);
});

test('a design that cannot be read or has a table without rows leaves the version before', async () => {
  push({ 'shop/Shop.SemanticModel/definition/tables/Extra.tmdl': 'table Extra\n\n\tcolumn A\n\t\tdataType: int64\n\t\tsourceColumn: A\n\n\tpartition Extra = m\n\t\tmode: import\n\t\tsource = Something.Else()\n', 'shop/data/sales.csv': 'Product,Units\nMug,1\nLamp,1\n' });
  assert.match((await look(null)).last.problem, /^No rows yet for Extra\./);
  assert.equal(readInfo('shop').live, 'v2');
  // The live version still gets new rows, although the new one waits.
  await look(null);
  await actRefresh(admin, { action: 'refresh', id: 'shop' });
  await idle();
  const tables = JSON.parse(one("SELECT tables FROM refresh WHERE report = 'shop'").tables);
  await actRefresh(admin, { action: 'saveSetup', id: 'shop', every: 'never', at: '06:00', tables: { ...tables, Extra: { source: `repo:${id}`, sql: "SELECT Units AS A FROM read_csv('shop/data/sales.csv')" } } });
  await actRefresh(admin, { action: 'refresh', id: 'shop' });
  await idle();
  assert.equal(listRepos()[0].projects[0].last.problem, null);
  assert.equal(readInfo('shop').live, 'v3');
  assert.deepEqual((await rows('Extra')).flat(), [1, 1]);
  push({ 'shop/Shop.SemanticModel/definition/tables/Extra.tmdl': 'table Extra\n\n\tcolumn A\n\t\tdataType: int64\n\t\tsourceColumn: A\n\n\tpartition Extra = entity\n\t\tmode: directQuery\n' });
  assert.match((await look(null)).last.problem, /Only Import mode/);
  assert.equal(readInfo('shop').live, 'v3');
  push({ 'shop/Shop.SemanticModel/definition/tables/Extra.tmdl': null });
  assert.equal((await look(null)).last.problem, null);
  assert.equal(readInfo('shop').live, 'v4');
});

test('a change of row-level security waits for an administrator', async () => {
  push({ 'shop/Shop.SemanticModel/definition/roles/Mugs.tmdl': 'role Mugs\n\tmodelPermission: read\n\n\ttablePermission Product = [Name] = "Mug"\n', 'shop/data/sales.csv': 'Product,Units\nMug,3\nLamp,1\n' });
  const held = await look(null);
  assert.ok(held.held && /row-level security/.test(held.last.problem));
  await look(); // asking again does not get around it, and the live version gets the new rows
  await actRefresh(admin, { action: 'refresh', id: 'shop' });
  await idle();
  assert.equal(readInfo('shop').live, 'v4');
  assert.deepEqual((await rows('Sales')).map(r => r[1]).sort(), [1, 3]);
  await assert.rejects(act(admin, { action: 'approve', report: 'shop', commit: 'older' }), /newer commit/);
  await act(admin, { action: 'approve', report: 'shop', commit });
  await idle();
  assert.deepEqual([readInfo('shop').live, readInfo('shop').roles], ['v5', ['Mugs']]);
  // A role with people in it cannot disappear, also not with approval.
  run("INSERT INTO member VALUES ('shop', 'Mugs', 'ana@example.com')");
  push({ 'shop/Shop.SemanticModel/definition/roles/Mugs.tmdl': null });
  await look(null);
  await act(admin, { action: 'approve', report: 'shop', commit });
  await idle();
  assert.match(listRepos()[0].projects[0].last.problem, /no longer has the role Mugs/);
  assert.equal(readInfo('shop').live, 'v5');
});

const pay = 'table Pay\n\n\tcolumn Name\n\t\tdataType: string\n\t\tsourceColumn: Name\n\n\tpartition Pay = m\n\t\tmode: import\n\t\tsource =\n\t\t\t\tlet\n\t\t\t\t    Source = PostgreSQL.Database("db.example.com", "erp", [Query = "SELECT name FROM hr.salaries"])\n\t\t\t\tin\n\t\t\t\t    Source\n';
test('with roles in the model, a formula that could show hidden rows waits too, and an ordinary measure does not', async () => {
  const tables = 'shop/Shop.SemanticModel/definition/tables/';
  push({ 'shop/Shop.SemanticModel/definition/roles/Mugs.tmdl': 'role Mugs\n\tmodelPermission: read\n\n\ttablePermission Product = [Name] = "Mug"\n' });
  assert.equal((await look(null)).current, true);
  for (const change of [{ [tables + 'Copy.tmdl']: 'table Copy\n\n\tcolumn Name\n\t\tsourceColumn: [Name]\n\n\tpartition Copy = calculated\n\t\tmode: import\n\t\tsource = SELECTCOLUMNS(Product, "Name", Product[Name])\n' }, { [tables + 'Sales.tmdl']: sales('Huge') }, { [tables + 'Sales.tmdl']: sales('Big').replace('SUM(Sales[Amount])', 'SUM(Sales[Amount]) + 0') }]) { // the table Best uses this measure
    const before = Object.fromEntries(Object.keys(change).map(k => [k, files[k] ?? null]));
    push(change);
    const held = await look(null);
    assert.ok(held.held && /row-level security/.test(held.last.problem), Object.keys(change)[0]);
    assert.equal(readInfo('shop').live, 'v5');
    push(before);
    await look(null);
  }
  push({ [tables + 'Sales.tmdl']: sales('Big').replace('\tmeasure Total', '\tmeasure Double = 2 * [Total]\n\n\tmeasure Total') });
  await look(null);
  assert.equal(readInfo('shop').live, 'v6');
});

test('the measures behind the roles are found whatever their name is', () => {
  const measures = [['Plain', '1'], ['Odd]name', '[Plain] + 0'], ['Say "hi"', '2'], ['Back\\slash', '3'], ['Other', '[PLAIN]'], ['Loop', '[Loop] + [Other]']].map(([name, expression]) => ({ name, expression })), of = (...texts) => measuresBehind({ tables: [{ measures }] }, texts).map(([name]) => name);
  assert.deepEqual(of('[Region] = "["& [Odd]]name]'), ['odd]name', 'plain']);
  assert.deepEqual(of('[Say "hi"]', 'T[Back\\slash]'), ['back\\slash', 'say "hi"']);
  assert.deepEqual(of('[Loop]'), ['loop', 'other', 'plain']);
  assert.deepEqual(of('[Region] = "Plain"', null), []);
  const start = Date.now(), chain = Array.from({ length: 5000 }, (_, i) => ({ name: 'm' + i, expression: `[m${i + 1}] ${'['.repeat(50)}` }));
  assert.equal(measuresBehind({ tables: [{ measures: chain }] }, ['[m0]']).length, 5000);
  assert.ok(Date.now() - start < 2000);
});

test('a new query for a saved connection waits for an administrator, also in the first version', async () => {
  run("INSERT INTO source VALUES ('erp', 'Company database', 'postgres', ?, NULL)", JSON.stringify({ host: 'db.example.com', port: 5432, database: 'erp', user: 'reader', tls: 'verify' }));
  const from = 'staff/Staff.', design = Object.fromEntries(Object.entries(report).map(([k, v]) => [k.replace('shop/Shop.', from), v.replace('Shop.SemanticModel', 'Staff.SemanticModel')]));
  push({ ...design, [from + 'SemanticModel/definition/model.tmdl']: 'model Model\n\tculture: en-US\n', [from + 'SemanticModel/definition/tables/Pay.tmdl']: pay });
  await look(null);
  await act(admin, { action: 'publish', id, path: from + 'Report' });
  await idle();
  const p = listRepos()[0].projects.find(x => x.report === 'staff');
  assert.ok(p.held && !p.live);
  assert.match(p.last.problem, /new query.*\nPay, from Company database: SELECT name FROM hr\.salaries/);
  assert.equal(one("SELECT 1 AS yes FROM refresh WHERE report = 'staff'"), undefined);
  assert.equal(describe('staff').tables[0].name, 'Pay'); // an administrator can give it another query instead
});

test('disconnecting keeps the report', async () => {
  await act(admin, { action: 'disconnect', id });
  assert.deepEqual([listRepos(), readInfo('shop').live, fs.existsSync(path.join(home, 'data', 'repos', id)), one("SELECT tables FROM refresh WHERE report = 'shop'").tables], [[], 'v6', false, '{}']);
  assert.equal((await rows('Sales')).length, 2);
});

test('a path of someone else\'s computer finds its file in the repository', () => {
  const list = ['a/data/sales.csv', 'b/data/sales.csv', 'data/Product List.csv'];
  assert.deepEqual([inRepo(list, 'C:\\x\\b\\data\\Sales.csv'), inRepo(list, 'C:\\data\\sales.csv'), inRepo(list, 'https://raw.githubusercontent.com/me/shop/main/data/Product%20List.csv'), inRepo(list, 'none.csv')], ['b/data/sales.csv', null, 'data/Product List.csv', null]);
});
