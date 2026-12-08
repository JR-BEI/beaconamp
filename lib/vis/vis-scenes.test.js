import { describe, it, expect } from 'vitest';
import { makeNoise } from './currents';
import { plasmaPalette } from './vis-modes';
import {
  TEX, makeTunnel, tunnelFrame,
  LAVA_BALLS, LAVA_MAX_F, lavaBalls, lavaField, rampPalette, lavaPalette,
  gridRows, mountainProfile, ridgeProfile,
  launchRocket, explode, stepBody,
  makeLife, stepLife, seedLife, soupLife, lifePopulation, LIFE_PATTERNS,
} from './vis-scenes';

const noise = makeNoise(20261129);
const calm = { cpu: 0.25, mem: 0.4, disk: 0.5, down: 0, energy: 0.25, kick: 0 };
const colors = {
  'currents-1': [80, 160, 255, 1], 'currents-2': [180, 180, 190, 1], 'currents-3': [40, 220, 120, 1],
  'vis-low': [24, 216, 48, 1], 'vis-mid': [232, 224, 32, 1], 'vis-high': [255, 58, 30, 1], 'vis-peak': [240, 240, 240, 1],
};
const finite = (arr) => [...arr].every(Number.isFinite);
const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };

describe('tunnel', () => {
  const pal = plasmaPalette([colors['vis-low'], colors['vis-mid'], colors['vis-high']], 0);
  it('the XOR texture is the classic pattern', () => {
    const tn = makeTunnel(8, 6);
    expect(tn.tex.length).toBe(TEX * TEX);
    expect(tn.tex[3 * TEX + 5]).toBe(3 ^ 5);
  });
  it('the far end (centre) fades out and the edges do not', () => {
    const tn = makeTunnel(40, 30);
    const px = tunnelFrame(tn, 0, 0, 0.5, 0.5, pal, new Uint8ClampedArray(40 * 30 * 4));
    const alphaAt = (x, y) => px[(y * 40 + x) * 4 + 3];
    expect(alphaAt(20, 15)).toBe(0);
    const edge = [...Array(40).keys()].map((x) => alphaAt(x, 0)).reduce((a, b) => a + b, 0);
    expect(edge).toBeGreaterThan(0);
  });
  it('flying forward changes the frame', () => {
    const tn = makeTunnel(40, 30);
    const a = tunnelFrame(tn, 0, 0, 0.5, 0.5, pal, new Uint8ClampedArray(4800));
    const b = tunnelFrame(tn, 0.3, 0.1, 0.4, 0.6, pal, new Uint8ClampedArray(4800));
    expect([...a].some((v, i) => v !== b[i])).toBe(true);
  });
});

describe('lava lamp', () => {
  it('balls stay near the canvas and swell with energy', () => {
    const quiet = lavaBalls(LAVA_BALLS, { ...calm, energy: 0 }, 3, noise);
    const loud = lavaBalls(LAVA_BALLS, { ...calm, energy: 1, kick: 1 }, 3, noise);
    expect(quiet.length).toBe(LAVA_BALLS);
    for (const b of quiet) { expect(b.x).toBeGreaterThan(-0.2); expect(b.x).toBeLessThan(1.2); }
    expect(loud[0].r).toBeGreaterThan(quiet[0].r);
  });
  it('the field is hot at a ball centre and cold far away', () => {
    const idx = lavaField(60, 40, [{ x: 0.25, y: 0.5, r: 0.1 }], new Uint8Array(2400));
    expect(idx[20 * 60 + 15]).toBe(255);
    expect(idx[0 * 60 + 59]).toBeLessThan(20);
  });
  it('the palette is clear outside the wax and opaque inside', () => {
    const pal = lavaPalette(colors);
    expect(pal[3]).toBe(0);
    const inside = Math.round((1.5 / LAVA_MAX_F) * 255) * 4;
    expect(pal[inside + 3]).toBeGreaterThan(200);
  });
  it('rampPalette hits its end stops exactly', () => {
    const p = rampPalette([[0, [0, 0, 0, 1], 0], [1, [255, 255, 255, 1], 1]]);
    expect([...p.slice(0, 4)]).toEqual([0, 0, 0, 0]);
    expect([...p.slice(1020)]).toEqual([255, 255, 255, 255]);
  });
});

