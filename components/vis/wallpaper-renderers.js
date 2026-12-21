// Canvas renderers for the visualizers: Currents, Spectrum, Oscilloscope, MilkDrop, Warp, Plasma,
// Fire, Lissajous, Radial. LiveWallpaper owns the canvas,
// the loop, pausing and colours; each renderer here only draws.
//
// Renderer shape: { res, init(env), frame(env, dt), still(env), recolor(env) }.
// env = { ctx, w, h, colors, sig, noise, t, beat, wall }:
//   w, h    backing-store pixels (CSS size × res; DPR is capped at 1)
//   sig     the idle signal (lib/vis/vis.js) + { energy, kick (beat envelope, 0..1) }, plus
//           bands and wave while real audio plays
//   beat    the shared beat clock (lib/vis/vis-modes.js stepBeat): hit, accent, count
//   t       renderer-owned simulated time; wall = real seconds since mount
// Containing-block guard: canvas-context transforms only; never CSS transform/filter.
import {
  particleCount, spawnParticle, stepParticle, fieldFor,
} from '../../lib/vis/currents';
import {
  spectrumTargets, makeSpectrum, stepSpectrum, scopeWave, milkdropParams, paletteAt, rgbaString,
} from '../../lib/vis/vis';
import {
  starCount, warpSpeed, spawnStar, stepStar, projectStar,
  makePlasma, plasmaIndices, plasmaPalette, indicesToPixels,
  makeFire, fireFuel, stepFire, fireHeight, firePalette, heatToPixels,
  lissajousPoints, MILK_PRESETS, SEGMENT_SHAPES, presetAt, milkShape,
} from '../../lib/vis/vis-modes';

const STILL_STEPS = 160;
export const kickOf = (env) => env.sig.kick || 0;
export const tempo = (env) => 0.55 + 1.5 * env.sig.energy;

// Erase a fraction `a` of the canvas's alpha. destination-out reads only the source alpha, so
// the fill colour is irrelevant; it is opaque and globalAlpha carries the amount.
const OPAQUE = rgbaString([0, 0, 0, 1]);
export function fadeAlpha(ctx, w, h, a) {
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = a;
  ctx.fillStyle = OPAQUE;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

// Shared vertical gradient: quiet at the bottom/centre, loud at the top/edges.
export function visGradient(ctx, colors, y0, y1, mirrored) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  const lo = rgbaString(colors['vis-low']), mid = rgbaString(colors['vis-mid']), hi = rgbaString(colors['vis-high']);
  if (mirrored) { g.addColorStop(0, hi); g.addColorStop(0.28, mid); g.addColorStop(0.5, lo); g.addColorStop(0.72, mid); g.addColorStop(1, hi); }
  else { g.addColorStop(0, hi); g.addColorStop(0.45, mid); g.addColorStop(1, lo); }
  return g;
}

// The looping palette the colourful modes walk along.
export const loopPalette = (c) => [c['vis-low'], c['currents-1'], c['vis-mid'], c['vis-high'], c['currents-3']];

// Simulate `n` frames for a reduced-motion still.
export function simulate(R, env, n, dt = 1 / 60) {
  R.init(env);
  env.t = 0;
  for (let i = 0; i < n; i++) R.frame(env, dt);
}

// Pixel-buffer modes (plasma, fire) write an ImageData and put it; putImageData replaces the
// alpha too, so the desktop's CSS background shows through wherever the palette is clear.
export function makeImage(env) {
  env.img = env.ctx.createImageData(env.w, env.h);
}

