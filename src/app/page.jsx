import { recent, workspace, workspaces } from '../server/library.mjs';
import { requirePageSession } from '../server/session.js';
import { Icon, Logo, ViewSwitch } from './Chrome.jsx';
import { Reports } from './Library.jsx';
import { Shell } from './Shell.jsx';

export default async function Home() {
  const user = await requirePageSession(), reports = recent(user), places = workspaces(user);
  return (
    <Shell user={user} here="/">
      <div className="top"><h1>Home</h1>{(reports.length > 0 || places.length > 0) && <ViewSwitch />}</div>
      {reports.length > 0 && <><h2>Recent reports</h2><Reports reports={reports} from /></>}
      {places.length > 0 && <><h2>Workspaces</h2><ul className="folders">{places.map(w => <li key={w.id}><a href={`/w/${w.id}`}><Icon name="workspace" /><span><b>{w.name}</b>{(n => n === 1 ? '1 report' : `${n} reports`)(workspace(user, w.id).reports.length)}</span></a></li>)}</ul></>}
      {!reports.length && !places.length && <div className="empty"><Logo /><p>Nobody has shared a report with {user.email} yet. Ask the person who invited you to share it with this address.</p></div>}
    </Shell>);
}
