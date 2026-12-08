// Visualizer maths: a synthetic beat clock, Warp, Plasma, Fire, Lissajous (Radial reuses the
// spectrum), MilkDrop presets and Shuffle. Pure: no DOM, no React. The beat exists so that idle
// motion reads as music; with real audio it follows the music's energy.
import { clamp } from './currents';
import { paletteAt, mixColor } from './vis';

const TAU = Math.PI * 2;

// ─── Beat clock ──────────────────────────────────────────────────────────────
// Tempo follows energy: 78 BPM calm → 150 BPM flat out. The idle signal runs at IDLE_BPM.
export const bpmFor = (energy) => 78 + 72 * clamp(Number.isFinite(energy) ? energy : 0, 0, 1);

export const IDLE_BPM = 100;

export const makeBeat = () => ({ phase: 0, count: 0, kick: 1, accent: true, hit: false });

// Advance the clock in place. kick ∈ [0, 1] decays within each beat; every 4th beat is an
// accent (full kick), the others are 0.6. `hit` is true on the frame a beat lands. A finite
// `bpm` fixes the tempo (the idle signal); otherwise it follows energy.
export function stepBeat(b, dt, energy, bpm) {
  b.hit = false;
  b.phase += Math.max(0, dt || 0) * (Number.isFinite(bpm) && bpm > 0 ? bpm : bpmFor(energy)) / 60;
  while (b.phase >= 1) { b.phase -= 1; b.count += 1; b.hit = true; }
  b.accent = b.count % 4 === 0;
  b.kick = Math.exp(-7 * b.phase) * (b.accent ? 1 : 0.6);
  return b;
}

// ─── Shuffle ─────────────────────────────────────────────────────────────────
export const SHUFFLE_PERIOD_S = 75;
export function shuffleNext(cur, kinds, rnd = Math.random) {
  const pool = kinds.filter((k) => k !== cur);
  if (!pool.length) return cur;
  return pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
}

// A fixed table of uniform randoms; hot loops step through it instead of calling Math.random.
export function randTable(n = 4096, seed = 1) {
  let s = seed >>> 0;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; out[i] = s / 4294967296; }
  return out;
}

// ─── Warp (starfield) ────────────────────────────────────────────────────────
// Stars live in x, y ∈ [-1, 1] and depth z ∈ (0, 1]; they fly toward the viewer (z → 0).
export const starCount = (w, h) => clamp(Math.round((Math.max(0, w) * Math.max(0, h)) / 2600), 250, 1400);

// Depth units per second. The kick gives the "punch it" surge.
export const warpSpeed = (energy, kick = 0) => 0.12 + 0.55 * clamp(energy || 0, 0, 1) + 0.9 * clamp(kick || 0, 0, 1);

// Colour group: 0 = vis-peak (60%), 1 = currents-1 (24%), 2 = vis-mid (16%).
export function spawnStar(s, rnd = Math.random, far = true) {
  s.x = rnd() * 2 - 1;
  s.y = rnd() * 2 - 1;
  s.z = far ? 0.7 + rnd() * 0.3 : 0.05 + rnd() * 0.95;
  s.pz = s.z;
  const g = rnd();
  s.g = g < 0.6 ? 0 : g < 0.84 ? 1 : 2;
  return s;
}

// Move one star; true → it has reached the viewer and must respawn.
export function stepStar(s, dz) {
  s.pz = s.z;
  s.z -= dz;
  return s.z <= 0.03;
}

// Screen position of a star at depth z. f = focal length in pixels.
export const projectStar = (s, z, cx, cy, f) => [cx + (s.x / z) * f, cy + (s.y / z) * f];

// ─── Plasma ──────────────────────────────────────────────────────────────────
// Four summed sine fields: columns, rows, a diagonal and a radial term whose centre wanders.
// Every sine comes from a 1024-entry LUT and the radial distances from a table twice the
// canvas size, so a moving centre is only an index offset. Cost is a few array reads per pixel.
const LUT_N = 1024;
const LUT_MASK = LUT_N - 1;

