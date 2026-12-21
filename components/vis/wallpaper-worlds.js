// Visualizer renderers: Corridor (an original retro first-person raycaster), Flyover
// (voxel terrain), Skyline, Ripples, Vectors. Same contract as ./wallpaper-renderers.js (see its
// header for env and the renderer shape). Maths lives in lib/vis/vis-worlds.js.
// Canvas-context transforms only; never CSS transform/filter.
import { rgbaString, mixColor, paletteAt, spectrumTargets, makeSpectrum, stepSpectrum } from '../../lib/vis/vis';
import { indicesToPixels, isWarm } from '../../lib/vis/vis-modes';
import { rampPalette } from '../../lib/vis/vis-scenes';
import {
  wrapAngle, makeMaze, mazeTour, castRay, makeWallTextures, MAT, WTEX, cellHash,
  makeTerrain, SEA, makeCity, scrollCity, windowLit,
  makeWater, dropWater, stepWater, waterIndices,
  VECTOR_SHAPES, VECTOR_ORDER, projectSolid, shapeAt,
} from '../../lib/vis/vis-worlds';
import { fadeAlpha, kickOf, tempo, loopPalette, makeImage } from './wallpaper-renderers';

const seeded = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const scaled = (c, f) => [c[0] * f, c[1] * f, c[2] * f];
// The warm light used for windows: vis-mid when warm, else vis-high toward the peak (8c isWarm).
const warmLight = (c) => (isWarm(c['vis-mid']) ? c['vis-mid'] : mixColor(c['vis-high'], c['vis-peak'], 0.45));

