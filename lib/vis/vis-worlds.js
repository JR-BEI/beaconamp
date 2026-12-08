// Visualizer maths: Corridor (an original retro raycaster), Flyover (voxel terrain), Skyline,
// Ripples (water), Vectors (wireframe solids). Pure: no DOM, no React.
import { clamp } from './currents';

const TAU = Math.PI * 2;

// Wrap an angle difference into (-π, π].
export function wrapAngle(a) {
  let x = a % TAU;
  if (x > Math.PI) x -= TAU;
  if (x <= -Math.PI) x += TAU;
  return x;
}

// ─── Corridor: maze, tour, raycast, textures ─────────────────────────────────
// A cols × rows grid (both odd): 1 = wall, 0 = open. Recursive backtracker from (1, 1), then
// `loops` fraction of the interior walls that separate two open cells are knocked out, so the
// walk isn't all dead ends.
export function makeMaze(cols, rows, rnd = Math.random, loops = 0.08) {
  const g = new Uint8Array(cols * rows).fill(1);
  g[cols + 1] = 0;
  const stack = [[1, 1]];
  const dirs = [[2, 0], [-2, 0], [0, 2], [0, -2]];
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const opts = dirs.filter(([dx, dy]) => {
      const nx = x + dx, ny = y + dy;
      return nx > 0 && ny > 0 && nx < cols - 1 && ny < rows - 1 && g[ny * cols + nx] === 1;
    });
    if (!opts.length) { stack.pop(); continue; }
    const [dx, dy] = opts[Math.min(opts.length - 1, (rnd() * opts.length) | 0)];
    g[(y + dy / 2) * cols + x + dx / 2] = 0;
    g[(y + dy) * cols + x + dx] = 0;
    stack.push([x + dx, y + dy]);
  }
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      const i = y * cols + x;
      if (!g[i]) continue;
      const horiz = !g[i - 1] && !g[i + 1] && g[i - cols] && g[i + cols];
      const vert = !g[i - cols] && !g[i + cols] && g[i - 1] && g[i + 1];
      if ((horiz || vert) && rnd() < loops) g[i] = 0;
    }
  }
  return { cols, rows, g };
}

// A closed walk over every open cell (DFS from the start, recording the backtracking), as cell
// indices. Consecutive entries are neighbours; the last entry is the start again.
export function mazeTour(m) {
  const { cols, g } = m;
  const start = cols + 1;
  const seen = new Uint8Array(g.length);
  const nb = [1, cols, -1, -cols];
  const stack = [start], it = [0], tour = [start];
  seen[start] = 1;
  while (stack.length) {
    const top = stack[stack.length - 1];
    const k = it[it.length - 1];
    if (k < 4) {
      it[it.length - 1] = k + 1;
      const n = top + nb[k];
      if (!g[n] && !seen[n]) { seen[n] = 1; stack.push(n); it.push(0); tour.push(n); }
    } else {
      stack.pop(); it.pop();
      if (stack.length) tour.push(stack[stack.length - 1]);
    }
  }
  return tour;
}

// DDA raycast from (px, py) along (rdx, rdy). out = { dist, side, cell, wallX }:
// dist is perpendicular (no fish-eye), side 0 = hit an x-facing wall, wallX ∈ [0, 1) along it.
export function castRay(m, px, py, rdx, rdy, out = {}) {
  const { cols, g } = m;
  let mx = px | 0, my = py | 0;
  const ddx = rdx === 0 ? 1e30 : Math.abs(1 / rdx), ddy = rdy === 0 ? 1e30 : Math.abs(1 / rdy);
  let stepX, stepY, sdx, sdy;
  if (rdx < 0) { stepX = -1; sdx = (px - mx) * ddx; } else { stepX = 1; sdx = (mx + 1 - px) * ddx; }
  if (rdy < 0) { stepY = -1; sdy = (py - my) * ddy; } else { stepY = 1; sdy = (my + 1 - py) * ddy; }
  let side = 0, n = 0;
  while (n++ < 128) {
    if (sdx < sdy) { sdx += ddx; mx += stepX; side = 0; } else { sdy += ddy; my += stepY; side = 1; }
    if (mx < 0 || my < 0 || mx >= cols || my >= m.rows || g[my * cols + mx]) break;
  }
  const dist = Math.max(1e-4, side === 0 ? sdx - ddx : sdy - ddy);
  let wallX = side === 0 ? py + dist * rdy : px + dist * rdx;
  wallX -= Math.floor(wallX);
  out.dist = dist; out.side = side; out.cell = my * cols + mx; out.wallX = wallX;
  return out;
}

