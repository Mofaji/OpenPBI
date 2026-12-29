import { act } from '../../../server/refresh.mjs';
import { jsonOf } from '../../../server/body.mjs';
import { guarded } from '../../../server/session.js';

// { action, ... }: connections, the setup of a report, and refreshing. See ACTIONS in refresh.mjs.
export const POST = guarded(async (request, { user }) => Response.json(await act(user, await jsonOf(request) ?? {})));
