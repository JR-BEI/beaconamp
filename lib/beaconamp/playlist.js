// Playlist reducer and the stored preferences (pure). The engine owns one of these; React panels
// only read it through the engine's snapshot.
//
// Track: { id, kind: 'radio' | 'file' | 'yt' | 'sp', title, url?, bitrate?, tags?, favicon?, hls?, dur?,
// vid?, list?, uri? }. File tracks hold a blob: URL that dies with the page, so they are never stored.
import { PICKS, EQ_BANDS, EQ_MIN, EQ_MAX } from './constants';
import { normalizeVizMode, MINI_VIS_DEFAULT } from './mini-vis';

// The full-size visualizer's renderer. Only its shape is checked here; the overlay
// (components/vis/AmpBigVis.js) falls back when the name isn't a renderer.
export const BIG_VIS_DEFAULT = 'milkdrop';
// The playlist editor's sources.
export const PL_VIEWS = Object.freeze(['playlist', 'radio', 'files', 'yt', 'sp']);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const YT_ID = /^[\w-]{11}$/;
const YT_LIST = /^[\w-]{2,64}$/;
const SP_URI = /^spotify:(track|album|playlist|episode|show|artist):[A-Za-z0-9]{10,40}$/;

export function emptyPlaylist(items = []) {
  return { items, index: -1, sel: items.length ? 0 : -1, shuffle: false, repeat: false };
}

export function playlistReducer(s, a) {
  switch (a.type) {
    case 'add': {
      const add = (a.items || []).filter(Boolean);
      if (!add.length) return s;
      const items = [...s.items, ...add];
      return { ...s, items, sel: s.sel < 0 ? s.items.length : s.sel };
    }
    case 'remove': {
      const i = a.index;
      if (i < 0 || i >= s.items.length) return s;
      const items = s.items.filter((_, k) => k !== i);
      const index = i === s.index ? -1 : i < s.index ? s.index - 1 : s.index;
      const sel = items.length ? clamp(s.sel > i ? s.sel - 1 : s.sel, 0, items.length - 1) : -1;
      return { ...s, items, index, sel };
    }
    case 'select':
      return a.index >= 0 && a.index < s.items.length ? { ...s, sel: a.index } : s;
    case 'move-sel':
      return s.items.length ? { ...s, sel: clamp((s.sel < 0 ? 0 : s.sel) + a.by, 0, s.items.length - 1) } : s;
    case 'play':
      return a.index >= 0 && a.index < s.items.length ? { ...s, index: a.index, sel: a.index } : s;
    case 'unset-current':
      return { ...s, index: -1 };
    case 'clear':
      return { ...s, items: [], index: -1, sel: -1 };
    case 'set-title':
      return typeof a.title === 'string' && a.title ? { ...s, items: s.items.map((t) => (t.id === a.id ? { ...t, title: a.title.slice(0, 200) } : t)) } : s;
    case 'set-dur':
      return { ...s, items: s.items.map((t) => (t.id === a.id ? { ...t, dur: a.dur } : t)) };
    case 'toggle':
      return a.key === 'shuffle' || a.key === 'repeat' ? { ...s, [a.key]: !s[a.key] } : s;
    default:
      return s;
  }
}

// Where Next goes: -1 means stop (end of list without repeat, or an empty list).
export function nextIndex(s, rand = Math.random) {
  const n = s.items.length;
  if (!n) return -1;
  if (s.shuffle && n > 1) {
    let i;
    do i = Math.floor(rand() * n); while (i === s.index);
    return i;
  }
  const i = s.index + 1;
  if (i >= n) return s.repeat ? 0 : -1;
  return i;
}

export function prevIndex(s) {
  if (!s.items.length) return -1;
  return Math.max(0, s.index - 1);
}

// The list rotated left by a random offset, so first-time visitors don't all open on the same
// station. Returns a new array; a list of 0 or 1 items comes back as it is.
export function rotatedStart(items, rand = Math.random) {
  const n = items.length;
  if (n < 2) return items;
  const off = Math.min(n - 1, Math.floor(rand() * n));
  return [...items.slice(off), ...items.slice(0, off)];
}