export function makePlasma(w, h) {
  const lut = new Float32Array(LUT_N);
  for (let i = 0; i < LUT_N; i++) lut[i] = Math.sin((i / LUT_N) * TAU);
  const W = w * 2, H = h * 2;
  const m = Math.max(1, Math.min(w, h));
  const dist = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) dist[y * W + x] = Math.hypot(x - w, y - h) / m;
  return { w, h, W, lut, dist, m, colX: new Float32Array(w), rowY: new Float32Array(h), diag: new Float32Array(w + h) };
}

// Write one frame of palette indices (0..255) into idx (Uint8Array w*h).
// ox, oy ∈ [0, 1]: where the radial centre sits. kickWarp bends the field on the beat.
export function plasmaIndices(pl, t, ox, oy, idx) {
  const { w, h, W, lut, dist, m, colX, rowY, diag } = pl;
  const per = LUT_N / m; // LUT steps per pixel at 1 cycle per short edge
  const c1 = 1.7 * per, c2 = 2.3 * per, c3 = 1.1 * per, c4 = 3.1 * LUT_N;
  const p1 = t * 0.55 * LUT_N, p2 = -t * 0.4 * LUT_N, p3 = t * 0.7 * LUT_N, p4 = -t * 0.9 * LUT_N;
  for (let x = 0; x < w; x++) colX[x] = lut[((x * c1 + p1) | 0) & LUT_MASK];
  for (let y = 0; y < h; y++) rowY[y] = lut[((y * c2 + p2) | 0) & LUT_MASK];
  for (let k = 0; k < w + h; k++) diag[k] = lut[((k * c3 + p3) | 0) & LUT_MASK];
  const dx = Math.round(clamp(ox, 0, 1) * w), dy = Math.round(clamp(oy, 0, 1) * h);
  let i = 0;
  for (let y = 0; y < h; y++) {
    const ry = rowY[y];
    const drow = (y + dy) * W + dx;
    for (let x = 0; x < w; x++, i++) {
      const v = colX[x] + ry + diag[x + y] + lut[((dist[drow + x] * c4 + p4) | 0) & LUT_MASK];
      idx[i] = ((v + 4) * 31.875) | 0; // [-4, 4] → [0, 255]
    }
  }
  return idx;
}

// 256-entry RGBA palette (Uint8ClampedArray 1024) cycling the token colours with soft bands of
// transparency, so the desktop shows through. `phase` rotates it (classic palette cycling).
export function plasmaPalette(colors, phase, kick = 0, out = new Uint8ClampedArray(1024)) {
  const lift = 1 + 0.35 * clamp(kick, 0, 1);
  for (let i = 0; i < 256; i++) {
    const u = i / 256;
    const c = paletteAt(colors, u * 2 + phase);
    const band = 0.5 + 0.5 * Math.cos(u * TAU * 3 + phase * TAU);
    const a = clamp((0.14 + 0.5 * band * band) * lift, 0, 0.85) * (c[3] ?? 1);
    out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = a * 255;
  }
  return out;
}

// idx (palette indices) → RGBA pixels.
export function indicesToPixels(idx, pal, px) {
  for (let i = 0, j = 0; i < idx.length; i++, j += 4) {
    const k = idx[i] << 2;
    px[j] = pal[k]; px[j + 1] = pal[k + 1]; px[j + 2] = pal[k + 2]; px[j + 3] = pal[k + 3];
  }
  return px;
}

// ─── Fire ────────────────────────────────────────────────────────────────────
// The classic cellular fire: the bottom row is fuel; every frame each cell copies the cell below
// it, shifted a random step sideways and cooled by a random amount. Heat is in [0, 1].
export function makeFire(w, h) {
  return { w, h, heat: new Float32Array(w * h), fuel: new Float32Array(w), rand: randTable(4096, 20261204), ri: 0 };
}

// How far up the flames reach, as a fraction of the height: 35% idle → 62% flat out.
export const fireHeight = (energy, kick = 0) => 0.35 + 0.22 * clamp(energy || 0, 0, 1) + 0.05 * clamp(kick || 0, 0, 1);

