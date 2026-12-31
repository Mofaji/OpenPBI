// A pretend GitHub with a small shop: commits with a PBIP project and data files -> versions and rows. No network needed.
import assert from 'node:assert/strict';
import { ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test, { after } from 'node:test';
import { deflateRawSync, gzipSync } from 'node:zlib';

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openpbi-github-')));
let files = {}, asked = [], commit = '', broken = null;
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
  if (request.url === `/repos/me/shop/tarball/${commit}`) {
    const pack = tar(), half = pack.subarray(0, pack.length / 2);
    if (broken === 'ends') return send(200, half);
    if (broken === 'breaks') { answer.writeHead(200); answer.write(half); return setTimeout(() => request.socket.destroy(), 100); }
    return send(200, pack);
  }
  send(404, '{}');
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
Object.assign(process.env, { OPENPBI_DATA: path.join(home, 'data'), SESSION_SECRET: 'test secret that is long enough for it', GITHUB_API: `http://127.0.0.1:${server.address().port}` });

// Every process that the website starts here: [its script, whether it gets the secret of the website]
const started = [], { spawn } = ChildProcess.prototype;
ChildProcess.prototype.spawn = function (options) { started.push([path.basename(options.args.find(a => /\.(mjs|py)$/.test(a))), options.envPairs.some(p => p.includes(process.env.SESSION_SECRET))]); return spawn.call(this, options); };

const { deciding } = await import('../src/engine/recalc.mjs'), { act, inRepo, listRepos, projects, sync, unpack } = await import('../src/server/github.mjs'), { act: actRefresh, describe, idle, measuresBehind } = await import('../src/server/refresh.mjs'), { getReport, importReport, readInfo } = await import('../src/server/reports.mjs'), { all, one, run, saveSetting } = await import('../src/server/store.mjs');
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
  assert.equal(JSON.parse(one('SELECT found FROM repo').found).list[0].design, 'f8d8b69247ae49963ba9cc841011d4405a171f82', 'the same as in 0.2.0, or every report is built again after an update');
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

test('a download that stops halfway ends with a message, and the next one works', async () => {
  push({ 'readme.md': 'hello again' });
  for (broken of ['breaks', 'ends']) {
    const late = AbortSignal.timeout(5000), said = await Promise.race([sync(id, admin.email).then(() => 'no problem', e => e.message), new Promise(done => late.addEventListener('abort', () => done('it never ends')))]);
    assert.equal(said, 'The download from GitHub stopped halfway. OpenPBI tries again in 5 minutes.', broken);
    assert.deepEqual([fs.existsSync(path.join(home, 'data', 'repos', id, commit)), listRepos()[0].problem], [false, said], 'nothing is left of it');
  }
  broken = null;
  await look();
  assert.deepEqual([listRepos()[0].commit, listRepos()[0].problem, readInfo('shop').live], [commit, null, 'v2']);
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
  // Another type can join other rows, and another language compares and writes texts in another way.
  for (const [file, from, to] of [['tables/Product.tmdl', 'dataType: double', 'dataType: int64'], ['model.tmdl', 'culture: en-US', 'culture: tr-TR']]) {
    const name = 'shop/Shop.SemanticModel/definition/' + file, before = files[name];
    assert.ok(before.includes(from));
    push({ [name]: before.replace(from, to) });
    assert.match((await look(null)).held ?? '', /row-level security/, to);
    push({ [name]: before });
    await look(null);
  }
  push({ [tables + 'Sales.tmdl']: sales('Big').replace('\tmeasure Total', '\tmeasure Double = 2 * [Total]\n\n\tmeasure Total') });
  await look(null);
  assert.equal(readInfo('shop').live, 'v6');
});

test('new rows from GitHub that decide who sees what wait for an administrator, and all other rows go on', async () => {
  const names = async () => (await rows('Product')).map(r => r[0]).sort(), held = () => describe('shop').held, again = async by => { await actRefresh(by, { action: 'refresh', id: 'shop' }); await idle(); }, ana = { email: 'ana@example.com', admin: false };
  run("INSERT INTO access VALUES ('report', 'shop', 'ana@example.com', 'editor')");
  // The role shows sales by the name of the product. Its price says nothing about that.
  push({ 'shop/data/product.csv': 'Name,Price\nMug,5\nLamp,20\n' });
  assert.equal((await look(null)).rows, 0);
  assert.deepEqual([await rows('Product'), held()], [[['Mug', 5], ['Lamp', 20]], []]);
  push({ 'shop/data/product.csv': 'Name,Price\nMug,6\nLamp,20\nVase,7\n', 'shop/data/sales.csv': 'Product,Units\nMug,9\nLamp,1\nVase,1\n' });
  const p = await look(null), [wait] = held();
  assert.deepEqual([p.rows, p.last.problem, readInfo('shop').live], [1, null, 'v6']);
  assert.deepEqual([wait.name, wait.columns, wait.added, wait.removed, wait.rows], ['Product', ['Name'], 1, 0, [['Vase', 1]]]);
  assert.deepEqual([await names(), (await rows('Sales')).map(r => r[1]).sort()], [['Lamp', 'Mug'], [1, 1, 9]]);
  // Nobody gets around it: not by another refresh, not by a commit without a change, and not as an editor.
  await again(ana); await look(); await again(admin);
  await assert.rejects(actRefresh(ana, { action: 'approveRows', id: 'shop', hashes: [wait.hash] }), /permission/);
  assert.deepEqual([await names(), held().map(h => h.hash)], [['Lamp', 'Mug'], [wait.hash]]);
  // What was approved is this change and no other.
  push({ 'shop/data/product.csv': 'Name,Price\nMug,6\nLamp,20\nVase,7\nCup,3\n' });
  await look(null);
  await assert.rejects(actRefresh(admin, { action: 'approveRows', id: 'shop', hashes: [wait.hash] }), /changed again/);
  const next = held()[0].hash;
  push({ 'shop/data/product.csv': 'Name,Price\nMug,6\nLamp,20\nVase,7\nCup,3\nPlate,1\n' });
  await actRefresh(admin, { action: 'approveRows', id: 'shop', hashes: [next] }); // before OpenPBI saw the last commit
  await idle();
  assert.deepEqual([await names(), held()], [['Cup', 'Lamp', 'Mug', 'Vase'], []]);
  await look(null);
  assert.deepEqual([await names(), held()[0].rows], [['Cup', 'Lamp', 'Mug', 'Vase'], [['Plate', 1]]]);
  // A change that is taken back does not wait any longer.
  push({ 'shop/data/product.csv': 'Name,Price\nMug,6\nLamp,20\nVase,7\nCup,3\n' });
  await look(null);
  assert.deepEqual(held(), []);
});

test('a table that says who may see what: its first rows come with the approved commit, later ones wait', async () => {
  const access = 'shop/Shop.SemanticModel/definition/tables/Access.tmdl', see = async user => (await (await getReport('shop')).engine.as({ user, roles: ['By email'] }).query("EVALUATE VALUES(Sales[Product])")).rows.flat().sort(), change = () => describe('shop').held.map(h => [h.name, h.columns, h.rows]);
  push({ [access]: `table Access\n\n\tcolumn Email\n\t\tdataType: string\n\t\tsourceColumn: Email\n\n\tcolumn Product\n\t\tdataType: string\n\t\tsourceColumn: Product\n\n\tcolumn Note\n\t\tdataType: string\n\t\tsourceColumn: Note\n\n\tpartition Access = m\n\t\tmode: import\n\t\tsource =${M('access.csv')}`,
    'shop/Shop.SemanticModel/definition/roles/By email.tmdl': "role 'By email'\n\tmodelPermission: read\n\n\ttablePermission Product = [Name] IN CALCULATETABLE(VALUES(Access[Product]), Access[Email] = USERPRINCIPALNAME())\n", 'shop/data/access.csv': 'Email,Product,Note\nana@example.com,Mug,\nben@example.com,Lamp,\n' });
  assert.match((await look(null)).held, /row-level security/);
  const approved = commit.slice(0, 7);
  await act(admin, { action: 'approve', report: 'shop', commit });
  await idle();
  assert.deepEqual([change(), await see('ana@example.com'), await see('eve@example.com')], [[], ['Mug'], []]);
  // Somebody who can push gives themself a product, and takes one from Ben. A design that needs no approval comes with it.
  const mails = [], post = net.createServer(socket => { let body = false; socket.write('220 test\r\n'); socket.on('data', data => { for (const line of data.toString().split('\r\n').slice(0, -1)) { if (body) { if (line === '.') { body = false; socket.write('250 ok\r\n'); } else mails[mails.length - 1] += line + '\n'; } else if (line === 'DATA') { body = true; mails.push(''); socket.write('354 go\r\n'); } else if (line === 'QUIT') socket.end('221 bye\r\n'); else socket.write('250 ok\r\n'); } }); });
  await new Promise(ok => post.listen(0, '127.0.0.1', ok));
  saveSetting('smtp', { host: '127.0.0.1', port: post.address().port, user: '', from: 'reports@example.com' });
  push({ 'shop/data/access.csv': 'Email,Product,Note\nana@example.com,Mug,hello\neve@example.com,Lamp,\n', 'shop/Shop.Report/definition/report.json': '{ "x": 1 }' });
  const p = await look(null), live = readInfo('shop').live;
  assert.deepEqual([p.current, p.held, p.rows], [true, false, 1]);
  assert.deepEqual(change(), [['Access', ['Email', 'Product'], [['ben@example.com', 'Lamp', -1], ['eve@example.com', 'Lamp', 1]]]]);
  assert.deepEqual([await see('eve@example.com'), await see('ben@example.com')], [[], ['Lamp']]);
  await actRefresh(admin, { action: 'refresh', id: 'shop' });
  await idle();
  post.close(); saveSetting('smtp', {});
  assert.equal(mails.length, 1, 'one email for one change');
  // An email breaks its long lines, and marks each break with "=".
  assert.match(mails[0].replaceAll('=\n', ''), /To: admin@example\.com\n[^]*Subject: Rows wait for your approval: Shop\n[^]*Access keeps the rows from before[^]*\/settings\/refresh\/shop/);
  assert.ok(!/eve@|ben@/.test(mails[0]));
  await actRefresh(admin, { action: 'approveRows', id: 'shop', hashes: describe('shop').held.map(h => h.hash) });
  await idle();
  assert.deepEqual([change(), await see('eve@example.com'), await see('ben@example.com'), readInfo('shop').live !== live], [[], ['Lamp'], [], true]);
  assert.deepEqual(all('SELECT by, what FROM log ORDER BY rowid DESC LIMIT 2').map(l => `${l.by}: ${l.what}`), ['admin@example.com: Approved the new rows of Access in the report "Shop"', `admin@example.com: Approved commit ${approved} for the report "Shop"`]);
});

test('the columns that decide who sees what are found behind relationships, formulas and other tables', () => {
  const column = (name, dataType = 'string') => ({ name, dataType, sourceColumn: name }), of = (names, more = {}) => ({ calculated: false, expression: '', columns: names.map(name => ({ name, source: name, expression: more[name] })) });
  const names = { Access: ['Email', 'Region'], Region: ['Id', 'Name', 'People', 'Chief'], Shop: ['Shop', 'Region', 'City'], Product: ['Id', 'Price'], Sales: ['Shop', 'Product', 'Amount', 'Owner'], List: ['Name'], Calendar: ['Day'] };
  const formula = { Region: { Chief: 'LOOKUPVALUE(Access[Email], Access[Region], [Name])' }, Sales: { Owner: 'RELATED(Region[Chief])' } }, join = (name, fromTable, fromColumn, toTable, toColumn) => ({ name, fromTable, fromColumn, toTable, toColumn });
  const found = (table, filterExpression, change = {}) => {
    const sources = { tables: { ...Object.fromEntries(Object.entries(names).map(([t, columns]) => [t, of(columns, formula[t])])), List: { calculated: true, expression: 'DISTINCT(SELECTCOLUMNS(Access, "Name", Access[Region]))', columns: [{ name: 'Name', source: '[Name]' }] }, ...change } };
    const bim = { model: { tables: Object.entries(names).map(([name, columns]) => ({ name, columns: columns.map(c => column(c)) })), relationships: [join('a', 'Shop', 'Region', 'Region', 'Id'), join('b', 'Sales', 'Shop', 'Shop', 'Shop'), join('c', 'Sales', 'Product', 'Product', 'Id')], roles: [{ name: 'R', tablePermissions: [{ name: table, filterExpression }] }] } };
    return Object.fromEntries([...deciding(bim, sources)].map(([t, columns]) => [t, [...columns].sort()]).sort());
  };
  const way = { Region: ['Id', 'Name'], Shop: ['Region', 'Shop'] };
  assert.deepEqual(found('Region', '[Name] = "North"'), way);
  assert.deepEqual(found('Region', '[Name] = LOOKUPVALUE(Access[Region], Access[Email], USERPRINCIPALNAME())'), { Access: ['Email', 'Region'], ...way });
  assert.deepEqual(found('Region', 'IF(USERPRINCIPALNAME() <> "boss@example.com", FALSE(), [Name] IN VALUES(List[Name]))'), { Access: ['Region'], ...way });
  assert.deepEqual(found('Region', '[Chief] = USERPRINCIPALNAME()'), { Access: ['Email', 'Region'], ...way });
  assert.deepEqual(found('Sales', '[Owner] = USERPRINCIPALNAME()'), { Access: ['Email', 'Region'], ...way });
  assert.deepEqual(found('Sales', '[Shop] = "One"'), {}); // a row of sales says itself where it was sold
  assert.deepEqual(Object.keys(found('Region', 'NOT.A.FUNCTION([Name])')).length, 7); // what cannot be read lets nothing through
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

test('formulas made to take for ever are read at once, or wait for an administrator', () => {
  const quick = work => { const start = Date.now(), result = work(); assert.ok(Date.now() - start < 2000, `${work} took ${Date.now() - start} ms`); return result; };
  const behind = (expression, text = '[a]') => measuresBehind({ tables: [{ measures: [{ name: 'a', expression }] }] }, [text]), spaces = ' '.repeat(2e5);
  assert.deepEqual(quick(() => behind(`1${spaces}+ 2  \r\n + 3 \t\n`)), [['a', `1${spaces}+ 2\n + 3`]]);
  assert.notDeepEqual(quick(() => behind('1', '['.repeat(5e6))), quick(() => behind('1', '['.repeat(5e6))), 'a formula that is too long to compare is never the same as before');
});

test('a repository with very many projects is read at once', () => {
  const folder = path.join(home, 'many'), found = new Map(), put = (name, body = '') => { fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true }); fs.writeFileSync(path.join(folder, name), body); };
  for (let i = 0; i < 1500; i++) {
    put(`p${i}/A.Report/definition.pbir`, JSON.stringify({ datasetReference: { byPath: { path: '../a.SemanticModel' } } }));
    for (const f of ['A.Report/definition.pbir', 'A.SemanticModel/definition/model.tmdl', 'data/rows.csv', ...Array.from({ length: 17 }, (_, n) => `A.Report/definition/pages/${n}.json`)]) found.set(`p${i}/${f}`, 'x');
  }
  const start = Date.now(), { list, files: data } = projects(folder, found);
  assert.ok(Date.now() - start < 2000, `it took ${Date.now() - start} ms`);
  assert.deepEqual([list.length, list.filter(p => p.problem).length, new Set(list.map(p => p.design)).size, list[0].model, data.length], [1500, 0, 1500, 'p0/A.SemanticModel', 1500]);
  // One large model behind very many reports is as much work as many models.
  for (let i = 0; i < 1500; i++) { put(`q${i}.Report/definition.pbir`, JSON.stringify({ datasetReference: { byPath: { path: '../M.SemanticModel' } } })); found.set(`q${i}.Report/definition.pbir`, 'x'); found.set(`q${i}.Report/definition/pages/1.json`, 'x'); found.set(`M.SemanticModel/definition/tables/${i}.tmdl`, 'x'); }
  assert.throws(() => projects(folder, found), /too many projects/);
});

test('files with very long names are passed over at once', async () => {
  const long = Array.from({ length: 200 }, (_, i) => `x/${'a'.repeat(4000)}${i}`), start = Date.now();
  const { found } = await unpack(Readable.from([gzipSync(Buffer.concat([...long.flatMap(name => [pax(name), entry('cut', '1')]), pax('x/a/b.Report/definition.pbir'), entry('cut', '{}'), Buffer.alloc(1024)]))]), path.join(home, 'long'));
  assert.ok(Date.now() - start < 2000, `it took ${Date.now() - start} ms`);
  assert.deepEqual([...found.keys()], ['a/b.Report/definition.pbir']);
});

test('an archive that GitHub would not make is refused, and very deep folders are passed over', async () => {
  const read = (...parts) => unpack(Readable.from([gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]))]), path.join(home, 'odd')), odd = entry('x/a.csv', 'a\n1'), below = entry('x/b.csv', 'b\n1');
  odd.write('\x80\0\0\0\0\0\0\0\0\0\x02\0', 124, 'latin1'); // the other way to write a number, for sizes that no file here may have
  await assert.rejects(read(odd, below), 'a size that is no octal number');
  await assert.rejects(read(entry('pax', '99 comment=' + 'x'.repeat(1e5) + '\n', 'x'), below), 'a very long note about a file');
  await assert.rejects(unpack(Readable.from([gzipSync(below)]), path.join(home, 'odd')), /stopped halfway/, 'without its end');
  const deep = n => 'x/' + 'a/'.repeat(n) + 'b.csv';
  assert.deepEqual([...(await read(pax(deep(19)), entry('cut', '1'), pax(deep(20)), entry('cut', '1'))).found.keys()], [deep(19).slice(2)]);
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

