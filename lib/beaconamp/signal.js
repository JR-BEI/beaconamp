// Real-audio signal for the visualizers. Pure.
//
//   audioSignal(bands, wave, prev, dt) → { energy, kick, bands, wave, low, avgFlux, cool }
//
// bands: log-spaced spectrum in [0, 1] (engine.bands), wave: samples in [-1, 1] (engine.wave),
// prev: the previous result (or null), dt: seconds since it.
// energy = the low-band (bass) level, eased (fast up, slower down) so it moves like the idle
// energy does. kick = a hit when the low band's positive spectral flux clears a running
// threshold (mean flux × 1.6 plus a floor), then decays like the synthetic beat's kick.

const LOW_FRACTION = 0.25;   // bottom quarter of the log bands ≈ 40–180 Hz
const RISE_S = 0.08;
const FALL_S = 0.35;
const FLUX_AVG_S = 0.6;
const THRESH_MULT = 1.6;
const THRESH_FLOOR = 0.035;
const REFRACTORY_S = 0.14;   // no two kicks closer than this (≈ 430 BPM)
const KICK_DECAY = 7;        // per second, like vis-modes stepBeat's exp(-7·phase)

const ease = (from, to, dt, tau) => from + (to - from) * (1 - Math.exp(-Math.max(0, dt) / tau));

export function lowBands(bands) {
  const n = Math.max(1, Math.round(bands.length * LOW_FRACTION));
  const out = new Float32Array(Math.min(n, bands.length));
  for (let i = 0; i < out.length; i++) out[i] = bands[i];
  return out;
}

export function audioSignal(bands, wave, prev, dt) {
  const low = lowBands(bands);
  let level = 0;
  for (let i = 0; i < low.length; i++) level += low[i];
  level = low.length ? level / low.length : 0;

  // Positive flux: how much the bass bands rose since the last frame.
  let flux = 0;
  if (prev?.low && prev.low.length === low.length) {
    for (let i = 0; i < low.length; i++) { const d = low[i] - prev.low[i]; if (d > 0) flux += d; }
    flux /= low.length;
  }
  const e0 = prev?.energy ?? 0;
  const energy = ease(e0, level, dt, level > e0 ? RISE_S : FALL_S);
  const avg0 = prev?.avgFlux ?? 0;
  const threshold = avg0 * THRESH_MULT + THRESH_FLOOR;
  let cool = Math.max(0, (prev?.cool ?? 0) - dt);
  let kick = (prev?.kick ?? 0) * Math.exp(-KICK_DECAY * Math.max(0, dt));
  let hit = false;
  if (flux > threshold && cool === 0) { kick = 1; cool = REFRACTORY_S; hit = true; }
  const avgFlux = ease(avg0, flux, dt, FLUX_AVG_S);
  return { energy, kick: kick < 1e-3 ? 0 : kick, hit, bands, wave, low, avgFlux, cool };
}

// Resample a series to n points by linear interpolation (spectrum bars, scope samples).
export function resample(src, n, out = new Float32Array(n)) {
  const m = src.length;
  if (!m) { out.fill(0); return out; }
  for (let i = 0; i < n; i++) {
    const x = n > 1 ? (i / (n - 1)) * (m - 1) : 0;
    const a = Math.floor(x), b = Math.min(m - 1, a + 1);
    out[i] = src[a] + (src[b] - src[a]) * (x - a);
  }
  return out;
}
