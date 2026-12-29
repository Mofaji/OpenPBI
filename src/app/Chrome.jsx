'use client';
import { createContext, useContext, useEffect, useState } from 'react';

// { name, own, logo }: what the administrator chose. Without a choice, OpenPBI's own name and logo.
const BrandContext = createContext({ name: 'OpenPBI' });
export const BrandProvider = ({ brand, children }) => <BrandContext value={brand}>{children}</BrandContext>;

// A power button with half-closed eyes, a crooked smile and one arm waving hello.
const Face = props => (
  <svg viewBox="0 0 32 32" fill="none" strokeWidth="3" strokeLinecap="round" aria-hidden {...props}>
    <path className="face" stroke="currentColor" d="M10.6 9.2a11 11 0 1 0 10.8 0" />
    <path className="arm" stroke="var(--wave)" d="M16 11 18.8 2.6" />
    <path fill="currentColor" d="M8.8 17h5.4a2.7 2.7 0 0 1-5.4 0Zm9 0h5.4a2.7 2.7 0 0 1-5.4 0Z" />
    <path stroke="currentColor" strokeWidth="1.9" d="M12.6 24.2c2.6.7 5.2.1 7-1.9" />
  </svg>);

export function Logo() {
  const { logo } = useContext(BrandContext);
  return logo ? <img className="logo" src={logo} alt="" /> : <Face />;
}
export const OurLogo = Face; // stays the same whatever the administrator chose
export const OurName = () => <span className="wordmark">Open<b>PBI</b><sup>™</sup></span>;
export function Name() {
  const { name, own } = useContext(BrandContext);
  return own ? <span className="wordmark"><b>{name}</b></span> : <OurName />;
}

export const Brand = ({ small }) => <a className="brand" href="/" aria-label={small ? 'Home' : undefined} title={small ? 'Home' : undefined}><Logo />{!small && <Name />}</a>;

const ICONS = {
  home: 'M3 9.2 10 3l7 6.2V17h-4.6v-4.6H7.6V17H3z', shared: 'M7.5 9.3a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2ZM2.6 16.2c.3-2.8 2.2-4.4 4.9-4.4s4.6 1.6 4.9 4.4M13 4.4a2.5 2.5 0 0 1 0 4.7M14.4 12.1c1.7.5 2.8 1.9 3 4.1',
  workspace: 'M3 6.2h14V16H3zM7.2 6.2V4h5.6v2.2M3 10.4h14', folder: 'M2.8 5h5l1.6 2h7.8v8.8H2.8z', plus: 'M10 4v12M4 10h12', settings: 'M3 6h8M15 6h2M3 14h2M9 14h8M13 4v4M7 12v4', admin: 'M10 2.8 16 5v4.6c0 3.6-2.4 6.2-6 7.6-3.6-1.4-6-4-6-7.6V5zM7.4 9.9l1.9 1.9 3.4-3.6',
  share: 'M8.3 11.6 14 14.4M14 5.6 8.3 8.4M6 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM15.8 6.8a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2ZM15.8 17.4a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2Z', more: 'M5 10h.01M10 10h.01M15 10h.01', down: 'm5.5 8 4.5 4.5L14.5 8', link: 'M8.4 11.6l3.2-3.2M9 6.2l1.8-1.8a3.4 3.4 0 0 1 4.8 4.8L13.8 11M11 13.8l-1.8 1.8a3.4 3.4 0 0 1-4.8-4.8L6.2 9', full: 'M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5', small: 'M8 3v5H3M12 3v5h5M8 17v-5H3M12 17v-5h5', minus: 'M4 10h12', check: 'm4.5 10.5 3.6 3.6 7.4-8', file: 'M5 2.8h6.4L15 6.4v10.8H5zM11.2 2.8v3.8H15', branch: 'M6 6.8v6.4M6 6.8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6 17.2a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM14 8.8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM14 8.8c0 2.6-3 3.4-8 4.4', close: 'M5 5l10 10M15 5 5 15',
};
export const Icon = ({ name }) => <svg className={name === 'more' ? 'glyph dots' : 'glyph'} viewBox="0 0 20 20" aria-hidden><path d={ICONS[name]} /></svg>;

