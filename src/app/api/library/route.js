import { act } from '../../../server/library.mjs';
import { jsonOf } from '../../../server/body.mjs';
import { guarded } from '../../../server/session.js';

// { action, ... }: every change to workspaces, folders, reports and sharing. See ACTIONS in library.mjs.
export const POST = guarded(async (request, { user }) => Response.json(await act(user, await jsonOf(request) ?? {})));