// ─── stored preferences (localStorage `beacon.amp.v1`) ──────────────
// Radio stations and YouTube / Spotify links are stored; file tracks (blob: URLs) never are.
const cleanTrack = (t) => {
  if (!t || typeof t !== 'object' || typeof t.title !== 'string' || !t.title.trim()) return null;
  const title = t.title.trim().slice(0, 200);
  const id = typeof t.id === 'string' && t.id ? t.id : null;
  if (t.kind === 'radio') {
    if (typeof t.url !== 'string' || !/^https?:\/\//i.test(t.url)) return null;
    const out = { id: id || `r-${t.url}`, kind: 'radio', title, url: t.url };
    if (Number(t.bitrate) > 0) out.bitrate = Number(t.bitrate);
    if (typeof t.tags === 'string' && t.tags) out.tags = t.tags.slice(0, 120);
    if (typeof t.favicon === 'string' && /^https:\/\//i.test(t.favicon) && t.favicon.length <= 500) out.favicon = t.favicon;
    if (t.hls === true) out.hls = true;
    return out;
  }
  if (t.kind === 'yt') {
    const vid = typeof t.vid === 'string' && YT_ID.test(t.vid) ? t.vid : null;
    const list = typeof t.list === 'string' && YT_LIST.test(t.list) ? t.list : null;
    if (!vid && !list) return null;
    return { id: id || `y-${vid || list}`, kind: 'yt', title, vid, list };
  }
  if (t.kind === 'sp') {
    if (typeof t.uri !== 'string' || !SP_URI.test(t.uri)) return null;
    return { id: id || `s-${t.uri}`, kind: 'sp', title, uri: t.uri };
  }
  return null;
};
const cleanBands = (v) => (Array.isArray(v) && v.length === EQ_BANDS.length ? v.map((x) => clamp(num(Number(x), 0), EQ_MIN, EQ_MAX)) : EQ_BANDS.map(() => 0));

const STARTER_ID = /^pick-\d+$/;

export function defaultPrefs() {
  return {
    playlist: PICKS.map((p, i) => ({ ...p, id: `pick-${i}` })),
    shuffle: false, repeat: false,
    volume: 0.8, eqOn: true, eq: EQ_BANDS.map(() => 0), preamp: 0,
    vizMode: MINI_VIS_DEFAULT, favourites: [], bigVis: BIG_VIS_DEFAULT,
    showEq: false, showPl: true, showVis: true, plView: 'playlist',
  };
}

// raw: the stored string (or null). Anything unreadable falls back to defaults, field by field.
export function restoreStored(raw) {
  const d = defaultPrefs();
  let o = null;
  try { o = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { o = null; }
  if (!o || typeof o !== 'object' || o.v !== 1) return d;
  const seen = new Set();
  const uniq = (list) => list.filter((t) => t && !seen.has(t.id) && seen.add(t.id));
  let playlist = Array.isArray(o.playlist) ? uniq(o.playlist.map(cleanTrack)).slice(0, 500) : d.playlist;
  // A starter station (id pick-N) that is no longer a starter was retired because it stopped
  // playing: drop it. Tracks the visitor added keep their own ids and stay.
  const starters = new Set(PICKS.map((p) => p.url));
  const kept = playlist.filter((t) => !STARTER_ID.test(t.id) || starters.has(t.url));
  playlist = kept.length || !playlist.length ? kept : d.playlist;
  const favSeen = new Set();
  const favourites = Array.isArray(o.favourites)
    ? o.favourites.map(cleanTrack).filter((t) => t && t.kind === 'radio' && !favSeen.has(t.url) && favSeen.add(t.url)).slice(0, 100)
    : [];
  return {
    playlist,
    shuffle: o.shuffle === true,
    repeat: o.repeat === true,
    volume: clamp(num(o.volume, d.volume), 0, 1),
    eqOn: o.eqOn !== false,
    eq: cleanBands(o.eq),
    preamp: clamp(num(o.preamp, 0), EQ_MIN, EQ_MAX),
    vizMode: normalizeVizMode(o.vizMode),
    favourites,
    bigVis: typeof o.bigVis === 'string' && /^[a-z]{2,24}$/.test(o.bigVis) ? o.bigVis : BIG_VIS_DEFAULT,
    showEq: typeof o.showEq === 'boolean' ? o.showEq : d.showEq,
    showPl: typeof o.showPl === 'boolean' ? o.showPl : d.showPl,
    showVis: typeof o.showVis === 'boolean' ? o.showVis : d.showVis,
    plView: PL_VIEWS.includes(o.plView) ? o.plView : d.plView,
  };
}

export function serializeStored(p) {
  return JSON.stringify({
    v: 1,
    playlist: p.playlist.map(cleanTrack).filter(Boolean),
    shuffle: !!p.shuffle, repeat: !!p.repeat,
    volume: p.volume, eqOn: !!p.eqOn, eq: p.eq, preamp: p.preamp,
    vizMode: p.vizMode,
    favourites: p.favourites.map(cleanTrack).filter(Boolean),
    bigVis: p.bigVis,
    showEq: !!p.showEq, showPl: !!p.showPl, showVis: !!p.showVis, plView: p.plView,
  });
}
