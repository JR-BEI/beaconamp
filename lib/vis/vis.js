// Visualizer maths: Spectrum, Oscilloscope, MilkDrop-style, and the colour helpers every renderer
// shares. Pure: no DOM, no React.
//
// The signal. While music plays with a readable analyser, lib/beaconamp/signal.js turns the real
// audio into { energy, kick, bands, wave }. Otherwise the renderers run on the idle signal below:
// a slow drift, so the visualizer keeps breathing between songs. Its channels are named cpu, mem,
// disk and down for history (the renderers were first written to follow a machine's load); read
// them as four independent slow levels in [0, 1].
import { clamp } from './currents';

// Idle signal at time t (seconds). Deterministic for a given noise function: three slow levels
// that wander within calm ranges, and no "down" jitter.
export function idleSignal(t, noise) {
  const n = (k) => noise(t * 0.045 + k, k * 1.7 + 0.5, 0.5); // ~[-1, 1], a period of tens of seconds
  return {
    cpu: clamp(0.32 + 0.14 * n(1.5), 0, 1),
    mem: clamp(0.42 + 0.18 * n(7.5), 0, 1),
    disk: clamp(0.5 + 0.18 * n(13.5), 0, 1),
    down: 0,
  };
}

// Linear interpolation into a series at u in [0, 1] (real audio bands / samples).
function sampleAt(src, u) {
  const m = src.length;
  if (!m) return 0;
  const x = clamp(u, 0, 1) * (m - 1);
  const a = Math.floor(x), b = Math.min(m - 1, a + 1);
  return src[a] + (src[b] - src[a]) * (x - a);
}

// ─── Spectrum ────────────────────────────────────────────────────────────────
// Target bar heights in [0.02, 1]. `sig` = the idle signal + { energy, kick }.
// Bass third follows energy, middle third leans on mem, top third on disk; down adds jitter
// to the high end.
// With sig.bands (real audio, log-spaced, [0, 1]) the bars ARE the spectrum.
export function spectrumTargets(n, sig, t, noise, out = new Float32Array(n)) {
  if (sig.bands && sig.bands.length) {
    for (let i = 0; i < n; i++) out[i] = clamp(sampleAt(sig.bands, n > 1 ? i / (n - 1) : 0), 0.02, 1);
    return out;
  }
  const e = sig.energy ?? sig.cpu;
  for (let i = 0; i < n; i++) {
    const f = n > 1 ? i / (n - 1) : 0;
    const drive = f < 1 / 3 ? e : f < 2 / 3 ? 0.5 * e + 0.5 * sig.mem : 0.5 * e + 0.5 * sig.disk;
    const env = 0.85 - 0.4 * f;
    const wob = noise(i * 0.37 + 0.5, t * 1.9, 0.5);
    const fast = noise(i * 1.3 + 11.5, t * 5.3, 2.5);
    const kick = (sig.kick || 0) * 0.35 * Math.max(0, 1 - 3 * f); // the beat: bass third only
    const v = env * (0.25 + 0.75 * drive) * (0.6 + 0.6 * wob) + 0.2 * fast + sig.down * 0.6 * Math.abs(fast) * f + kick;
    out[i] = clamp(v, 0.02, 1);
  }
  return out;
}

export function makeSpectrum(n) {
  return { n, levels: new Float32Array(n), peaks: new Float32Array(n), holds: new Float32Array(n), vels: new Float32Array(n) };
}

export const BAR_FALL = 1.8;   // bar fall speed, units/s
export const PEAK_HOLD = 0.35; // s a peak cap waits before falling
export const PEAK_GRAVITY = 2.6;

// Winamp bars: jump up to the target, fall back at BAR_FALL.
export function stepBars(levels, targets, dt) {
  for (let i = 0; i < levels.length; i++) {
    const t = targets[i];
    levels[i] = t >= levels[i] ? t : Math.max(t, levels[i] - BAR_FALL * dt);
  }
  return levels;
}

// Peak caps ride up with the bar, hold, then fall with gravity, never below the bar.
export function stepPeaks(st, dt) {
  const { levels, peaks, holds, vels } = st;
  for (let i = 0; i < levels.length; i++) {
    if (levels[i] >= peaks[i]) { peaks[i] = levels[i]; holds[i] = PEAK_HOLD; vels[i] = 0; continue; }
    if (holds[i] > 0) { holds[i] = Math.max(0, holds[i] - dt); continue; }
    vels[i] += PEAK_GRAVITY * dt;
    peaks[i] = Math.max(levels[i], peaks[i] - vels[i] * dt);
  }
  return st;
}

