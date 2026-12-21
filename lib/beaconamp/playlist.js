// Playlist reducer and the stored preferences (pure). The engine owns one of these; React panels
// only read it through the engine's snapshot.
//
// Track: { id, kind: 'radio' | 'file' | 'yt' | 'sp', title, url?, bitrate?, tags?, favicon?, hls?, dur?,
// vid?, list?, uri? }. File tracks hold a blob: URL that dies with the page, so they are never stored.
import { EQ_BANDS, EQ_MIN, EQ_MAX } from './constants';
import { hostSettings } from './host';
import { currentSkinId } from '../skins/aliases';
import { normalizeVizMode, MINI_VIS_DEFAULT } from './mini-vis';
import { cleanDock } from './dock';
import { cleanCustomSkin } from './wsz';
import { cleanPlSteps } from './classic-sprites';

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
    case 'shift': {
      // Swap an item with its neighbour; the current track and the selection stay on their items.
      const i = a.index, j = i + a.by;
      if (i < 0 || i >= s.items.length || j < 0 || j >= s.items.length || i === j) return s;
      const items = [...s.items];
      [items[i], items[j]] = [items[j], items[i]];
      const follow = (k) => (k === i ? j : k === j ? i : k);
      return { ...s, items, index: follow(s.index), sel: follow(s.sel) };
    }
    // Several at once (multi-select Delete, R5c): the current track and selection follow their items.
    case 'remove-ids': {
      const drop = new Set(a.ids || []);
      if (!s.items.some((t) => drop.has(t.id))) return s;
      const curId = s.items[s.index]?.id, selId = s.items[s.sel]?.id;
      const items = s.items.filter((t) => !drop.has(t.id));
      const index = items.findIndex((t) => t.id === curId);
      const selAt = items.findIndex((t) => t.id === selId);
      return { ...s, items, index, sel: items.length ? (selAt >= 0 ? selAt : Math.min(s.sel, items.length - 1)) : -1 };
    }
    // Drag-reorder: take the item at `from` and put it at `to` (its index afterwards).
    case 'move': {
      const { from, to } = a;
      if (from === to || from < 0 || to < 0 || from >= s.items.length || to >= s.items.length) return s;
      const curId = s.items[s.index]?.id, selId = s.items[s.sel]?.id;
      const items = [...s.items];
      const [it] = items.splice(from, 1);
      items.splice(to, 0, it);
      return { ...s, items, index: items.findIndex((t) => t.id === curId), sel: items.findIndex((t) => t.id === selId) };
    }
    // Winamp's Misc → Sort: by title, reversed, or shuffled once (rand injectable for tests).
    case 'sort': {
      const curId = s.items[s.index]?.id, selId = s.items[s.sel]?.id;
      let items = [...s.items];
      if (a.by === 'title') items.sort((x, y) => x.title.localeCompare(y.title, undefined, { numeric: true, sensitivity: 'base' }));
      else if (a.by === 'reverse') items.reverse();
      else if (a.by === 'random') {
        const rand = a.rand || Math.random;
        for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
      } else return s;
      return { ...s, items, index: items.findIndex((t) => t.id === curId), sel: items.findIndex((t) => t.id === selId) };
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
// An imported .wsz sits on a base skin; a renamed base keeps working.
const aliasBase = (c) => (c ? { ...c, base: currentSkinId(c.base) } : c);
// Dragged section heights: only the visualizer dock (vis) and
// the whole playlist section (pl) resize. Main and the EQ keep their intrinsic size, as Winamp's
// windows did, so a stored main/eq height from before R1 is dropped. Absent = the default size.
export const SECTION_HEIGHTS = Object.freeze({ vis: [96, 1200], pl: [120, 1600] });
// The visualizer's default height, when the playlist below it takes the rest of the window.
export const VIS_AUTO_PX = 144;
// A dragged edge within this many px of a snap point lands on it.
export const SNAP_PX = 8;
export function cleanHeights(o) {
  const out = {};
  for (const [k, [min, max]] of Object.entries(SECTION_HEIGHTS)) {
    if (typeof o?.[k] === 'number' && Number.isFinite(o[k])) out[k] = Math.round(clamp(o[k], min, max));
  }
  return out;
}

// Where a dragged edge lands. px: the raw height; min/max: the limits; points: extra snap points
// (the default size); step/base: when set, the height moves in whole steps above base (the
// playlist's rows above its fixed chrome), so it never stops on a half row.
export function snapHeight(px, { min, max, points = [], step = 0, base = 0 }) {
  const lo = Math.min(min, max);
  let h = clamp(px, lo, max);
  if (step > 0) {
    const fit = (v) => base + Math.round((v - base) / step) * step;
    const minRows = base + Math.ceil((lo - base) / step) * step;
    const maxRows = base + Math.floor((max - base) / step) * step;
    return Math.round(clamp(fit(h), minRows, Math.max(minRows, maxRows)));
  }
  for (const p of [...points, lo, max]) {
    if (Number.isFinite(p) && Math.abs(h - p) <= SNAP_PX) { h = p; break; }
  }
  return Math.round(clamp(h, lo, max));
}

// A named map of EQ settings { key: { eq: [10], preamp } }, at most `cap` entries (the newest
// kept), keys matching `keyRe`. Used for your presets and for Auto's per-track EQ.
export function cleanEqMap(o, cap, keyRe) {
  if (!o || typeof o !== 'object') return {};
  const ok = Object.entries(o).filter(([k, v]) => keyRe.test(k) && v && Array.isArray(v.eq) && v.eq.length === EQ_BANDS.length);
  return Object.fromEntries(ok.slice(-cap).map(([k, v]) => [k, { eq: cleanBands(v.eq), preamp: clamp(num(Number(v.preamp), 0), EQ_MIN, EQ_MAX) }]));
}
// What Auto remembers an EQ under: a station's or link's address, a file's name.
export function trackKey(t) {
  if (!t) return '';
  if (t.kind === 'file') return `file:${t.title}`;
  return t.url || t.uri || (t.vid ? `yt:${t.vid}` : t.list ? `yt-list:${t.list}` : '');
}

// Visualizer auto-cycle choices, in seconds; 0 = lock the current one.
export const VIS_CYCLES = Object.freeze([0, 15, 30, 60]);

// Windowshade: a shaded section shows only its caption strip.
export const SHADE_IDS = Object.freeze(['main', 'vis', 'eq', 'pl']);
// A skin id's shape only; the panel falls back when the skin no longer exists.
// A renamed skin's old id reads as its new one (lib/skins/aliases.js).
export const cleanSkinId = (v) => (typeof v === 'string' && /^[a-z0-9][a-z0-9-]{1,39}$/.test(v) ? currentSkinId(v) : null);
export function cleanShaded(o) {
  const out = {};
  for (const k of SHADE_IDS) if (o?.[k] === true) out[k] = true;
  return out;
}

// R7 extras. Brightness 10–100% in 5% steps; the wake time is HH:MM, 24-hour; the station is a
// playlist entry's id (empty: the first radio station in the playlist).
export const WALL_BRIGHT_DEFAULT = 0.6;
export const SLEEP_MINS = [0, 15, 30, 60, 90];
export const SLEEP_FADE_MS = 30000;
export function cleanBright(v) {
  const n = Number(v);
  if (v === null || v === undefined || v === '' || !Number.isFinite(n)) return WALL_BRIGHT_DEFAULT;
  return Math.round(Math.max(0.1, Math.min(1, n)) * 20) / 20;
}
export function cleanWake(o) {
  const w = o && typeof o === 'object' ? o : {};
  return {
    on: w.on === true,
    time: typeof w.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(w.time) ? w.time : '07:00',
    id: typeof w.id === 'string' && w.id.length <= 80 ? w.id : '',
  };
}
// The sleep timer's volume factor: 1 until the last SLEEP_FADE_MS, then down to 0 in a line.
export function sleepFactor(remainingMs) {
  if (!(remainingMs > 0)) return 0;
  return Math.min(1, remainingMs / SLEEP_FADE_MS);
}
// Is it time to wake? `now` a Date; `fired` the last "YYYY-MM-DD HH:MM" that already fired.
export function wakeDue(wake, now, fired) {
  if (!wake?.on) return null;
  const pad = (n) => String(n).padStart(2, '0');
  const hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  if (hm !== wake.time) return null;
  const key = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${hm}`;
  return key === fired ? null : key;
}

// A first visit's prefs: the public demo's, with whatever the host set through configure().
export function defaultPrefs() {
  const host = hostSettings();
  return {
    playlist: host.starters.slice(0, host.startCount).map((p, i) => ({ ...p, id: `pick-${i}` })),
    shuffle: false, repeat: false,
    volume: 0.8, eqOn: true, eq: EQ_BANDS.map(() => 0), preamp: 0,
    vizMode: MINI_VIS_DEFAULT, favourites: [], bigVis: BIG_VIS_DEFAULT,
    showEq: false, showPl: true, showVis: true, plView: 'playlist', heights: {}, shaded: {},
    // The player's skin. Linked (the default here, where the page is the player): the picker sets
    // the whole page's skin. Unlinked: the player wears its own (ampSkin, seeded from the page's)
    // and the page keeps its skin; an imported .wsz is worn this way.
    ampSkin: null, ampSkinLinked: true,
    // Floating sections; absent = docked in the stack.
    dock: {},
    // EQ: your saved presets { name: { eq, preamp } }, and Auto: an EQ remembered per track.
    eqPresets: {}, eqAuto: false, eqByTrack: {},
    doubleSize: false, // Ctrl+D
    // Visualizer: the MilkDrop preset last shown, and auto-cycle seconds (0 = locked).
    bcPreset: '', visCycle: 0,
    // Extras: the desktop wallpaper's brightness while it follows audio, wake-to-radio, and
    // the startup sound (off by default).
    wallBright: WALL_BRIGHT_DEFAULT, wake: { on: false, time: '07:00', id: '' }, sting: false,
    // An imported .wsz skin's colours; worn when ampSkin is 'wsz'.
    ampCustom: null,
    // Classic mode: draw the main window from the imported skin's bitmaps.
    classic: false,
    // Deck mode: the hardware-style front panel built from the Script Wizards kit.
    deck: false,
    // The Classic playlist window's size, in its 25×29 steps.
    classicPl: [0, 2],
    ...host.defaults,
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
  // playing: drop it. Tracks the visitor added keep their own ids and stay. A host can turn this
  // off (its stored starters are the visitor's own stations, not a demo list).
  if (hostSettings().retireStarters) {
    const starters = new Set(hostSettings().starters.map((p) => p.url));
    const kept = playlist.filter((t) => !STARTER_ID.test(t.id) || starters.has(t.url));
    playlist = kept.length || !playlist.length ? kept : d.playlist;
  }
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
    heights: cleanHeights(o.heights),
    shaded: cleanShaded(o.shaded),
    ampSkin: cleanSkinId(o.ampSkin),
    ampSkinLinked: typeof o.ampSkinLinked === 'boolean' ? o.ampSkinLinked : d.ampSkinLinked,
    dock: cleanDock(o.dock),
    eqPresets: cleanEqMap(o.eqPresets, 40, /^[^\u0000-\u001f]{1,24}$/),
    eqAuto: o.eqAuto === true,
    eqByTrack: cleanEqMap(o.eqByTrack, 300, /^.{1,600}$/),
    doubleSize: o.doubleSize === true,
    bcPreset: typeof o.bcPreset === 'string' ? o.bcPreset.slice(0, 200) : '',
    visCycle: VIS_CYCLES.includes(o.visCycle) ? o.visCycle : 0,
    wallBright: cleanBright(o.wallBright),
    wake: cleanWake(o.wake),
    sting: o.sting === true,
    ampCustom: aliasBase(cleanCustomSkin(o.ampCustom, (id) => !!cleanSkinId(id) && id !== 'wsz')),
    classic: o.classic === true,
    deck: o.deck === true,
    classicPl: cleanPlSteps(o.classicPl),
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
    heights: cleanHeights(p.heights),
    shaded: cleanShaded(p.shaded),
    ampSkin: cleanSkinId(p.ampSkin), ampSkinLinked: !!p.ampSkinLinked,
    dock: cleanDock(p.dock),
    eqPresets: cleanEqMap(p.eqPresets, 40, /^[^\u0000-\u001f]{1,24}$/),
    eqAuto: !!p.eqAuto,
    eqByTrack: cleanEqMap(p.eqByTrack, 300, /^.{1,600}$/),
    doubleSize: !!p.doubleSize,
    bcPreset: typeof p.bcPreset === 'string' ? p.bcPreset.slice(0, 200) : '',
    visCycle: VIS_CYCLES.includes(p.visCycle) ? p.visCycle : 0,
    wallBright: cleanBright(p.wallBright),
    wake: cleanWake(p.wake),
    sting: !!p.sting,
    ampCustom: cleanCustomSkin(p.ampCustom, (id) => !!cleanSkinId(id) && id !== 'wsz'),
    classic: !!p.classic,
    deck: !!p.deck,
    classicPl: cleanPlSteps(p.classicPl),
  });
}
