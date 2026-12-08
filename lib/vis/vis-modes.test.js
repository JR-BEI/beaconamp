import { describe, it, expect } from 'vitest';
import { makeNoise } from './currents';
import { spectrumTargets, scopeWave, milkdropParams } from './vis';
import {
  bpmFor, makeBeat, stepBeat, IDLE_BPM, shuffleNext, randTable,
  starCount, warpSpeed, spawnStar, stepStar, projectStar,
  makePlasma, plasmaIndices, plasmaPalette, indicesToPixels,
  makeFire, fireFuel, stepFire, fireHeight, firePalette, heatToPixels, isWarm,
  lissajousPoints, MILK_PRESETS, SEGMENT_SHAPES, presetAt, milkShape,
} from './vis-modes';

const noise = makeNoise(20261129);
const calm = { cpu: 0.25, mem: 0.4, disk: 0.5, down: 0, energy: 0.25, kick: 0 };
const colors = {
  'currents-1': [80, 160, 255, 1], 'currents-2': [180, 180, 190, 1], 'currents-3': [40, 220, 120, 1],
  'vis-low': [24, 216, 48, 1], 'vis-mid': [232, 224, 32, 1], 'vis-high': [255, 58, 30, 1], 'vis-peak': [240, 240, 240, 1],
};
const finite = (arr) => [...arr].every(Number.isFinite);

describe('beat clock', () => {
  it('a fixed bpm overrides energy (the idle signal)', () => {
    const b = makeBeat();
    let hits = 0;
    for (let i = 0; i < 600; i++) { stepBeat(b, 1 / 60, 1, IDLE_BPM); if (b.hit) hits++; } // 10 s at 100 BPM
    expect(hits).toBeGreaterThanOrEqual(16);
    expect(hits).toBeLessThanOrEqual(17);
  });
  it('tempo follows energy, clamped, never NaN', () => {
    expect(bpmFor(0)).toBe(78);
    expect(bpmFor(1)).toBe(150);
    expect(bpmFor(5)).toBe(150);
    expect(bpmFor(undefined)).toBe(78);
  });
  it('counts beats at the tempo and decays the kick inside each beat', () => {
    const b = makeBeat();
    let hits = 0;
    for (let i = 0; i < 660; i++) { stepBeat(b, 1 / 60, 0.5); if (b.hit) hits++; } // 11 s at 114 BPM = 20.9 beats
    expect(hits).toBe(20);
    expect(b.count).toBe(20);
    const k0 = stepBeat({ ...makeBeat(), phase: 0.05 }, 0, 0).kick;
    const k1 = stepBeat({ ...makeBeat(), phase: 0.6 }, 0, 0).kick;
    expect(k0).toBeGreaterThan(k1);
  });
  it('every fourth beat is an accent with the full kick', () => {
    const b = { ...makeBeat(), phase: 0.999, count: 3 };
    stepBeat(b, 0.01, 0);
    expect(b.hit && b.accent).toBe(true);
    expect(b.kick).toBeGreaterThan(0.9);
    const c = { ...makeBeat(), phase: 0.999, count: 0 };
    stepBeat(c, 0.01, 0);
    expect(c.accent).toBe(false);
    expect(c.kick).toBeLessThanOrEqual(0.6);
  });
  it('a zero or bad dt does not advance it', () => {
    const b = makeBeat();
    stepBeat(b, 0, 1); stepBeat(b, NaN, 1); stepBeat(b, -3, 1);
    expect(b.phase).toBe(0);
  });
});

describe('the kick reaches the 8b visualizers', () => {
  it('spectrum: only the bass third moves on the kick', () => {
    const a = spectrumTargets(24, { ...calm, kick: 0 }, 1, noise);
    const b = spectrumTargets(24, { ...calm, kick: 1 }, 1, noise);
    expect(b[0]).toBeGreaterThan(a[0]);
    expect(b[20]).toBeCloseTo(a[20]);
  });
  it('scope and milkdrop: the kick lifts amplitude and zoom', () => {
    const a = scopeWave(64, { ...calm, kick: 0 }, 1, noise), b = scopeWave(64, { ...calm, kick: 1 }, 1, noise);
    const peak = (w) => Math.max(...[...w].map(Math.abs));
    expect(peak(b)).toBeGreaterThan(peak(a));
    expect(milkdropParams({ ...calm, kick: 1 }, 1, noise).zoom).toBeGreaterThan(milkdropParams(calm, 1, noise).zoom);
  });
});