test('rows that are typed into a project have a limit, and the website does not read them itself', async () => {
  const from = 'much/Much.', design = Object.fromEntries(Object.entries(report).map(([k, v]) => [k.replace('shop/Shop.', from), v.replace('Shop.SemanticModel', 'Much.SemanticModel')])), packed = deflateRawSync(`[${'[1],'.repeat(1.5e6)}[1]]`).toString('base64');
  const table = name => `table ${name}\n\n\tcolumn A\n\t\tdataType: string\n\t\tsourceColumn: A\n\n\tpartition ${name} = m\n\t\tmode: import\n\t\tsource = Table.FromRows(Json.Document(Binary.Decompress(Binary.FromText("${packed}", BinaryEncoding.Base64), Compression.Deflate)), type table [A = text])\n`;
  push({ ...design, [from + 'SemanticModel/definition/model.tmdl']: 'model Model\n\tculture: en-US\n', [from + 'SemanticModel/definition/tables/One.tmdl']: table('One'), [from + 'SemanticModel/definition/tables/Two.tmdl']: table('Two') });
  await look(null);
  let last = performance.now(), longest = 0;
  const clock = setInterval(() => { longest = Math.max(longest, performance.now() - last); last = performance.now(); }, 10);
  try { await act(admin, { action: 'publish', id, path: from + 'Report' }); await idle(); } finally { clearInterval(clock); }
  const p = listRepos()[0].projects.find(x => x.report === 'much');
  assert.match(p.last.problem, /typed into its tables are larger than 20 MB/); assert.ok(!p.live);
  assert.ok(longest < 500, `the website stood still for ${longest.toFixed()} ms`);
});

