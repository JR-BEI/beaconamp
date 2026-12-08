// YouTube and Spotify link parsers (pure).

const YT_HOST = /(^|\.)youtube\.com$|(^|\.)youtu\.be$|(^|\.)youtube-nocookie\.com$/i;
const YT_ID = /^[\w-]{11}$/;
const YT_LIST = /^[\w-]{2,64}$/;

// watch?v=, youtu.be/<id>, /shorts|embed|live/<id>, list=, a bare 11-char id, music.youtube.com.
// → { vid, list, href } (vid or list may be null), or null.
export function parseYouTube(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  if (YT_ID.test(s)) return { vid: s, list: null, href: `https://www.youtube.com/watch?v=${s}` };
  let u;
  try { u = new URL(s.includes('://') ? s : `https://${s}`); } catch { return null; }
  if (!YT_HOST.test(u.hostname)) return null;
  let vid = u.searchParams.get('v');
  if (!vid && /(^|\.)youtu\.be$/i.test(u.hostname)) vid = u.pathname.slice(1, 12);
  if (!vid) { const m = u.pathname.match(/\/(?:shorts|embed|live|v)\/([\w-]{11})/); if (m) vid = m[1]; }
  if (vid && !YT_ID.test(vid)) vid = null;
  let list = u.searchParams.get('list');
  if (list && !YT_LIST.test(list)) list = null;
  if (!vid && !list) return null;
  const href = vid
    ? `https://www.youtube.com/watch?v=${vid}${list ? `&list=${list}` : ''}`
    : `https://www.youtube.com/playlist?list=${list}`;
  return { vid: vid || null, list: list || null, href };
}

const SP_TYPES = 'track|album|playlist|episode|show|artist';
const SP_URI = new RegExp(`^spotify:(${SP_TYPES}):([A-Za-z0-9]{10,40})$`);
const SP_URL = new RegExp(`^(?:https?://)?open\\.spotify\\.com/(?:intl-[a-z]{2}(?:-[a-z]{2})?/)?(?:embed/)?(${SP_TYPES})/([A-Za-z0-9]{10,40})(?:[/?#].*)?$`, 'i');

// open.spotify.com (incl. intl-xx and embed/) or spotify: URIs → { uri, href, type }, or null.
export function parseSpotify(input) {
  const s = String(input || '').trim();
  const m = s.match(SP_URI) || s.match(SP_URL);
  if (!m) return null;
  const type = m[1].toLowerCase();
  return { uri: `spotify:${type}:${m[2]}`, href: `https://open.spotify.com/${type}/${m[2]}`, type };
}

// Hosts the oEmbed route may ask, and where it asks them.
export function oembedEndpoint(href) {
  let u;
  try { u = new URL(String(href)); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const enc = encodeURIComponent(u.href);
  if (/^(www\.|m\.|music\.)?youtube\.com$|^youtu\.be$/i.test(u.hostname)) return `https://www.youtube.com/oembed?format=json&url=${enc}`;
  if (/^open\.spotify\.com$/i.test(u.hostname)) return `https://open.spotify.com/oembed?url=${enc}`;
  return null;
}
