import { describe, it, expect } from 'vitest';
import {
  makeNoise, particleCount, easeToward,
  ANIMATED_KINDS, SHUFFLE_KINDS, WALLPAPER_LABELS, spawnParticle, stepParticle, fieldFor,
} from './currents';

describe('makeNoise', () => {
  it('is deterministic per seed and differs across seeds', () => {
    const a = makeNoise(7), b = makeNoise(7), c = makeNoise(8);
    const pts = [[0.3, 0.7, 0.1], [12.4, 3.3, 9.9], [-4.2, 8.8, 1.5]];
    for (const p of pts) expect(a(...p)).toBe(b(...p));
    expect(pts.some((p) => a(...p) !== c(...p))).toBe(true);
  });
  it('is 0 on lattice points and stays within ~[-1, 1]', () => {
    const n = makeNoise(20261129);
    expect(n(3, 5, 7)).toBe(0);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 4000; i++) {
      const v = n(i * 0.173, i * 0.311, i * 0.057);
      lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    expect(lo).toBeGreaterThanOrEqual(-1.05);
    expect(hi).toBeLessThanOrEqual(1.05);
    expect(hi - lo).toBeGreaterThan(0.8); // not degenerate
  });
  it('is continuous (small step → small change)', () => {
    const n = makeNoise(1);
    expect(Math.abs(n(1.5, 2.5, 0.5) - n(1.501, 2.5, 0.5))).toBeLessThan(0.01);
  });
});

describe('particleCount', () => {
  it('is 1 per ~420 px², clamped to [500, 3800]', () => {
    expect(particleCount(1000, 420)).toBe(1000);
    expect(particleCount(100, 100)).toBe(500);
    expect(particleCount(2560, 1396)).toBe(3800);
    expect(particleCount(0, 0)).toBe(500);
    expect(particleCount(NaN, 900)).toBe(500);
  });
});

describe('easeToward', () => {
  it('moves ~63% of the way in one time constant', () => {
    expect(easeToward(0, 1, 5)).toBeCloseTo(1 - Math.exp(-1), 6);
  });
  it('is frame-rate independent', () => {
    let a = 0; for (let i = 0; i < 60; i++) a = easeToward(a, 1, 1 / 60);
    let b = 0; for (let i = 0; i < 30; i++) b = easeToward(b, 1, 1 / 30);
    expect(a).toBeCloseTo(b, 6);
  });
  it('never jolts: one 16 ms frame moves under 1% of a step change', () => {
    expect(easeToward(0.2, 0.9, 1 / 60)).toBeLessThan(0.2 + 0.007);
  });
  it('ignores non-positive dt', () => {
    expect(easeToward(0.3, 1, 0)).toBe(0.3);
    expect(easeToward(0.3, 1, -1)).toBe(0.3);
  });
});

describe('kinds', () => {
  it('lists every visualizer in stepping order', () => {
    expect(ANIMATED_KINDS).toEqual(['currents', 'spectrum', 'scope', 'milkdrop', 'warp', 'plasma', 'fire', 'lissajous', 'radial',
      'tunnel', 'lava', 'horizon', 'ridges', 'fireworks', 'life', 'corridor', 'flyover', 'skyline', 'ripples', 'vectors',
      'waterfall', 'vu', 'butterchurn', 'shuffle']);
  });
  it('every kind has a label', () => {
    for (const k of ANIMATED_KINDS) expect(typeof WALLPAPER_LABELS[k]).toBe('string');
  });
  it('shuffle rotates through every real renderer, never itself', () => {
    expect(SHUFFLE_KINDS).toEqual(ANIMATED_KINDS.filter((k) => k !== 'shuffle' && k !== 'butterchurn'));
  });
});

describe('particles', () => {
  const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };
  it('spawn assigns the three colour groups by index', () => {
    const groups = Array.from({ length: 21 }, (_, i) => spawnParticle(i, 100, 100, seq([0.5])).g);
    expect(groups[0]).toBe(2);  // i % 7 === 0
    expect(groups[3]).toBe(1);  // i % 3 === 0
    expect(groups[1]).toBe(0);
    expect(groups[14]).toBe(2);
  });
  it('step moves by speed·dt·60 and reports leaving the canvas', () => {
    const flat = () => 0; // angle 0 → straight right
    const p = { x: 10, y: 10, life: 100, g: 0 };
    const f = fieldFor(800, 0);
    expect(stepParticle(p, flat, f, 1, 1 / 60, 100, 100)).toBe(false);
    expect(p.x).toBeCloseTo(11);
    expect(p.y).toBeCloseTo(10);
    expect(p.life).toBeCloseTo(99);
    const edge = { x: 104.5, y: 50, life: 100, g: 0 };
    expect(stepParticle(edge, flat, f, 1, 1 / 60, 100, 100)).toBe(true);
    const old = { x: 50, y: 50, life: 0.5, g: 0 };
    expect(stepParticle(old, flat, f, 1, 1 / 60, 100, 100)).toBe(true);
  });
});