test('no process that reads somebody else\'s files gets the secret of the website', async () => {
  await assert.rejects(importReport(path.join(home, 'none.pbix'), 'None', 'none'));
  assert.deepEqual([...new Set(started.map(([script]) => script))].sort(), ['engine.mjs', 'extract.py', 'project.mjs', 'refresh.mjs', 'warm.mjs']);
  assert.deepEqual(started.filter(([, secret]) => secret), []);
});

test('disconnecting keeps the report', async () => {
  const { live } = readInfo('shop');
  await act(admin, { action: 'disconnect', id });
  assert.deepEqual([listRepos(), readInfo('shop').live, fs.existsSync(path.join(home, 'data', 'repos', id)), one("SELECT tables FROM refresh WHERE report = 'shop'").tables], [[], live, false, '{}']);
  assert.equal((await rows('Sales')).length, 3);
});

test('a path of someone else\'s computer finds its file in the repository', () => {
  const list = ['a/data/sales.csv', 'b/data/sales.csv', 'data/Product List.csv'];
  assert.deepEqual([inRepo(list, 'C:\\x\\b\\data\\Sales.csv'), inRepo(list, 'C:\\data\\sales.csv'), inRepo(list, 'https://raw.githubusercontent.com/me/shop/main/data/Product%20List.csv'), inRepo(list, 'none.csv')], ['b/data/sales.csv', null, 'data/Product List.csv', null]);
});
