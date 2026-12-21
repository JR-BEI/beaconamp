// The latest song title the relay saw on a station: ?url=<station url> → { name?, title?, at?, info? }.
// The handler lives in lib/beaconamp/server/now.js; this file passes the loopback guard.
// Next reads `runtime` and `dynamic` only from the route file itself, so they stay here.
import { createNowHandler } from '../../../../lib/beaconamp/server/now';
import { refuse } from '../../../../lib/beaconamp/request-guard';

export const dynamic = 'force-dynamic';

export const GET = createNowHandler({ guard: refuse });