// Wall textures as material ids (64 × 64): 0 face, 1 seam/mortar, 2 neon strip, 3 face (alt).
// Variant 0 = brick, 1 = panels with a neon strip at eye level.
export const WTEX = 64;
export const MAT = { FACE: 0, SEAM: 1, NEON: 2, FACE_ALT: 3 };
export function makeWallTextures() {
  const brick = new Uint8Array(WTEX * WTEX), panel = new Uint8Array(WTEX * WTEX);
  for (let v = 0; v < WTEX; v++) {
    for (let u = 0; u < WTEX; u++) {
      const row = v >> 3, off = row & 1 ? 8 : 0, bu = (u + off) & 15;
      const mortar = (v & 7) === 7 || bu === 15;
      const alt = ((((u + off) >> 4) * 7 + row * 3) % 5) === 0;
      brick[v * WTEX + u] = mortar ? MAT.SEAM : alt ? MAT.FACE_ALT : MAT.FACE;
      const seam = u === 0 || u === 31 || v === 0 || v === 63 || v === 20 || v === 44;
      const neon = v >= 29 && v <= 34;
      panel[v * WTEX + u] = neon ? MAT.NEON : seam ? MAT.SEAM : u > 31 ? MAT.FACE_ALT : MAT.FACE;
    }
  }
  return [brick, panel];
}

// Stable per-cell hash in [0, 1), for choosing a wall's texture and colour.
export const cellHash = (i) => { let x = (i * 2654435761) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; return (x >>> 0) / 4294967296; };

// ─── Flyover: a tileable heightmap ───────────────────────────────────────────
// Diamond-square on a size × size torus (size a power of two), normalised to [0, 1].
export function makeTerrain(size = 256, rnd = Math.random, rough = 0.55) {
  const h = new Float32Array(size * size), m = size - 1;
  const at = (x, y) => h[((y & m) * size) + (x & m)];
  const set = (x, y, v) => { h[((y & m) * size) + (x & m)] = v; };
  set(0, 0, 0.5);
  let step = size, scale = 1;
  while (step > 1) {
    const half = step >> 1;
    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        const avg = (at(x, y) + at(x + step, y) + at(x, y + step) + at(x + step, y + step)) / 4;
        set(x + half, y + half, avg + (rnd() - 0.5) * scale);
      }
    }
    for (let y = 0; y < size; y += half) {
      for (let x = (y / half) % 2 === 0 ? half : 0; x < size; x += step) {
        const avg = (at(x - half, y) + at(x + half, y) + at(x, y - half) + at(x, y + half)) / 4;
        set(x, y, avg + (rnd() - 0.5) * scale);
      }
    }
    step = half; scale *= rough;
  }
  let lo = Infinity, hi = -Infinity;
  for (const v of h) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo || 1;
  for (let i = 0; i < h.length; i++) h[i] = (h[i] - lo) / span;
  return h;
}

export const SEA = 0.34; // heights below this render as flat water

// ─── Skyline ─────────────────────────────────────────────────────────────────
// A row of buildings in pixels: { x, w, h (0..1), bin, seed, antenna }. Gaps between them vary.
export function makeCity(width, bins, rnd = Math.random, minW = 40, maxW = 120) {
  const out = [];
  let x = 0;
  while (x < width + maxW) {
    const w = minW + rnd() * (maxW - minW);
    out.push({ x, w, h: 0.3 + 0.7 * rnd() ** 1.4, bin: (rnd() * bins) | 0, seed: (rnd() * 1e9) | 0, antenna: rnd() < 0.25 });
    x += w + 4 + rnd() * 14;
  }
  return out;
}

// Scroll a row left by dx; buildings that leave on the left re-enter on the right.
export function scrollCity(city, dx, width, rnd = Math.random) {
  let right = -Infinity;
  for (const b of city) right = Math.max(right, b.x + b.w);
  for (const b of city) {
    b.x -= dx;
    if (b.x + b.w < 0) {
      b.x = Math.max(right, width) + 4 + rnd() * 14;
      right = b.x + b.w;
      b.seed = (rnd() * 1e9) | 0;
    }
  }
  return city;
}

// Is window (i, j) of building `seed` lit during `epoch`? About `frac` of them are.
export function windowLit(seed, i, j, epoch, frac) {
  let x = (seed ^ Math.imul(i + 1, 73856093) ^ Math.imul(j + 1, 19349663) ^ Math.imul(epoch + 1, 83492791)) >>> 0;
  x ^= x >>> 13; x = Math.imul(x, 1274126177) >>> 0; x ^= x >>> 16;
  return (x >>> 0) / 4294967296 < frac;
}

// ─── Ripples: two-buffer water ───────────────────────────────────────────────
export function makeWater(w, h) { return { w, h, a: new Float32Array(w * h), b: new Float32Array(w * h) }; }

// A drop of radius r cells and depth amp at (x, y).
export function dropWater(W, x, y, r, amp) {
  const { w, h, a } = W;
  const R = Math.max(1, Math.round(r));
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > R) continue;
      const cx = x + dx, cy = y + dy;
      if (cx < 1 || cy < 1 || cx >= w - 1 || cy >= h - 1) continue;
      a[cy * w + cx] -= amp * (0.5 + 0.5 * Math.cos((d / R) * Math.PI));
    }
  }
  return W;
}

