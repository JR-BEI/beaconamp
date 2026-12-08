// Visualizer maths (pure). Real FFT bins → log-spaced bands, Winamp-style bar settle with peak
// caps, and the believable fakes used when a source hides its audio (direct-play fallback).

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const BAND_LO = 40;
export const BAND_HI = 16000;

// freq: byte magnitudes from AnalyserNode.getByteFrequencyData (length = fftSize / 2).
// → n log-spaced bands from 40 Hz to 16 kHz in [0, 1], each the loudest bin it spans.
export function logBands(freq, sampleRate, n, out = new Float32Array(n)) {
  const ny = sampleRate / 2, L = freq.length;
  for (let i = 0; i < n; i++) {
    const f0 = BAND_LO * Math.pow(BAND_HI / BAND_LO, i / n);
    const f1 = BAND_LO * Math.pow(BAND_HI / BAND_LO, (i + 1) / n);
    const a = Math.floor((f0 / ny) * L);
    const b = Math.max(a + 1, Math.floor((f1 / ny) * L));
    let m = 0;
    for (let k = a; k < b && k < L; k++) if (freq[k] > m) m = freq[k];
    out[i] = m / 255;
  }
  return out;
}

export function makeSettle(n) {
  return { b: new Float32Array(n), v: new Float32Array(n), pk: new Float32Array(n), pv: new Float32Array(n) };
}

// One frame: bars (v) jump to the input (b) and decay by 14 %; peak caps (pk) ride up with the
// bar and then fall with accelerating speed (pv).
export function settle(o) {
  for (let i = 0; i < o.b.length; i++) {
    o.v[i] = Math.max(o.b[i], o.v[i] * 0.86);
    if (o.v[i] >= o.pk[i]) { o.pk[i] = o.v[i]; o.pv[i] = 0; } else { o.pv[i] += 0.0009; o.pk[i] = Math.max(0, o.pk[i] - o.pv[i]); }
  }
  return o;
}

// A fake spectrum: tilted toward the bass, two slow wobbles, a 123 BPM thump. Silent when stopped.
export function simulatedBands(n, t, playing, out = new Float32Array(n), rand = Math.random) {
  const beat = Math.pow(1 - ((t * 2.05) % 1), 4);
  for (let i = 0; i < n; i++) {
    const f = i / n;
    out[i] = !playing ? 0 : clamp((0.62 - 0.38 * f) * (0.55 + 0.45 * Math.sin(t * 3.1 + i * 0.7) * Math.sin(t * 1.27 + i * 0.23))
      + 0.35 * beat * Math.max(0, 1 - 2.5 * f) + 0.07 * rand(), 0, 1);
  }
  return out;
}

// A fake waveform in [-1, 1]. Flat when stopped.
export function simulatedWave(n, t, playing, out = new Float32Array(n)) {
  const on = playing ? 1 : 0;
  for (let i = 0; i < n; i++) {
    const x = i / n;
    out[i] = on * (0.45 * Math.sin(x * 22 + t * 9) * Math.sin(x * 3 + t) + 0.15 * Math.sin(x * 71 - t * 13));
  }
  return out;
}

// bytes: AnalyserNode.getByteTimeDomainData (128 = silence) → n samples in [-1, 1].
export function waveFromBytes(bytes, n, out = new Float32Array(n)) {
  for (let i = 0; i < n; i++) out[i] = (bytes[Math.floor((i / n) * bytes.length)] - 128) / 128;
  return out;
}

// Mean band level in [0, 1]: the "energy" QA reads from window.__beaconamp.
export function meanLevel(bands) {
  if (!bands.length) return 0;
  let s = 0;
  for (let i = 0; i < bands.length; i++) s += bands[i];
  return s / bands.length;
}
