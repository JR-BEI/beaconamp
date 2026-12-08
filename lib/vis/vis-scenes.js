// Visualizer maths: Tunnel, Lava Lamp, Horizon, Ridges, Fireworks, Life. Pure: no DOM, no React.
// The signal is the idle drift or the real audio, plus the beat clock (./vis-modes.js).
import { clamp } from './currents';
import { mixColor } from './vis';

const TAU = Math.PI * 2;

// ─── Tunnel ──────────────────────────────────────────────────────────────────
// Angle and depth tables twice the canvas size, so a wandering centre is only an index offset
// (the same trick as the plasma). The texture is the classic XOR pattern.
export const TEX = 256;

export function makeTunnel(w, h) {
  const W = w * 2, H = h * 2;
  const m = Math.max(1, Math.min(w, h));
  const ang = new Uint8Array(W * H), depth = new Uint16Array(W * H), shade = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, dx = x - w, dy = y - h;
      const d = Math.hypot(dx, dy) / m; // in short-edge units
      ang[i] = ((Math.atan2(dy, dx) / TAU + 0.5) * TEX) & 255;
      depth[i] = Math.min(65535, ((0.3 / Math.max(d, 0.02)) * TEX) | 0);
      shade[i] = clamp((d - 0.03) / 0.4, 0, 1) * 255; // the far end (centre) fades out
    }
  }
  const tex = new Uint8Array(TEX * TEX);
  for (let v = 0; v < TEX; v++) for (let u = 0; u < TEX; u++) tex[v * TEX + u] = (u ^ v) & 255;
  return { w, h, W, ang, depth, shade, tex };
}

// One frame of RGBA into px. z = distance flown (texture rows), spin = turns, ox/oy ∈ [0, 1] place
// the vanishing point. pal = 256-entry RGBA palette.
export function tunnelFrame(tn, z, spin, ox, oy, pal, px) {
  const { w, h, W, ang, depth, shade, tex } = tn;
  const zi = (z * TEX) | 0, si = (spin * TEX) | 0;
  const dx = Math.round(clamp(ox, 0, 1) * w), dy = Math.round(clamp(oy, 0, 1) * h);
  let j = 0;
  for (let y = 0; y < h; y++) {
    const row = (y + dy) * W + dx;
    for (let x = 0; x < w; x++, j += 4) {
      const k = row + x;
      const u = ((ang[k] << 1) + si) & 255; // the texture wraps twice around the tube
      const v = (depth[k] + zi) & 255;
      const c = tex[(v << 8) | u] << 2;
      px[j] = pal[c]; px[j + 1] = pal[c + 1]; px[j + 2] = pal[c + 2];
      px[j + 3] = (pal[c + 3] * shade[k]) / 255;
    }
  }
  return px;
}

// ─── Lava Lamp (metaballs) ───────────────────────────────────────────────────
export const LAVA_BALLS = 7;
export const LAVA_MAX_F = 4; // field values map [0, 4] → palette [0, 255]

// Ball centres in [0, 1] of the canvas and radii in short-edge units. Wax drifts slowly, mostly
// up and down; energy and the kick swell it.
export function lavaBalls(n, sig, t, noise, out = []) {
  const e = clamp(sig.energy ?? sig.cpu ?? 0, 0, 1), k = clamp(sig.kick || 0, 0, 1);
  for (let i = 0; i < n; i++) {
    const b = out[i] || (out[i] = {});
    b.x = 0.5 + 0.62 * noise(i * 1.7 + 0.5, t * 0.045, 0.5);
    b.y = 0.5 + 0.75 * noise(i * 2.3 + 5.5, t * 0.06, 3.5);
    b.r = (0.06 + 0.035 * (i % 3)) * (1 + 0.25 * e + 0.15 * k);
  }
  out.length = n;
  return out;
}

// Field → palette indices (Uint8Array w*h).
export function lavaField(w, h, balls, idx) {
  const m = Math.min(w, h), n = balls.length;
  const bx = new Float32Array(n), by = new Float32Array(n), r2 = new Float32Array(n);
  for (let i = 0; i < n; i++) { bx[i] = balls[i].x * w; by[i] = balls[i].y * h; r2[i] = (balls[i].r * m) ** 2; }
  const scale = 255 / LAVA_MAX_F;
  let p = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      let f = 0;
      for (let i = 0; i < n; i++) { const dx = x - bx[i], dy = y - by[i]; f += r2[i] / (dx * dx + dy * dy + 1); }
      idx[p] = f >= LAVA_MAX_F ? 255 : (f * scale) | 0;
    }
  }
  return idx;
}