// One step of the classic ripple filter; the edges stay still.
export function stepWater(W, damp = 0.986) {
  const { w, h, a, b } = W;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      b[i] = ((a[i - 1] + a[i + 1] + a[i - w] + a[i + w]) * 0.5 - b[i]) * damp;
    }
  }
  W.a = b; W.b = a;
  return W;
}

// Surface slope → palette index (128 = flat).
export function waterIndices(W, idx, gain = 90) {
  const { w, h, a } = W;
  idx.fill(128);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      const s = (a[i - 1] - a[i + 1]) + (a[i - w] - a[i + w]);
      const v = 128 + s * gain;
      idx[i] = v < 0 ? 0 : v > 255 ? 255 : v | 0;
    }
  }
  return idx;
}

// ─── Vectors: wireframe solids ───────────────────────────────────────────────
// { verts: [[x, y, z]…] (scaled to unit radius), edges: [[i, j]…] }.
function solid(verts) {
  let r = 0;
  for (const v of verts) r = Math.max(r, Math.hypot(...v));
  const vs = verts.map((v) => v.map((c) => c / r));
  let min = Infinity;
  for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) min = Math.min(min, Math.hypot(vs[i][0] - vs[j][0], vs[i][1] - vs[j][1], vs[i][2] - vs[j][2]));
  const edges = [];
  for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) {
    if (Math.hypot(vs[i][0] - vs[j][0], vs[i][1] - vs[j][1], vs[i][2] - vs[j][2]) < min * 1.001 + 1e-9) edges.push([i, j]);
  }
  return { verts: vs, edges };
}

function grid(nu, nv, fn, wrapV) {
  const verts = [], edges = [];
  const rows = wrapV ? nv : nv + 1;
  for (let j = 0; j < rows; j++) for (let i = 0; i < nu; i++) verts.push(fn(i / nu, j / nv));
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < nu; i++) {
      const k = j * nu + i;
      edges.push([k, j * nu + ((i + 1) % nu)]);
      if (wrapV || j < nv) edges.push([k, ((j + 1) % rows) * nu + i]);
    }
  }
  return { verts, edges };
}

const PHI = (1 + Math.sqrt(5)) / 2;
export const VECTOR_SHAPES = {
  icosa: () => solid([[0, 1, PHI], [0, -1, PHI], [0, 1, -PHI], [0, -1, -PHI], [1, PHI, 0], [-1, PHI, 0], [1, -PHI, 0], [-1, -PHI, 0], [PHI, 0, 1], [-PHI, 0, 1], [PHI, 0, -1], [-PHI, 0, -1]]),
  torus: () => grid(18, 9, (u, v) => {
    const a = u * TAU, b = v * TAU, R = 0.72, r = 0.28;
    return [(R + r * Math.cos(b)) * Math.cos(a), r * Math.sin(b), (R + r * Math.cos(b)) * Math.sin(a)];
  }, true),
  cube: () => solid([[-1, -1, -1], [1, -1, -1], [-1, 1, -1], [1, 1, -1], [-1, -1, 1], [1, -1, 1], [-1, 1, 1], [1, 1, 1]]),
  sphere: () => {
    const s = grid(14, 8, (u, v) => {
      const a = u * TAU, b = (v - 0.5) * Math.PI;
      return [Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)];
    }, false);
    // The poles collapse a ring of points to one place; drop the zero-length edges there.
    s.edges = s.edges.filter(([i, j]) => Math.hypot(s.verts[i][0] - s.verts[j][0], s.verts[i][1] - s.verts[j][1], s.verts[i][2] - s.verts[j][2]) > 1e-6);
    return s;
  },
  octa: () => solid([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]),
};
export const VECTOR_ORDER = ['icosa', 'torus', 'cube', 'sphere', 'octa'];

// Rotate (about x, then y, then z) and perspective-project. out = Float32Array(n * 3):
// screen x, y in units of `scale` from the centre, and depth z (positive = away).
export function projectSolid(verts, rx, ry, rz, camDist, out = new Float32Array(verts.length * 3)) {
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  for (let i = 0; i < verts.length; i++) {
    let [x, y, z] = verts[i];
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    const f = camDist / (camDist + z);
    out[i * 3] = x * f; out[i * 3 + 1] = y * f; out[i * 3 + 2] = z;
  }
  return out;
}

// Which shape(s) show at time t: a, b indices into VECTOR_ORDER and mix ∈ [0, 1].
export function shapeAt(t, period = 14, fade = 1.5) {
  const T = Math.max(0, t || 0), n = VECTOR_ORDER.length;
  const k = Math.floor(T / period), into = T - k * period;
  const mix = into > period - fade ? clamp((into - (period - fade)) / fade, 0, 1) : 0;
  return { a: k % n, b: (k + 1) % n, mix };
}
