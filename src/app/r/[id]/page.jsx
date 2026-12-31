import { notFound } from 'next/navigation';
import { after } from 'next/server';
import { mayDraw, noteOpened, openFor } from '../../../server/library.mjs';
import { afterSent } from '../../../server/limits.mjs';
import { requirePageSession } from '../../../server/session.js';
import { Logo } from '../../Chrome.jsx';
import { Shell } from '../../Shell.jsx';
import Report from './Report.jsx';

export async function generateMetadata({ params }) {
  return { title: (await openFor(await requirePageSession(), (await params).id))?.name };
}

export default async function Page({ params }) {
  const user = await requirePageSession(), found = await openFor(user, (await params).id);
  if (!found) notFound();
  if (found.locked) return <Shell user={user}><div className="empty"><Logo /><p>This report shows each person their own rows, and nobody has chosen yet which ones are yours. Ask the person who shared it to put you in a role.</p></div></Shell>;
  const { report, role, roles, name, workspace, folder, removable } = found;
  noteOpened(user, report.id);
  await afterSent(user.email, after); // the design goes into the page, and it can have 30 MB
  const place = workspace ? [[`/w/${workspace.id}`, workspace.name], ...(folder ? [[`/w/${workspace.id}?folder=${folder.id}`, folder.name]] : [])] : [['/shared', 'Shared with me']];
  return <Report id={report.id} name={name} cover={report.cover() || !mayDraw(found)} refreshed={report.refreshed} published={report.published} definition={report.browser} place={place} edit={role === 'editor'} removable={removable} roles={role === 'editor' ? roles : []} />;
}
