// The files of a PBIP project that a report needs, as paths inside the project folder.
export const PROJECT_FILE = /^[^/]+\/(definition\.pbir|definition\/.+|(?:StaticResources|CustomVisuals)\/.+|\.pbi\/cache\.abf)$/;

export const MAX_UPLOAD = 100 * 2 ** 20;

// Sends a report and tells how far it is: tell({ text, percent }). Sending is the first 40 percent, reading it on the server the rest.
// fetch cannot tell how much was sent, so this is the older XMLHttpRequest.
export const upload = (url, body, tell) => new Promise((done, fail) => {
  const request = new XMLHttpRequest(), stop = message => fail(new Error(message)), lost = () => stop('The connection was lost. Look in the workspace whether the report arrived, and try again if not.');
  const lines = () => (request.status === 200 ? request.responseText : '').split('\n').slice(0, -1).map(line => JSON.parse(line));
  request.open('POST', url);
  request.upload.onprogress = e => tell({ text: 'Uploading', percent: 40 * e.loaded / e.total });
  request.onprogress = () => { const last = lines().at(-1); if (last?.text) tell({ text: last.text, percent: 40 + 0.6 * last.percent }); };
  request.onerror = lost;
  request.onload = () => {
    if (request.status === 401) location.href = '/login';
    if (request.status !== 200) { let said; try { said = JSON.parse(request.responseText).error; } catch { /* not ours */ } return stop(said ?? 'Something went wrong. Try again.'); }
    const last = lines().at(-1);
    if (last?.id) done(last); else if (last?.error) stop(last.error); else lost();
  };
  request.send(body);
});

// POST to our own API. Returns the JSON, or throws an Error with a message for the user.
export async function post(url, body, options) {
  const response = await fetch(url, { method: 'POST', ...(body instanceof Blob || body instanceof FormData ? { body } : { body: JSON.stringify(body ?? {}), headers: { 'Content-Type': 'application/json' } }), ...options });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && !url.startsWith('/api/auth/')) location.href = '/login';
  if (!response.ok) throw Object.assign(new Error(data.error ?? data.message ?? 'Something went wrong. Try again.'), { code: data.code });
  return data;
}
