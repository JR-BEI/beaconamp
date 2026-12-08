import { describe, it, expect } from 'vitest';
import { makeNoise } from './currents';
import {
  idleSignal, spectrumTargets, makeSpectrum, stepBars, stepPeaks, stepSpectrum, scopeWave,
  milkdropParams, ringWave, parseColor, mixColor, paletteAt, rgbaString, BAR_FALL, PEAK_HOLD,
} from './vis';

const noise = makeNoise(20261129);
const calm = { cpu: 0.25, mem: 0.4, disk: 0.5, down: 0 };

describe('idleSignal', () => {
  it('stays in calm ranges and never sets down', () => {
    for (let t = 0; t < 600; t += 7.3) {
      const s = idleSignal(t, noise);
      expect(s.cpu).toBeGreaterThanOrEqual(0.18 - 1e-9); expect(s.cpu).toBeLessThanOrEqual(0.46 + 1e-9);
      expect(s.mem).toBeGreaterThanOrEqual(0.24 - 1e-9); expect(s.mem).toBeLessThanOrEqual(0.6 + 1e-9);
      expect(s.disk).toBeGreaterThanOrEqual(0.32 - 1e-9); expect(s.disk).toBeLessThanOrEqual(0.68 + 1e-9);
      expect(s.down).toBe(0);
    }
  });
  it('is deterministic and drifts over time', () => {
    expect(idleSignal(12.5, noise)).toEqual(idleSignal(12.5, noise));
    const seen = new Set(Array.from({ length: 20 }, (_, i) => idleSignal(i * 9.1, noise).cpu.toFixed(3)));
    expect(seen.size).toBeGreaterThan(5);
  });
  it('drifts slowly: one 16 ms frame moves under 0.002', () => {
    for (let t = 0; t < 120; t += 3.1) expect(Math.abs(idleSignal(t + 1 / 60, noise).cpu - idleSignal(t, noise).cpu)).toBeLessThan(0.002);
  });
});

describe('spectrum', () => {
  it('targets stay in [0.02, 1] and move over time', () => {
    for (const sig of [{ ...calm, energy: 0 }, { ...calm, energy: 1, mem: 1, disk: 1, down: 1 }]) {
      const a = spectrumTargets(24, sig, 1.3, noise);
      for (const v of a) { expect(v).toBeGreaterThanOrEqual(0.02); expect(v).toBeLessThanOrEqual(1); }
    }
    const t0 = spectrumTargets(24, { ...calm, energy: 0.5 }, 0, noise);
    const t1 = spectrumTargets(24, { ...calm, energy: 0.5 }, 0.5, noise);
    expect([...t0].some((v, i) => Math.abs(v - t1[i]) > 0.01)).toBe(true);
  });
  it('more energy → taller bars on average', () => {
    const mean = (e) => {
      let s = 0;
      for (let k = 0; k < 50; k++) for (const v of spectrumTargets(24, { ...calm, energy: e }, k * 0.37, noise)) s += v;
      return s;
    };
    expect(mean(0.9)).toBeGreaterThan(mean(0.1) * 1.3);
  });
  it('bars jump up and fall at BAR_FALL', () => {
    const lv = new Float32Array([0.2, 0.8]);
    stepBars(lv, new Float32Array([0.6, 0.1]), 0.1);
    expect(lv[0]).toBeCloseTo(0.6);
    expect(lv[1]).toBeCloseTo(0.8 - BAR_FALL * 0.1);
    stepBars(lv, new Float32Array([0.6, 0.1]), 1);
    expect(lv[1]).toBeCloseTo(0.1); // never below the target
  });
  it('peaks ride up, hold, then fall with gravity but never below the bar', () => {
    const st = makeSpectrum(1);
    st.levels[0] = 0.9; stepPeaks(st, 0.016);
    expect(st.peaks[0]).toBeCloseTo(0.9);
    st.levels[0] = 0.1;
    stepPeaks(st, PEAK_HOLD / 2);
    expect(st.peaks[0]).toBeCloseTo(0.9); // holding
    for (let i = 0; i < 10; i++) stepPeaks(st, 0.05);
    expect(st.peaks[0]).toBeLessThan(0.9);
    for (let i = 0; i < 200; i++) stepPeaks(st, 0.05);
    expect(st.peaks[0]).toBeCloseTo(0.1);
  });
  it('stepSpectrum moves bars and peaks together', () => {
    const st = makeSpectrum(3);
    stepSpectrum(st, new Float32Array([0.5, 0.7, 0.3]), 0.016);
    expect([...st.peaks].map((v) => +v.toFixed(2))).toEqual([0.5, 0.7, 0.3]);
  });
});

describe('scopeWave', () => {
  it('stays in [-1, 1]; amplitude grows with energy', () => {
    const peak = (e) => {
      let m = 0;
      for (let k = 0; k < 20; k++) for (const v of scopeWave(256, { ...calm, energy: e }, k * 0.41, noise)) {
        expect(Math.abs(v)).toBeLessThanOrEqual(1);
        m = Math.max(m, Math.abs(v));
      }
      return m;
    };
    expect(peak(1)).toBeGreaterThan(peak(0) * 1.8);
  });
  it('offline services add hash (rougher line)', () => {
    const rough = (down) => {
      const w = scopeWave(512, { ...calm, energy: 0.3, down }, 2.2, noise);
      let s = 0; for (let i = 2; i < w.length; i++) s += Math.abs(w[i] - 2 * w[i - 1] + w[i - 2]);
      return s;
    };
    expect(rough(0.5)).toBeGreaterThan(rough(0) * 1.5);
  });
});

