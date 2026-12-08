// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import beacon from './beacon';
import {
  SKINS, SKIN_IDS, SKIN_KEYS, DEFAULT_SKIN_ID, FALLBACK_SKIN_ID, STORAGE_KEY,
  getSkin, resolveTokens, cycleSkinId, applySkin, bootstrapScript, readStoredSkinId,
  validateSkin,
} from './index';

function rootTokens() {
  const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8');
  const root = css.slice(css.indexOf(':root {'), css.indexOf('\n}\n', css.indexOf(':root {')));
  const out = {};
  for (const m of root.matchAll(/^\s*--([a-z0-9-]+):\s*(.+?);\s*(?:\/\*.*)?$/gm)) out[m[1]] = m[2].trim();
  return out;
}

describe('beacon is the :root baseline', () => {
  it('every beacon token equals its globals.css :root value', () => {
    const root = rootTokens();
    for (const [k, v] of Object.entries(beacon.tokens)) {
      expect(root[k], `--${k} missing from :root`).toBeDefined();
      expect(root[k], `--${k} drifted`).toBe(v);
    }
  });
  it('covers every :root token except the locked identity/position sets', () => {
    const skippable = (k) => k.startsWith('pos-') || k.startsWith('id-');
    const missing = Object.keys(rootTokens()).filter(k => !skippable(k) && !(k in beacon.tokens));
    expect(missing).toEqual([]);
  });
});

describe('registry', () => {
  it('registers both Wave 2 skins, default first, fallback present', () => {
    expect(SKIN_IDS).toContain(DEFAULT_SKIN_ID);
    expect(SKIN_IDS).toContain(FALLBACK_SKIN_ID);
    expect(SKINS.length).toBeGreaterThanOrEqual(2);
  });
  it('every skin only uses contract keys with non-empty string values', () => {
    for (const s of SKINS) for (const [k, v] of Object.entries(s.tokens)) {
      expect(SKIN_KEYS).toContain(k);
      expect(typeof v).toBe('string');
      expect(v.trim()).not.toBe('');
    }
  });
  it('resolveTokens fills every contract key', () => {
    for (const id of SKIN_IDS) expect(Object.keys(resolveTokens(id)).sort()).toEqual([...SKIN_KEYS].sort());
  });
  it('getSkin falls back to the default on unknown ids', () => {
    expect(getSkin('nope').id).toBe(DEFAULT_SKIN_ID);
  });
  it('cycles forward and backward with wraparound', () => {
    const first = SKIN_IDS[0], last = SKIN_IDS[SKIN_IDS.length - 1];
    expect(cycleSkinId(last, 1)).toBe(first);
    expect(cycleSkinId(first, -1)).toBe(last);
    expect(cycleSkinId('unknown', 1)).toBe(SKIN_IDS[1 % SKIN_IDS.length]);
  });
});

describe('applySkin', () => {
  beforeEach(() => { localStorage.clear(); document.documentElement.removeAttribute('style'); });
  it('writes every token, stamps data-skin, persists, and emits', () => {
    const seen = vi.fn();
    window.addEventListener('beacon:skin', (e) => seen(e.detail.id));
    const id = applySkin(FALLBACK_SKIN_ID);
    const el = document.documentElement;
    expect(id).toBe(FALLBACK_SKIN_ID);
    expect(el.getAttribute('data-skin')).toBe(FALLBACK_SKIN_ID);
    expect(el.style.getPropertyValue('--bg-primary')).toBe(beacon.tokens['bg-primary']);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(FALLBACK_SKIN_ID);
    expect(seen).toHaveBeenCalledWith(FALLBACK_SKIN_ID);
  });
  it('switching back to the baseline restores every :root value (no stale overrides)', () => {
    applySkin(DEFAULT_SKIN_ID);
    applySkin(FALLBACK_SKIN_ID);
    const el = document.documentElement;
    for (const [k, v] of Object.entries(beacon.tokens)) expect(el.style.getPropertyValue('--' + k)).toBe(v);
  });
  it('unknown stored id boots on the default', () => {
    localStorage.setItem(STORAGE_KEY, 'garbage');
    expect(readStoredSkinId()).toBe(DEFAULT_SKIN_ID);
  });
});

describe('bootstrap script', () => {
  it('is self-contained JS that applies the stored skin before hydration', () => {
    localStorage.setItem(STORAGE_KEY, FALLBACK_SKIN_ID);
    document.documentElement.removeAttribute('style');
    new Function(bootstrapScript())();
    expect(document.documentElement.getAttribute('data-skin')).toBe(FALLBACK_SKIN_ID);
    expect(document.documentElement.style.getPropertyValue('--amber')).toBe(beacon.tokens.amber);
    localStorage.setItem(STORAGE_KEY, 'garbage');
    new Function(bootstrapScript())();
    expect(document.documentElement.getAttribute('data-skin')).toBe(DEFAULT_SKIN_ID);
  });
});

describe('reduced-motion guard (Wave 4)', () => {
  const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8');
  const block = css.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/);

  it('globals.css has a prefers-reduced-motion block that targets every element', () => {
    expect(block).not.toBeNull();
    expect(block[1]).toMatch(/\*,\s*\*::before,\s*\*::after\s*\{/);
  });
  it('neutralises animations and transitions with !important (inline styles cannot out-rank it)', () => {
    for (const prop of ['animation-duration', 'animation-iteration-count', 'animation-delay', 'transition-duration', 'transition-delay']) {
      expect(block[1], prop).toMatch(new RegExp(`${prop}:[^;]*!important`));
    }
    expect(block[1]).toMatch(/animation-iteration-count:\s*1\s*!important/);
  });
  it('no registered skin carries motion in a token — --glow is a static box-shadow', () => {
    for (const s of SKINS) for (const [k, v] of Object.entries(s.tokens)) {
      expect(v, `${s.id} --${k}`).not.toMatch(/animation|keyframes|infinite|transition/i);
    }
  });
  it('the registry drops a skin whose token value carries motion', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bad = { id: 'x', label: 'X', tokens: { glow: 'pulse 2s infinite' } };
    expect(validateSkin(bad)).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('carries motion'));
    expect(validateSkin({ id: 'y', label: 'Y', tokens: { glow: '0 0 7px rgba(34,255,95,0.45)' } })).toBe(true);
    warn.mockRestore();
  });
});