// Fuel row: tongues from noise, louder with energy and the kick, flickering when services are down.
export function fireFuel(f, sig, t, noise) {
  const e = clamp(sig.energy ?? sig.cpu ?? 0, 0, 1), kick = clamp(sig.kick || 0, 0, 1), down = clamp(sig.down || 0, 0, 1);
  const base = 0.62 + 0.3 * e + 0.15 * kick;
  const { fuel, w, rand } = f;
  for (let x = 0; x < w; x++) {
    const tongue = 0.55 + 0.45 * noise(x * 0.045 + 0.5, t * 0.9, 0.5) + 0.25 * noise(x * 0.16 + 3.5, t * 2.3, 1.5);
    const r = rand[(f.ri = (f.ri + 7) & 4095)];
    const flick = down > 0 && r < down * 0.5 ? -0.6 : 0;
    fuel[x] = clamp(base * tongue + 0.15 * (r - 0.5) + flick, 0, 1);
  }
  return fuel;
}

// One fire step. `height` from fireHeight; `wind` ∈ [-1, 1] leans the flames.
export function stepFire(f, height, wind = 0) {
  const { w, h, heat, fuel, rand } = f;
  const bottom = (h - 1) * w;
  for (let x = 0; x < w; x++) heat[bottom + x] = fuel[x];
  const cool = 2 / Math.max(4, h * height); // mean cooling per row = 1 / (rows the flame reaches)
  const lean = clamp(wind, -1, 1);
  let ri = f.ri;
  for (let y = 1; y < h; y++) {
    const row = y * w, up = row - w;
    for (let x = 0; x < w; x++) {
      const r = rand[ri]; ri = (ri + 1) & 4095;
      let nx = x + ((r * 3) | 0) - 1;
      if (lean && rand[(ri + 1999) & 4095] < Math.abs(lean) * 0.5) nx += lean > 0 ? 1 : -1;
      if (nx < 0) nx = 0; else if (nx >= w) nx = w - 1;
      const v = heat[row + x] - r * cool;
      heat[up + nx] = v > 0 ? v : 0;
    }
  }
  f.ri = ri;
  return f;
}

// Warm = reads as flame (yellow, orange, red): red channel leads blue and keeps up with green.
export const isWarm = (c) => c[0] >= 0.85 * c[1] && c[0] > c[2] + 40;

// 256-entry RGBA fire palette: clear → vis-high → middle → vis-peak (white-hot core). The middle
// is vis-mid only when it is warm (Winamp's yellow); a green or blue vis-mid made the flames' core
// green, so other skins blend vis-high toward the peak instead.
export function firePalette(colors, out = new Uint8ClampedArray(1024)) {
  const hi = colors['vis-high'], peak = colors['vis-peak'];
  const mid = isWarm(colors['vis-mid']) ? colors['vis-mid'] : mixColor(hi, peak, 0.45);
  const stops = [
    [0, hi, 0], [0.18, hi, 0.5], [0.45, mid, 0.85], [0.78, peak, 0.95], [1, peak, 1],
  ];
  for (let i = 0; i < 256; i++) {
    const u = i / 255;
    let k = 0;
    while (k < stops.length - 2 && u > stops[k + 1][0]) k++;
    const [u0, c0, a0] = stops[k], [u1, c1, a1] = stops[k + 1];
    const f = (u - u0) / (u1 - u0 || 1);
    const c = mixColor(c0, c1, f);
    const a = (a0 + (a1 - a0) * f) * (c[3] ?? 1);
    out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = a * 255;
  }
  return out;
}

export function heatToPixels(heat, pal, px) {
  for (let i = 0, j = 0; i < heat.length; i++, j += 4) {
    const k = ((heat[i] * 255) | 0) << 2;
    px[j] = pal[k]; px[j + 1] = pal[k + 1]; px[j + 2] = pal[k + 2]; px[j + 3] = pal[k + 3];
  }
  return px;
}

// ─── Lissajous (XY vectorscope) ──────────────────────────────────────────────
// n points as [x0, y0, x1, y1, …] in roughly [-1, 1]. The y frequency morphs slowly between 2
// and 5, the phase drifts so the figure turns, energy adds wobble, offline services add hash.
export function lissajousPoints(n, sig, t, noise, out = new Float32Array(n * 2)) {
  const e = clamp(sig.energy ?? sig.cpu ?? 0, 0, 1);
  const a = 3;
  const b = 3.5 + 1.5 * noise(t * 0.045 + 0.5, 1.5, 3.5) * 1.6;
  const phi = t * 0.6;
  const wob = 0.03 + 0.1 * e + 0.3 * clamp(sig.down || 0, 0, 1);
  for (let i = 0; i < n; i++) {
    const s = n > 1 ? i / (n - 1) : 0;
    const ang = s * TAU;
    const x = Math.sin(a * ang + phi) * (1 + wob * noise(s * 9 + 0.5, t * 1.3, 1.5));
    const y = Math.sin(b * ang) * (1 + wob * noise(s * 9 + 3.5, t * 1.3, 4.5));
    out[i * 2] = clamp(x, -1.5, 1.5);
    out[i * 2 + 1] = clamp(y, -1.5, 1.5);
  }
  return out;
}

