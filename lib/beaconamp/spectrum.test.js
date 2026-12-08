import { describe, it, expect } from 'vitest';
import { logBands, makeSettle, settle, simulatedBands, simulatedWave, waveFromBytes, meanLevel } from './spectrum';

describe('logBands', () => {
  it('maps a single loud bin to the band that spans its frequency', () => {
    const L = 1024, sr = 48000; // bin width = 23.4 Hz
    const freq = new Uint8Array(L);
    freq[Math.round(1000 / (sr / 2) * L)] = 255; // ~1 kHz
    const out = logBands(freq, sr, 20);
    const hot = [...out].findIndex((v) => v === 1);
    // 1 kHz sits at log(1000/40)/log(16000/40) ≈ 0.537 of the range.
    expect(hot).toBe(Math.floor(0.537 * 20));
    expect([...out].filter((v) => v > 0)).toHaveLength(1);
  });
  it('silence → zeros, full → ones', () => {
    expect([...logBands(new Uint8Array(1024), 44100, 16)].every((v) => v === 0)).toBe(true);
    expect([...logBands(new Uint8Array(1024).fill(255), 44100, 16)].every((v) => v === 1)).toBe(true);
  });
});

describe('settle', () => {
  it('bars jump up, decay down; peaks hold then fall', () => {
    const o = makeSettle(1);
    o.b[0] = 1; settle(o);
    expect(o.v[0]).toBe(1); expect(o.pk[0]).toBe(1);
    o.b[0] = 0; settle(o);
    expect(o.v[0]).toBeCloseTo(0.86); expect(o.pk[0]).toBeCloseTo(1 - 0.0009);
    for (let i = 0; i < 200; i++) settle(o);
    expect(o.v[0]).toBeLessThan(0.001); expect(o.pk[0]).toBe(0);
  });
});

describe('simulated', () => {
  it('is silent when not playing and in range when playing', () => {
    expect([...simulatedBands(19, 3, false)].every((v) => v === 0)).toBe(true);
    const b = simulatedBands(19, 3, true, undefined, () => 0.5);
    expect(b.every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(meanLevel(b)).toBeGreaterThan(0);
    expect([...simulatedWave(64, 2, false)].every((v) => v === 0)).toBe(true);
    expect(simulatedWave(64, 2, true).some((v) => v !== 0)).toBe(true);
  });
});

describe('waveFromBytes / meanLevel', () => {
  it('centres bytes on 128', () => {
    expect([...waveFromBytes(new Uint8Array([0, 128, 255, 128]), 4)]).toEqual([-1, 0, 127 / 128, 0]);
    expect(meanLevel(new Float32Array([0, 1]))).toBe(0.5);
    expect(meanLevel(new Float32Array(0))).toBe(0);
  });
});
