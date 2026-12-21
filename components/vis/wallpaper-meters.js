/* design: v2 */
// Two more renderers: a spectrogram waterfall and a pair of
// analog VU needles. Same shape as ./wallpaper-renderers.js ({ res, init, frame, still, recolor });
// LiveWallpaper owns the canvas and the loop. With a live FFT they read the real bands
// (env.sig.bands, env.sig.wave); otherwise the same synthetic spectrum the Spectrum kind uses.
// Containing-block guard: canvas-context transforms only; never CSS transform/filter.
import { spectrumTargets, rgbaString } from '../../lib/vis/vis';
import { simulate, tempo, kickOf } from './wallpaper-renderers';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), 1];

// Silence is the skin's low colour at a tenth of its strength: near black, but in the skin's hue.
const floorColor = (c) => [c['vis-low'][0] * 0.1, c['vis-low'][1] * 0.1, c['vis-low'][2] * 0.1, 1];
// Level → colour along the skin's visualizer ramp: floor → low → mid → high → peak.
function heatColor(c, v) {
  const stops = [[0, floorColor(c)], [0.25, c['vis-low']], [0.55, c['vis-mid']], [0.8, c['vis-high']], [1, c['vis-peak']]];
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [p0, c0] = stops[i - 1], [p1, c1] = stops[i];
      return mix(c0, c1, (v - p0) / (p1 - p0));
    }
  }
  return c['vis-peak'];
}

// ─── Spectrogram waterfall ───────────────────────────────────────────────────
// Each frame adds one row of band levels at the top and scrolls the history down.
const waterfall = {
  res: 0.5,
  init(env) {
    env.n = Math.max(48, Math.min(160, Math.round(env.w / 4)));
    env.targets = new Float32Array(env.n);
    env.row = env.ctx.createImageData(env.w, 1);
    env.acc = 0;
    this.recolor(env);
  },
  recolor(env) {
    env.lut = Array.from({ length: 64 }, (_, i) => heatColor(env.colors, i / 63));
    env.ctx.fillStyle = rgbaString(floorColor(env.colors), 1);
    env.ctx.fillRect(0, 0, env.w, env.h);
  },
  step(env) {
    const { ctx, w, h, n, targets, row, lut } = env;
    ctx.drawImage(ctx.canvas, 0, 0, w, h - 1, 0, 1, w, h - 1); // history down one row
    const d = row.data;
    for (let x = 0; x < w; x++) {
      // Log-ish frequency axis: more room for the bass, as the ear hears it.
      const f = Math.pow(x / Math.max(1, w - 1), 1.6);
      const v = clamp01(targets[Math.min(n - 1, Math.round(f * (n - 1)))] * 1.15);
      const col = lut[Math.round(v * 63)];
      const o = x * 4;
      d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
    }
    ctx.putImageData(row, 0, 0);
  },
  frame(env, dt) {
    env.t += dt * tempo(env);
    spectrumTargets(env.n, env.sig, env.t, env.noise, env.targets);
    // About 40 rows a second, whatever the frame rate. The loop clamps dt for animation, so a slow
    // machine would scroll slower; the real clock (capped at a second's worth) keeps time honest.
    const now = performance.now();
    env.acc += env.lastNow ? Math.min(1, (now - env.lastNow) / 1000) : dt;
    env.lastNow = now;
    while (env.acc > 1 / 40) { env.acc -= 1 / 40; this.step(env); }
  },
  still(env) { env.lastNow = 0; simulate(this, env, 200); },
};

