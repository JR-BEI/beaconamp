// Visualizer renderers: Tunnel, Lava Lamp, Horizon, Ridges, Fireworks, Life. Same contract
// as ./wallpaper-renderers.js (see its header for env and the renderer shape). Maths lives in
// lib/vis/vis-scenes.js. Canvas-context transforms only; never CSS transform/filter.
import { rgbaString, mixColor, paletteAt, spectrumTargets, makeSpectrum, stepSpectrum } from '../../lib/vis/vis';
import { plasmaPalette, indicesToPixels, bpmFor, isWarm } from '../../lib/vis/vis-modes';
import {
  makeTunnel, tunnelFrame, LAVA_BALLS, lavaBalls, lavaField, lavaPalette,
  gridRows, mountainProfile, ridgeProfile, MAX_SPARKS, launchRocket, explode, stepBody,
  makeLife, stepLife, seedLife, soupLife, lifePopulation, LIFE_PATTERNS,
} from '../../lib/vis/vis-scenes';
import { fadeAlpha, kickOf, tempo, loopPalette, makeImage } from './wallpaper-renderers';

const TAU = Math.PI * 2;
const OPAQUE = rgbaString([0, 0, 0, 1]);
// A seeded random source, so reduced-motion stills come out the same every time.
const seeded = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);

// Erase a path's area (to hide what is behind it), then go back to normal drawing.
function erase(ctx, path) {
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = OPAQUE;
  ctx.fill(path);
  ctx.globalCompositeOperation = 'source-over';
}

// ─── Tunnel ──────────────────────────────────────────────────────────────────
const tunnel = {
  res: 1 / 6,
  init(env) {
    env.tn = makeTunnel(env.w, env.h);
    env.pal = new Uint8ClampedArray(1024);
    env.z = 0; env.spin = 0; env.palPhase = 0;
    makeImage(env);
  },
  recolor() {}, // the palette is rebuilt from env.colors every frame
  frame(env, dt) {
    const { noise } = env;
    const e = env.sig.energy, k = kickOf(env);
    env.t += dt;
    env.z += dt * (0.15 + 0.6 * e + 0.8 * k);
    env.spin += dt * (0.03 + 0.07 * noise(env.t * 0.1 + 0.5, 2.5, 9.5));
    env.palPhase += dt * (0.02 + 0.05 * e);
    const ox = 0.5 + 0.32 * noise(env.t * 0.13 + 0.5, 7.5, 1.5);
    const oy = 0.5 + 0.32 * noise(8.5, env.t * 0.11 + 0.5, 1.5);
    plasmaPalette(loopPalette(env.colors), env.palPhase, k, env.pal);
    tunnelFrame(env.tn, env.z, env.spin, ox, oy, env.pal, env.img.data);
    env.ctx.putImageData(env.img, 0, 0);
  },
  still(env) {
    this.init(env);
    env.t = 1; env.z = 0.4; env.spin = 0.1;
    this.frame(env, 0);
  },
};

// ─── Lava Lamp ───────────────────────────────────────────────────────────────
const lava = {
  res: 1 / 6,
  init(env) {
    env.idx = new Uint8Array(env.w * env.h);
    env.balls = [];
    makeImage(env);
    this.recolor(env);
  },
  recolor(env) { env.pal = lavaPalette(env.colors); },
  frame(env, dt) {
    env.t += dt * (0.6 + 1.2 * env.sig.energy);
    lavaBalls(LAVA_BALLS, env.sig, env.t, env.noise, env.balls);
    lavaField(env.w, env.h, env.balls, env.idx);
    indicesToPixels(env.idx, env.pal, env.img.data);
    env.ctx.putImageData(env.img, 0, 0);
  },
  still(env) {
    this.init(env);
    env.t = 4;
    this.frame(env, 0);
  },
};