describe('shuffle', () => {
  it('never repeats the current kind and stays in the pool', () => {
    const kinds = ['a', 'b', 'c'];
    for (const r of [0, 0.5, 0.9999]) {
      const n = shuffleNext('b', kinds, () => r);
      expect(n).not.toBe('b');
      expect(kinds).toContain(n);
    }
    expect(shuffleNext('a', ['a'])).toBe('a');
  });
  it('randTable is seeded and uniform-ish', () => {
    const a = randTable(2048, 9), b = randTable(2048, 9);
    expect([...a]).toEqual([...b]);
    const mean = a.reduce((s, v) => s + v, 0) / a.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });
});

describe('warp', () => {
  it('star count scales with area within [250, 1400]', () => {
    expect(starCount(100, 100)).toBe(250);
    expect(starCount(10000, 10000)).toBe(1400);
    expect(starCount(1920, 1080)).toBeGreaterThan(250);
  });
  it('speed rises with energy and the kick', () => {
    expect(warpSpeed(1)).toBeGreaterThan(warpSpeed(0));
    expect(warpSpeed(0.3, 1)).toBeGreaterThan(warpSpeed(0.3, 0));
  });
  it('stars fly toward the viewer, spread outward on screen, and ask to respawn', () => {
    const s = spawnStar({}, () => 0.8);
    expect(s.z).toBeGreaterThanOrEqual(0.7);
    const before = projectStar(s, s.z, 500, 300, 400);
    expect(stepStar(s, 0.2)).toBe(false);
    const after = projectStar(s, s.z, 500, 300, 400);
    expect(Math.abs(after[0] - 500)).toBeGreaterThan(Math.abs(before[0] - 500));
    expect(s.pz).toBeGreaterThan(s.z);
    expect(stepStar(s, 5)).toBe(true);
  });
});

describe('plasma', () => {
  it('indices are deterministic for a time and change over time', () => {
    const pl = makePlasma(40, 24);
    const a = plasmaIndices(pl, 1.2, 0.3, 0.6, new Uint8Array(40 * 24));
    const b = plasmaIndices(pl, 1.2, 0.3, 0.6, new Uint8Array(40 * 24));
    const c = plasmaIndices(pl, 2.5, 0.3, 0.6, new Uint8Array(40 * 24));
    expect([...a]).toEqual([...b]);
    expect([...a].some((v, i) => v !== c[i])).toBe(true);
    expect(new Set(a).size).toBeGreaterThan(20); // a real gradient, not a flat fill
  });
  it('the palette is 256 RGBA entries, partly see-through, from the token colours', () => {
    const pal = plasmaPalette(colors, 0.1, 0);
    expect(pal.length).toBe(1024);
    const alphas = [...pal].filter((_, i) => i % 4 === 3);
    expect(Math.min(...alphas)).toBeGreaterThan(0);
    expect(Math.max(...alphas)).toBeLessThanOrEqual(0.85 * 255 + 1);
    const lifted = plasmaPalette(colors, 0.1, 1);
    expect(lifted.reduce((s, v, i) => (i % 4 === 3 ? s + v : s), 0)).toBeGreaterThan(pal.reduce((s, v, i) => (i % 4 === 3 ? s + v : s), 0));
  });
  it('indices → pixels copies the palette entry', () => {
    const pal = plasmaPalette(colors, 0);
    const px = indicesToPixels(new Uint8Array([0, 255]), pal, new Uint8ClampedArray(8));
    expect([...px.slice(0, 4)]).toEqual([...pal.slice(0, 4)]);
    expect([...px.slice(4)]).toEqual([...pal.slice(1020)]);
  });
});

