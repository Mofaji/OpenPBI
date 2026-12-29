import fs from 'node:fs';
import path from 'node:path';
import { openFor } from '../../../../../../server/library.mjs';
import { session } from '../../../../../../server/session.js';

const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.bmp': 'image/bmp' };

// Pictures inside a report. The sandbox stops scripts in an SVG that someone opens directly.
export async function GET(request, { params }) {
  const user = await session();
  if (!user) return new Response(null, { status: 401 });
  const { id, name } = await params;
  const files = (await openFor(user, id))?.report?.resources;
  if (!files || !Object.hasOwn(files, name)) return new Response(null, { status: 404 });
  return new Response(fs.readFileSync(files[name]), { headers: {
    'Content-Type': TYPES[path.extname(files[name]).toLowerCase()], 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  } });
}