// ─── Horizon (synthwave) ─────────────────────────────────────────────────────
const HZ_BINS = 24, HZ_COLS = 64, HZ_SLATS = 7, HZ_VERTICALS = 14;
const horizon = {
  res: 1,
  init(env) {
    env.spec = makeSpectrum(HZ_BINS);
    env.targets = new Float32Array(HZ_BINS);
    env.mtn = new Float32Array(HZ_COLS);
    env.rows = [];
    env.phase = 0; env.slat = 0;
    this.recolor(env);
  },
  recolor(env) {
    const { ctx, colors, w, h } = env;
    env.hy = Math.round(h * 0.6);
    env.R = Math.min(w, h) * 0.2;
    env.sunY = env.hy - env.R * 0.3;
    // A warm sun on every skin: vis-mid only when it is warm (as in firePalette), otherwise
    // vis-high lightened toward the peak. A green vis-mid gave a green sun.
    const top = isWarm(colors['vis-mid']) ? colors['vis-mid'] : mixColor(colors['vis-high'], colors['vis-peak'], 0.45);
    const sun = ctx.createLinearGradient(0, env.sunY - env.R, 0, env.hy);
    sun.addColorStop(0, rgbaString(top)); sun.addColorStop(1, rgbaString(colors['vis-high']));
    env.sunGrad = sun;
    const gc = colors['currents-1'];
    const grid = ctx.createLinearGradient(0, env.hy, 0, h);
    grid.addColorStop(0, rgbaString(gc, 0)); grid.addColorStop(0.18, rgbaString(gc, 0.35)); grid.addColorStop(1, rgbaString(gc, 0.95));
    env.gridGrad = grid;
    const mc = colors['vis-low'];
    const mtn = ctx.createLinearGradient(0, env.hy - h * 0.22, 0, env.hy);
    mtn.addColorStop(0, rgbaString(mc, 0.3)); mtn.addColorStop(1, rgbaString(mc, 0.04));
    env.mtnGrad = mtn;
  },
  frame(env, dt) {
    const { ctx, w, h, colors, hy } = env;
    env.t += dt * tempo(env);
    spectrumTargets(HZ_BINS, env.sig, env.t, env.noise, env.targets);
    stepSpectrum(env.spec, env.targets, dt);
    const k = kickOf(env);
    env.phase = (env.phase + dt * (0.3 + 1.0 * env.sig.energy + 0.8 * k)) % 1;
    env.slat = (env.slat + dt * 0.12) % 1;
    ctx.clearRect(0, 0, w, h);

    // The sun, clipped at the horizon, with slats cut out of the band just above the horizon
    // (the only part of its lower half that shows), thickening and drifting downward.
    const r = env.R * (1 + 0.05 * k), sx = w / 2, sy = env.sunY;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, w, hy); ctx.clip();
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = env.sunGrad;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    const slats = new Path2D();
    for (let i = 0; i < HZ_SLATS; i++) {
      const f = (i + env.slat) / HZ_SLATS;
      const y = sy - 0.25 * r + f * (hy - sy + 0.25 * r);
      slats.rect(sx - r, y, 2 * r, 1 + f * r * 0.07);
    }
    erase(ctx, slats);
    ctx.restore();

    // Mountains from the spectrum (bass at the edges); they hide the sun behind them.
    mountainProfile(env.spec.levels, HZ_COLS, env.mtn);
    const mh = h * 0.2, lift = h * 0.012;
    const ridge = new Path2D(), body = new Path2D();
    body.moveTo(0, hy);
    for (let c = 0; c < HZ_COLS; c++) {
      const x = (c / (HZ_COLS - 1)) * w, y = hy - lift - env.mtn[c] * mh;
      if (c) ridge.lineTo(x, y); else ridge.moveTo(x, y);
      body.lineTo(x, y);
    }
    body.lineTo(w, hy); body.closePath();
    erase(ctx, body);
    ctx.fillStyle = env.mtnGrad; ctx.fill(body);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = rgbaString(colors['vis-low'], 0.85); ctx.stroke(ridge);

    // Horizon line and the floor grid scrolling toward the viewer.
    ctx.fillStyle = rgbaString(colors['vis-peak'], 0.45 + 0.4 * k);
    ctx.fillRect(0, hy, w, 1.5);
    const grid = new Path2D();
    for (const f of gridRows(env.phase, 26, env.rows)) {
      const y = hy + (h - hy) * f;
      grid.moveTo(0, y); grid.lineTo(w, y);
    }
    for (let i = -HZ_VERTICALS; i <= HZ_VERTICALS; i++) {
      grid.moveTo(w / 2, hy); grid.lineTo(w / 2 + (i * w * 1.3) / HZ_VERTICALS, h);
    }
    ctx.globalAlpha = 0.8 + 0.2 * k;
    ctx.lineWidth = 1.2 + 0.8 * k;
    ctx.strokeStyle = env.gridGrad; ctx.stroke(grid);
    ctx.globalAlpha = 1;
  },
  still(env) {
    this.init(env);
    env.t = 0;
    for (let i = 0; i < 120; i++) this.frame(env, 1 / 60);
  },
};

