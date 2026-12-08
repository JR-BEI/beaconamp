// The player UI's network calls, in each build. Full app: the server routes (caching, mirror
// fallback, no CORS needed). Static build: the same public APIs straight from the browser; each
// one answers CORS (radio-browser.info, YouTube and Spotify oEmbed; checked 2026-12-07).
import { STATIC } from './mode';
import { shuffledMirrors, stationQuery, normalizeStations } from './stations';
import { oembedEndpoint } from './links';

const MIRROR_MS = 8000;

// One mirror order per page load, picked on the first search.
let mirrors = null;

// On an https page an http:// stream is mixed content: the browser blocks or upgrades it, and
// most stations don't answer on https. The static demo keeps https stations only.
export const httpsOnly = (rows) => rows.filter((s) => /^https:\/\//i.test(s.url));

// { name } or { tag } → stations, or throws with a message.
export async function searchStations({ name = '', tag = '' }, signal) {
  if (!STATIC) {
    const p = new URLSearchParams(tag ? { tag } : { name });
    const r = await fetch(`/api/beaconamp/stations?${p}`, { signal });
    const data = await r.json();
    if (!Array.isArray(data)) throw new Error(data?.error || `HTTP ${r.status}`);
    return data;
  }
  const q = stationQuery({ name, tag });
  if (!q) return [];
  let last = 'no mirror answered';
  mirrors ||= shuffledMirrors();
  for (const host of mirrors) {
    try {
      const timeout = AbortSignal.timeout(MIRROR_MS);
      const sig = signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : signal || timeout;
      const r = await fetch(`https://${host}/json/stations/search?${q}`, { signal: sig, credentials: 'omit' });
      if (!r.ok) { last = `${host} answered ${r.status}`; continue; }
      return httpsOnly(normalizeStations(await r.json()));
    } catch (e) {
      if (signal?.aborted) throw e;
      last = `${host}: ${e?.message || e}`;
    }
  }
  throw new Error(`station search failed (${last})`);
}

// A YouTube or Spotify link's title, or '' (the caller keeps its fallback).
export async function linkTitle(href) {
  try {
    if (!STATIC) {
      const r = await (await fetch(`/api/beaconamp/oembed?url=${encodeURIComponent(href)}`)).json();
      return typeof r?.title === 'string' ? r.title : '';
    }
    const target = oembedEndpoint(href);
    if (!target) return '';
    const r = await fetch(target, { credentials: 'omit', signal: AbortSignal.timeout(8000) });
    if (!r.ok) return '';
    const d = await r.json();
    return typeof d?.title === 'string' ? d.title.trim().slice(0, 200) : '';
  } catch {
    return '';
  }
}
