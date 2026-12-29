import { act } from '../../../server/github.mjs';
import { jsonOf } from '../../../server/body.mjs';
import { guarded } from '../../../server/session.js';

// { action, ... }: repositories and the projects in them. See ACTIONS in github.mjs.
export const POST = guarded(async (request, { user }) => Response.json(await act(user, await jsonOf(request) ?? {})), { admin: true });
