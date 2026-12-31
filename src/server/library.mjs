// Workspaces, folders, reports and sharing. Every function takes the signed-in person and checks what they may do.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { count, over } from './limits.mjs';
import { mailReady, sendMail, siteUrl } from './mail.mjs';
import { coverFile, getReport, importReport, readInfo, rolesOf, ROOT, UserError } from './reports.mjs';
import { all, brand, HOME, log, one, run } from './store.mjs';

const MONTH = 30 * 864e5, RANK = { viewer: 1, editor: 2 };
const best = roles => roles.filter(Boolean).sort((a, b) => RANK[b] - RANK[a])[0] ?? null;
const granted = (user, kind, target) => one('SELECT role FROM access WHERE kind = ? AND target = ? AND email = ?', kind, target, user.email)?.role;
const refuse = () => { throw new UserError('You do not have permission to do this.'); };

export const workspaceRole = (user, id) => user.admin ? 'editor' : granted(user, 'workspace', id) ?? null;
export function reportRole(user, id) {
  const row = one('SELECT workspace FROM report WHERE id = ? AND deleted IS NULL', id);
  return row ? best([workspaceRole(user, row.workspace), granted(user, 'report', id)]) : null;
}

// Reports that came in from the command line get a place, and reports deleted a month ago leave the disk.
function tidy() {
  if (!fs.existsSync(ROOT)) return;
  const known = new Set(all('SELECT id FROM report').map(r => r.id));
  for (const id of fs.readdirSync(ROOT)) if (!known.has(id)) { const info = readInfo(id); if (info) run('INSERT OR IGNORE INTO report VALUES (?, ?, NULL, ?, NULL)', id, HOME, info.name); }
  if (globalThis.__openpbiPurged) return;
  globalThis.__openpbiPurged = true; // once per start, when no report is open yet
  for (const { id } of all('SELECT id FROM report WHERE deleted < ?', Date.now() - MONTH)) {
    fs.rmSync(path.join(ROOT, id), { recursive: true, force: true });
    // Nothing may stay behind: a later report can get the same id.
    run('DELETE FROM report WHERE id = ?', id); run("DELETE FROM access WHERE kind = 'report' AND target = ?", id); run('DELETE FROM member WHERE report = ?', id); run('DELETE FROM opened WHERE report = ?', id); run('DELETE FROM refresh WHERE report = ?', id); run('DELETE FROM refreshed WHERE report = ?', id); run('DELETE FROM project WHERE report = ?', id); run('DELETE FROM held WHERE report = ?', id);
  }
}

// The picture shows all rows, so people who see only some of them do not get it.
const coverFor = (role, info) => !!role && (role === 'editor' || !rolesOf(info).length) && fs.existsSync(coverFile(info));
export const mayCover = (user, id) => { const role = reportRole(user, id), info = role && readInfo(id); return !!info && coverFor(role, info); };

// Whose browser may draw that picture, for what openFor gives: an editor, and not when a formula shows each person something else while everybody would get this one picture.
export const mayDraw = found => found?.role === 'editor' && !!found.report && (found.roles.length > 0 || !found.report.engine.personal);

const show = (user, row) => {
  const info = readInfo(row.id), role = reportRole(user, row.id), roles = info && rolesOf(info);
  return info && { id: row.id, name: row.name, workspace: row.workspace, workspaceName: row.workspaceName, folder: row.folder, version: Number(info.live.slice(1)), live: info.live, published: info.published, refreshed: info.refreshed ?? null, refreshable: role === 'editor' && !!one("SELECT 1 AS yes FROM refresh WHERE report = ? AND tables <> '{}'", row.id), admin: !!user.admin, roles, cover: coverFor(role, info), role, removable: workspaceRole(user, row.workspace) === 'editor', at: row.at };
};
const SELECT = 'SELECT r.*, w.name AS workspaceName FROM report r JOIN workspace w ON w.id = r.workspace WHERE r.deleted IS NULL';
const newest = (a, b) => b.published.localeCompare(a.published) || a.name.localeCompare(b.name);

