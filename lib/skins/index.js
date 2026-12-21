// Skin registry — plain data, no React. Server-safe (app/layout.js imports it to
// build the pre-paint bootstrap) and client-safe (applySkin touches the DOM).
//
// Adding a skin: create lib/skins/<id>.js exporting { id, label, note, tokens }.
// That is the only edit — scripts/gen-skins-manifest.mjs regenerates manifest.js
// (the import list) before every dev/build/test. Nothing else in the repo may
// name a skin id (scripts/drift-lint.mjs `skin-id` rule fails any component
// that does), and scripts/skin-contrast.mjs must admit the new palette.
//
// Contract: `beacon` is the baseline — its tokens equal `:root` in globals.css.
// Every other skin is resolved on top of it, so a skin only lists what differs.

import beacon from './beacon';
import manifest from './manifest';
import { skinAliases, currentSkinId, setSkinAliases } from './aliases';

const CANDIDATES = manifest;

export const STORAGE_KEY = 'beacon.skin';
export const FALLBACK_SKIN_ID = beacon.id;
export const DEFAULT_SKIN_ID = 'archiver-night';
export const SKIN_EVENT = 'beacon:skin';

// The token contract: the set of keys a skin may set, defined by the baseline.
export const SKIN_KEYS = Object.freeze(Object.keys(beacon.tokens));
const KEY_SET = new Set(SKIN_KEYS);

// Tokens are static values. A glow/pulse must never ride in on a token — the
// prefers-reduced-motion guard in globals.css assumes the only motion in the
// app is declared in CSS/components it already covers.
const MOTION = /\banimation\b|@keyframes|\binfinite\b|\btransition\b/i;

// Load-time validation. A skin with a bad shape, an unknown token key, or a
// token value carrying motion is dropped (console.warn names the file + key)
// so it can never half-render.
export function validateSkin(skin) {
  const file = `lib/skins/${skin?.id ?? '?'}.js`;
  if (!skin || typeof skin.id !== 'string' || !skin.id || typeof skin.label !== 'string') {
    console.warn(`[skins] ${file}: missing id/label — skin dropped`);
    return false;
  }
  if (!skin.tokens || typeof skin.tokens !== 'object') {
    console.warn(`[skins] ${file}: missing tokens map — skin dropped`);
    return false;
  }
  for (const [k, v] of Object.entries(skin.tokens)) {
    if (!KEY_SET.has(k)) {
      console.warn(`[skins] ${file}: unknown token key "${k}" — skin dropped`);
      return false;
    }
    if (typeof v !== 'string' || !v.trim()) {
      console.warn(`[skins] ${file}: token "${k}" must be a non-empty string — skin dropped`);
      return false;
    }
    if (MOTION.test(v)) {
      console.warn(`[skins] ${file}: token "${k}" carries motion ("${v}") — tokens are static values; skin dropped`);
      return false;
    }
  }
  return true;
}

export const SKINS = Object.freeze(CANDIDATES.filter(validateSkin));
const BY_ID = Object.fromEntries(SKINS.map(s => [s.id, s]));
export const SKIN_IDS = Object.freeze(SKINS.map(s => s.id));
export { skinAliases, currentSkinId, setSkinAliases };

export function getSkin(id) {
  return BY_ID[id] || BY_ID[DEFAULT_SKIN_ID] || BY_ID[FALLBACK_SKIN_ID];
}

// Full token map for a skin — baseline with the skin's overrides on top.
export function resolveTokens(id) {
  const skin = getSkin(id);
  return { ...beacon.tokens, ...(skin ? skin.tokens : {}) };
}

export function cycleSkinId(fromId, dir = 1) {
  if (SKIN_IDS.length === 0) return FALLBACK_SKIN_ID;
  const i = Math.max(0, SKIN_IDS.indexOf(fromId));
  return SKIN_IDS[(i + dir + SKIN_IDS.length) % SKIN_IDS.length];
}

export function readStoredSkinId() {
  try {
    const id = currentSkinId(localStorage.getItem(STORAGE_KEY));
    return BY_ID[id] ? id : DEFAULT_SKIN_ID;
  } catch {
    return DEFAULT_SKIN_ID;
  }
}

export function readCurrentSkinId() {
  if (typeof document === 'undefined') return DEFAULT_SKIN_ID;
  const id = document.documentElement.getAttribute('data-skin');
  return BY_ID[id] ? id : readStoredSkinId();
}

// The whole switch: write every token onto <html>, stamp data-skin (a styling
// hook only — no component may read it), persist, and notify listeners.
export function applySkin(id, { persist = true, root } = {}) {
  const skin = getSkin(id);
  const el = root || (typeof document !== 'undefined' ? document.documentElement : null);
  if (!skin || !el) return null;
  const tokens = resolveTokens(skin.id);
  for (const [k, v] of Object.entries(tokens)) el.style.setProperty('--' + k, v);
  el.setAttribute('data-skin', skin.id);
  if (persist) {
    try { localStorage.setItem(STORAGE_KEY, skin.id); } catch {}
  }
  if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent(SKIN_EVENT, { detail: { id: skin.id } }));
  }
  return skin.id;
}

// Inline pre-paint bootstrap for app/layout.js: runs before hydration so a
// reload lands directly on the stored skin with no flash. Unknown or missing
// stored id → clean boot on the default. Self-contained (no imports).
export function bootstrapScript() {
  const data = JSON.stringify({
    key: STORAGE_KEY,
    def: DEFAULT_SKIN_ID,
    tokens: Object.fromEntries(SKIN_IDS.map(id => [id, resolveTokens(id)])),
    alias: skinAliases(),
  });
  return (
    '(function(){try{var S=' + data + ';var id=null;' +
    'try{id=localStorage.getItem(S.key)}catch(e){}' +
    'if(id&&Object.prototype.hasOwnProperty.call(S.alias,id))id=S.alias[id];' +
    'if(!id||!S.tokens[id])id=S.def;' +
    'var r=document.documentElement,t=S.tokens[id];' +
    'for(var k in t)r.style.setProperty("--"+k,t[k]);' +
    'r.setAttribute("data-skin",id)}catch(e){}})();'
  );
}
