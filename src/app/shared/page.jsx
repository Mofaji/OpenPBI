import { sharedWith } from '../../server/library.mjs';
import { requirePageSession } from '../../server/session.js';
import { Logo, ViewSwitch } from '../Chrome.jsx';
import { Reports } from '../Library.jsx';
import { Shell } from '../Shell.jsx';

export const metadata = { title: 'Shared with me' };

export default async function Shared() {
  const user = await requirePageSession(), reports = sharedWith(user);
  return (
    <Shell user={user} here="/shared">
      <div className="top"><h1>Shared with me</h1>{reports.length > 0 && <ViewSwitch />}</div>
      {reports.length ? <Reports reports={reports} from /> : <div className="empty"><Logo /><p>Reports that someone shares with {user.email} appear here.</p></div>}
    </Shell>);
}
