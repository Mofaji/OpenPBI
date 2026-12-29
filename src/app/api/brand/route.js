import fs from 'node:fs';
import path from 'node:path';
import { bodyOf } from '../../../server/body.mjs';
import { guarded } from '../../../server/session.js';
import { DATA, saveSetting, setting } from '../../../server/store.mjs';

const file = path.join(DATA, 'logo');
const typeOf = b => b.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n' ? 'image/png' : b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg'
  : /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(b.toString('utf8', 0, 2000)) ? 'image/svg+xml' : null;

// The logo is on the sign-in page, so it needs no session. The sandbox stops scripts in an SVG that someone opens directly.
export function GET() {
  const logo = setting('brand')?.logo;
  if (!logo || !fs.existsSync(file)) return new Response(null, { status: 404 });
  return new Response(fs.readFileSync(file), { headers: { 'Content-Type': logo.type, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
}

// Body: the picture. An empty body puts the OpenPBI logo back.
export const POST = guarded(async request => {
  const picture = Buffer.from(await bodyOf(request, 5e5, 'Choose a picture smaller than 500 KB.').arrayBuffer()), { logo, ...rest } = setting('brand') ?? {};
  if (!picture.length) { saveSetting('brand', rest); return Response.json({ ok: true }); }
  const type = typeOf(picture);
  if (!type) return Response.json({ error: 'Choose an SVG, PNG, WebP or JPEG picture smaller than 500 KB.' }, { status: 422 });
  fs.writeFileSync(file, picture);
  saveSetting('brand', { ...rest, logo: { type, version: Date.now().toString(36) } });
  return Response.json({ ok: true });
}, { admin: true });