export function stepSpectrum(st, targets, dt) {
  stepBars(st.levels, targets, dt);
  return stepPeaks(st, dt);
}

// ─── Oscilloscope ────────────────────────────────────────────────────────────
// n samples in [-1, 1] across the width. Amplitude follows energy; memory sets the second
// harmonic; down adds high-frequency hash.
// With sig.wave (real samples, [-1, 1]) it draws the audio; sig.waveShift
// (fraction of the buffer) offsets the second, "stereo" trace.
export const SCOPE_GAIN = 1.6;
export function scopeWave(n, sig, t, noise, out = new Float32Array(n)) {
  if (sig.wave && sig.wave.length) {
    const shift = sig.waveShift || 0;
    for (let i = 0; i < n; i++) out[i] = clamp(SCOPE_GAIN * sampleAt(sig.wave, ((n > 1 ? i / (n - 1) : 0) + shift) % 1), -1, 1);
    return out;
  }
  const e = sig.energy ?? sig.cpu;
  const amp = (0.15 + 0.6 * e) * (1 + 0.45 * (sig.kick || 0));
  const f1 = 2 + 1.5 * (noise(t * 0.1, 0.5, 7.5) + 1);
  const f2 = 5 + 3 * sig.mem;
  const TAU = Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const x = n > 1 ? i / (n - 1) : 0;
    const y = amp * (0.6 * Math.sin(TAU * x * f1 + t * 2.1) + 0.3 * Math.sin(TAU * x * f2 - t * 3.3) + 0.35 * noise(x * 6 + 0.5, t * 1.4, 0.5))
      + sig.down * 0.4 * noise(x * 40 + 0.5, t * 9, 3.5);
    out[i] = clamp(y, -1, 1);
  }
  return out;
}

// ─── MilkDrop-style ──────────────────────────────────────────────────────────
// Per-frame feedback transform plus the shape of the waveform drawn over it. Zoom, spin and
// speed rise with energy; drift wanders on noise.
export function milkdropParams(sig, t, noise) {
  const e = sig.energy ?? sig.cpu;
  return {
    zoom: 1.006 + 0.016 * e + 0.004 * noise(t * 0.3 + 0.5, 0.5, 1.5) + 0.022 * (sig.kick || 0),
    rot: 0.0015 + 0.003 * noise(t * 0.2 + 0.5, 3.5, 1.5),
    dx: 0.004 * noise(t * 0.17 + 0.5, 5.5, 0.5),  // fraction of width per frame
    dy: 0.004 * noise(t * 0.19 + 0.5, 9.5, 0.5),
    decay: 0.9 + 0.05 * (1 - e),                    // feedback alpha (busier → shorter trails)
    radius: 0.16 + 0.1 * e + 0.04 * noise(t * 0.5 + 0.5, 1.5, 2.5), // fraction of min(w, h)
    wobble: 0.15 + 0.35 * e + 0.5 * sig.down,
    hue: (((t * 0.06) % 1) + 1) % 1,                 // position along the token palette
  };
}

// Waveform ring for MilkDrop: n radii multipliers around the circle.
export function ringWave(n, p, t, noise, out = new Float32Array(n)) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out[i] = 1 + p.wobble * noise(Math.cos(a) * 1.5 + 2.5, Math.sin(a) * 1.5 + 2.5, t * 0.9);
  }
  return out;
}

// ─── colour helpers ──────────────────────────────────────────────────────────
// '#rgb' '#rgba' '#rrggbb' '#rrggbbaa' 'rgb(r,g,b)' 'rgba(r,g,b,a)' 'rgb(r g b / a)' → [r,g,b,a]
export function parseColor(str) {
  if (typeof str !== 'string') return null;
  const s = str.trim();
  let m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (k) => parseInt(h.slice(k, k + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
  if (m) {
    let a = 1;
    if (m[4] != null) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [+m[1], +m[2], +m[3], clamp(a, 0, 1)];
  }
  return null;
}

export function mixColor(a, b, t) {
  const k = clamp(t, 0, 1);
  return [0, 1, 2, 3].map((i) => a[i] + (b[i] - a[i]) * k);
}

// A point on a closed palette loop, u in [0, 1).
export function paletteAt(colors, u) {
  if (!colors.length) return [255, 255, 255, 1];
  const x = ((((u % 1) + 1) % 1) * colors.length);
  const i = Math.floor(x);
  return mixColor(colors[i % colors.length], colors[(i + 1) % colors.length], x - i);
}

export const rgbaString = (c, alpha = 1) =>
  `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${+(c[3] * alpha).toFixed(3)})`;