// ─── Ridges (spectrogram waterfall) ──────────────────────────────────────────
const RG_ROWS = 34, RG_COLS = 96, RG_BINS = 24;
const ridges = {
  res: 1,
  init(env) {
    env.spec = makeSpectrum(RG_BINS);
    env.targets = new Float32Array(RG_BINS);
    env.hist = Array.from({ length: RG_ROWS }, () => new Float32Array(RG_COLS));
    env.serial = 0; env.acc = 0;
    env.ctx.clearRect(0, 0, env.w, env.h);
  },
  recolor(env) { env.ctx.clearRect(0, 0, env.w, env.h); },
  push(env) {
    const row = env.hist.pop();
    ridgeProfile(env.spec.levels, RG_COLS, env.noise, env.t, ++env.serial, row);
    env.hist.unshift(row); // newest at the front, flowing away from the viewer
  },
  frame(env, dt) {
    env.t += dt * tempo(env);
    spectrumTargets(RG_BINS, env.sig, env.t, env.noise, env.targets);
    stepSpectrum(env.spec, env.targets, dt);
    env.acc += dt * (4 + 6 * env.sig.energy);
    let n = 0;
    while (env.acc >= 1 && n++ < 3) { env.acc -= 1; this.push(env); }
    env.acc = Math.min(env.acc, 0.999);
    this.draw(env);
  },
  draw(env) {
    const { ctx, w, h, colors, hist } = env;
    ctx.clearRect(0, 0, w, h);
    const top = h * 0.12, bottom = h * 0.92;
    const back = colors['vis-low'], front = colors['vis-peak'];
    // Back to front: each ridge erases what is behind it, then strokes its own line.
    for (let r = RG_ROWS - 1; r >= 0; r--) {
      const pos = r + env.acc;
      const near = 1 - pos / RG_ROWS;
      const y0 = top + (bottom - top) * near ** 1.15;
      const half = w * (0.22 + 0.28 * near);
      const amp = h * (0.1 + 0.16 * near);
      const row = hist[r];
      const line = new Path2D();
      for (let c = 0; c < RG_COLS; c++) {
        const x = w / 2 - half + (c / (RG_COLS - 1)) * 2 * half, y = y0 - row[c] * amp;
        if (c) line.lineTo(x, y); else line.moveTo(x, y);
      }
      const fill = new Path2D(line);
      fill.lineTo(w / 2 + half, y0 + 2); fill.lineTo(w / 2 - half, y0 + 2); fill.closePath();
      erase(ctx, fill);
      const fadeIn = Math.min(1, pos); // the newest row grows in instead of popping
      ctx.lineWidth = 1 + 1.2 * near;
      ctx.strokeStyle = rgbaString(mixColor(back, front, near), (0.15 + 0.85 * near) * fadeIn);
      ctx.stroke(line);
    }
  },
  still(env) {
    this.init(env);
    env.t = 0;
    for (let i = 0; i < RG_ROWS; i++) { env.t += 0.2; spectrumTargets(RG_BINS, env.sig, env.t, env.noise, env.targets); stepSpectrum(env.spec, env.targets, 0.2); this.push(env); }
    env.acc = 0.5;
    this.draw(env);
  },
};

// ─── Fireworks ───────────────────────────────────────────────────────────────
const fireworks = {
  res: 1,
  init(env) {
    env.rockets = []; env.bursts = [];
    env.rnd = Math.random;
    this.recolor(env);
  },
  recolor(env) {
    env.palette = loopPalette(env.colors);
    env.ctx.clearRect(0, 0, env.w, env.h);
  },
  gravity: (env) => env.h * 0.5,
  launch(env, n) {
    for (let i = 0; i < n; i++) env.rockets.push(launchRocket(env.w, env.h, this.gravity(env), env.rnd));
  },
  frame(env, dt) {
    const { ctx, w, h, colors } = env;
    const g = this.gravity(env), m = Math.min(w, h), e = env.sig.energy;
    env.t += dt;
    fadeAlpha(ctx, w, h, 0.17);
    const beat = env.beat;
    if (beat?.hit) this.launch(env, beat.accent ? 2 : env.rnd() < 0.3 + 0.5 * e ? 1 : 0);
    // Never an empty sky: right after picking it, the first downbeat can be ~2 s away.
    if (!env.rockets.length && !env.bursts.length) this.launch(env, 1);

    // Rockets: a bright streak up; at the top, a flash and a burst.
    let sparks = 0;
    for (const b of env.bursts) sparks += b.sparks.length;
    const trail = new Path2D(), flash = new Path2D();
    env.rockets = env.rockets.filter((r) => {
      stepBody(r, dt, g);
      trail.moveTo(r.px, r.py); trail.lineTo(r.x, r.y);
      if (r.vy < -h * 0.03) return true;
      const n = Math.min(MAX_SPARKS - sparks, Math.round((50 + 90 * e) * (beat?.accent ? 1.3 : 1)));
      if (n > 0) {
        env.bursts.push({ sparks: explode(r, n, m, env.rnd), color: paletteAt(env.palette, r.hue), age: 0 });
        sparks += n;
      }
      flash.moveTo(r.x + 7, r.y); flash.arc(r.x, r.y, 7, 0, TAU);
      return false;
    });
    ctx.lineCap = 'round';
    ctx.lineWidth = 2;
    ctx.strokeStyle = rgbaString(colors['vis-peak'], 0.9); ctx.stroke(trail);
    ctx.fillStyle = rgbaString(colors['vis-peak'], 0.8); ctx.fill(flash);

    // Sparks: gravity, drag, and a whole burst fading together.
    ctx.lineWidth = 1.6;
    env.bursts = env.bursts.filter((b) => {
      b.age += dt;
      const path = new Path2D();
      b.sparks = b.sparks.filter((s) => {
        if (stepBody(s, dt, g * 0.35, 1.4)) return false;
        path.moveTo(s.px, s.py); path.lineTo(s.x, s.y);
        return true;
      });
      ctx.strokeStyle = rgbaString(b.color, Math.max(0, 1 - b.age / 2.2));
      ctx.stroke(path);
      return b.sparks.length > 0;
    });
  },
  still(env) {
    this.init(env);
    env.rnd = seeded(20261204);
    env.t = 0;
    this.launch(env, 4);
    for (let i = 0; i < 110; i++) this.frame(env, 1 / 60);
  },
};

