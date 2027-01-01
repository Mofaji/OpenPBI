import { z } from 'zod';
import { questionOf } from '../../../../../server/body.mjs';
import { openFor } from '../../../../../server/library.mjs';
import { queryVisual, Unsupported } from '../../../../../server/query.mjs';
import { guarded } from '../../../../../server/session.js';

// The browser names visuals, field numbers and chosen values, never a table, column or DAX.
const Value = z.union([z.string().max(4000), z.number(), z.boolean(), z.null()]);
const Point = z.record(z.string().regex(/^\d{1,3}$/), Value);
const Points = z.array(Point).min(1).max(1000);
const Name = z.string().max(200);
const Range = z.object({ from: Value.optional(), to: Value.optional(), contains: z.string().max(400).optional() }).strict();
const Selections = z.record(z.string().max(400), z.union([z.array(z.array(Value).min(1).max(10)).max(1000), Range]));
const Cross = z.array(z.object({ visual: Name, points: Points }).strict()).max(5);
const Origin = z.object({ page: Name, visual: Name, points: z.array(Point).max(1000), selections: Selections, cross: Cross.optional() }).strict();
const Body = z.object({
  page: Name, visual: Name, selections: Selections, cross: Cross.optional(), highlight: z.literal(true).optional(),
  from: z.union([Origin, Origin.extend({ from: Origin.optional() })]).optional(),
  as: z.object({ roles: z.array(Name).min(1).max(200), user: z.email().max(200).optional() }).strict().optional(),
  view: z.object({ open: z.array(z.number().int().min(0).max(200)).max(20), point: Point.optional() }).strict().optional(),
  sort: z.object({ field: z.number().int().min(0).max(999), descending: z.boolean() }).strict().optional(),
}).strict();

const has = (o, k) => o && Object.hasOwn(o, k) ? o[k] : undefined;

// Replaces the names of visuals by their queries. Returns undefined when one does not exist.
function resolve(pages, { page, visual, selections, cross = [], from, points }) {
  const query = has(has(pages, page), visual);
  if (!query) return undefined;
  const marks = cross.filter(c => c.visual !== visual && !query.off.includes(c.visual)).map(c => ({ query: has(pages[page], c.visual), points: c.points }));
  const origin = from && resolve(pages, from);
  if (marks.some(m => !m.query) || (from && !origin)) return undefined;
  return { query, selections, cross: marks, from: origin, points };
}

export const POST = guarded((request, { params, user }) => questionOf(request, user.email, async question => {
  const body = Body.safeParse(question);
  if (!body.success) return Response.json({ error: 'Bad request.' }, { status: 400 });
  const report = (await openFor(user, (await params).id, body.data.as))?.report;
  const state = report && resolve(report.server, body.data);
  if (!state) return Response.json({ error: 'Not found.' }, { status: 404 });
  try {
    return Response.json(await queryVisual({ ...report, signal: request.signal }, state.query, { ...state, highlight: body.data.highlight, view: body.data.view, sort: body.data.sort }), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    if (request.signal.aborted) return new Response(null, { status: 499 }); // the browser is gone
    if (e.code === 'BUSY') throw e; // guarded tells it
    if (e.code === 'LARGE') return Response.json({ error: 'This visual has too much data to show.' }, { status: 422 });
    if (e instanceof Unsupported) return Response.json({ error: e.message }, { status: 422 });
    if (/interrupt/i.test(e.message)) return Response.json({ error: 'This visual took too long to calculate.' }, { status: 504 });
    console.error(`Query failed: ${report.id} / ${body.data.page} / ${body.data.visual}: ${e.name}`); // no message: it can hold row values
    return Response.json({ error: 'This visual could not be calculated.' }, { status: 500 });
  }
}));
