// Cover art for a song title: ?q=<"Artist - Title"> → { artist, title, album, art } or {}.
// Looks the song up on Apple's iTunes Search API (a fixed host, so no SSRF surface) and keeps a
// cover only when artist and title both match.
// Only the song text leaves this machine; the fetch carries no cookies.
import { parseSongTitle, normName, searchTerm, pickMatch } from '../../../../lib/beaconamp/cover-art';
import { cachedArt, storeArt, artInFlight, takeArtCall } from '../../../../lib/beaconamp/server-state';
import { refuse } from '../../../../lib/beaconamp/request-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TIMEOUT_MS = 6000;
const json = (body, maxAge = 0) => Response.json(body, { headers: { 'Cache-Control': maxAge ? `private, max-age=${maxAge}` : 'no-store' } });

async function lookup(song) {
  const p = new URLSearchParams({ term: searchTerm(song), media: 'music', entity: 'song', limit: '10' });
  const r = await fetch(`https://itunes.apple.com/search?${p}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'User-Agent': 'BeaconAmp/1.0' },
    cache: 'no-store',
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = await r.json();
  return pickMatch(data?.results, song);
}

export async function GET(request) {
  const denied = refuse(request);
  if (denied) return denied;
  const q = (new URL(request.url).searchParams.get('q') || '').slice(0, 300);
  const song = parseSongTitle(q);
  if (!song) return json({});
  const key = `${normName(song.artist)}|${normName(song.title)}`;
  const hit = cachedArt(key);
  if (hit !== undefined) return json(hit || {}, 3600);
  let flight = artInFlight.get(key);
  if (!flight) {
    if (!takeArtCall()) return json({}); // over Apple's informal limit: say nothing, cache nothing
    flight = lookup(song)
      .then((v) => { storeArt(key, v); return v; })
      .catch(() => null) // a failed call is not a miss: try again next time
      .finally(() => artInFlight.delete(key));
    artInFlight.set(key, flight);
  }
  const v = await flight;
  return json(v || {}, v ? 3600 : 0);
}