export const workspaces = user => all('SELECT * FROM workspace ORDER BY id != ?, name COLLATE NOCASE', HOME).map(w => ({ ...w, role: workspaceRole(user, w.id) })).filter(w => w.role);
export function workspace(user, id) {
  tidy();
  const found = workspaces(user).find(w => w.id === id);
  return found && { ...found, folders: all('SELECT id, name FROM folder WHERE workspace = ? ORDER BY name COLLATE NOCASE', id), reports: all(`${SELECT} AND r.workspace = ?`, id).map(r => show(user, r)).filter(Boolean).sort(newest),
    deleted: found.role === 'editor' ? all('SELECT id, name, deleted FROM report WHERE workspace = ? AND deleted IS NOT NULL ORDER BY deleted DESC', id) : [] };
}
// Every report this person can open.
export const reportsForSettings = user => all(SELECT).map(r => show(user, r)).filter(r => r?.role).sort((a, b) => a.name.localeCompare(b.name));
export const sharedWith = user => all(`${SELECT} AND r.id IN (SELECT target FROM access WHERE kind = 'report' AND email = ?)`, user.email).map(r => show(user, r)).filter(Boolean).sort(newest);
export function recent(user, count = 8) {
  tidy();
  const opened = new Map(all('SELECT report, at FROM opened WHERE email = ?', user.email).map(r => [r.report, r.at]));
  return all(SELECT).filter(r => reportRole(user, r.id)).map(r => show(user, r)).filter(Boolean)
    .sort((a, b) => (opened.get(b.id) ?? 0) - (opened.get(a.id) ?? 0) || newest(a, b)).slice(0, count);
}

const named = (kind, id) => `the ${kind} "${one(`SELECT name FROM ${kind} WHERE id = ?`, id)?.name}"`;
const rolesIn = (id, email) => all('SELECT role FROM member WHERE report = ? AND email = ? ORDER BY role', id, email).map(r => r.role);

// The report itself, or null when this person may not open it. The two look the same to the browser.
// as: { roles, user } when someone who can edit wants to see what a person in those roles sees.
export async function openFor(user, id, as) {
  const role = typeof id === 'string' ? reportRole(user, id) : null, report = role && await getReport(id);
  if (!report) return null;
  // Who asks decides which rows every query gives. It comes from the session and our own database, never from the request.
  const roles = (report.engine.bim.model.roles ?? []).map(r => r.name);
  let who = { unrestricted: true, user: user.email };
  if (role !== 'editor' && roles.length) {
    const own = rolesIn(id, user.email).filter(r => roles.includes(r));
    if (!own.length) return { locked: true };
    who = { user: user.email, roles: own };
  }
  if (as) {
    if (role !== 'editor' || !as.roles.length || !as.roles.every(r => roles.includes(r))) return null;
    who = { user: as.user || user.email, roles: as.roles };
  }
  const row = one(`${SELECT} AND r.id = ?`, id);
  return { report: { ...report, who, by: user.email }, role, roles, name: row.name, removable: workspaceRole(user, row.workspace) === 'editor', workspace: workspaceRole(user, row.workspace) ? { id: row.workspace, name: row.workspaceName } : null, folder: row.folder && one('SELECT id, name FROM folder WHERE id = ?', row.folder) };
}
export const noteOpened = (user, id) => run('INSERT INTO opened VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET at = excluded.at', user.email, id, Date.now());

// The roles of the live version with their filters, as text.
const filters = id => { try { return JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, id, readInfo(id).live, 'model.json'), 'utf8')).model.roles ?? []); } catch { return null; } };
// File on disk -> new report, or the next version of the report with that name in the workspace.
export const publish = (user, file, name, where, tell) => inTurn(JSON.stringify([where.workspace, name.toLowerCase()]), async () => {
  const { id, known } = place(user, name, where), before = known && filters(id);
  try {
    const done = await importReport(file, name, id, { tell, needs: () => rolesInUse(id) });
    if (before && filters(id) !== before) log(user.email, `Changed the row-level security of the report "${name}" with a new file`);
    return done;
  } catch (e) {
    // Its place is free again, unless a project from GitHub took it meanwhile.
    if (!known && !readInfo(id) && !one('SELECT 1 AS yes FROM project WHERE report = ?', id)) run('DELETE FROM report WHERE id = ?', id);
    throw e;
  }
});
// Work with the same key runs one after the other, also when the one before it failed.
const turns = globalThis.__openpbiTurns ??= new Map();
export function inTurn(key, work) {
  const turn = (turns.get(key) ?? Promise.resolve()).then(work, work), done = () => { if (turns.get(key) === turn) turns.delete(key); };
  turns.set(key, turn);
  turn.then(done, done);
  return turn;
}
// The roles that a new version must have. Asked when it goes live, and a report that lost its place meanwhile never does: it would turn up in the first workspace.
export function rolesInUse(id) {
  if (!one('SELECT 1 AS yes FROM report WHERE id = ?', id)) throw new UserError('This report was removed meanwhile.');
  return all('SELECT DISTINCT role FROM member WHERE report = ?', id).map(r => r.role);
}
// The report with this name in a workspace, or room for a new one -> { id, known }
export function place(user, name, { workspace: target, folder }) {
  tidy();
  if (workspaceRole(user, target) !== 'editor' || !one('SELECT 1 AS yes FROM workspace WHERE id = ?', target)) refuse();
  if (folder && !one('SELECT 1 AS yes FROM folder WHERE id = ? AND workspace = ?', folder, target)) throw new UserError('This folder no longer exists.');
  const [known, another] = all('SELECT id FROM report WHERE workspace = ? AND deleted IS NULL AND name = ? COLLATE NOCASE', target, name);
  if (another) throw new UserError('There are two reports with this name in this workspace. Rename one of them first.');
  if (known) return { id: known.id, known: true };
  const slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '');
  if (!slug) throw new UserError('Give the file a name with letters or numbers.');
  const taken = one('SELECT 1 AS yes FROM report WHERE id = ?', slug) || fs.existsSync(path.join(ROOT, slug)), id = taken ? `${slug}-${crypto.randomBytes(3).toString('hex')}` : slug;
  run('INSERT INTO report VALUES (?, ?, ?, ?, NULL)', id, target, folder ?? null, name);
  return { id, known: false };
}

