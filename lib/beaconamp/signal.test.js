import { describe, it, expect } from 'vitest';
import { audioSignal, resample } from './signal';

const N = 32, DT = 1 / 60;
const frame = (low, high = 0.1) => {
  const b = new Float32Array(N);
  for (let i = 0; i < N; i++) b[i] = i < N / 4 ? low : high;
  return b;
};
const wave = new Float32Array(8);

describe('audioSignal', () => {
  it('silence → energy 0, no kicks', () => {
    let s = null;
    for (let i = 0; i < 300; i++) { s = audioSignal(frame(0, 0), wave, s, DT); expect(s.hit).toBe(false); }
    expect(s.energy).toBe(0);
    expect(s.kick).toBe(0);
  });

  it('a steady tone → energy rises to its level, no kicks after the onset', () => {
    let s = null; const hits = [];
    for (let i = 0; i < 240; i++) { s = audioSignal(frame(0.6), wave, s, DT); if (s.hit) hits.push(i); }
    expect(s.energy).toBeGreaterThan(0.58);
    expect(hits.every((i) => i < 2)).toBe(true);
  });

  it('a thump every 0.5 s → a kick on each thump and none between', () => {
    let s = null; const hits = []; const thumps = [];
    for (let i = 0; i < 360; i++) {
      const onThump = i % 30 < 3; // 3 loud frames every 30 (120 BPM)
      if (i % 30 === 0) thumps.push(i);
      s = audioSignal(frame(onThump ? 0.9 : 0.15), wave, s, DT);
      if (s.hit) hits.push(i);
    }
    // Frame 0 has no previous spectrum to rise from, so the first thump can't register.
    expect(hits).toEqual(thumps.slice(1));
  });

  it('kick decays between thumps and energy falls slower than it rises', () => {
    let s = audioSignal(frame(0), wave, null, DT);
    s = audioSignal(frame(1), wave, s, DT);
    expect(s.kick).toBe(1);
    const up = s.energy;
    for (let i = 0; i < 10; i++) s = audioSignal(frame(1), wave, s, DT);
    expect(s.kick).toBeLessThan(0.35);
    const peak = s.energy;
    s = audioSignal(frame(0), wave, s, DT);
    expect(peak - s.energy).toBeLessThan(up); // one frame down moves less than one frame up
  });

  it('passes bands and wave through', () => {
    const b = frame(0.3);
    const s = audioSignal(b, wave, null, DT);
    expect(s.bands).toBe(b); expect(s.wave).toBe(wave);
  });
});

describe('resample', () => {
  it('interpolates and handles edges', () => {
    expect([...resample(new Float32Array([0, 1]), 5)]).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect([...resample(new Float32Array([2, 4, 6]), 2)]).toEqual([2, 6]);
    expect([...resample(new Float32Array(0), 3)]).toEqual([0, 0, 0]);
    expect([...resample(new Float32Array([7]), 1)]).toEqual([7]);
  });
});
