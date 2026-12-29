'use client';
import { Brand, Icon, ThemeSwitch } from './Chrome.jsx';

// Any page that fails on the server or in the browser, such as a report that does not open. The number stands next to the reason in the log of the server.
export default function Failed({ error, retry }) {
  return <>
    <title>This page did not open</title>
    <header className="bar failed"><Brand /><ThemeSwitch /></header>
    <main><div className="empty missing" role="alert"><h1>This page did not open</h1>
      <p>Something went wrong on our side. Try again in a moment. If it stays like this, tell the person who runs this website{error?.digest ? <> and give them this number: <b>{error.digest}</b></> : ''}.</p>
      <div className="actions"><button type="button" className="main" onClick={() => retry()}>Try again</button><a className="main other" href="/"><Icon name="home" /> Go to Home</a></div></div></main>
  </>;
}