// ─── MilkDrop presets ────────────────────────────────────────────────────────
// Each preset is the wave shape drawn over the feedback, plus whether the feedback mirrors
// left↔right (a kaleidoscope) and a spin bias.
export const MILK_PRESETS = [
  { shape: 'rings', mirror: false, spin: 1 },
  { shape: 'rose', mirror: true, spin: -1.4 },
  { shape: 'wave', mirror: false, spin: 0.3 },
  { shape: 'burst', mirror: true, spin: 2 },
  { shape: 'spiral', mirror: false, spin: -2.2 },
];
export const SEGMENT_SHAPES = new Set(['burst']); // pairs of points are separate segments
export const MILK_PERIOD_S = 22;
export const MILK_FADE_S = 3;

// Which preset(s) are on at wall time `time` (seconds): a, b are indices, mix ∈ [0, 1] is how far
// the crossfade from a to b has got (smoothstepped).
export function presetAt(time, count, period = MILK_PERIOD_S, fade = MILK_FADE_S) {
  const T = Math.max(0, time || 0);
  const k = Math.floor(T / period);
  const into = T - k * period;
  const a = k % count, b = (a + 1) % count;
  let mix = into > period - fade ? (into - (period - fade)) / fade : 0;
  mix = mix * mix * (3 - 2 * mix);
  return { a, b, mix };
}

// Shape points relative to the centre, in units of min(w, h). `aspect` = w / min(w, h) (for the
// horizontal wave). p = milkdropParams(...).
export function milkShape(shape, n, p, t, noise, aspect = 1.6, out = new Float32Array(n * 2)) {
  const R = p.radius, wob = p.wobble;
  for (let i = 0; i < n; i++) {
    const s = n > 1 ? i / (n - 1) : 0;
    let x = 0, y = 0;
    if (shape === 'rose') {
      const th = s * TAU, k = 5;
      const r = R * 1.35 * (0.5 + 0.5 * Math.cos(k * th + t * 0.7)) * (1 + 0.3 * wob * noise(Math.cos(th) + 2.5, Math.sin(th) + 2.5, t));
      x = Math.cos(th + t * 0.2) * r; y = Math.sin(th + t * 0.2) * r;
    } else if (shape === 'wave') {
      x = (s - 0.5) * aspect * 0.92;
      y = (0.05 + 0.18 * wob) * (Math.sin(s * TAU * 3 + t * 2.4) * 0.6 + noise(s * 7 + 0.5, t * 1.6, 2.5));
    } else if (shape === 'burst') {
      const spoke = i >> 1, spokes = Math.max(1, n >> 1);
      const th = (spoke / spokes) * TAU + t * 0.15;
      const r = (i & 1) ? R * (0.7 + 1.1 * Math.abs(noise(spoke * 0.61 + 0.5, t * 1.8, 5.5)) * (1 + wob)) : R * 0.25;
      x = Math.cos(th) * r; y = Math.sin(th) * r;
    } else if (shape === 'spiral') {
      const th = s * TAU * 3 + t * 0.9;
      const r = R * 1.5 * s * (1 + 0.25 * wob * noise(s * 6 + 0.5, t, 7.5));
      x = Math.cos(th) * r; y = Math.sin(th) * r;
    } else { // rings
      const th = s * TAU;
      const r = R * (1 + wob * noise(Math.cos(th) * 1.5 + 2.5, Math.sin(th) * 1.5 + 2.5, t * 0.9));
      x = Math.cos(th) * r; y = Math.sin(th) * r;
    }
    out[i * 2] = x; out[i * 2 + 1] = y;
  }
  return out;
}