// ─── Corridor ────────────────────────────────────────────────────────────────
const MAZE = 31, FOG = 9;
const cellXY = (c, cols) => [(c % cols) + 0.5, ((c / cols) | 0) + 0.5];
const corridor = {
  res: 1 / 5, // chunky pixels on purpose
  init(env, rnd = Math.random) {
    env.maze = makeMaze(MAZE, MAZE, rnd);
    env.tour = mazeTour(env.maze);
    env.seg = 0; env.prog = 0; env.walk = 0;
    const [ax, ay] = cellXY(env.tour[0], MAZE), [bx, by] = cellXY(env.tour[1], MAZE);
    env.ang = Math.atan2(by - ay, bx - ax);
    env.tex = makeWallTextures();
    env.hit = {};
    makeImage(env);
    this.recolor(env);
  },
  recolor(env) { env.palette = loopPalette(env.colors); },
  // `energy` defaults to the live signal; still() passes a fixed value so the still frame doesn't
  // move with the signal.
  walkStep(env, dt, energy = env.sig.energy) {
    const n = env.tour.length - 1;
    const [ax, ay] = cellXY(env.tour[env.seg], MAZE), [bx, by] = cellXY(env.tour[env.seg + 1], MAZE);
    const diff = wrapAngle(Math.atan2(by - ay, bx - ax) - env.ang);
    env.ang += diff * (1 - Math.exp(-dt / 0.14));
    if (Math.abs(diff) < 0.4) { // stop to turn at corners and dead ends
      const v = (1.1 + 1.6 * energy) * dt;
      env.prog += v; env.walk += v;
    }
    while (env.prog >= 1) { env.prog -= 1; env.seg = (env.seg + 1) % n; }
  },
  // `rnd` drives the offline-service lamp flicker; still() passes a seeded one.
  frame(env, dt, rnd = Math.random) {
    this.walkStep(env, dt);
    const { w, h, colors, maze, hit } = env;
    const px = env.img.data;
    const k = kickOf(env);
    const flicker = env.sig.down > 0 && rnd() < env.sig.down * 0.3 ? 0.35 : 1;
    const [ax, ay] = cellXY(env.tour[env.seg], MAZE), [bx, by] = cellXY(env.tour[env.seg + 1], MAZE);
    const posX = ax + (bx - ax) * env.prog, posY = ay + (by - ay) * env.prog;
    const dirX = Math.cos(env.ang), dirY = Math.sin(env.ang);
    const plane = 0.66 * (w / h) / 1.6, planeX = -dirY * plane, planeY = dirX * plane;
    const horizon = h / 2 + Math.sin(env.walk * Math.PI * 2) * h * 0.012; // a little head bob
    const posZ = h * 0.5;

    // Colours for this frame.
    const neutral = colors['currents-2'];
    const tileA = scaled(neutral, 0.3), tileB = scaled(neutral, 0.2), line = scaled(colors['currents-1'], 0.75);
    const ceil = scaled(neutral, 0.14), lamp = scaled(colors['vis-peak'], (0.55 + 0.45 * k) * flicker);

    // Floor and ceiling, cast row by row; fog fades to transparent so the desktop is the haze.
    const rx0 = dirX - planeX, ry0 = dirY - planeY, rx1 = dirX + planeX, ry1 = dirY + planeY;
    for (let y = 0; y < h; y++) {
      const p = y - horizon;
      const row = y * w * 4;
      const rowDist = Math.abs(p) < 0.5 ? Infinity : posZ / Math.abs(p);
      const fog = rowDist >= FOG ? 0 : 1 - rowDist / FOG;
      if (fog <= 0) { for (let x = 0; x < w; x++) px[row + x * 4 + 3] = 0; continue; }
      const a = fog * 255, isFloor = p > 0;
      const sx = (rowDist * (rx1 - rx0)) / w, sy = (rowDist * (ry1 - ry0)) / w;
      let fx = posX + rowDist * rx0, fy = posY + rowDist * ry0;
      for (let x = 0, j = row; x < w; x++, j += 4, fx += sx, fy += sy) {
        const cx = Math.floor(fx), cy = Math.floor(fy), ux = fx - cx, uy = fy - cy;
        let c;
        if (isFloor) c = ux < 0.04 || uy < 0.04 ? line : (cx + cy) & 1 ? tileA : tileB;
        else c = ((cx * 7 + cy * 13) & 3) === 0 && ux > 0.25 && ux < 0.75 && uy > 0.25 && uy < 0.75 ? lamp : ceil;
        px[j] = c[0]; px[j + 1] = c[1]; px[j + 2] = c[2]; px[j + 3] = a;
      }
    }

    // Walls, one ray per column.
    const seamBase = scaled(neutral, 0.22);
    const mats = [null, null, null, null]; // indexed by MAT, filled per column
    for (let x = 0; x < w; x++) {
      const camX = (2 * x) / w - 1;
      const rdx = dirX + planeX * camX, rdy = dirY + planeY * camX;
      castRay(maze, posX, posY, rdx, rdy, hit);
      const fog = 1 - hit.dist / FOG;
      if (fog <= 0) continue;
      const hsh = cellHash(hit.cell);
      const tex = env.tex[hsh < 0.45 ? 1 : 0];
      const tint = paletteAt(env.palette, hsh);
      const side = hit.side ? 0.72 : 1;
      mats[MAT.FACE] = scaled(mixColor(scaled(neutral, 0.5), scaled(tint, 0.5), 0.25), side);
      mats[MAT.FACE_ALT] = scaled(mixColor(scaled(neutral, 0.42), scaled(tint, 0.42), 0.25), side);
      mats[MAT.NEON] = scaled(tint, (0.55 + 0.45 * k) * flicker); // neon is not side-shaded
      mats[MAT.SEAM] = scaled(seamBase, side);
      let tx = (hit.wallX * WTEX) | 0;
      if ((hit.side === 0 && rdx > 0) || (hit.side === 1 && rdy < 0)) tx = WTEX - 1 - tx;
      const lineH = h / hit.dist, top = horizon - lineH / 2;
      const y0 = Math.max(0, Math.ceil(top)), y1 = Math.min(h, Math.ceil(top + lineH));
      const a = fog * 255;
      for (let y = y0; y < y1; y++) {
        const ty = (((y - top) * WTEX) / lineH) & (WTEX - 1);
        const m = tex[ty * WTEX + tx];
        const c = mats[m];
        const j = (y * w + x) * 4;
        px[j] = c[0]; px[j + 1] = c[1]; px[j + 2] = c[2]; px[j + 3] = a;
      }
    }
    env.ctx.putImageData(env.img, 0, 0);
  },
  // Reduced motion: the same frame on every redraw, so a fixed walk and a seeded flicker. The
  // `down` channel still dims the lamps, just not at random.
  still(env) {
    const rnd = seeded(20261204);
    this.init(env, rnd);
    for (let i = 0; i < 40; i++) this.walkStep(env, 1 / 20, 0.5);
    this.frame(env, 0, rnd);
  },
};

