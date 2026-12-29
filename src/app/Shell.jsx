import { workspaces } from '../server/library.mjs';
import { Brand, Icon, ShowCurrent, ThemeSwitch } from './Chrome.jsx';
import { Account, AddWorkspace } from './Library.jsx';

const Item = ({ href, icon, on, children }) => <a href={href} aria-current={on ? 'page' : undefined}><Icon name={icon} /><span>{children}</span></a>;

// The frame around every screen except sign-in and an open report. here: the address of the open screen.
export function Shell({ user, here, children }) {
  return (
    <div className="shell">
      <header className="bar"><Brand /><ThemeSwitch /><Account name={user.name} email={user.email} /></header>
      <nav className="rail" aria-label="Main">
        <Item href="/" icon="home" on={here === '/'}>Home</Item>
        <Item href="/shared" icon="shared" on={here === '/shared'}>Shared with me</Item>
        <h2>Workspaces{user.admin && <AddWorkspace />}</h2>
        {workspaces(user).map(w => <Item key={w.id} href={`/w/${w.id}`} icon="workspace" on={here === `/w/${w.id}`}>{w.name}</Item>)}
        <div className="end">
          {user.admin && <Item href="/settings/people" icon="admin" on={here === 'admin'}>Admin</Item>}
          <Item href="/settings/profile" icon="settings" on={here === 'settings'}>Settings</Item>
        </div>
      </nav>
      <main>{children}</main><ShowCurrent />
    </div>);
}