describe('horizon', () => {
  it('grid rows are on the floor, nearest first, and scroll toward the viewer', () => {
    const a = [...gridRows(0.2, 20)], b = [...gridRows(0.4, 20)];
    for (const f of a) { expect(f).toBeGreaterThan(0); expect(f).toBeLessThanOrEqual(1.05); }
    for (let i = 1; i < a.length; i++) expect(a[i]).toBeLessThan(a[i - 1]);
    expect(b[1]).toBeGreaterThan(a[1]); // the same row is lower (nearer) a moment later
  });
  it('mountains are taller at the edges than behind the sun', () => {
    const m = mountainProfile(new Float32Array(16).fill(0.8), 41);
    expect(m[2]).toBeGreaterThan(m[20]);
    expect(m[38]).toBeGreaterThan(m[20]);
    expect(finite(m)).toBe(true);
  });
});

describe('ridges', () => {
  it('a ridge peaks in the middle and stays flat at the edges', () => {
    const r = ridgeProfile(new Float32Array(24).fill(0.7), 96, noise, 1, 5);
    expect(r[48]).toBeGreaterThan(r[2] + 0.3);
    expect(finite(r)).toBe(true);
    for (const v of r) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1.2); }
  });
});

describe('fireworks', () => {
  it('a rocket rises, slows, and peaks inside the screen', () => {
    const g = 400, h = 1000;
    const r = launchRocket(1600, h, g, seq([0.5]));
    expect(r.vy).toBeLessThan(0);
    let top = r.y;
    for (let i = 0; i < 600 && r.vy < 0; i++) { stepBody(r, 1 / 60, g); top = Math.min(top, r.y); }
    expect(top).toBeGreaterThan(0);
    expect(top).toBeLessThan(h * 0.7);
  });
  it('a burst throws n sparks outward that burn out', () => {
    const sparks = explode({ x: 100, y: 100 }, 50, 800, seq([0.1, 0.9, 0.4, 0.6]));
    expect(sparks.length).toBe(50);
    let dead = false;
    for (let i = 0; i < 200 && !dead; i++) dead = stepBody(sparks[0], 1 / 60, 100, 1.2);
    expect(dead).toBe(true);
    expect(Math.hypot(sparks[0].x - 100, sparks[0].y - 100)).toBeGreaterThan(10);
  });
});

describe('life', () => {
  it('a blinker oscillates', () => {
    const L = makeLife(5, 5);
    for (const x of [1, 2, 3]) L.cells[2 * 5 + x] = 1;
    stepLife(L);
    expect([L.cells[1 * 5 + 2], L.cells[2 * 5 + 2], L.cells[3 * 5 + 2]]).toEqual([1, 1, 1]);
    expect(L.cells[2 * 5 + 1]).toBe(0);
    expect(L.ghost[2 * 5 + 1]).toBe(1); // the cell that died leaves a ghost
    stepLife(L);
    expect(L.cells[2 * 5 + 1]).toBe(1);
  });
  it('a glider keeps 5 cells and wraps around the torus', () => {
    const L = makeLife(12, 12);
    seedLife(L, 'glider', 10, 10);
    for (let i = 0; i < 48; i++) stepLife(L);
    expect(lifePopulation(L)).toBe(5);
  });
  it('every pattern stamps its cells at any rotation, wrapping at the edge', () => {
    for (const [name, pts] of Object.entries(LIFE_PATTERNS)) {
      for (let rot = 0; rot < 4; rot++) {
        const L = makeLife(9, 9);
        seedLife(L, name, 8, 8, rot);
        expect(lifePopulation(L)).toBe(pts.length);
      }
    }
  });
  it('ages count up for survivors and soup fills to roughly the density', () => {
    const L = makeLife(4, 4);
    for (const i of [5, 6, 9, 10]) L.cells[i] = 1; // a block is stable
    stepLife(L); stepLife(L);
    expect(L.age[5]).toBe(2);
    const S = soupLife(makeLife(100, 100), 0.2, seq([0.1, 0.5, 0.9, 0.3, 0.7]));
    expect(lifePopulation(S)).toBe(2000); // one value in five is under 0.2
  });
});
