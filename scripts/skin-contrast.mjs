#!/usr/bin/env node
// Skin contrast gate. Resolves every skin in
// lib/skins/ on top of the beacon baseline and computes WCAG 2.x contrast ratios
// for the foreground/background pairs that fail first when a palette is lifted
// from a mockup. Exits non-zero if any pair is below its floor (4.5:1 body text,
// 3:1 large text / UI chrome). Part of `npm run verify`.
//
// Skin files are plain `export default { ... }` modules with extensionless
// imports elsewhere, so they are loaded here by reading the text and evaluating
// the object literal — no bundler needed.
//
// Usage: node scripts/skin-contrast.mjs [skin-id ...] [--verbose]

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SKIN_DIR = join(ROOT, 'lib', 'skins');
const SKIP = /^(index|manifest|use-skin|aliases)\.js$|\.test\.js$/;

const args = process.argv.slice(2);
const VERBOSE = args.includes('--verbose');
const ONLY = new Set(args.filter(a => !a.startsWith('--')));

// ── Load skins ───────────────────────────────────────────────────────────────
function loadSkin(file) {
  const src = readFileSync(join(SKIN_DIR, file), 'utf8');
  const body = src.replace(/^\s*export\s+default\s+/m, 'return ');
  return new Function(body)();
}
const files = readdirSync(SKIN_DIR).filter(f => f.endsWith('.js') && !SKIP.test(f)).sort();
const skins = files.map(loadSkin);
const beacon = skins.find(s => s.id === 'beacon');
if (!beacon) { console.error('skin-contrast: lib/skins/beacon.js (baseline) not found'); process.exit(2); }

// ── Color math ───────────────────────────────────────────────────────────────
// Resolve var(--x) references within a skin's own token map.
function resolveVars(value, tokens, depth = 0) {
  if (depth > 8) return value;
  return value.replace(/var\(--([a-z0-9-]+)\)/g, (_, k) =>
    k in tokens ? resolveVars(tokens[k], tokens, depth + 1) : `var(--${k})`);
}

// Parse a single color into [r,g,b,a] (0–255, 0–1). Supports #rgb(a), #rrggbb(aa),
// rgb()/rgba(), color-mix(in srgb, C N%, transparent), and a few keywords.
const KEYWORDS = { white: [255,255,255,1], black: [0,0,0,1], transparent: [0,0,0,0] };
function parseColor(s) {
  s = s.trim();
  if (KEYWORDS[s]) return KEYWORDS[s];
  let m;
  if ((m = s.match(/^#([0-9a-f]{3,8})$/i))) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map(c => c + c).join('');
    const n = parseInt(h.padEnd(8, 'f'), 16);
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, (n & 255) / 255];
  }
  if ((m = s.match(/^rgba?\(([^)]+)\)$/i))) {
    const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p[3] ?? 1];
  }
  if ((m = s.match(/^color-mix\(in srgb,\s*(.+?)\s+([\d.]+)%,\s*transparent\)$/i))) {
    const c = parseColor(m[1]);
    return c && [c[0], c[1], c[2], c[3] * (Number(m[2]) / 100)];
  }
  return null;
}

// Composite fg (with alpha) over an opaque bg → opaque rgb.
function over(fg, bg) {
  const a = fg[3];
  return [0, 1, 2].map(i => Math.round(fg[i] * a + bg[i] * (1 - a)));
}
function luminance([r, g, b]) {
  const ch = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}
function ratio(fg, bg) {
  const l1 = luminance(fg), l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// The first color-looking token inside a shadow/ring value (e.g. focus-ring).
function firstColor(value) {
  const m = value.match(/color-mix\([^)]*\)|rgba?\([^)]*\)|#[0-9a-f]{3,8}\b/i);
  return m ? parseColor(m[0]) : null;
}

