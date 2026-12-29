import { notFound } from 'next/navigation';
import { workspace, workspaces } from '../../../server/library.mjs';
import { requirePageSession } from '../../../server/session.js';
import { Workspace } from '../../Library.jsx';
import { Shell } from '../../Shell.jsx';

export default async function Page({ params, searchParams }) {
  const user = await requirePageSession(), found = workspace(user, (await params).id), { folder: open, access } = await searchParams;
  const folder = found?.folders.find(f => f.id === open);
  if (!found || (open && !folder)) notFound();
  const places = workspaces(user).filter(w => w.role === 'editor').flatMap(w => [[`${w.id}/`, w.name], ...workspace(user, w.id).folders.map(f => [`${w.id}/${f.id}`, `${w.name} / ${f.name}`])]);
  return <Shell user={user} here={`/w/${found.id}`}><Workspace key={found.id + (folder?.id ?? '')} workspace={found} folder={folder} places={places} access={access !== undefined} /></Shell>;
}