// ─── Analog VU meters ────────────────────────────────────────────────────────
// Two needles, LOW and HIGH: the analyser is a mono mix, so they read the bottom and top halves of
// the band levels (live FFT when there is one) rather than pretending to be left and right. Real
// ballistics: fast attack, slow fall, a little overshoot. Band levels are already log-scaled, so
// the needle stays readable at a low volume.
function needleLevel(env) {
  const { targets, n } = env;
  let lo = 0, hi = 0;
  for (let i = 0; i < n; i++) { if (i < n / 2) lo += targets[i]; else hi += targets[i]; }
  return [lo / (n / 2) * 1.15 + kickOf(env) * 0.15, hi / (n / 2) * 1.5];
}
const vu = {
  res: 1,
  init(env) {
    env.n = 32;
    env.targets = new Float32Array(env.n);
    env.pos = [0, 0]; env.vel = [0, 0]; env.peak = [0, 0];
    this.recolor(env);
  },
  recolor() {},
  draw(env) {
    const { ctx, w, h, colors } = env;
    ctx.clearRect(0, 0, w, h);
    // Fit both faces in the box: a short, wide dock is bound by its height.
    const meterH = Math.max(20, Math.min((w / 2 - 24) * 0.62, (h - 12) / 1.18)), meterW = meterH / 0.62;
    const cy = (h - meterH * 1.18) / 2 + meterH;
    for (let m = 0; m < 2; m++) {
      const cx = w / 2 + (m ? 1 : -1) * (meterW / 2 + 8);
      const r = meterH * 0.92;
      // Face
      ctx.fillStyle = rgbaString(colors['vis-low'], 0.08);
      ctx.strokeStyle = rgbaString(colors['vis-low'], 0.5);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(cx - meterW / 2, cy - meterH, meterW, meterH + meterH * 0.18, 10);
      ctx.fill(); ctx.stroke();
      // Scale: -20 .. +3 VU, red from 0 up.
      const a0 = Math.PI * 1.22, a1 = Math.PI * 1.78;
      for (let i = 0; i <= 23; i++) {
        const u = i / 23, a = lerp(a0, a1, u), red = u > 20 / 23;
        const len = i % 5 === 0 ? 14 : 7;
        ctx.strokeStyle = rgbaString(red ? colors['vis-peak'] : colors['vis-mid'], red ? 0.95 : 0.7);
        ctx.lineWidth = i % 5 === 0 ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        ctx.lineTo(cx + Math.cos(a) * (r - len), cy + Math.sin(a) * (r - len));
        ctx.stroke();
      }
      ctx.fillStyle = rgbaString(colors['vis-mid'], 0.8);
      ctx.font = `${Math.max(10, Math.round(meterH * 0.1))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(m ? 'HIGH' : 'LOW', cx, cy - meterH * 0.25);
      ctx.fillText('VU', cx, cy - meterH * 0.12);
      // Needle and its peak tick.
      const a = lerp(a0, a1, clamp01(env.pos[m]));
      ctx.strokeStyle = rgbaString(colors['vis-high'], 1);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * (r + 4), cy + Math.sin(a) * (r + 4));
      ctx.stroke();
      const pa = lerp(a0, a1, clamp01(env.peak[m]));
      ctx.fillStyle = rgbaString(colors['vis-peak'], 0.9);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(pa) * (r + 8), cy + Math.sin(pa) * (r + 8), 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgbaString(colors['vis-low'], 0.9);
      ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
    }
  },
  frame(env, dt) {
    env.t += dt * tempo(env);
    spectrumTargets(env.n, env.sig, env.t, env.noise, env.targets);
    const lv = needleLevel(env);
    for (let m = 0; m < 2; m++) {
      // A damped spring toward the level: quick to rise, slower to fall, a touch of overshoot.
      const target = clamp01(lv[m]);
      const k = target > env.pos[m] ? 90 : 30, damp = target > env.pos[m] ? 12 : 9;
      env.vel[m] += (k * (target - env.pos[m]) - damp * env.vel[m]) * dt;
      env.pos[m] = Math.max(-0.02, Math.min(1.05, env.pos[m] + env.vel[m] * dt));
      env.peak[m] = Math.max(env.pos[m], env.peak[m] - dt * 0.25);
    }
    this.draw(env);
  },
  still(env) { simulate(this, env, 90); },
};

export const METER_RENDERERS = { waterfall, vu };
