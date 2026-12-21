// radio-browser.info station search: ?name= or ?tag= → [{ name, url, codec, bitrate, country,
// tags, favicon, votes }] (≤ 60, playable codecs only). Tries each mirror (8 s each) and caches a
// query's answer in memory for 10 minutes.
// The host passes `guard(request) → Response | null`: a Response refuses the request, null lets it
// through. It is required, so a host can't mount this route without deciding who may call it.
import { shuffledMirrors, stationQuery, normalizeStations } from '../stations';

const UA = 'BeaconAmp/1.0';
const MIRROR_MS = 8000;
const TTL_MS = 10 * 60 * 1000;
const CACHE_CAP = 100;
// One mirror order per server start, so separate servers spread across the mirrors.
const MIRRORS = shuffledMirrors();

const g = globalThis;
g.__beaconampStations ||= new Map(); // query → { at, data }
const cache = g.__beaconampStations;

function requireGuard(guard) {
  if (typeof guard !== 'function') throw new TypeError('createStationsHandler: pass { guard }, a function (request) => Response | null');
  return guard;
}

export function createStationsHandler({ guard } = {}) {
  const allow = requireGuard(guard);
  return async function GET(request) {
    const denied = allow(request);
    if (denied) return denied;
    const sp = new URL(request.url).searchParams;
    const q = stationQuery({ name: sp.get('name'), tag: sp.get('tag') });
    if (!q) return Response.json({ error: 'name or tag required' }, { status: 400 });

    const hit = cache.get(q);
    if (hit && Date.now() - hit.at < TTL_MS) return Response.json(hit.data);

    let last = 'no mirror answered';
    for (const host of MIRRORS) {
      try {
        const r = await fetch(`https://${host}/json/stations/search?${q}`, {
          headers: { 'User-Agent': UA, Accept: 'application/json' },
          signal: AbortSignal.timeout(MIRROR_MS),
          cache: 'no-store',
        });
        if (!r.ok) { last = `${host} answered ${r.status}`; continue; }
        const data = normalizeStations(await r.json());
        cache.delete(q);
        cache.set(q, { at: Date.now(), data });
        while (cache.size > CACHE_CAP) cache.delete(cache.keys().next().value);
        return Response.json(data);
      } catch (e) {
        last = `${host}: ${e?.message || e}`;
      }
    }
    return Response.json({ error: `station search failed (${last})` }, { status: 502 });
  };
}