// Build a 256-entry RGBA palette from stops [[u, colour, alpha], …] (u ∈ [0, 1], ascending).
export function rampPalette(stops, out = new Uint8ClampedArray(1024)) {
  for (let i = 0; i < 256; i++) {
    const u = i / 255;
    let k = 0;
    while (k < stops.length - 2 && u > stops[k + 1][0]) k++;
    const [u0, c0, a0] = stops[k], [u1, c1, a1] = stops[k + 1];
    const f = clamp((u - u0) / (u1 - u0 || 1), 0, 1);
    const c = mixColor(c0, c1, f);
    out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2];
    out[i * 4 + 3] = (a0 + (a1 - a0) * f) * (c[3] ?? 1) * 255;
  }
  return out;
}

// Clear outside the wax, a soft rim glow, a hard edge at f = 1, then a body that heats inward.
export function lavaPalette(colors) {
  const rim = colors['currents-1'], body = colors['vis-mid'], hot = colors['vis-high'];
  const core = mixColor(hot, colors['vis-peak'], 0.6); // a pure-peak core turned merged blobs white
  const at = (f) => f / LAVA_MAX_F;
  return rampPalette([
    [0, rim, 0], [at(0.5), rim, 0], [at(0.97), rim, 0.45],
    [at(1.0), body, 0.85], [at(2.4), hot, 0.9], [1, core, 0.95],
  ]);
}

// ─── Horizon (synthwave) ─────────────────────────────────────────────────────
// Floor rows as fractions of the floor height (0 = horizon, 1 = bottom edge), nearest first.
// phase ∈ [0, 1) scrolls them toward the viewer.
export function gridRows(phase, n, out = []) {
  out.length = 0;
  const p = ((phase % 1) + 1) % 1;
  for (let k = 0; k < n; k++) {
    const f = 1 / (k + 1 - p);
    if (f <= 1.05) out.push(f);
  }
  return out;
}

// Mountain heights along the horizon: bass at the edges, low in the middle behind the sun.
export function mountainProfile(levels, cols, out = new Float32Array(cols)) {
  const n = levels.length;
  for (let c = 0; c < cols; c++) {
    const f = cols > 1 ? c / (cols - 1) : 0.5;
    const edge = Math.abs(f - 0.5) * 2; // 0 centre → 1 edge
    const bin = Math.min(n - 1, Math.max(0, Math.round((1 - edge) * (n - 1))));
    out[c] = clamp(levels[bin] * (0.25 + 0.75 * edge), 0, 1);
  }
  // One smoothing pass so the range reads as mountains, not bars.
  let prev = out[0];
  for (let c = 1; c < cols - 1; c++) { const cur = out[c]; out[c] = (prev + 2 * cur + out[c + 1]) / 4; prev = cur; }
  return out;
}

// ─── Ridges (spectrogram waterfall) ──────────────────────────────────────────
// One ridgeline: bass in the centre, a bell window so the edges stay flat, a little noise so
// rows differ. `row` is the row's serial number (stable per row as it scrolls).
export function ridgeProfile(levels, cols, noise, t, row, out = new Float32Array(cols)) {
  const n = levels.length;
  for (let c = 0; c < cols; c++) {
    const f = cols > 1 ? c / (cols - 1) : 0.5;
    const centre = Math.abs(f - 0.5) * 2;
    const pos = centre * (n - 1), b0 = Math.min(n - 1, pos | 0), b1 = Math.min(n - 1, b0 + 1);
    const level = levels[b0] + (levels[b1] - levels[b0]) * (pos - b0); // interpolated: smooth ridges
    const win = Math.exp(-(((f - 0.5) / 0.2) ** 2));
    const grain = 0.75 + 0.25 * noise(c * 0.35 + 0.5, row * 0.37 + 0.5, t * 0.5);
    out[c] = clamp(win * (0.12 + 0.88 * level) * grain + 0.02 * noise(c * 1.7 + 0.5, row + 0.5, 1.5), 0, 1.2);
  }
  return out;
}

// ─── Fireworks ───────────────────────────────────────────────────────────────
// Bodies are { x, y, vx, vy, px, py, life } in pixels and seconds. Gravity and drag are per second.
export const MAX_SPARKS = 3000;