describe('fire', () => {
  const burn = (sig, steps) => {
    const f = makeFire(64, 80);
    for (let i = 0; i < steps; i++) { fireFuel(f, sig, i / 60, noise); stepFire(f, fireHeight(sig.energy, sig.kick)); }
    return f;
  };
  // Highest row (from the bottom) with any heat above 0.1.
  const reach = (f) => {
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (f.heat[y * f.w + x] > 0.1) return f.h - y;
    return 0;
  };
  it('heat stays in [0, 1] and flames rise from the fuel row', () => {
    const f = burn(calm, 200);
    expect(finite(f.heat)).toBe(true);
    expect(Math.min(...f.heat)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...f.heat)).toBeLessThanOrEqual(1);
    expect(reach(f)).toBeGreaterThan(10);
    expect(f.heat[0]).toBe(0); // the top row stays cold
  });
  it('more energy → taller flames', () => {
    expect(reach(burn({ ...calm, energy: 1 }, 200))).toBeGreaterThan(reach(burn({ ...calm, energy: 0 }, 200)));
  });
  it('palette: zero heat is clear, full heat is the opaque peak colour', () => {
    const pal = firePalette(colors);
    expect(pal[3]).toBe(0);
    expect([...pal.slice(1020)]).toEqual([240, 240, 240, 255]);
    const px = heatToPixels(new Float32Array([0, 1]), pal, new Uint8ClampedArray(8));
    expect(px[3]).toBe(0);
    expect(px[7]).toBe(255);
  });
  it('the flame middle is vis-mid only when warm, so no skin gets a green core', () => {
    expect(isWarm([232, 224, 32, 1])).toBe(true);   // Winamp yellow
    expect(isWarm([40, 220, 120, 1])).toBe(false);  // a green vis-mid
    const mid = (c) => { const p = firePalette({ ...colors, 'vis-mid': c }); const i = Math.round(0.45 * 255) * 4; return [p[i], p[i + 1], p[i + 2]]; };
    mid([232, 224, 32, 1]).forEach((v, i) => expect(Math.abs(v - [232, 224, 32][i])).toBeLessThanOrEqual(2));
    const g = mid([40, 220, 120, 1]);
    expect(g[0]).toBeGreaterThan(g[1]); // red-led, not green
  });
});

describe('lissajous', () => {
  it('points stay bounded and the figure moves over time', () => {
    const sig = { ...calm, energy: 1, down: 1 };
    const a = lissajousPoints(300, sig, 0.5, noise);
    expect(a.length).toBe(600);
    expect(finite(a)).toBe(true);
    expect(Math.max(...[...a].map(Math.abs))).toBeLessThanOrEqual(1.5);
    const b = lissajousPoints(300, sig, 3, noise);
    expect([...a].some((v, i) => Math.abs(v - b[i]) > 0.01)).toBe(true);
  });
});

describe('milkdrop presets', () => {
  it('holds one preset, then crossfades to the next and wraps around', () => {
    expect(presetAt(0, 5)).toEqual({ a: 0, b: 1, mix: 0 });
    expect(presetAt(10, 5).mix).toBe(0);
    const mid = presetAt(22 - 1.5, 5);
    expect(mid.mix).toBeCloseTo(0.5);
    expect(presetAt(22 * 4 + 1, 5)).toEqual({ a: 4, b: 0, mix: 0 });
    expect(presetAt(NaN, 5).a).toBe(0);
  });
  it('every preset shape gives finite points around the centre', () => {
    const p = milkdropParams({ ...calm, energy: 0.8 }, 2, noise);
    for (const { shape } of MILK_PRESETS) {
      const pts = milkShape(shape, 120, p, 2, noise, 1.78);
      expect(finite(pts)).toBe(true);
      expect(Math.max(...[...pts].map(Math.abs))).toBeLessThan(1.2);
    }
    expect(SEGMENT_SHAPES.has('burst')).toBe(true);
  });
});