// ── Pairs ────────────────────────────────────────────────────────────────────
// Each entry: [label, fg token, bg expression, floor]. A bg expression is either a
// token name, "tint:<token>:<pct>:<base>" meaning color-mix(token pct%, transparent)
// composited over base — the chip/badge recipe used ~150× in components/ — or
// "over:<token>:<base>" meaning the token's own alpha composited over <base> (taskbar
// buttons sit on taskbar-bg, not bg-card). A background token whose value is a
// linear-gradient(...) is tested against EVERY colour stop; the worst ratio counts.
//
// Floors: BODY (4.5) for anything set as running text; UI (3) for --text-dim
// (tracking labels, metadata — never body copy per globals.css) and for --amber
// as a colour (brand accent: logo, active nav, CTA fills). Text sitting ON an
// amber/info fill is body-floor because button labels are small.
const BODY = 4.5, UI = 3, VISIBLE = 1.5;
const SEM = ['positive', 'negative', 'warning', 'caution', 'info'];
const PAIRS = [
  ['text-primary on bg-card',       'text-primary',   'bg-card',   BODY],
  ['text-primary on bg-panel',      'text-primary',   'bg-panel',  BODY],
  ['text-primary on bg-primary',    'text-primary',   'bg-primary', BODY],
  ['text-secondary on bg-panel',    'text-secondary', 'bg-panel',  BODY],
  ['text-secondary on bg-card',     'text-secondary', 'bg-card',   BODY],
  ['text-dim on bg-card',           'text-dim',       'bg-card',   UI],
  ['text-dim on bg-panel',          'text-dim',       'bg-panel',  UI],
  ['text-dim on bg-elevated',       'text-dim',       'bg-elevated', UI],
  ['amber on bg-panel',             'amber',          'bg-panel',  UI],
  ['amber on bg-card',              'amber',          'bg-card',   UI],
  ['bg-primary (text) on amber fill', 'bg-primary',   'amber',     BODY],
  ['bg-primary (text) on info fill',  'bg-primary',   'semantic-info', BODY],
  ['lcd on lcdbg',                  'lcd',            'lcdbg',     BODY],
  ['focus-ring on bg-panel',        'focus-ring',     'bg-panel',  UI, { first: true }],
  ['border-bright on bg-card',      'border-bright',  'bg-card',   1.3],
  ...SEM.map(k => [`semantic-${k} on its 12% tint`, `semantic-${k}`, `tint:semantic-${k}:12:bg-card`, BODY]),
  ...SEM.map(k => [`semantic-${k} on bg-card`, `semantic-${k}`, 'bg-card', BODY]),
  ...['positive', 'negative', 'caution'].map(k =>
    [`semantic-${k}-bright on 20% tint`, `semantic-${k}-bright`, `tint:semantic-${k}:20:bg-card`, BODY]),
  // Window chrome
  ['titlebar-text-active on titlebar-bg-active', 'titlebar-text-active', 'titlebar-bg-active', BODY],
  ['titlebar-text on titlebar-bg',               'titlebar-text',        'titlebar-bg',        UI],
  ['window-control on titlebar-bg',              'window-control',       'titlebar-bg',        UI],
  ['window-control on titlebar-bg-active',       'window-control',       'titlebar-bg-active', UI],
  ['window-close-hover-text on close-hover-bg',  'window-close-hover-text', 'window-close-hover-bg', UI],
  ['window-border-active on desktop-bg',         'window-border-active', 'desktop-bg',         1.3],
  ['taskbar-text on taskbar-bg',                 'taskbar-text',         'taskbar-bg',         BODY],
  ['taskbar-text on taskbar-item-bg over bar',   'taskbar-text',         'over:taskbar-item-bg:taskbar-bg', BODY],
  ['taskbar-item-active-text on active-bg',      'taskbar-item-active-text', 'taskbar-item-active-bg', BODY],
  ['taskbar-indicator on taskbar-bg',            'taskbar-indicator',    'taskbar-bg',         UI],
  ['taskbar-indicator on taskbar-item-active-bg', 'taskbar-indicator',   'taskbar-item-active-bg', UI],
  ['snap-preview-border on desktop-bg',          'snap-preview-border',  'desktop-bg',         1.3],
  ['desktop-icon-text on label-bg over desktop', 'desktop-icon-text',    'over:desktop-icon-label-bg:desktop-bg', BODY],
  ['desktop-icon-selected-text on selected-bg',  'desktop-icon-selected-text', 'desktop-icon-selected-bg', BODY],
  ['desktop-icon-glyph on desktop-bg',           'desktop-icon-glyph',   'desktop-bg',         UI],
  // Animated wallpapers: busy label backing is body text; wallpaper inks are
  // decorative but must be visible on the floor, so no skin draws an invisible wallpaper.
  ['desktop-icon-text on label-bg-busy',         'desktop-icon-text',    'desktop-icon-label-bg-busy', BODY],
  ...['currents-1', 'currents-2', 'currents-3', 'vis-low', 'vis-mid', 'vis-high', 'vis-peak'].map(k =>
    [`desktop-${k} visible on desktop-bg`, `desktop-${k}`, 'desktop-bg', VISIBLE]),
];