// ─── Flyover (voxel terrain) ─────────────────────────────────────────────────
const MAP = 256, HMAX = 48, MAXD = 260, FOVK = 0.8;
const flyover = {
  res: 1 / 5,
  init(env, rnd = Math.random) {
    env.map = makeTerrain(MAP, rnd);
    env.cx = 0; env.cy = 0; env.ang = 0.6; env.alt = null;
    env.yb = new Float32Array(env.w);
    makeImage(env);
    this.recolor(env);
  },
  recolor(env) {
    const c = env.colors;
    env.pal = rampPalette([
      [0, c['currents-1'], 0.5], [SEA, c['currents-1'], 0.6], [SEA + 0.01, c['vis-low'], 0.95],
      [0.6, c['vis-mid'], 1], [0.82, c['vis-high'], 1], [1, c['vis-peak'], 1],
    ]);
  },
  height(env, x, y) {
    const v = env.map[((y & 255) << 8) | (x & 255)];
    return v < SEA ? SEA : v;
  },
  frame(env, dt) {
    const { w, h, noise } = env;
    const e = env.sig.energy, k = kickOf(env);
    env.t += dt;
    env.ang += dt * 0.25 * noise(env.t * 0.05 + 0.5, 3.5, 1.5);
    const cosA = Math.cos(env.ang), sinA = Math.sin(env.ang);
    const speed = 10 + 26 * e + 18 * k;
    env.cx += cosA * speed * dt; env.cy += sinA * speed * dt;
    let ground = 0;
    for (const d of [0, 10, 20, 32]) ground = Math.max(ground, this.height(env, (env.cx + cosA * d) | 0, (env.cy + sinA * d) | 0));
    const target = ground * HMAX + 20;
    env.alt = env.alt == null ? target : env.alt + (target - env.alt) * (1 - Math.exp(-dt / 0.8));

    const px = env.img.data, yb = env.yb, map = env.map, pal = env.pal;
    px.fill(0);
    yb.fill(h);
    const horizon = h * 0.36 + k * h * 0.02;
    const scaleH = h * 1.1;
    const pxX = -sinA, pxY = cosA; // perpendicular to the view
    let z = 1, dz = 0.5;
    while (z < MAXD) {
      const lx = env.cx + z * (cosA - pxX * FOVK), ly = env.cy + z * (sinA - pxY * FOVK);
      const stepX = (2 * z * pxX * FOVK) / w, stepY = (2 * z * pxY * FOVK) / w;
      const fog = 1 - z / MAXD, fogA = fog ** 0.7;
      let hx = lx, hy = ly;
      for (let i = 0; i < w; i++, hx += stepX, hy += stepY) {
        const idx = (((hy | 0) & 255) << 8) | ((hx | 0) & 255);
        let hv = map[idx];
        if (hv < SEA) hv = SEA;
        const sy = ((env.alt - hv * HMAX) / z) * scaleH + horizon;
        if (sy >= yb[i]) continue;
        let hn = map[(idx + 1) & 65535];
        if (hn < SEA) hn = SEA;
        const shade = Math.min(1.3, Math.max(0.55, 1 + (hv - hn) * 8));
        const c = ((hv * 255) | 0) << 2;
        const r = pal[c] * shade, g = pal[c + 1] * shade, b = pal[c + 2] * shade, a = pal[c + 3] * fogA;
        const yTop = Math.max(0, Math.ceil(sy)), yEnd = Math.min(h, Math.ceil(yb[i]));
        for (let y = yTop, j = (yTop * w + i) * 4; y < yEnd; y++, j += w * 4) {
          px[j] = r; px[j + 1] = g; px[j + 2] = b; px[j + 3] = a;
        }
        yb[i] = sy < 0 ? 0 : sy;
      }
      z += dz; dz *= 1.012;
    }
    env.ctx.putImageData(env.img, 0, 0);
  },
  still(env) {
    this.init(env, seeded(20261204));
    env.t = 2;
    this.frame(env, 0);
  },
};