// A rocket from the bottom edge that peaks between 36% and 66% of the height.
export function launchRocket(w, h, g, rnd = Math.random) {
  const apex = h * (0.36 + 0.3 * rnd());
  const vy = -Math.sqrt(2 * g * apex);
  const x = w * (0.12 + 0.76 * rnd());
  return { x, y: h + 4, px: x, py: h + 4, vx: (rnd() - 0.5) * w * 0.04, vy, life: 10, hue: rnd() };
}

// A burst of n sparks from a rocket's position. Speeds are in short-edge units per second.
export function explode(r, n, m, rnd = Math.random) {
  const out = [];
  const power = m * (0.2 + 0.12 * rnd());
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU, s = power * (0.35 + 0.65 * Math.sqrt(rnd()));
    out.push({ x: r.x, y: r.y, px: r.x, py: r.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1.1 + 0.9 * rnd() });
  }
  return out;
}

// Advance one body in place; returns true when its life is spent.
export function stepBody(p, dt, g, drag = 0) {
  const k = drag ? Math.exp(-drag * dt) : 1;
  p.px = p.x; p.py = p.y;
  p.vx *= k;
  p.vy = p.vy * k + g * dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.life -= dt;
  return p.life <= 0;
}

// ─── Life ────────────────────────────────────────────────────────────────────
// Conway's B3/S23 on a torus. `age` counts generations alive (capped), `ghost` fades a dead
// cell out over a few generations.
export function makeLife(cols, rows) {
  const n = cols * rows;
  return { cols, rows, cells: new Uint8Array(n), next: new Uint8Array(n), age: new Uint8Array(n), ghost: new Float32Array(n), gen: 0 };
}

export function stepLife(L) {
  const { cols, rows, cells, next, age, ghost } = L;
  for (let y = 0; y < rows; y++) {
    const up = ((y + rows - 1) % rows) * cols, mid = y * cols, dn = ((y + 1) % rows) * cols;
    for (let x = 0; x < cols; x++) {
      const l = (x + cols - 1) % cols, r = (x + 1) % cols;
      const n = cells[up + l] + cells[up + x] + cells[up + r] + cells[mid + l] + cells[mid + r] + cells[dn + l] + cells[dn + x] + cells[dn + r];
      const i = mid + x, alive = cells[i];
      const live = n === 3 || (alive && n === 2) ? 1 : 0;
      next[i] = live;
      if (live) { age[i] = alive ? Math.min(255, age[i] + 1) : 0; ghost[i] = 0; }
      else { ghost[i] = alive ? 1 : ghost[i] * 0.7; age[i] = 0; }
    }
  }
  L.cells = next; L.next = cells;
  L.gen += 1;
  return L;
}

export const LIFE_PATTERNS = {
  glider: [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
  lwss: [[1, 0], [4, 0], [0, 1], [0, 2], [4, 2], [0, 3], [1, 3], [2, 3], [3, 3]],
  rpentomino: [[1, 0], [2, 0], [0, 1], [1, 1], [1, 2]],
  acorn: [[1, 0], [3, 1], [0, 2], [1, 2], [4, 2], [5, 2], [6, 2]],
};

// Stamp a pattern at (x, y) with rotation rot ∈ 0..3 (quarter turns), wrapping at the edges.
export function seedLife(L, name, x, y, rot = 0) {
  const pts = LIFE_PATTERNS[name] || LIFE_PATTERNS.glider;
  for (const [px, py] of pts) {
    let a = px, b = py;
    for (let k = 0; k < (rot & 3); k++) [a, b] = [-b, a];
    const cx = (((x + a) % L.cols) + L.cols) % L.cols, cy = (((y + b) % L.rows) + L.rows) % L.rows;
    const i = cy * L.cols + cx;
    if (!L.cells[i]) { L.cells[i] = 1; L.age[i] = 0; L.ghost[i] = 0; }
  }
  return L;
}

// Random soup: each cell alive with probability `density`.
export function soupLife(L, density, rnd = Math.random) {
  for (let i = 0; i < L.cells.length; i++) { L.cells[i] = rnd() < density ? 1 : 0; L.age[i] = 0; L.ghost[i] = 0; }
  return L;
}

export const lifePopulation = (L) => { let s = 0; for (let i = 0; i < L.cells.length; i++) s += L.cells[i]; return s; };