// ─── Currents ──────────────────────────────────────────────────────
const currents = {
  res: 1,
  init(env) {
    const n = particleCount(env.w, env.h);
    env.parts = Array.from({ length: n }, (_, i) => spawnParticle(i, env.w, env.h));
    env.ctx.clearRect(0, 0, env.w, env.h);
  },
  frame(env, dt) {
    const { ctx, w, h, colors } = env;
    // Fade the canvas's ALPHA; the desktop's CSS background shows through. Painting desktop-bg at
    // low alpha never converges in 8 bits and leaves grey smears on light skins.
    fadeAlpha(ctx, w, h, 0.075);
    env.t += dt;
    const field = fieldFor(w, env.t);
    const speed = 0.55 + 1.5 * env.sig.energy + 0.5 * kickOf(env); // 8c: a little surge on the beat
    const paths = [new Path2D(), new Path2D(), new Path2D()];
    const parts = env.parts;
    for (let i = 0; i < parts.length; i++) {
      const q = parts[i];
      const ox = q.x, oy = q.y;
      const dead = stepParticle(q, env.noise, field, speed, dt, w, h);
      const p = paths[q.g];
      p.moveTo(ox, oy); p.lineTo(q.x, q.y);
      if (dead) parts[i] = spawnParticle(i, w, h);
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgbaString(colors['currents-1'], 0.5); ctx.stroke(paths[0]);
    ctx.strokeStyle = rgbaString(colors['currents-2'], 0.35); ctx.stroke(paths[1]);
    ctx.strokeStyle = rgbaString(colors['currents-3'], 0.4); ctx.stroke(paths[2]);
  },
  still(env) { simulate(this, env, STILL_STEPS); },
  recolor(env) { env.ctx.clearRect(0, 0, env.w, env.h); },
};

// ─── Spectrum (8b; 8c adds the reflective floor and the bass kick) ───────────
const SEG = 6, GAP = 2; // LED segments, as on the Winamp analyzer
const FLOOR = 0.84;     // baseline as a fraction of the height; the reflection fills the rest
const spectrum = {
  res: 1,
  init(env) {
    env.n = Math.max(16, Math.min(40, Math.round(env.w / 64)));
    env.spec = makeSpectrum(env.n);
    env.targets = new Float32Array(env.n);
    env.base = Math.round(env.h * FLOOR);
    env.maxH = Math.round(env.base * 0.72);
    this.recolor(env);
  },
  recolor(env) {
    const { ctx, colors, base, maxH, h } = env;
    env.grad = visGradient(ctx, colors, base - maxH, base, false);
    // The reflection fades out going down: erase more alpha the further below the floor.
    const fade = ctx.createLinearGradient(0, base, 0, h);
    fade.addColorStop(0, rgbaString([0, 0, 0, 1], 0.25));
    fade.addColorStop(1, rgbaString([0, 0, 0, 1], 1));
    env.fade = fade;
  },
  draw(env) {
    const { ctx, w, h, n, spec, maxH, base } = env;
    ctx.clearRect(0, 0, w, h);
    const slot = w / n, barW = Math.max(4, Math.floor(slot * 0.78)), off = Math.floor((slot - barW) / 2);
    const bars = new Path2D(), caps = new Path2D();
    for (let i = 0; i < n; i++) {
      const x = Math.round(i * slot) + off;
      const bh = Math.round(spec.levels[i] * maxH / (SEG + GAP)) * (SEG + GAP);
      if (bh > 0) bars.rect(x, base - bh, barW, bh);
      caps.rect(x, base - Math.round(spec.peaks[i] * maxH) - 3, barW, 3);
    }
    ctx.fillStyle = env.grad;
    ctx.globalAlpha = 0.9;
    ctx.fill(bars);
    // Reflection: the same bars flipped about the floor (the gradient flips with them).
    ctx.save();
    ctx.translate(0, 2 * base);
    ctx.scale(1, -1);
    ctx.globalAlpha = 0.32;
    ctx.fill(bars);
    ctx.restore();
    // Cut the gaps between LED segments out of bars and reflection at once.
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'destination-out';
    const gaps = new Path2D();
    for (let y = base - SEG - GAP; y > base - maxH - GAP; y -= SEG + GAP) gaps.rect(0, y, w, GAP);
    for (let y = base + SEG; y < h; y += SEG + GAP) gaps.rect(0, y, w, GAP);
    ctx.fill(gaps);
    ctx.fillStyle = env.fade;
    ctx.fillRect(0, base, w, h - base);
    ctx.globalCompositeOperation = 'source-over';
    // Floor line and peak caps.
    ctx.fillStyle = rgbaString(env.colors['vis-low'], 0.35);
    ctx.fillRect(0, base, w, 1);
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = rgbaString(env.colors['vis-peak']); ctx.fill(caps);
    ctx.globalAlpha = 1;
  },
  frame(env, dt) {
    env.t += dt * tempo(env);
    spectrumTargets(env.n, env.sig, env.t, env.noise, env.targets);
    stepSpectrum(env.spec, env.targets, dt);
    this.draw(env);
  },
  still(env) { simulate(this, env, STILL_STEPS); },
};

// ─── Oscilloscope (8b; 8c adds a second "stereo" trace and the kick) ─────────
const scope = {
  res: 1,
  init(env) {
    env.n = Math.max(128, Math.min(512, Math.round(env.w / 6)));
    env.wave = new Float32Array(env.n);
    env.wave2 = new Float32Array(env.n);
    this.recolor(env);
  },
  recolor(env) {
    env.amp = env.h * 0.32;
    env.grad = visGradient(env.ctx, env.colors, env.h / 2 - env.amp, env.h / 2 + env.amp, true);
    env.ctx.clearRect(0, 0, env.w, env.h);
  },
  path(env, wave, amp) {
    const { w, h, n } = env;
    const path = new Path2D();
    const cy = h / 2;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * w, y = cy - wave[i] * amp;
      if (i) path.lineTo(x, y); else path.moveTo(x, y);
    }
    return path;
  },
  draw(env, fade) {
    const { ctx, w, h, amp } = env;
    if (fade) fadeAlpha(ctx, w, h, 0.22); // phosphor afterglow
    else ctx.clearRect(0, 0, w, h);
    const k = kickOf(env);
    ctx.lineJoin = 'round';
    // The second channel: thinner, dimmer, in the currents colour, behind the main trace.
    const p2 = this.path(env, env.wave2, amp * 0.85);
    ctx.strokeStyle = rgbaString(env.colors['currents-1'], 0.12); ctx.lineWidth = 7; ctx.stroke(p2);
    ctx.strokeStyle = rgbaString(env.colors['currents-1'], 0.45); ctx.lineWidth = 1.5; ctx.stroke(p2);
    const p1 = this.path(env, env.wave, amp);
    ctx.strokeStyle = env.grad;
    ctx.globalAlpha = 0.18 + 0.1 * k; ctx.lineWidth = 9 + 6 * k; ctx.stroke(p1); // cheap glow, no shadowBlur
    ctx.globalAlpha = 0.95; ctx.lineWidth = 2.5 + 1.5 * k; ctx.stroke(p1);
    ctx.globalAlpha = 1;
  },
  waves(env) {
    scopeWave(env.n, env.sig, env.t, env.noise, env.wave);
    scopeWave(env.n, { ...env.sig, mem: env.sig.disk, waveShift: 0.25 }, env.t * 1.07 + 1.7, env.noise, env.wave2);
  },
  frame(env, dt) {
    env.t += dt * tempo(env);
    this.waves(env);
    this.draw(env, true);
  },
  still(env) {
    this.init(env);
    env.t = 1.7;
    this.waves(env);
    this.draw(env, false);
  },
};