// Split on top-level commas (ignores commas inside parentheses).
function splitTop(str) {
  const out = []; let depth = 0, cur = '';
  for (const ch of str) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// linear-gradient(<angle|to side>?, stop, stop, ...) -> parsed [r,g,b,a] per colour stop,
// or null if any stop is unparseable. Stops may carry trailing position(s) ("#000 40% 60%").
function gradientStops(raw) {
  const m = raw.trim().match(/^(?:repeating-)?linear-gradient\((.*)\)$/is);
  if (!m) return null;
  const parts = splitTop(m[1]);
  if (parts.length && /^(?:-?[\d.]+(?:deg|grad|rad|turn)|to\s+[a-z\s]+)$/i.test(parts[0])) parts.shift();
  if (parts.length < 2) return null;
  const stops = [];
  for (const part of parts) {
    const cm = part.match(/^(color-mix\((?:[^()]|\([^)]*\))*\)|rgba?\([^)]*\)|#[0-9a-f]{3,8}\b|[a-z]+)/i);
    const c = cm && parseColor(cm[1]);
    if (!c) return null;
    stops.push(c);
  }
  return stops;
}

// Opaque colours a token/expression paints: one for a flat colour, one per stop for a
// gradient (translucent stops composite over bg-card, as flat translucents do). null = unparseable.
// Expressions: "<token>", "tint:<token>:<pct>:<base>", "over:<token>:<base>".
function colorsOf(tokens, expr, opts = {}) {
  const floor = () => (opts.noFloor ? [[0, 0, 0]] : colorsOf(tokens, 'bg-card', { noFloor: true }) || [[0, 0, 0]]);
  const flatten = (stops, base) => stops.map((c, i) => (c[3] < 1 ? over(c, base[i % base.length]) : c.slice(0, 3)));
  const tint = expr.match(/^tint:([a-z0-9-]+):(\d+):([a-z0-9-]+)$/);
  if (tint) {
    const c = colorsOf(tokens, tint[1]); const base = colorsOf(tokens, tint[3]);
    if (!c || !base) return null;
    return base.map(b => over([c[0][0], c[0][1], c[0][2], Number(tint[2]) / 100], b));
  }
  const ov = expr.match(/^over:([a-z0-9-]+):([a-z0-9-]+)$/);
  if (ov) {
    const base = colorsOf(tokens, ov[2]);
    if (!base) return null;
    const raw = resolveVars(tokens[ov[1]] ?? '', tokens);
    const stops = gradientStops(raw) || (parseColor(raw) ? [parseColor(raw)] : null);
    if (!stops) return null;
    return base.flatMap(b => stops.map(c => (c[3] < 1 ? over(c, b) : c.slice(0, 3))));
  }
  const raw = resolveVars(tokens[expr] ?? '', tokens);
  const g = gradientStops(raw);
  if (g) return flatten(g, floor());
  const c = opts.first ? firstColor(raw) : parseColor(raw);
  return c ? flatten([c], floor()) : null;
}
// Single-colour view (foreground side): gradients are not valid foregrounds.
function colorOf(tokens, expr, opts = {}) {
  const cs = colorsOf(tokens, expr, opts);
  return cs && cs.length === 1 ? cs[0] : null;
}

// ── Run ──────────────────────────────────────────────────────────────────────
let failures = 0, checked = 0;
for (const skin of skins) {
  if (ONLY.size && !ONLY.has(skin.id)) continue;
  const tokens = { ...beacon.tokens, ...skin.tokens };
  const rows = [];
  for (const [label, fgKey, bgExpr, floor, opts] of PAIRS) {
    const fg = colorOf(tokens, fgKey, opts), bg = colorsOf(tokens, bgExpr);
    if (!fg || !bg) { rows.push({ label, ok: false, text: `unparseable (${fgKey}="${tokens[fgKey]}" / ${bgExpr})` }); failures++; continue; }
    const r = Math.min(...bg.map(b => ratio(fg, b))); checked++; // worst stop for gradients
    const ok = r >= floor;
    if (!ok) failures++;
    rows.push({ label, ok, text: `${r.toFixed(2)}:1 (min ${floor})` });
  }
  const bad = rows.filter(r => !r.ok);
  console.log(`${bad.length ? '✗' : '✓'} ${skin.id.padEnd(16)} ${skin.label}${bad.length ? ` — ${bad.length} below floor` : ''}`);
  for (const r of rows) if (!r.ok || VERBOSE) console.log(`    ${r.ok ? '  ' : '!!'} ${r.label.padEnd(40)} ${r.text}`);
}
console.log(`\nskin-contrast: ${checked} pairs checked across ${ONLY.size || skins.length} skins — ${failures ? `${failures} FAIL` : 'all pass'}`);
process.exit(failures ? 1 : 0);
