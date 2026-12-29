'use client';
import Failed from './error.jsx';
import './globals.css';

// When the frame around every page fails, such as when the database cannot be read. It replaces the whole document, so it finds the chosen colours by itself.
export default function Broken(props) {
  const theme = typeof document === 'undefined' ? null : /(?:^|; )theme=(light|dark)/.exec(document.cookie)?.[1];
  return <html lang="en" data-theme={theme ?? 'system'} suppressHydrationWarning><body><Failed {...props} /></body></html>;
}
