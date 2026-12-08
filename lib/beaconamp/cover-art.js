// Cover art and Now Playing metadata (pure).
// A station's song text ("Artist - Title") is looked up on Apple's iTunes Search API by
// /api/beaconamp/art. A cover is kept only when the result's artist and title both match (A2:
// wrong art is worse than none). mediaMeta shapes what the engine hands to navigator.mediaSession.

const SEP = /\s+[-–—]\s+/;

// "Artist - Title" (also – and —; Spotify's "Artist — Title · Album") → { artist, title, album? },
// or null when there is no separator to trust.
export function parseSongTitle(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 300) return null;
  const m = SEP.exec(s);
  if (!m) return null;
  const artist = s.slice(0, m.index).trim();
  let title = s.slice(m.index + m[0].length).trim();
  let album = '';
  const dot = title.indexOf(' · ');
  if (dot > 0) { album = title.slice(dot + 3).trim(); title = title.slice(0, dot).trim(); }
  if (!artist || !title) return null;
  return album ? { artist, title, album } : { artist, title };
}

// For comparing names: lower case, no accents, no bracketed suffix, nothing after feat./ft.,
// & as "and", punctuation as spaces.
export function normName(s) {
  return String(s || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s(feat\.?|ft\.?|featuring)\s.*$/, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// Equal, or one starts the other at a word boundary and the shorter has 3+ characters.
function sameName(a, b) {
  const A = normName(a), B = normName(b);
  if (!A || !B) return false;
  if (A === B) return true;
  const [short, long] = A.length <= B.length ? [A, B] : [B, A];
  return short.length >= 3 && long.startsWith(`${short} `);
}

// The text to send to iTunes: the parsed artist and title without bracketed or feat. tails.
export function searchTerm(song) {
  const clean = (s) => String(s || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s(feat\.?|ft\.?|featuring)\s.*$/i, ' ').replace(/\s+/g, ' ').trim();
  return `${clean(song.artist)} ${clean(song.title)}`.trim();
}

// iTunes results → { artist, title, album, art } for the first that matches both names, else null.
export function pickMatch(results, song) {
  if (!Array.isArray(results) || !song) return null;
  for (const r of results) {
    if (!r || typeof r !== 'object' || typeof r.artworkUrl100 !== 'string' || !/^https:\/\//i.test(r.artworkUrl100)) continue;
    if (!sameName(r.artistName, song.artist) || !sameName(r.trackName, song.title)) continue;
    return { artist: String(r.artistName), title: String(r.trackName), album: String(r.collectionName || ''), art: r.artworkUrl100 };
  }
  return null;
}

// An Apple artwork URL at another size (…/100x100bb.jpg → …/600x600bb.jpg). Others unchanged.
export const sizedArt = (url, px) => String(url || '').replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, `/${px}x${px}bb.$1`);

const SOURCE_NAME = { yt: 'YouTube', sp: 'Spotify' };

// What Now Playing shows → { title, artist, album, artwork: [{ src, sizes? }] }, or null.
// art is the engine's matched cover ({ artist?, title?, album?, art }) or null.
export function mediaMeta({ current, nowTitle = '', art = null }) {
  if (!current) return null;
  const k = current.kind;
  const song = parseSongTitle(k === 'file' ? current.title : nowTitle);
  let title, artist, album;
  if (k === 'radio') {
    title = art?.title || song?.title || nowTitle || current.title;
    artist = art?.artist || song?.artist || (nowTitle ? current.title : 'Live radio');
    album = art?.album || current.title;
  } else if (k === 'file') {
    title = art?.title || song?.title || current.title;
    artist = art?.artist || song?.artist || '';
    album = art?.album || '';
  } else {
    title = song?.title || nowTitle || current.title;
    artist = song?.artist || SOURCE_NAME[k] || '';
    album = song?.album || '';
  }
  let artwork = [];
  if (art?.art) {
    artwork = /\/\d+x\d+bb\.\w+$/.test(art.art)
      ? [96, 256, 512].map((px) => ({ src: sizedArt(art.art, px), sizes: `${px}x${px}` }))
      : [{ src: art.art }];
  } else if (k === 'radio' && current.favicon) {
    artwork = [{ src: current.favicon }];
  }
  return { title: String(title || ''), artist: String(artist || ''), album: String(album || ''), artwork };
}