const Name = z.string().trim().min(1, 'Enter a name.').max(80, 'Use at most 80 characters.'), Id = z.string().max(80), Kind = z.enum(['workspace', 'report']);
const Email = z.string().trim().toLowerCase().pipe(z.email('This is not an email address.').max(200));
const isAdmin = user => user.admin, inWorkspace = (user, { id }) => workspaceRole(user, id) === 'editor', onReport = (user, { id }) => reportRole(user, id) === 'editor';
const inItsWorkspace = (user, { id }) => { const r = one('SELECT workspace FROM report WHERE id = ?', id); return !!r && workspaceRole(user, r.workspace) === 'editor'; };
const onFolder = (user, { id }) => { const f = one('SELECT workspace FROM folder WHERE id = ?', id); return !!f && workspaceRole(user, f.workspace) === 'editor'; };
const onTarget = (user, { kind, id }) => kind === 'workspace' ? inWorkspace(user, { id }) : onReport(user, { id });
// An upload goes to the report with its name, so a workspace has every name once.
const alone = (workspace, name, id) => { if (one('SELECT 1 AS yes FROM report WHERE workspace = ? AND deleted IS NULL AND name = ? COLLATE NOCASE AND id != ?', workspace, name, id)) throw new UserError('There is already a report with this name in this workspace.'); };
// Whoever lost a report because it moved, and gets it again later, starts without a role.
const forget = id => run("DELETE FROM member WHERE report = ? AND email NOT IN (SELECT a.email FROM access a JOIN report r ON r.id = ? WHERE a.target = CASE a.kind WHEN 'report' THEN r.id ELSE r.workspace END)", id, id);

