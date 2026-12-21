// What a page that hosts BeaconAmp may change: its starter stations and the prefs a first visit
// starts with. Call configure() once, before the player first loads (the engine reads storage on
// first use, not on import), e.g. from the host's own module that renders the player. Left alone,
// these are the public demo's settings.
import { DEMO_STATIONS } from './demo-stations';

// Prefs a host may give a first visit. Stored prefs always win over these.
const DEFAULT_KEYS = Object.freeze({
  showVis: 'boolean', showPl: 'boolean', showEq: 'boolean', ampSkinLinked: 'boolean',
  plView: ['playlist', 'radio'],
});

const cleanStation = (s) => (s && typeof s.url === 'string' && /^https?:\/\//i.test(s.url) && typeof s.title === 'string' && s.title.trim()
  ? Object.freeze({ kind: 'radio', title: s.title.trim().slice(0, 200), url: s.url, ...(Number.isFinite(s.bitrate) ? { bitrate: s.bitrate } : {}), ...(typeof s.tags === 'string' ? { tags: s.tags.slice(0, 200) } : {}) })
  : null);

const PUBLIC = Object.freeze({
  starters: DEMO_STATIONS,  // the Picks list, and where a first playlist comes from
  startCount: Infinity,     // how many starters a first playlist holds
  retireStarters: true,     // drop a stored starter (id pick-N) that left the starter list
  rotateStart: true,        // open a first visit on a random starter
  defaults: Object.freeze({}),
});

let host = PUBLIC;
const listeners = new Set();

export const hostSettings = () => host;

// configure({ starters?, startCount?, retireStarters?, rotateStart?, defaults? }) → true when taken.
// Unknown keys and bad values throw, so a typo in the host shows up at once.
export function configure(opts = {}) {
  const next = { ...host };
  for (const [k, v] of Object.entries(opts)) {
    if (k === 'starters') {
      if (!Array.isArray(v) || !v.length) throw new TypeError('configure: starters must be a non-empty array of { title, url }');
      const list = v.map(cleanStation);
      if (list.some((s) => !s)) throw new TypeError('configure: every starter needs a title and an http(s) url');
      next.starters = Object.freeze(list);
    } else if (k === 'startCount') {
      if (!(Number.isInteger(v) && v > 0) && v !== Infinity) throw new TypeError('configure: startCount must be a positive integer');
      next.startCount = v;
    } else if (k === 'retireStarters' || k === 'rotateStart') {
      if (typeof v !== 'boolean') throw new TypeError(`configure: ${k} must be true or false`);
      next[k] = v;
    } else if (k === 'defaults') {
      const d = {};
      for (const [dk, dv] of Object.entries(v || {})) {
        const kind = DEFAULT_KEYS[dk];
        const ok = Array.isArray(kind) ? kind.includes(dv) : typeof dv === kind;
        if (!ok) throw new TypeError(`configure: defaults.${dk} is not a setting a host can change, or has a bad value`);
        d[dk] = dv;
      }
      next.defaults = Object.freeze(d);
    } else {
      throw new TypeError(`configure: unknown setting "${k}"`);
    }
  }
  host = Object.freeze(next);
  let applied = true;
  for (const fn of listeners) if (fn() === false) applied = false;
  if (!applied) console.warn('BeaconAmp configure() came after the player loaded; it applies from the next page load.');
  return applied;
}

// The engine listens: fn() rebuilds its first-visit state and returns true, or returns false when
// it has already loaded and the change must wait for the next page load.
export function onConfigure(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// For tests.
export function resetHost() { host = PUBLIC; }
