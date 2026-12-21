// Cover art for a song title: ?q=<"Artist - Title"> → { artist, title, album, art } or {}.
// The handler lives in lib/beaconamp/server/art.js; this file passes the loopback guard.
// Next reads `runtime` and `dynamic` only from the route file itself, so they stay here.
import { createArtHandler } from '../../../../lib/beaconamp/server/art';
import { refuse } from '../../../../lib/beaconamp/request-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createArtHandler({ guard: refuse });
