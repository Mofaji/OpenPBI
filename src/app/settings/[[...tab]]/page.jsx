import { notFound, redirect } from 'next/navigation';
import { version } from '../../../../package.json';
import { reportsForSettings, workspaces } from '../../../server/library.mjs';
import { codes, mailReady, siteUrl } from '../../../server/mail.mjs';
import { requirePageSession } from '../../../server/session.js';
import { all, brand, setting, signUpRule } from '../../../server/store.mjs';
import { OurLogo, OurName, When } from '../../Chrome.jsx';
import { Shell } from '../../Shell.jsx';
import { KINDS } from '../../../engine/sources.mjs';
import { listRepos, repoSources } from '../../../server/github.mjs';
import { describe, explained, listSources } from '../../../server/refresh.mjs';
import { Appearance, Devices, Password, People, Profile, Roles, SignUp, Theme } from './Forms.jsx';
import { Repositories } from './Github.jsx';
import { Mail } from './Mail.jsx';
import { Connections, Setup } from './Refresh.jsx';

export const metadata = { title: 'Settings' };

const day = time => new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// "Edge on Windows" from the text a browser sends about itself.
const device = (agent = '') => `${/Edg/.test(agent) ? 'Edge' : /OPR/.test(agent) ? 'Opera' : /Firefox/.test(agent) ? 'Firefox' : /Chrome/.test(agent) ? 'Chrome' : /Safari/.test(agent) ? 'Safari' : 'A browser'}${(system => system ? ` on ${system}` : '')(/Android|iPhone|iPad|Windows|Mac|Linux/.exec(agent)?.[0])}`;
const kinds = Object.fromEntries(Object.entries(KINDS).map(([id, { name, hint, port, unchecked }]) => [id, { name, hint, port, unchecked }]));
const EVERY = { never: () => 'By hand', hour: () => 'Every hour', day: at => `Every day at ${at}` };
const Checks = ({ list }) => <ul className="checks">{list.map(([ok, title, text]) => <li key={title} data-ok={ok}><b>{title}</b><span className="state">{ok ? 'Done' : 'To do'}</span><p>{text}</p></li>)}</ul>;

