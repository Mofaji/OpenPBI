// Reads what a browser sends, up to a limit. The size is counted while it comes in, because a request does not have to say how large it is.
import { holding, pause } from './limits.mjs';
import { UserError } from './reports.mjs';

// -> a Response, so .json(), .arrayBuffer() and .formData() work as usual. They fail with a UserError when it is too much.
export function bodyOf(request, max, say = 'This is too large.') {
  const stop = () => Object.assign(new UserError(say), { status: 413 }), type = request.headers.get('content-type');
  if (Number(request.headers.get('content-length')) > max) throw stop();
  let size = 0;
  const limit = new TransformStream({ transform(chunk, out) { if ((size += chunk.byteLength) > max) throw stop(); out.enqueue(chunk); } });
  return new Response(request.body?.pipeThrough(limit), { headers: type ? { 'Content-Type': type } : {} });
}

// The files in a form: [name, bytes] of each. The built-in reader of forms has no limit for the number of files or the length of what stands before them, and the website stands still while it works.
export async function filesOf(request, max, say, most = 20_000) {
  const all = Buffer.from(await bodyOf(request, max, say).arrayBuffer()), files = [];
  // A line with this mark stands before each file and at the end. Then come some lines about the file, an empty line and its bytes.
  const mark = /\bboundary="?([\w'()+,./:=?-]{1,70})/.exec(request.headers.get('content-type'))?.[1], line = Buffer.from(`\r\n--${mark}`), after = at => all.toString('latin1', at, at + 2);
  let at = mark && all.indexOf(line.subarray(2)) === 0 ? line.length - 2 : all.length;
  while (after(at) === '\r\n') {
    const about = all.subarray(at, at + 4096), start = about.indexOf('\r\n\r\n'), name = /\bname="([^"]+)"/.exec(about.toString('utf8', 0, Math.max(0, start)))?.[1], end = name ? all.indexOf(line, at + start + 4) : -1;
    if (end < 0) break;
    if (files.push([name.replaceAll('%22', '"'), all.subarray(at + start + 4, end)]) > most) throw new UserError(`The project has more than ${most.toLocaleString('en-US')} files.`);
    at = end + line.length;
  }
  if (after(at) !== '--') throw new UserError('These files could not be read. Choose the folder again.');
  return files;
}

// Null when it is not JSON.
export async function jsonOf(request, max = 2e6) {
  try { return await bodyOf(request, max).json(); } catch (e) { if (e instanceof UserError) throw e; return null; }
}

// A question about a report goes to work(question), also null when it is not JSON. Until it has an answer, it takes about 12 bytes for each of its letters.
export const questionOf = (request, person, work) => holding(person, async add => {
  let question = null;
  try {
    const text = await bodyOf(request, 5e5).text();
    add(12 * text.length);
    await pause(person);
    question = JSON.parse(text);
  } catch (e) { if (e instanceof UserError || e.code === 'BUSY') throw e; }
  return work(question);
});
