// The LCD's mini visualizer under the timer. Click cycles
// the modes, as Winamp's did; the mode's name flashes on the LCD for a moment.
//
//   MINI_VIS            the modes, in cycle order (ids and LCD labels)
//   normalizeVizMode(v) a stored value → a mode id (old numbers: 0 bars, 1 scope, 2 off)
//   stepVizMode(id, by) the next (or previous) mode
//   makeMiniState()     per-canvas buffers
//   drawMini(g, mode, W, H, d, colors, st, src, now)
//       g: 2D context, W/H: backing size, d: devicePixelRatio, colors: { low, mid, high, peak, bg },
//       src: { bands(n, out), wave(n, out) } (the engine), now: ms. Draws one frame.
//   autoGain(st, w)     scales a waveform in place so the scopes fill the LCD on quiet audio
import { makeSettle, settle } from './spectrum';

export const MINI_VIS = Object.freeze([
  { id: 'bars', label: 'SPECTRUM' },
  { id: 'fire', label: 'FIRE' },
  { id: 'fine', label: 'FINE' },
  { id: 'mirror', label: 'MIRROR' },
  { id: 'waterfall', label: 'WATERFALL' },
  { id: 'scope', label: 'SCOPE' },
  { id: 'dots', label: 'DOTS' },
  { id: 'solid', label: 'SOLID' },
  { id: 'off', label: 'OFF' },
]);
export const MINI_VIS_IDS = Object.freeze(MINI_VIS.map((m) => m.id));
export const MINI_VIS_DEFAULT = 'bars';
const LEGACY = ['bars', 'scope', 'off'];
const LABEL_MS = 900;
// Scope auto gain: the loudest recent sample is lifted to AGC_TARGET of full scale. The level
// follows a louder frame at once and falls back by AGC_RELEASE per frame (about a second at
// 60 fps), so a quiet bar after a loud one swells back up instead of jumping. AGC_MAX caps the
// lift so silence and hiss stay small.
export const AGC_TARGET = 0.85;
export const AGC_MAX = 6;
const AGC_RELEASE = 0.985;

export function normalizeVizMode(v) {
  if (typeof v === 'number' && Number.isInteger(v) && LEGACY[v]) return LEGACY[v];
  return MINI_VIS_IDS.includes(v) ? v : MINI_VIS_DEFAULT;
}

export function stepVizMode(id, by = 1) {
  const n = MINI_VIS_IDS.length;
  const i = MINI_VIS_IDS.indexOf(normalizeVizMode(id));
  return MINI_VIS_IDS[(((i + by) % n) + n) % n];
}

export const vizLabel = (id) => MINI_VIS.find((m) => m.id === id)?.label || '';

export function makeMiniState() {
  return {
    bars: makeSettle(19), fine: makeSettle(38), mirror: makeSettle(24),
    wave: new Float32Array(76), agc: 0, fallBands: new Float32Array(20), fall: null,
    mode: '', labelUntil: 0,
  };
}

export function autoGain(st, w) {
  let peak = 0;
  for (let i = 0; i < w.length; i++) { const a = Math.abs(w[i]); if (a > peak) peak = a; }
  st.agc = peak > st.agc ? peak : st.agc * AGC_RELEASE;
  const gain = Math.min(AGC_MAX, AGC_TARGET / Math.max(st.agc, AGC_TARGET / AGC_MAX));
  for (let i = 0; i < w.length; i++) w[i] = Math.max(-1, Math.min(1, w[i] * gain));
  return gain;
}

const readWave = (st, src) => { src.wave(st.wave.length, st.wave); autoGain(st, st.wave); return st.wave; };

// Waterfall colour for a level: the skin's vis ramp, faded in by the level.
const ramp = (c, v) => (v > 0.8 ? c.peak : v > 0.55 ? c.high : v > 0.3 ? c.mid : c.low);

function ledSegments(g, W, H, d, c) {
  g.fillStyle = c.bg;
  for (let y = H - 2 * d; y > 0; y -= 3 * d) g.fillRect(0, y, W, d);
}

function bars(g, W, H, d, c, st, src) {
  const o = st.bars;
  src.bands(o.b.length, o.b); settle(o);
  const n = o.b.length, bw = W / n;
  const grad = g.createLinearGradient(0, H, 0, 0);
  grad.addColorStop(0, c.low); grad.addColorStop(0.55, c.mid); grad.addColorStop(1, c.high);
  g.fillStyle = grad;
  for (let i = 0; i < n; i++) { const h = o.v[i] * H; g.fillRect(i * bw + d, H - h, bw - 2 * d, h); }
  ledSegments(g, W, H, d, c);
  g.fillStyle = c.peak;
  for (let i = 0; i < n; i++) if (o.pk[i] > 0.02) g.fillRect(i * bw + d, H - o.pk[i] * H - d, bw - 2 * d, d);
}

// Winamp's "fire" analyser colouring: each bar's own top is the hottest colour.
function fire(g, W, H, d, c, st, src) {
  const o = st.bars;
  src.bands(o.b.length, o.b); settle(o);
  const n = o.b.length, bw = W / n;
  for (let i = 0; i < n; i++) {
    const h = o.v[i] * H;
    if (h < d) continue;
    const grad = g.createLinearGradient(0, H, 0, H - h);
    grad.addColorStop(0, c.low); grad.addColorStop(0.6, c.high); grad.addColorStop(1, c.peak);
    g.fillStyle = grad;
    g.fillRect(i * bw + d, H - h, bw - 2 * d, h);
  }
  ledSegments(g, W, H, d, c);
}