// address -> [name, only for administrators, content]
const TABS = {
  profile: ['Profile', false, user => <Profile name={user.name} email={user.email} role={user.admin ? 'Administrator' : 'Member'} />],
  security: ['Password and devices', false, user => <><Password email={user.email} /><Devices list={all('SELECT id, userAgent, createdAt FROM session WHERE userId = ? AND expiresAt > ? ORDER BY createdAt DESC', user.id, new Date().toISOString()).map(s => ({ id: s.id, name: device(s.userAgent), since: day(s.createdAt), here: s.id === user.session }))} /></>],
  people: ['People', true, user => <><p className="lead">Everyone with an account. Administrators can open and change everything. Members see what is shared with them.</p>
    <People me={user.id} list={all('SELECT id, name, email, role, blocked, emailVerified, createdAt FROM user ORDER BY name COLLATE NOCASE').map(u => ({ ...u, createdAt: day(u.createdAt), places: all('SELECT 1 AS yes FROM access WHERE email = ?', u.email).length }))} /></>],
  // ponytail: the newest 500 entries on one page. Add older pages when somebody needs them.
  log: ['Log', true, () => { const list = all('SELECT * FROM log ORDER BY at DESC, rowid DESC LIMIT 500'); return <><p className="lead">Who shared a report or a workspace, who got which role, and who approved a change from GitHub. Entries are kept for a year.</p>
    {list.length ? <div className="wide"><table className="list stack log"><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th></tr></thead><tbody>{list.map((l, i) => <tr key={i}><td><When time={l.at} as="full" /></td><td>{l.by}</td><td>{l.what}</td></tr>)}</tbody></table></div> : <p>Nothing yet.</p>}</>; }],
  email: ['Sign-up and email', true, user => { const { host = '', port = 587, user: name = '', from = '', password } = setting('smtp') ?? {}; return <><SignUp rule={signUpRule()} /><Mail smtp={{ host, port, user: name, from, saved: !!password }} ready={mailReady()} codes={codes()} email={user.email} /></>; }],
  brand: ['Logo and name', true, () => <Appearance {...brand()} />],
  theme: ['Theme', true, () => <Theme color={brand().color} />],
  refresh: ['Data refresh', true, async (user, id) => {
    if (id) {
      const report = await explained(id);
      if (!report) notFound();
      return <><p><a href="/settings/refresh">All reports</a></p><h2 className="name">{report.name}</h2>{report.old ? <p>Import the file of this report again under the same name first. It came in before data refresh was built, and OpenPBI has to read once where its tables come from.</p> : <Setup report={report} kinds={kinds} sources={[...listSources(), ...repoSources().map(({ id, name, kind }) => ({ id, name, kind, repo: true, config: {} }))]} />}</>;
    }
    const list = reportsForSettings(user).map(r => describe(r.id)).filter(Boolean);
    return <><p className="lead">Load new rows into a report without Power BI Desktop. The relationships and formulas come from the file, the rows from your database or files.</p>
      <h2>Connections</h2><Connections kinds={kinds} list={listSources()} />
      <h2>Reports</h2><div className="wide"><table className="list stack"><thead><tr><th scope="col">Report</th><th scope="col">Refresh</th><th scope="col">Last time</th><th scope="col"><span className="unseen">Set up</span></th></tr></thead><tbody>{list.map(r => { const [last] = r.history, n = r.tables.filter(t => t.source).length; return <tr key={r.id}><td><a href={`/r/${r.id}`}>{r.name}</a></td><td>{n ? `${EVERY[r.every](r.at)}, ${n === 1 ? '1 table' : `${n} tables`}` : <span className="state">Not set up</span>}</td><td data-label={r.run || last ? 'Last time:' : undefined}>{r.run ? 'Running' : last ? <><When time={last.at} />{last.problem && <> <span className="tag">Failed</span></>}</> : ''}{r.held.length > 0 && <> <span className="tag">Rows wait for you</span></>}</td><td><a href={`/settings/refresh/${r.id}`} aria-label={`Set up ${r.name}`}>{n ? 'Change' : 'Set up'}</a></td></tr>; })}</tbody></table></div>
      <h2>How it works</h2><ol><li>The new rows go into a copy. People see them only when every table loaded and every calculated column is done. If something fails, the old rows stay.</li><li>Calculated tables and columns are calculated again. For a report that came as a file, OpenPBI first checks that it gets the values Desktop saved there, and refuses if not. Measures are not part of this check.</li><li>Importing the file again shows the rows of the file until the next refresh.</li></ol></>;
  }],
  rows: ['Row-level security', true, user => { const list = reportsForSettings(user).filter(r => r.roles.length); return <><p className="lead">Roles you make in Power BI Desktop (Modeling, Manage roles) decide which rows a person sees. Here you choose who is in which role.</p>
    <h2>Reports with roles</h2>{list.length ? <Roles list={list.map(({ id, name, roles }) => ({ id, name, roles }))} /> : <p>None of the reports has roles. Make them in Desktop, save, and import the file again.</p>}
    <h2>How it works</h2><ol><li>Someone who can only view a report with roles sees nothing until they are in a role.</li><li>People who can edit it, and administrators, see all rows. They can check a role with View as, above the report.</li><li>USERPRINCIPALNAME() and USERNAME() give the email address the person signed in with.</li><li>A new version of the file is refused when a role that people are in is missing from it.</li></ol></>; }],
  github: ['GitHub', true, user => <><p className="lead">Push a PBIP project or new data files to GitHub, and the report here updates itself.</p>
    <Repositories list={listRepos()} workspaces={workspaces(user).map(({ id, name }) => ({ id, name }))} web={process.env.GITHUB_WEB ?? 'https://github.com'} />
    <h2>How it works</h2><ol><li>OpenPBI looks for a new commit every 5 minutes while the website runs. A version that cannot be read or opened is not published, and the old one stays.</li><li>Rows come from CSV, Excel or Parquet files in the repository, from a connection under Data refresh, or from the saved data of Desktop (cache.abf) when you commit it. A table without any of these keeps the rows of the version before.</li><li>A commit waits for an administrator when it brings a new query for a saved connection, or when it changes the row-level security of a report. New rows wait when a role uses them to decide who sees what, such as a list of email addresses and regions. All other rows go on.</li><li>Protect the branch on GitHub too: whoever can push to it can change what the report shows.</li><li>To go back to an older version, revert the commit on GitHub.</li></ol></>],
  hosting: ['Hosting', true, () => { const url = siteUrl(), open = url.startsWith('https://'); return <><p className="lead">This copy runs at <b>{url}</b>{open ? '.' : ', which only this computer can open.'} Before other people use it:</p><Checks list={[
    [open, 'Public address with https', 'Set PUBLIC_URL to the address people will type. Links in emails and the sign-in cookie use it.'],
    [mailReady(), 'Email service', 'Sends the codes for sign-up and new passwords. Without it, an administrator passes them on. Set it up under Sign-up and email.'],
    [signUpRule() === 'invited', 'Sign-up by invitation', 'On a public address, let only people you shared something with make an account.'],
    [false, 'A server that stays on', 'Use a computer or small server that is always on. README.md explains the Docker setup, with Nginx for https.'],
    [false, 'Backup', 'Nothing makes backups by itself. Run npm run backup every day and keep a copy on another computer. README.md has the commands for Docker.'],
  ]} /></>; }],
  about: ['About', false, () => <div className="about"><OurLogo /><h2><OurName /></h2><p className="lead">Publish Power BI reports on your own server, and let people open them without a Power BI licence.</p>
    <dl><dt>Version</dt><dd>{version}</dd><dt>Made by</dt><dd>Faizaan Fareed</dd><dt>Source code</dt><dd><a href="https://github.com/Mofaji/OpenPBI" target="_blank" rel="noopener">github.com/Mofaji/OpenPBI</a></dd><dt>Licence</dt><dd><a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener">AGPL-3.0 or later</a></dd><dt>Website</dt><dd><a href="https://faizaan.me" target="_blank" rel="noopener">faizaan.me</a></dd><dt>Contact</dt><dd><a href="mailto:contact@faizaan.me">contact@faizaan.me</a></dd></dl>
    <p className="hint">Copyright © 2026 Faizaan Fareed. OpenPBI is an independent project. It is not made, approved or supported by Microsoft. Power BI is a trademark of the Microsoft group of companies.</p></div>],
};

export default async function Settings({ params }) {
  const user = await requirePageSession(), [tab, more] = (await params).tab ?? [];
  if (!tab) redirect('/settings/profile');
  if ((more && tab !== 'refresh') || !Object.hasOwn(TABS, tab) || (TABS[tab][1] && !user.admin)) notFound();
  const link = id => <a key={id} href={`/settings/${id}`} aria-current={id === tab ? 'page' : undefined}>{TABS[id][0]}</a>, ids = Object.keys(TABS);
  return (
    <Shell user={user} here={TABS[tab][1] ? 'admin' : 'settings'}>
      <div className="settings">
        <nav aria-label="Settings"><h2>You</h2>{ids.filter(id => !TABS[id][1] && id !== 'about').map(link)}{user.admin && <><h2>Administrator</h2>{ids.filter(id => TABS[id][1]).map(link)}</>}<h2>OpenPBI</h2>{link('about')}</nav>
        <section><h1>{TABS[tab][0]}</h1>{await TABS[tab][2](user, more)}</section>
      </div>
    </Shell>);
}
