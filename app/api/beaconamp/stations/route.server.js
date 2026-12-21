// radio-browser.info station search: ?name= or ?tag= → up to 60 playable stations.
// The handler lives in lib/beaconamp/server/stations.js; this file passes the loopback guard.
// Next reads `runtime` and `dynamic` only from the route file itself, so they stay here.
import { createStationsHandler } from '../../../../lib/beaconamp/server/stations';
import { refuse } from '../../../../lib/beaconamp/request-guard';

export const dynamic = 'force-dynamic';

export const GET = createStationsHandler({ guard: refuse });