// ─── Life ────────────────────────────────────────────────────────────────────
const LIFE_NAMES = Object.keys(LIFE_PATTERNS);
const life = {
  res: 1,
  init(env, rnd = Math.random) {
    const cs = Math.max(8, Math.round(Math.min(env.w, env.h) / 80));
    env.cs = cs;
    env.L = makeLife(Math.ceil(env.w / cs), Math.ceil(env.h / cs));
    soupLife(env.L, 0.14, rnd);
    env.acc = 0;
    env.ctx.clearRect(0, 0, env.w, env.h);
  },
  recolor() {}, // drawn fresh every frame
  seed(env, n, rnd = Math.random) {
    const L = env.L;
    for (let i = 0; i < n; i++) {
      seedLife(L, LIFE_NAMES[(rnd() * LIFE_NAMES.length) | 0], (rnd() * L.cols) | 0, (rnd() * L.rows) | 0, (rnd() * 4) | 0);
    }
  },
  frame(env, dt) {
    const L = env.L;
    env.acc += dt * (bpmFor(env.sig.energy) / 60) * 4; // four generations a beat
    let n = 0;
    while (env.acc >= 1 && n++ < 4) {
      env.acc -= 1;
      stepLife(L);
      if (L.gen % 24 === 0 && lifePopulation(L) < L.cells.length * 0.015) this.seed(env, 14); // it died out
    }
    env.acc = Math.min(env.acc, 0.999);
    if (env.beat?.hit && env.beat.accent) this.seed(env, 2 + Math.round(3 * env.sig.energy));
    this.draw(env, env.acc);
  },
  draw(env, progress) {
    const { ctx, w, h, colors, cs, L } = env;
    ctx.clearRect(0, 0, w, h);
    const pad = Math.max(1, Math.round(cs * 0.12)), sz = cs - pad * 2;
    const born = new Path2D(), young = new Path2D(), old = new Path2D(), ghostHi = new Path2D(), ghostLo = new Path2D();
    const { cols, rows, cells, age, ghost } = L;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        let p = null;
        if (cells[i]) p = age[i] === 0 ? born : age[i] < 8 ? young : old;
        else if (ghost[i] > 0.05) p = ghost[i] > 0.4 ? ghostHi : ghostLo;
        if (p) p.rect(x * cs + pad, y * cs + pad, sz, sz);
      }
    }
    ctx.fillStyle = rgbaString(colors['currents-2'], 0.1); ctx.fill(ghostLo);
    ctx.fillStyle = rgbaString(colors['currents-2'], 0.22); ctx.fill(ghostHi);
    ctx.fillStyle = rgbaString(colors['currents-1'], 0.55); ctx.fill(old);
    ctx.fillStyle = rgbaString(colors['vis-mid'], 0.8); ctx.fill(young);
    ctx.fillStyle = rgbaString(colors['vis-peak'], 0.35 + 0.6 * progress); ctx.fill(born); // newborns fade in
  },
  still(env) {
    const rnd = seeded(20261204);
    this.init(env, rnd);
    for (let i = 0; i < 40; i++) stepLife(env.L);
    this.draw(env, 1);
  },
};

export const SCENE_RENDERERS = { tunnel, lava, horizon, ridges, fireworks, life };