// ─── MilkDrop (8b; 8c adds five cycling presets, mirroring and the beat) ─────
const SHAPE_N = 160;
const milkdrop = {
  res: 0.5, // feedback blur hides the lower resolution and halves every copy
  init(env) {
    env.prev = document.createElement('canvas');
    env.prev.width = env.w; env.prev.height = env.h;
    env.pctx = env.prev.getContext('2d');
    env.pts = new Float32Array(SHAPE_N * 2);
    env.hueOff = 0;
    this.recolor(env);
  },
  recolor(env) {
    env.palette = loopPalette(env.colors);
    env.ctx.clearRect(0, 0, env.w, env.h);
    env.pctx?.clearRect(0, 0, env.w, env.h);
  },
  shape(env, preset, alpha, p, cx, cy, hue, scale = 1) {
    if (alpha <= 0.01) return;
    const { ctx, w, h } = env;
    const m = Math.min(w, h);
    const n = preset.shape === 'burst' ? 96 : SHAPE_N;
    const pts = milkShape(preset.shape, n, scale === 1 ? p : { ...p, radius: p.radius * scale }, env.t, env.noise, w / m, env.pts);
    const seg = SEGMENT_SHAPES.has(preset.shape);
    const ox = preset.shape === 'wave' ? w / 2 : cx;
    const path = new Path2D();
    for (let i = 0; i < n; i++) {
      const x = ox + pts[i * 2] * m, y = cy + pts[i * 2 + 1] * m;
      if (i === 0 || (seg && !(i & 1))) path.moveTo(x, y); else path.lineTo(x, y);
    }
    if (preset.shape === 'rings') path.closePath();
    ctx.lineWidth = 2 + 1.5 * kickOf(env);
    ctx.strokeStyle = rgbaString(paletteAt(env.palette, hue), 0.9 * alpha);
    ctx.stroke(path);
  },
  frame(env, dt) {
    const { ctx, pctx, prev, w, h } = env;
    env.t += dt * tempo(env);
    if (env.beat?.hit && env.beat.accent) env.hueOff += 0.13; // colour jumps on the downbeat
    const p = milkdropParams(env.sig, env.t, env.noise);
    const pr = presetAt(env.wall, MILK_PRESETS.length);
    const A = MILK_PRESETS[pr.a], B = MILK_PRESETS[pr.b];
    const mirror = (A.mirror ? 1 - pr.mix : 0) + (B.mirror ? pr.mix : 0);
    const spin = A.spin * (1 - pr.mix) + B.spin * pr.mix;
    // Feedback: last frame, zoomed + spun about the centre, at `decay` alpha. Mirrored presets
    // (a kaleidoscope) draw the left half as usual and the right half as its flipped copy. The
    // halves must not overlap: layering a flipped copy over the full frame adds alpha every frame,
    // so faint trails grew instead of decaying and the whole desktop saturated within ~20 s.
    pctx.clearRect(0, 0, w, h);
    pctx.drawImage(ctx.canvas, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const copy = (flip, clipX) => {
      ctx.save();
      if (clipX != null) { ctx.beginPath(); ctx.rect(clipX, 0, w / 2, h); ctx.clip(); }
      ctx.globalAlpha = p.decay;
      if (flip) { ctx.translate(w, 0); ctx.scale(-1, 1); } // the exact mirror of the normal copy
      ctx.translate(w / 2 + p.dx * w, h / 2 + p.dy * h);
      ctx.rotate(p.rot * spin);
      ctx.scale(p.zoom, p.zoom);
      ctx.translate(-w / 2, -h / 2);
      ctx.drawImage(prev, 0, 0);
      ctx.restore();
    };
    if (mirror >= 0.5) { copy(false, 0); copy(true, w / 2); }
    else copy(false, null);
    // New wave shapes wandering around the centre, crossfading between presets.
    const cx = w / 2 + 0.18 * w * env.noise(env.t * 0.13 + 0.5, 0.5, 4.5);
    const cy = h / 2 + 0.18 * h * env.noise(0.5, env.t * 0.11 + 0.5, 6.5);
    const hue = p.hue + env.hueOff;
    for (const [preset, alpha] of [[A, 1 - pr.mix], [B, pr.mix]]) {
      this.shape(env, preset, alpha, p, cx, cy, hue);
      if (preset.shape === 'rings') this.shape(env, preset, alpha * 0.8, p, w - cx, h - cy, hue + 0.4, 0.55);
    }
  },
  still(env) { simulate(this, env, 90); },
};

// ─── Warp (8c): a starfield streaming out of a wandering centre ──────────────
const STAR_COLORS = ['vis-peak', 'currents-1', 'vis-mid'];
const warp = {
  res: 1,
  init(env) {
    const n = starCount(env.w, env.h);
    env.stars = Array.from({ length: n }, () => spawnStar({}, Math.random, false));
    env.ctx.clearRect(0, 0, env.w, env.h);
  },
  recolor(env) { env.ctx.clearRect(0, 0, env.w, env.h); },
  frame(env, dt) {
    const { ctx, w, h, colors, noise } = env;
    fadeAlpha(ctx, w, h, 0.6); // a touch of motion blur
    env.t += dt;
    const k = kickOf(env);
    const dz = warpSpeed(env.sig.energy, k) * dt;
    const cx = w / 2 + 0.09 * w * noise(env.t * 0.07 + 0.5, 1.5, 8.5);
    const cy = h / 2 + 0.09 * h * noise(2.5, env.t * 0.06 + 0.5, 8.5);
    const f = 0.35 * Math.max(w, h);
    const stretch = 3 + 9 * k; // streak length: how many frames of travel the tail covers
    const near = [new Path2D(), new Path2D(), new Path2D()], far = [new Path2D(), new Path2D(), new Path2D()];
    for (const s of env.stars) {
      if (stepStar(s, dz)) { spawnStar(s); continue; }
      const [x, y] = projectStar(s, s.z, cx, cy, f);
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) { spawnStar(s); continue; }
      const [tx, ty] = projectStar(s, s.z + (s.pz - s.z) * stretch, cx, cy, f);
      const p = (s.z < 0.35 ? near : far)[s.g];
      p.moveTo(tx, ty); p.lineTo(x + 0.5, y + 0.5);
    }
    ctx.lineCap = 'round';
    for (let g = 0; g < 3; g++) {
      const c = colors[STAR_COLORS[g]];
      ctx.lineWidth = 1; ctx.strokeStyle = rgbaString(c, 0.55); ctx.stroke(far[g]);
      ctx.lineWidth = 2.2; ctx.strokeStyle = rgbaString(c, 0.95); ctx.stroke(near[g]);
    }
  },
  still(env) { simulate(this, env, 40); },
};