// Winamp's thin-band analyser: twice the bands, one-pixel gaps, floating peak dots.
function fine(g, W, H, d, c, st, src) {
  const o = st.fine;
  src.bands(o.b.length, o.b); settle(o);
  const n = o.b.length, bw = W / n;
  const grad = g.createLinearGradient(0, H, 0, 0);
  grad.addColorStop(0, c.low); grad.addColorStop(0.6, c.mid); grad.addColorStop(1, c.high);
  g.fillStyle = grad;
  for (let i = 0; i < n; i++) { const h = o.v[i] * H; g.fillRect(i * bw, H - h, Math.max(d, bw - d), h); }
  g.fillStyle = c.peak;
  for (let i = 0; i < n; i++) if (o.pk[i] > 0.02) g.fillRect(i * bw, H - o.pk[i] * H - d, Math.max(d, bw - d), d);
}

// Bars mirrored about the middle line, bass in the centre spreading out both ways.
function mirror(g, W, H, d, c, st, src) {
  const o = st.mirror;
  src.bands(o.b.length, o.b); settle(o);
  const n = o.b.length, half = W / 2, bw = half / n, mid = H / 2;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, c.high); grad.addColorStop(0.5, c.low); grad.addColorStop(1, c.high);
  g.fillStyle = grad;
  for (let i = 0; i < n; i++) {
    const h = o.v[i] * mid;
    const xr = half + i * bw, xl = half - (i + 1) * bw;
    g.fillRect(xr + d * 0.5, mid - h, bw - d, h * 2);
    g.fillRect(xl + d * 0.5, mid - h, bw - d, h * 2);
  }
  g.fillStyle = c.peak;
  for (let i = 0; i < n; i++) {
    const p = o.pk[i] * mid;
    if (p < d) continue;
    for (const x of [half + i * bw, half - (i + 1) * bw]) { g.fillRect(x + d * 0.5, mid - p - d, bw - d, d); g.fillRect(x + d * 0.5, mid + p, bw - d, d); }
  }
}

// A scrolling spectrogram: time runs right to left, bass at the bottom.
function waterfall(g, W, H, d, c, st, src) {
  if (typeof document === 'undefined') return;
  let f = st.fall;
  if (!f || f.width !== W || f.height !== H) {
    f = st.fall = document.createElement('canvas');
    f.width = W; f.height = H;
  }
  const fg = f.getContext('2d');
  const col = Math.max(1, Math.round(d));
  fg.globalCompositeOperation = 'copy';
  fg.drawImage(f, -col, 0);
  fg.globalCompositeOperation = 'source-over';
  fg.fillStyle = c.bg; fg.fillRect(W - col, 0, col, H);
  const b = st.fallBands;
  src.bands(b.length, b);
  const rows = b.length, rh = H / rows;
  for (let i = 0; i < rows; i++) {
    const v = b[i];
    if (v < 0.04) continue;
    fg.globalAlpha = Math.min(1, 0.25 + v);
    fg.fillStyle = ramp(c, v);
    fg.fillRect(W - col, H - (i + 1) * rh, col, Math.ceil(rh));
  }
  fg.globalAlpha = 1;
  g.drawImage(f, 0, 0);
}

function scope(g, W, H, d, c, st, src) {
  const w = readWave(st, src);
  g.strokeStyle = c.mid; g.lineWidth = 1.2 * d; g.beginPath();
  for (let i = 0; i < w.length; i++) { const x = (i / (w.length - 1)) * W, y = H / 2 + w[i] * H * 0.45; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
  g.stroke();
}

function dots(g, W, H, d, c, st, src) {
  const w = readWave(st, src);
  const s = Math.max(1, Math.round(1.6 * d));
  for (let i = 0; i < w.length; i++) {
    const a = Math.abs(w[i]);
    g.fillStyle = a > 0.6 ? c.peak : a > 0.3 ? c.high : c.mid;
    g.fillRect((i / (w.length - 1)) * W - s / 2, H / 2 + w[i] * H * 0.45 - s / 2, s, s);
  }
}

// The filled scope: each sample a column from the centre line to the wave.
function solid(g, W, H, d, c, st, src) {
  const w = readWave(st, src);
  const cw = W / w.length, mid = H / 2;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, c.high); grad.addColorStop(0.5, c.low); grad.addColorStop(1, c.high);
  g.fillStyle = grad;
  for (let i = 0; i < w.length; i++) {
    const y = w[i] * H * 0.45;
    g.fillRect(i * cw, Math.min(mid, mid + y), Math.max(d, cw - d * 0.5), Math.max(d, Math.abs(y)));
  }
}

const DRAW = { bars, fire, fine, mirror, waterfall, scope, dots, solid };

export function drawMini(g, mode, W, H, d, c, st, src, now) {
  const id = normalizeVizMode(mode);
  if (st.mode !== id) {
    if (st.mode) st.labelUntil = now + LABEL_MS;
    st.mode = id;
    st.fall = null; // a fresh waterfall each time it comes round
  }
  g.globalAlpha = 1;
  g.fillStyle = c.bg || c.low; g.fillRect(0, 0, W, H);
  DRAW[id]?.(g, W, H, d, c, st, src);
  if (now < st.labelUntil) {
    const text = vizLabel(id);
    g.font = `bold ${Math.round(9 * d)}px ui-monospace, Menlo, monospace`;
    g.textBaseline = 'middle';
    const tw = g.measureText(text).width, pad = 4 * d;
    g.globalAlpha = Math.min(1, (st.labelUntil - now) / 250);
    g.fillStyle = c.bg; g.fillRect(W / 2 - tw / 2 - pad, H / 2 - 7 * d, tw + 2 * pad, 14 * d);
    g.fillStyle = c.peak; g.fillText(text, W / 2 - tw / 2, H / 2 + 0.5 * d);
    g.globalAlpha = 1;
  }
}
