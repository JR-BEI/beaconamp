// The latest song title the relay saw on a station: ?url=<station url> → { name?, title?, at?, info? }.
// The host passes `guard(request) → Response | null`: a Response refuses the request, null lets it
// through. It is required, so a host can't mount this route without deciding who may call it.
import { nowFor } from '../server-state';

function requireGuard(guard) {
  if (typeof guard !== 'function') throw new TypeError('createNowHandler: pass { guard }, a function (request) => Response | null');
  return guard;
}

export function createNowHandler({ guard } = {}) {
  const allow = requireGuard(guard);
  return function GET(request) {
    const denied = allow(request);
    if (denied) return denied;
    const url = new URL(request.url).searchParams.get('url') || '';
    return Response.json(nowFor(url), { headers: { 'Cache-Control': 'no-store' } });
  };
}