// ─── Plasma (8c): demoscene plasma with palette cycling ──────────────────────
const plasma = {
  res: 1 / 8, // stretched by the browser, which smooths it for free
  init(env) {
    env.pl = makePlasma(env.w, env.h);
    env.idx = new Uint8Array(env.w * env.h);
    env.pal = new Uint8ClampedArray(1024);
    env.palPhase = 0;
    makeImage(env);
  },
  recolor() {}, // the palette is rebuilt from env.colors every frame
  frame(env, dt) {
    const { noise } = env;
    env.t += dt * (0.3 + 0.8 * env.sig.energy);
    env.palPhase += dt * (0.025 + 0.07 * env.sig.energy);
    const ox = 0.5 + 0.38 * noise(env.t * 0.21 + 0.5, 3.5, 2.5);
    const oy = 0.5 + 0.38 * noise(4.5, env.t * 0.19 + 0.5, 2.5);
    plasmaIndices(env.pl, env.t, ox, oy, env.idx);
    plasmaPalette(loopPalette(env.colors), env.palPhase, kickOf(env), env.pal);
    indicesToPixels(env.idx, env.pal, env.img.data);
    env.ctx.putImageData(env.img, 0, 0);
  },
  still(env) {
    this.init(env);
    env.t = 2.4;
    this.frame(env, 0);
  },
};