// A moment on the clock of the person who looks. The server does not know that clock, so the browser writes it again.
const DAY = { day: 'numeric', month: 'short', year: 'numeric' }, CLOCK = { hour: '2-digit', minute: '2-digit' }, SHAPES = { day: DAY, clock: CLOCK, both: { ...DAY, year: undefined, ...CLOCK }, full: { ...DAY, ...CLOCK } };
function useLocal(time, as) {
  const write = timeZone => new Date(time).toLocaleString('en-GB', { ...SHAPES[as], timeZone }), [text, setText] = useState(() => write('UTC'));
  useEffect(() => { setText(write()); }, [time]);
  return text;
}
export const When = ({ time, as = 'both' }) => <time dateTime={new Date(time).toISOString()}>{useLocal(time, as)}</time>;

// The round date stamp of a post office, with its wavy lines.
export function Postmark({ time }) {
  const lines = useLocal(time, 'day').toUpperCase().split(/ (?=\d+$)/);
  return <svg className="postmark" viewBox="0 0 132 64" fill="none" stroke="currentColor" aria-hidden>
    <circle cx="32" cy="32" r="30" strokeWidth="2" /><circle cx="32" cy="32" r="25.5" />
    {lines.map((text, i) => <text key={i} x="32" y={36.2 + (i - (lines.length - 1) / 2) * 13} textAnchor="middle" stroke="none" fill="currentColor">{text}</text>)}
    {[14, 26, 38, 50].map(y => <path key={y} strokeWidth="2" d={`M${y === 14 || y === 50 ? 58 : 63} ${y}q6-6 12 0t12 0 12 0 12 0 12 0 6-3`} />)}
  </svg>;
}

// On a phone the menus are rows that scroll. Brings the open entry of each into view.
export function ShowCurrent() {
  useEffect(() => { for (const a of document.querySelectorAll('.shell nav [aria-current]')) { const nav = a.closest('nav'), n = nav.getBoundingClientRect(), b = a.getBoundingClientRect(); nav.scrollLeft += b.left + b.width / 2 - n.left - n.width / 2; } }, []);
  return null;
}

const THEMES = [
  ['light', 'Light', 'M10 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM10 1.8v1.7M10 16.5v1.7M1.8 10h1.7M16.5 10h1.7M4.2 4.2l1.2 1.2M14.6 14.6l1.2 1.2M4.2 15.8l1.2-1.2M14.6 5.4l1.2-1.2'],
  ['dark', 'Dark', 'M16.8 11.9A7 7 0 0 1 8.1 3.2a7 7 0 1 0 8.7 8.7Z'],
  ['system', 'Same as this device', 'M2.8 4h14.4v9.5H2.8zM7 17h6M10 13.5V17'],
];

const VIEWS = [
  ['stamps', 'Stamps', 'M3 3.5h5.5V9H3zM11.5 3.5H17V9h-5.5zM3 11.5h5.5V17H3zM11.5 11.5H17V17h-5.5z'],
  ['list', 'List', 'M3 5h.01M7 5h10M3 10h.01M7 10h10M3 15h.01M7 15h10'],
];

// One of a few looks. The choice is a cookie and an attribute of <html>, so the server already sends the page the right way.
function Switch({ of, legend, options }) {
  const [now, setNow] = useState();
  useEffect(() => setNow(document.documentElement.dataset[of]), []);
  function choose(next) {
    document.documentElement.dataset[of] = next;
    document.cookie = `${of}=${next}; path=/; max-age=31536000; samesite=lax`;
    setNow(next);
  }
  return (
    <fieldset className="themes"><legend>{legend}</legend>
      {options.map(([id, name, d]) => <label key={id} title={name}><input type="radio" name={of} aria-label={name} checked={now === id} onChange={() => choose(id)} /><svg viewBox="0 0 20 20" aria-hidden><path d={d} /></svg></label>)}
    </fieldset>);
}
export const ThemeSwitch = () => <Switch of="theme" legend="Colours of OpenPBI" options={THEMES} />;
export const ViewSwitch = () => <Switch of="view" legend="Show reports as" options={VIEWS} />;

// 404, with the face as its zero. An installation with its own logo gets a plain zero.
export const Lost = () => <p className="lost" aria-hidden>4{useContext(BrandContext).logo ? '0' : <Face />}4</p>;
