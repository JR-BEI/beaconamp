// Re-streams an internet-radio station from this origin, so Web Audio can read its samples.
// The handler lives in lib/beaconamp/server/relay.js; this file passes the loopback guard.
// Next reads `runtime` and `dynamic` only from the route file itself, so they stay here.
import { createRelayHandler } from '../../../../lib/beaconamp/server/relay';
import { refuse } from '../../../../lib/beaconamp/request-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createRelayHandler({ guard: refuse });
