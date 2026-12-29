// Reads what a browser sends, up to a limit. The size is counted while it comes in, because a request does not have to say how large it is.
import { UserError } from './reports.mjs';

// -> a Response, so .json(), .arrayBuffer() and .formData() work as usual. They fail with a UserError when it is too much.
export function bodyOf(request, max, say = 'This is too large.') {
  const stop = () => Object.assign(new UserError(say), { status: 413 }), type = request.headers.get('content-type');
  if (Number(request.headers.get('content-length')) > max) throw stop();
  let size = 0;
  const limit = new TransformStream({ transform(chunk, out) { if ((size += chunk.byteLength) > max) throw stop(); out.enqueue(chunk); } });
  return new Response(request.body?.pipeThrough(limit), { headers: type ? { 'Content-Type': type } : {} });
}

// Null when it is not JSON.
export async function jsonOf(request, max = 2e6) {
  try { return await bodyOf(request, max).json(); } catch (e) { if (e instanceof UserError) throw e; return null; }
}