// ─── Fire (8c): the classic cellular fire ────────────────────────────────────
const FIRE_STEP = 1 / 60; // the simulation runs at a fixed rate so flame height is frame-rate free
const fire = {
  res: 1 / 5,
  init(env) {
    env.fire = makeFire(env.w, env.h);
    env.acc = 0;
    makeImage(env);
    this.recolor(env);
  },
  recolor(env) { env.pal = firePalette(env.colors); },
  step(env) {
    fireFuel(env.fire, env.sig, env.t, env.noise);
    const wind = 0.7 * env.noise(env.t * 0.08 + 0.5, 6.5, 3.5);
    stepFire(env.fire, fireHeight(env.sig.energy, kickOf(env)), wind);
  },
  frame(env, dt) {
    env.t += dt;
    env.acc = Math.min(env.acc + dt, FIRE_STEP * 3);
    while (env.acc >= FIRE_STEP) { env.acc -= FIRE_STEP; this.step(env); }
    heatToPixels(env.fire.heat, env.pal, env.img.data);
    env.ctx.putImageData(env.img, 0, 0);
  },
  still(env) {
    this.init(env);
    env.t = 0;
    for (let i = 0; i < 240; i++) { env.t += FIRE_STEP; this.step(env); }
    this.frame(env, 0);
  },
};

// ─── Lissajous (8c): an XY vectorscope with phosphor fade ────────────────────
const LISSA_N = 720;
const lissajous = {
  res: 1,
  init(env) {
    env.pts = new Float32Array(LISSA_N * 2);
    this.recolor(env);
  },
  recolor(env) {
    env.palette = loopPalette(env.colors);
    env.ctx.clearRect(0, 0, env.w, env.h);
  },
  draw(env) {
    const { ctx, w, h, pts } = env;
    const k = kickOf(env);
    const r = 0.36 * Math.min(w, h) * (1 + 0.15 * k);
    const rot = env.t * 0.05, cs = Math.cos(rot), sn = Math.sin(rot);
    const path = new Path2D();
    for (let i = 0; i < LISSA_N; i++) {
      const x = pts[i * 2], y = pts[i * 2 + 1];
      const px = w / 2 + (x * cs - y * sn) * r, py = h / 2 + (x * sn + y * cs) * r;
      if (i) path.lineTo(px, py); else path.moveTo(px, py);
    }
    const hue = env.t * 0.02;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = rgbaString(paletteAt(env.palette, hue), 0.14 + 0.1 * k); ctx.lineWidth = 11; ctx.stroke(path);
    ctx.strokeStyle = rgbaString(paletteAt(env.palette, hue + 0.12), 0.9); ctx.lineWidth = 1.8 + k; ctx.stroke(path);
    ctx.strokeStyle = rgbaString(env.colors['vis-peak'], 0.45); ctx.lineWidth = 0.8; ctx.stroke(path);
  },
  frame(env, dt) {
    fadeAlpha(env.ctx, env.w, env.h, 0.16);
    env.t += dt * (0.5 + 1.2 * env.sig.energy);
    lissajousPoints(LISSA_N, env.sig, env.t, env.noise, env.pts);
    this.draw(env);
  },
  still(env) {
    this.init(env);
    env.t = 3.1;
    lissajousPoints(LISSA_N, env.sig, env.t, env.noise, env.pts);
    this.draw(env);
  },
};