// ─── Skyline ─────────────────────────────────────────────────────────────────
const SKY_BINS = 16, WIN_W = 5, WIN_H = 6, WIN_DX = 10, WIN_DY = 14;
const skyline = {
  res: 1,
  init(env, rnd = Math.random) {
    env.rnd = rnd;
    env.spec = makeSpectrum(SKY_BINS);
    env.targets = new Float32Array(SKY_BINS);
    env.back = makeCity(env.w, SKY_BINS, rnd, 50, 140);
    env.front = makeCity(env.w, SKY_BINS, rnd, 60, 170);
    env.epoch = 0;
    this.recolor(env);
  },
  recolor(env) { env.light = warmLight(env.colors); },
  layer(env, city, maxH, front) {
    const { ctx, h, colors, spec } = env;
    const k = kickOf(env);
    const frac = 0.2 + 0.4 * env.sig.energy;
    const body = new Path2D(), lit = new Path2D(), masts = new Path2D(), beacons = new Path2D();
    for (const b of city) {
      const bh = maxH * b.h * (0.72 + 0.38 * spec.levels[b.bin]);
      const top = h - bh;
      body.rect(b.x, top, b.w, bh);
      const cols = Math.floor((b.w - 8) / WIN_DX), rows = Math.floor((bh - 12) / WIN_DY);
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          if (windowLit(b.seed, i, j, env.epoch, frac)) lit.rect(b.x + 6 + i * WIN_DX, top + 8 + j * WIN_DY, WIN_W, WIN_H);
        }
      }
      if (b.antenna) {
        const mx = b.x + b.w / 2, mh = maxH * 0.08;
        masts.moveTo(mx, top); masts.lineTo(mx, top - mh);
        beacons.moveTo(mx + 3, top - mh); beacons.arc(mx, top - mh, 3, 0, Math.PI * 2);
      }
    }
    ctx.fillStyle = rgbaString(front ? colors['currents-2'] : colors['currents-1'], front ? 0.16 : 0.08);
    ctx.fill(body);
    if (front) { ctx.lineWidth = 1; ctx.strokeStyle = rgbaString(colors['currents-2'], 0.35); ctx.stroke(body); }
    ctx.fillStyle = rgbaString(env.light, front ? 0.85 : 0.4); ctx.fill(lit);
    ctx.lineWidth = 1.2; ctx.strokeStyle = rgbaString(colors['currents-2'], front ? 0.5 : 0.25); ctx.stroke(masts);
    ctx.fillStyle = rgbaString(colors['vis-high'], (0.25 + 0.75 * k) * (front ? 1 : 0.6)); ctx.fill(beacons);
  },
  frame(env, dt) {
    const { ctx, w, h, colors } = env;
    const e = env.sig.energy;
    env.t += dt * tempo(env);
    spectrumTargets(SKY_BINS, env.sig, env.t, env.noise, env.targets);
    stepSpectrum(env.spec, env.targets, dt);
    if (env.beat?.hit) env.epoch += 1; // windows relight on the beat
    scrollCity(env.back, dt * (8 + 14 * e), w, env.rnd);
    scrollCity(env.front, dt * (18 + 30 * e), w, env.rnd);
    ctx.clearRect(0, 0, w, h);
    const m = Math.min(w, h);
    const mx = w * 0.8, my = h * 0.2, mr = m * 0.06; // the moon, with a soft halo
    const halo = ctx.createRadialGradient(mx, my, mr, mx, my, mr * 3);
    halo.addColorStop(0, rgbaString(colors['vis-peak'], 0.12)); halo.addColorStop(1, rgbaString(colors['vis-peak'], 0));
    ctx.fillStyle = halo; ctx.fillRect(mx - mr * 3, my - mr * 3, mr * 6, mr * 6);
    ctx.fillStyle = rgbaString(colors['vis-peak'], 0.3);
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
    this.layer(env, env.back, h * 0.62, false);
    this.layer(env, env.front, h * 0.46, true);
  },
  still(env) {
    this.init(env, seeded(20261204));
    env.t = 0;
    for (let i = 0; i < 60; i++) this.frame(env, 1 / 60);
  },
};

