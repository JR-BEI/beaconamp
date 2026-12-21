// Titles for YouTube and Spotify links: ?url=<link> → { title, author }.
// The handler lives in lib/beaconamp/server/oembed.js; this file passes the loopback guard.
// Next reads `runtime` and `dynamic` only from the route file itself, so they stay here.
import { createOembedHandler } from '../../../../lib/beaconamp/server/oembed';
import { refuse } from '../../../../lib/beaconamp/request-guard';

export const dynamic = 'force-dynamic';

export const GET = createOembedHandler({ guard: refuse });
