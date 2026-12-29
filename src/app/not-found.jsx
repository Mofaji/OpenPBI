import { session } from '../server/session.js';
import { Icon, Lost } from './Chrome.jsx';
import { Shell } from './Shell.jsx';

// The same page for a wrong address, a deleted report and one that is not shared: nobody learns which it is.
export default async function NotFound() {
  const user = await session();
  const text = <div className="empty missing"><Lost /><h1>This page is not here</h1>
    <p>{user ? <>It was moved or deleted, or it is not shared with {user.email}. If someone sent you the link, ask them to share it with this address.</> : 'It was moved or deleted, or you have to sign in to see it.'}</p>
    <div className="actions">{user ? <><a className="main" href="/"><Icon name="home" /> Go to Home</a><a className="main other" href="/shared"><Icon name="shared" /> Shared with me</a></> : <a className="main" href="/login">Sign in</a>}</div></div>;
  return user ? <Shell user={user}>{text}</Shell> : <main>{text}</main>;
}