// ─── Ripples ─────────────────────────────────────────────────────────────────
const ripples = {
  res: 1 / 4,
  init(env, rnd = Math.random) {
    env.rnd = rnd;
    env.water = makeWater(env.w, env.h);
    env.idx = new Uint8Array(env.w * env.h);
    env.acc = 0;
    makeImage(env);
    this.recolor(env);
    for (let i = 0; i < 3; i++) this.drop(env, i === 0);
  },
  recolor(env) {
    const c = env.colors;
    env.pal = rampPalette([
      [0, c['currents-3'], 0.9], [0.4, c['currents-1'], 0.55], [0.5, c['currents-1'], 0],
      [0.6, c['currents-1'], 0.55], [1, c['vis-peak'], 0.95],
    ]);
  },
  drop(env, big) {
    const W = env.water, m = Math.min(W.w, W.h);
    dropWater(W, (env.rnd() * W.w) | 0, (env.rnd() * W.h) | 0, m * (big ? 0.035 : 0.018), big ? 2.2 : 1.2);
  },
  frame(env, dt) {
    const e = env.sig.energy;
    if (env.beat?.hit) this.drop(env, env.beat.accent);
    if (env.rnd() < dt * (0.6 + 4 * e)) this.drop(env, false); // drizzle under load
    env.acc = Math.min(env.acc + dt * 60, 3);
    while (env.acc >= 1) { env.acc -= 1; stepWater(env.water); }
    waterIndices(env.water, env.idx, 160); // the first pass was too faint to read
    indicesToPixels(env.idx, env.pal, env.img.data);
    env.ctx.putImageData(env.img, 0, 0);
  },
  still(env) {
    this.init(env, seeded(20261204));
    for (let i = 0; i < 3; i++) this.drop(env, true);
    for (let i = 0; i < 60; i++) stepWater(env.water);
    this.frame(env, 0);
  },
};

// ─── Vectors (wireframe solids) ──────────────────────────────────────────────
const vectors = {
  res: 1,
  init(env) {
    env.shapes = VECTOR_ORDER.map((n) => VECTOR_SHAPES[n]());
    env.proj = env.shapes.map((s) => new Float32Array(s.verts.length * 3));
    env.rx = 0.4; env.ry = 0.2; env.rz = 0; env.hue = 0;
    this.recolor(env);
  },
  recolor(env) {
    env.palette = loopPalette(env.colors);
    env.ctx.clearRect(0, 0, env.w, env.h);
  },
  draw(env, i, alpha) {
    if (alpha <= 0.01) return;
    const { ctx, w, h, colors } = env;
    const s = env.shapes[i], P = projectSolid(s.verts, env.rx, env.ry, env.rz, 3.2, env.proj[i]);
    const scale = Math.min(w, h) * 0.3 * (1 + 0.12 * kickOf(env)), cx = w / 2, cy = h / 2;
    const paths = [new Path2D(), new Path2D(), new Path2D()]; // far, middle, near
    for (const [a, b] of s.edges) {
      const z = (P[a * 3 + 2] + P[b * 3 + 2]) / 2;
      const p = paths[z < -0.33 ? 2 : z < 0.33 ? 1 : 0];
      p.moveTo(cx + P[a * 3] * scale, cy + P[a * 3 + 1] * scale);
      p.lineTo(cx + P[b * 3] * scale, cy + P[b * 3 + 1] * scale);
    }
    const col = paletteAt(env.palette, env.hue);
    ctx.lineCap = 'round';
    [[1, 0.3], [1.6, 0.6], [2.4, 1]].forEach(([lw, a], k) => {
      ctx.lineWidth = lw; ctx.strokeStyle = rgbaString(col, a * alpha); ctx.stroke(paths[k]);
    });
    const dots = new Path2D();
    for (let v = 0; v < s.verts.length; v++) {
      if (P[v * 3 + 2] < -0.2) dots.rect(cx + P[v * 3] * scale - 2, cy + P[v * 3 + 1] * scale - 2, 4, 4);
    }
    ctx.fillStyle = rgbaString(colors['vis-peak'], 0.9 * alpha); ctx.fill(dots);
  },
  frame(env, dt) {
    fadeAlpha(env.ctx, env.w, env.h, 0.3); // short motion trails
    const sp = tempo(env);
    env.rx += dt * 0.31 * sp; env.ry += dt * 0.47 * sp; env.rz += dt * 0.13 * sp;
    env.hue += dt * 0.03;
    if (env.beat?.hit && env.beat.accent) env.hue += 0.1;
    const sh = shapeAt(env.wall);
    this.draw(env, sh.a, 1 - sh.mix);
    this.draw(env, sh.b, sh.mix);
  },
  still(env) {
    this.init(env);
    env.ctx.clearRect(0, 0, env.w, env.h);
    this.draw(env, 0, 1);
  },
};

export const WORLD_RENDERERS = { corridor, flyover, skyline, ripples, vectors };
