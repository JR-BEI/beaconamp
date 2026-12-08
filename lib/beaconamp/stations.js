// radio-browser.info search: query building and result normalising (pure). The route does the
// fetching, mirror fallback and caching.

export const RB_MIRRORS = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info', 'fi1.api.radio-browser.info', 'nl1.api.radio-browser.info'];
export const MAX_STATIONS = 60;

// The mirrors in a random order (Fisher-Yates), so visitors don't all start on the first one.
// Returns a new array; RB_MIRRORS itself is never reordered.
export function shuffledMirrors(rand = Math.random) {
  const out = [...RB_MIRRORS];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rand() * (i + 1)));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
const CODECS = /^(MP3|AAC|AAC\+|OGG)$/i;
const HLS_URL = /\.m3u8(\?|$)/i;

// A station or track that streams HLS: flagged by the directory, or a .m3u8 URL.
export const isHlsTrack = (t) => !!t && (t.hls === true || HLS_URL.test(String(t.url || '')));

// { name, tag } → URLSearchParams string, or null when there is nothing to search for.
export function stationQuery({ name = '', tag = '' } = {}) {
  name = String(name || '').trim().slice(0, 100);
  tag = String(tag || '').trim().toLowerCase().slice(0, 60);
  if (!name && !tag) return null;
  const p = new URLSearchParams({ hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: '120' });
  if (name) p.set('name', name);
  if (tag) p.set('tag', tag);
  return p.toString();
}

// Raw radio-browser rows → playable, de-duplicated stations (≤ 60), most-clicked first.
export function normalizeStations(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const s of raw) {
    if (!s || typeof s !== 'object') continue;
    const url = String(s.url_resolved || s.url || '').trim();
    if (!/^https?:\/\//i.test(url)) continue;
    // HLS plays through hls.js in the page, whatever its codec.
    const hls = Number(s.hls) === 1 || s.hls === true || HLS_URL.test(url);
    if (!hls && !CODECS.test(String(s.codec || '').trim())) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    const name = String(s.name || '').trim();
    out.push({
      name: name || url,
      url,
      codec: hls ? 'HLS' : String(s.codec).toUpperCase(),
      bitrate: Number(s.bitrate) > 0 ? Number(s.bitrate) : null,
      country: String(s.countrycode || '').toUpperCase() || null,
      tags: String(s.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 3).join(', '),
      favicon: /^https:\/\//i.test(String(s.favicon || '')) ? String(s.favicon) : null,
      votes: Number(s.votes) > 0 ? Number(s.votes) : 0,
      ...(hls ? { hls: true } : {}),
    });
    if (out.length >= MAX_STATIONS) break;
  }
  return out;
}

// Two-letter stand-in for a station with no logo: the first letters of its first two words that
// contain a letter (".100 Hip hop and RNB FM" → "HH", "Virgin Radio Romania" → "VR"), else the first
// two characters of the one word ("KEXP" → "KE"). Digit-only names fall back to their digits.
export function monogram(name) {
  const words = String(name || '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const lettered = words.filter((w) => /\p{L}/u.test(w)).map((w) => w.replace(/^\P{L}+/u, ''));
  const pool = lettered.length ? lettered : words;
  if (!pool.length) return '';
  const s = pool.length >= 2 ? pool[0][0] + pool[1][0] : [...pool[0]].slice(0, 2).join('');
  return s.toUpperCase();
}