describe('milkdrop', () => {
  it('feedback params stay in sane ranges across load', () => {
    for (const e of [0, 0.5, 1]) for (let k = 0; k < 30; k++) {
      const p = milkdropParams({ ...calm, energy: e, down: 1 }, k * 1.7, noise);
      expect(p.zoom).toBeGreaterThan(1);
      expect(p.zoom).toBeLessThan(1.03);
      expect(Math.abs(p.rot)).toBeLessThan(0.006);
      expect(p.decay).toBeGreaterThan(0.85);
      expect(p.decay).toBeLessThan(1);
      expect(p.hue).toBeGreaterThanOrEqual(0);
      expect(p.hue).toBeLessThan(1);
      expect(p.radius).toBeGreaterThan(0.08);
    }
  });
  it('more energy → faster zoom and shorter trails', () => {
    const lo = milkdropParams({ ...calm, energy: 0 }, 3, noise);
    const hi = milkdropParams({ ...calm, energy: 1 }, 3, noise);
    expect(hi.zoom).toBeGreaterThan(lo.zoom);
    expect(hi.decay).toBeLessThan(lo.decay);
  });
  it('ring is closed and finite', () => {
    const p = milkdropParams({ ...calm, energy: 0.5 }, 1, noise);
    const r = ringWave(96, p, 1, noise);
    expect(r.length).toBe(96);
    for (const v of r) expect(Number.isFinite(v) && v > 0).toBe(true);
  });
});

describe('colour helpers', () => {
  it('parses hex and rgb forms', () => {
    expect(parseColor('#fff')).toEqual([255, 255, 255, 1]);
    expect(parseColor('#00ff3c')).toEqual([0, 255, 60, 1]);
    expect(parseColor('#00000080')[3]).toBeCloseTo(0.502, 2);
    expect(parseColor(' rgb(1, 2, 3) ')).toEqual([1, 2, 3, 1]);
    expect(parseColor('rgba(10,20,30,0.5)')).toEqual([10, 20, 30, 0.5]);
    expect(parseColor('rgb(10 20 30 / 25%)')).toEqual([10, 20, 30, 0.25]);
  });
  it('rejects junk', () => {
    for (const s of [null, '', 'var(--x)', '#12', '#12345', 'tomato']) expect(parseColor(s)).toBe(null);
  });
  it('mixes and loops a palette', () => {
    expect(mixColor([0, 0, 0, 1], [100, 200, 50, 1], 0.5)).toEqual([50, 100, 25, 1]);
    const pal = [[0, 0, 0, 1], [100, 100, 100, 1]];
    expect(paletteAt(pal, 0)).toEqual([0, 0, 0, 1]);
    expect(paletteAt(pal, 0.25)).toEqual([50, 50, 50, 1]);
    expect(paletteAt(pal, 0.75)).toEqual([50, 50, 50, 1]); // wraps back toward the first
    expect(paletteAt(pal, -0.5)).toEqual(paletteAt(pal, 0.5));
  });
  it('formats rgba with an alpha multiplier', () => {
    expect(rgbaString([10.4, 20.6, 30, 0.5], 0.5)).toBe('rgba(10,21,30,0.25)');
  });
});

describe('real audio input', () => {
  const noise = () => 0;
  const base = { cpu: 0.5, mem: 0.5, disk: 0.5, down: 0, energy: 0.5 };
  it('spectrumTargets follows sig.bands when given, clamped to [0.02, 1]', () => {
    const out = spectrumTargets(5, { ...base, bands: new Float32Array([0, 0.5, 1]) }, 0, noise);
    expect([...out].map((v) => +v.toFixed(3))).toEqual([0.02, 0.25, 0.5, 0.75, 1]);
  });
  it('scopeWave draws sig.wave with gain, shifted by waveShift', () => {
    const wave = new Float32Array([0, 0.25, 0, -0.25]);
    const a = scopeWave(4, { ...base, wave }, 0, noise);
    expect(a[1]).toBeCloseTo(0.25 * 1.6, 5); // i=1 of 4 lands exactly on wave[1], then × gain
    const b = scopeWave(4, { ...base, wave, waveShift: 0.5 }, 0, noise);
    expect([...b]).not.toEqual([...a]);
    expect([...scopeWave(4, { ...base, wave: new Float32Array([1, -1]) }, 0, noise)].every((v) => v >= -1 && v <= 1)).toBe(true);
  });
  it('without bands/wave the idle path is unchanged', () => {
    const a = spectrumTargets(8, base, 1, noise);
    const b = spectrumTargets(8, { ...base, bands: null }, 1, noise);
    expect([...a]).toEqual([...b]);
    expect([...scopeWave(8, base, 1, noise)]).toEqual([...scopeWave(8, { ...base, wave: new Float32Array(0) }, 1, noise)]);
  });
});