// ─── Radial (8c): a circular spectrum, mirrored, with a shock ring on the downbeat ──
const BINS = 48;
const radial = {
  res: 1,
  init(env) {
    env.spec = makeSpectrum(BINS);
    env.targets = new Float32Array(BINS);
    env.shocks = [];
    env.ctx.clearRect(0, 0, env.w, env.h);
  },
  recolor(env) { env.ctx.clearRect(0, 0, env.w, env.h); },
  frame(env, dt) {
    const { ctx, w, h, colors, spec } = env;
    env.t += dt * tempo(env);
    spectrumTargets(BINS, env.sig, env.t, env.noise, env.targets);
    stepSpectrum(spec, env.targets, dt);
    fadeAlpha(ctx, w, h, 0.42);
    const k = kickOf(env);
    const m = Math.min(w, h), cx = w / 2, cy = h / 2;
    const r0 = m * 0.14 * (1 + 0.12 * k), len = m * 0.27;
    const rot = env.t * 0.04;
    const total = BINS * 2;
    const bars = new Path2D(), caps = new Path2D();
    for (let j = 0; j < total; j++) {
      const i = j < BINS ? j : total - 1 - j; // mirror: bass at the top and bottom, treble at the sides
      const a = rot + (j / total) * Math.PI * 2 - Math.PI / 2;
      const c = Math.cos(a), s = Math.sin(a);
      const r1 = r0 + spec.levels[i] * len, rp = r0 + spec.peaks[i] * len;
      bars.moveTo(cx + c * r0, cy + s * r0); bars.lineTo(cx + c * r1, cy + s * r1);
      caps.moveTo(cx + c * (rp + 2), cy + s * (rp + 2)); caps.lineTo(cx + c * (rp + 5), cy + s * (rp + 5));
    }
    const g = ctx.createRadialGradient(cx, cy, r0, cx, cy, r0 + len);
    g.addColorStop(0, rgbaString(colors['vis-low'])); g.addColorStop(0.5, rgbaString(colors['vis-mid'])); g.addColorStop(1, rgbaString(colors['vis-high']));
    ctx.lineCap = 'butt';
    ctx.lineWidth = Math.max(2, ((Math.PI * 2 * r0) / total) * 0.62);
    ctx.strokeStyle = g; ctx.globalAlpha = 0.9; ctx.stroke(bars);
    ctx.strokeStyle = rgbaString(colors['vis-peak']); ctx.stroke(caps);
    ctx.globalAlpha = 1;
    // Inner ring, and a shock ring that leaves on every downbeat.
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = rgbaString(colors['vis-low'], 0.5 + 0.4 * k);
    ctx.beginPath(); ctx.arc(cx, cy, r0 * 0.9, 0, Math.PI * 2); ctx.stroke();
    if (env.beat?.hit && env.beat.accent) env.shocks.push({ r: r0, a: 0.7 });
    env.shocks = env.shocks.filter((sh) => {
      sh.r += dt * m * 0.45; sh.a -= dt * 0.8;
      if (sh.a <= 0) return false;
      ctx.strokeStyle = rgbaString(colors['vis-mid'], sh.a);
      ctx.beginPath(); ctx.arc(cx, cy, sh.r, 0, Math.PI * 2); ctx.stroke();
      return true;
    });
  },
  still(env) { simulate(this, env, 90); },
};

export const RENDERERS = { currents, spectrum, scope, milkdrop, warp, plasma, fire, lissajous, radial };
