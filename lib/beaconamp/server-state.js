// Process-wide relay state, shared by /api/beaconamp/relay and /now. Kept on globalThis so both
// route bundles see the same Map and counter, whatever module instances Next builds.

const NOW_CAP = 200;
export const MAX_RELAYS = 4;

const g = globalThis;
g.__beaconampServer ||= { now: new Map(), active: 0 };
const S = g.__beaconampServer;

// Station URL → { name?, title?, at? }. Oldest entries fall off past NOW_CAP.
export function recordNow(url, patch) {
  const prev = S.now.get(url) || {};
  S.now.delete(url);
  S.now.set(url, { ...prev, ...patch });
  while (S.now.size > NOW_CAP) S.now.delete(S.now.keys().next().value);
}
export const nowFor = (url) => S.now.get(url) || {};

// Returns a release function, or null when MAX_RELAYS are already running.
export function acquireRelay() {
  if (S.active >= MAX_RELAYS) return null;
  S.active += 1;
  let done = false;
  return () => { if (!done) { done = true; S.active = Math.max(0, S.active - 1); } };
}
export const activeRelays = () => S.active;

// ─── cover art ──────────────────
// Lookups keyed by normalised "artist|title": hits kept 24 h, misses 1 h, at most ART_CAP.
// Overlapping lookups of one key share a promise. At most ART_PER_MIN go to Apple a minute.
const ART_CAP = 500;
export const ART_PER_MIN = 20;
const HIT_MS = 24 * 3600_000, MISS_MS = 3600_000;
S.art ||= new Map();
S.artFlight ||= new Map();
S.artCalls ||= [];

export function cachedArt(key, now = Date.now()) {
  const hit = S.art.get(key);
  if (!hit) return undefined;
  if (now - hit.at > (hit.v ? HIT_MS : MISS_MS)) { S.art.delete(key); return undefined; }
  return hit.v;
}
export function storeArt(key, v, now = Date.now()) {
  S.art.delete(key);
  S.art.set(key, { v, at: now });
  while (S.art.size > ART_CAP) S.art.delete(S.art.keys().next().value);
}
export const artInFlight = S.artFlight;
// True (and counted) when another call to Apple fits in the last minute's window.
export function takeArtCall(now = Date.now()) {
  while (S.artCalls.length && now - S.artCalls[0] > 60_000) S.artCalls.shift();
  if (S.artCalls.length >= ART_PER_MIN) return false;
  S.artCalls.push(now);
  return true;
}