// name -> [what the browser sends, who may do it, what happens]
const ACTIONS = {
  addWorkspace: [{ name: Name }, isAdmin, (_, { name }) => { const id = crypto.randomUUID(); run('INSERT INTO workspace VALUES (?, ?)', id, name); return { id }; }],
  renameWorkspace: [{ id: Id, name: Name }, isAdmin, (_, { id, name }) => { run('UPDATE workspace SET name = ? WHERE id = ?', name, id); }],
  removeWorkspace: [{ id: Id }, isAdmin, (user, { id }) => {
    if (id === HOME) throw new UserError('This workspace is always there. You can rename it.');
    if (one('SELECT 1 AS yes FROM report WHERE workspace = ? AND deleted IS NULL', id)) throw new UserError('Move or delete the reports in this workspace first.');
    const deleted = all('SELECT id FROM report WHERE workspace = ?', id);
    run('UPDATE report SET workspace = ?, folder = NULL WHERE workspace = ?', HOME, id);
    run("DELETE FROM access WHERE kind = 'workspace' AND target = ?", id);
    for (const r of deleted) forget(r.id);
    log(user.email, `Removed ${named('workspace', id)}`);
    run('DELETE FROM workspace WHERE id = ?', id);
  }],
  // ponytail: one level of folders. Add a parent column when someone needs folders inside folders.
  addFolder: [{ id: Id, name: Name }, inWorkspace, (_, { id, name }) => { const folder = crypto.randomUUID(); run('INSERT INTO folder VALUES (?, ?, ?)', folder, id, name); return { id: folder }; }],
  renameFolder: [{ id: Id, name: Name }, onFolder, (_, { id, name }) => { run('UPDATE folder SET name = ? WHERE id = ?', name, id); }],
  removeFolder: [{ id: Id }, onFolder, (_, { id }) => { run('DELETE FROM folder WHERE id = ?', id); }], // its reports move up to the workspace
  renameReport: [{ id: Id, name: Name }, onReport, (_, { id, name }) => { alone(one('SELECT workspace FROM report WHERE id = ?', id).workspace, name, id); run('UPDATE report SET name = ? WHERE id = ?', name, id); }],
  moveReport: [{ id: Id, workspace: Id, folder: Id.nullable() }, (user, { id, workspace }) => { const from = one('SELECT workspace FROM report WHERE id = ?', id)?.workspace; return !!from && workspaceRole(user, from) === 'editor' && workspaceRole(user, workspace) === 'editor'; }, (user, { id, workspace, folder }) => {
    if (!one('SELECT 1 AS yes FROM workspace WHERE id = ?', workspace) || (folder && !one('SELECT 1 AS yes FROM folder WHERE id = ? AND workspace = ?', folder, workspace))) throw new UserError('This place no longer exists.');
    const { workspace: from, name } = one('SELECT workspace, name FROM report WHERE id = ?', id);
    if (from !== workspace) { alone(workspace, name, id); log(user.email, `Moved ${named('report', id)} from ${named('workspace', from)} to ${named('workspace', workspace)}`); }
    run('UPDATE report SET workspace = ?, folder = ? WHERE id = ?', workspace, folder, id);
    forget(id);
  }],
  removeReport: [{ id: Id }, inItsWorkspace, (_, { id }) => { run('UPDATE report SET deleted = ? WHERE id = ?', Date.now(), id); }],
  restoreReport: [{ id: Id }, inItsWorkspace, (_, { id }) => { const { workspace, name } = one('SELECT workspace, name FROM report WHERE id = ?', id); alone(workspace, name, id); run('UPDATE report SET deleted = NULL WHERE id = ?', id); }],
  people: [{ kind: Kind, id: Id }, onTarget, (user, { kind, id }) => {
    const list = (kind, id) => all('SELECT a.email, a.role, u.name FROM access a LEFT JOIN user u ON u.email = a.email AND u.emailVerified = 1 WHERE a.kind = ? AND a.target = ? ORDER BY a.email', kind, id), above = kind === 'report' && one(`${SELECT} AND r.id = ?`, id);
    const secured = kind === 'report' ? [id] : all('SELECT id FROM report WHERE workspace = ? AND deleted IS NULL', id).map(r => r.id);
    return { rls: secured.some(r => { const info = readInfo(r); return info && rolesOf(info).length; }), people: list(kind, id), link: `${siteUrl()}/${kind === 'report' ? 'r' : 'w'}/${id}`, ...(above && { above: { id: above.workspace, name: above.workspaceName, manage: workspaceRole(user, above.workspace) === 'editor', count: list('workspace', above.workspace).length } }), admins: all("SELECT email, name FROM user WHERE role = 'admin' AND blocked = 0") };
  }],
  share: [{ kind: Kind, id: Id, email: Email, role: z.enum(['viewer', 'editor']) }, onTarget, async (user, { kind, id, email, role }) => {
    const before = granted({ email }, kind, id), fresh = !before;
    run('INSERT INTO access VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET role = excluded.role', kind, id, email, role);
    if (before !== role) log(user.email, `Shared ${named(kind, id)} with ${email} as ${role}`);
    if (!fresh || !mailReady()) return { mailed: false };
    // Nobody can use this server to send email after email to strangers.
    if (!user.admin && over('share ' + user.email, 50)) return { mailed: false, problem: 'The access is saved, but no email was sent: you already sent 50 emails today. Send the link yourself.' };
    count('share ' + user.email, 24 * 60);
    const name = one(`SELECT name FROM ${kind} WHERE id = ?`, id).name, account = one('SELECT 1 AS yes FROM user WHERE email = ? AND emailVerified = 1', email);
    try {
      await sendMail(email, `${user.name} shared "${name}" with you`, `${user.name} (${user.email}) gave you access to the ${kind} "${name}" in ${brand().name}.\n\nOpen it: ${siteUrl()}/${kind === 'report' ? 'r' : 'w'}/${id}\n\n${account ? 'Sign in with this email address.' : 'Sign up with this email address first. You will get a code to confirm it.'}`);
      return { mailed: true };
    } catch { return { mailed: false, problem: 'The access is saved, but the email could not be sent.' }; }
  }],
  unshare: [{ kind: Kind, id: Id, email: Email }, onTarget, (user, { kind, id, email }) => {
    if (run('DELETE FROM access WHERE kind = ? AND target = ? AND email = ?', kind, id, email)) log(user.email, `Stopped sharing ${named(kind, id)} with ${email}`);
    // Someone who gets access again later starts without a role.
    run(`DELETE FROM member WHERE email = ? AND report ${kind === 'report' ? '= ?' : 'IN (SELECT id FROM report WHERE workspace = ?)'}`, email, id);
  }],
  // Row-level security of one report: its roles, and everyone who can only view it.
  security: [{ id: Id }, onReport, async (user, { id }) => {
    const { engine } = await getReport(id), by = new Set([user.email]), quote = name => `'${name.replaceAll("'", "''")}'`, workspace = one('SELECT workspace FROM report WHERE id = ?', id).workspace;
    const roles = await Promise.all((engine.bim.model.roles ?? []).map(async ({ name, tablePermissions: filters }) => {
      let problem = null;
      // A filter that cannot be calculated gives errors instead of rows. Better to know before a viewer does.
      for (const f of filters) await engine.as({ user: 'nobody@example.com', roles: [name] }).query(`EVALUATE ROW("n", COUNTROWS(${quote(f.name)}))`, { by }).catch(e => { problem = `The filter on ${f.name} does not work here: ${e.message}`.slice(0, 300); });
      // A role that looks people up gives a blank for someone it does not know, and in DAX a blank equals the missing key of a row without a match.
      if (!problem && /USER(PRINCIPAL)?NAME/i.test(JSON.stringify(filters))) {
        const tables = engine.bim.model.tables.map(t => t.name), count = async who => (await engine.as(who).query(`EVALUATE ROW(${tables.map((t, i) => `"n${i}", COUNTROWS(${quote(t)})`).join(', ')})`, { by })).rows[0].map(n => Number(n ?? 0));
        try {
          const [stranger, everyone] = await Promise.all([count({ user: 'nobody@example.com', roles: [name] }), count({ unrestricted: true, user: 'nobody@example.com' })]), left = tables.filter((_, i) => stranger[i] && stranger[i] < everyone[i]);
          if (left.length) problem = `A person who is not in the table of people still sees some rows of ${left.join(', ')}. Usually these rows have no match in a related table. Correct the data, or the filter of the role.`;
        } catch { /* only a hint */ }
      }
      return { name, filters: filters.map(f => ({ table: f.name, dax: [f.filterExpression].flat().join('\n').trim() })), problem };
    }));
    const people = all("SELECT DISTINCT a.email, u.name, u.role = 'admin' AS admin FROM access a LEFT JOIN user u ON u.email = a.email AND u.emailVerified = 1 WHERE (a.kind = 'report' AND a.target = ?) OR (a.kind = 'workspace' AND a.target = ?) ORDER BY a.email", id, workspace);
    return { roles, people: people.filter(p => reportRole({ email: p.email, admin: !!p.admin }, id) === 'viewer').map(({ email, name }) => ({ email, name, roles: rolesIn(id, email) })) };
  }],
  setRoles: [{ id: Id, email: Email, roles: z.array(z.string().max(300)).max(200) }, onReport, (user, { id, email, roles }) => {
    const known = rolesOf(readInfo(id));
    if (!roles.every(r => known.includes(r))) throw new UserError('This role no longer exists. Open the list again.');
    if (String(rolesIn(id, email)) !== String([...new Set(roles)].sort())) log(user.email, `Set the roles of ${email} in ${named('report', id)} to ${roles.join(', ') || 'none'}`);
    run('DELETE FROM member WHERE report = ? AND email = ?', id, email);
    for (const role of new Set(roles)) run('INSERT INTO member VALUES (?, ?, ?)', id, role, email);
  }],
};
const SHAPES = Object.fromEntries(Object.entries(ACTIONS).map(([k, [shape]]) => [k, z.object(shape).strict()]));

export async function act(user, { action, ...input }) {
  if (!Object.hasOwn(ACTIONS, action)) throw new UserError('Bad request.');
  const body = SHAPES[action].safeParse(input), [, allowed, work] = ACTIONS[action];
  if (!body.success) throw new UserError(body.error.issues[0].message);
  if (!allowed(user, body.data)) refuse();
  return (await work(user, body.data)) ?? {};
}
