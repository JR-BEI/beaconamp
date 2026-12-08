import { describe, it, expect } from 'vitest';
import {
  wrapAngle, makeMaze, mazeTour, castRay, makeWallTextures, MAT, WTEX, cellHash,
  makeTerrain, makeCity, scrollCity, windowLit,
  makeWater, dropWater, stepWater, waterIndices,
  VECTOR_SHAPES, VECTOR_ORDER, projectSolid, shapeAt,
} from './vis-worlds';

const lcg = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);

describe('corridor', () => {
  it('wrapAngle folds into (-π, π]', () => {
    expect(wrapAngle(3 * Math.PI / 2)).toBeCloseTo(-Math.PI / 2);
    expect(wrapAngle(-3 * Math.PI / 2)).toBeCloseTo(Math.PI / 2);
    expect(wrapAngle(0.3)).toBeCloseTo(0.3);
  });
  it('the maze has solid outer walls and every odd cell is open', () => {
    const m = makeMaze(21, 15, lcg(3));
    for (let x = 0; x < 21; x++) { expect(m.g[x]).toBe(1); expect(m.g[14 * 21 + x]).toBe(1); }
    for (let y = 0; y < 15; y++) { expect(m.g[y * 21]).toBe(1); expect(m.g[y * 21 + 20]).toBe(1); }
    for (let y = 1; y < 15; y += 2) for (let x = 1; x < 21; x += 2) expect(m.g[y * 21 + x]).toBe(0);
  });
  it('the tour visits every open cell, steps only to neighbours, and returns to the start', () => {
    const m = makeMaze(21, 15, lcg(5));
    const tour = mazeTour(m);
    const open = [...m.g].filter((v) => v === 0).length;
    expect(new Set(tour).size).toBe(open);
    expect(tour[0]).toBe(tour[tour.length - 1]);
    for (let i = 1; i < tour.length; i++) {
      const d = Math.abs(tour[i] - tour[i - 1]);
      expect(d === 1 || d === 21).toBe(true);
      expect(m.g[tour[i]]).toBe(0);
    }
  });
  it('a ray down an open corridor hits the wall at the right distance', () => {
    const m = { cols: 7, rows: 3, g: new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1]) };
    const hit = castRay(m, 1.5, 1.5, 1, 0);
    expect(hit.dist).toBeCloseTo(4.5);
    expect(hit.side).toBe(0);
    expect(hit.cell).toBe(1 * 7 + 6);
    const up = castRay(m, 3.5, 1.5, 0, -1);
    expect(up.dist).toBeCloseTo(0.5);
    expect(up.side).toBe(1);
    expect(up.wallX).toBeCloseTo(0.5);
  });
  it('textures hold only known materials and the panel has a neon strip', () => {
    const [brick, panel] = makeWallTextures();
    expect(brick.length).toBe(WTEX * WTEX);
    expect([...brick].every((v) => v <= 3)).toBe(true);
    expect(brick.includes(MAT.SEAM)).toBe(true);
    expect(panel[31 * WTEX + 10]).toBe(MAT.NEON);
    expect(cellHash(12)).toBe(cellHash(12));
    expect(cellHash(12)).not.toBe(cellHash(13));
  });
});

describe('flyover terrain', () => {
  it('is normalised to [0, 1] and tiles (the edges match their wrap neighbours closely)', () => {
    const h = makeTerrain(64, lcg(11));
    expect(Math.min(...h)).toBeCloseTo(0);
    expect(Math.max(...h)).toBeCloseTo(1);
    let seam = 0, inner = 0;
    for (let y = 0; y < 64; y++) { seam += Math.abs(h[y * 64 + 63] - h[y * 64]); inner += Math.abs(h[y * 64 + 31] - h[y * 64 + 32]); }
    expect(seam).toBeLessThan(inner * 3); // no cliff at the seam
  });
});

describe('skyline', () => {
  it('fills the width and scrolls without gaps forming', () => {
    const rnd = lcg(2);
    const city = makeCity(800, 16, rnd);
    expect(city[city.length - 1].x + city[city.length - 1].w).toBeGreaterThan(800);
    for (let i = 0; i < 400; i++) scrollCity(city, 7, 800, rnd);
    for (const b of city) expect(b.x + b.w).toBeGreaterThanOrEqual(0);
    const covered = city.some((b) => b.x <= 30);
    expect(covered).toBe(true);
    for (const b of city) { expect(b.h).toBeGreaterThan(0); expect(b.h).toBeLessThanOrEqual(1); expect(b.bin).toBeLessThan(16); }
  });
  it('windows light at about the asked fraction and change with the epoch', () => {
    let lit = 0, changed = 0;
    for (let i = 0; i < 40; i++) for (let j = 0; j < 50; j++) {
      if (windowLit(99, i, j, 1, 0.3)) lit++;
      if (windowLit(99, i, j, 1, 0.3) !== windowLit(99, i, j, 2, 0.3)) changed++;
    }
    expect(lit / 2000).toBeGreaterThan(0.25);
    expect(lit / 2000).toBeLessThan(0.35);
    expect(changed).toBeGreaterThan(100);
  });
});

describe('ripples', () => {
  it('a drop spreads outward and dies away, and flat water maps to 128', () => {
    const W = makeWater(41, 41);
    const idx = new Uint8Array(41 * 41);
    expect([...waterIndices(W, idx)].every((v) => v === 128)).toBe(true);
    dropWater(W, 20, 20, 2, 1);
    for (let i = 0; i < 8; i++) stepWater(W);
    expect(Math.abs(W.a[20 * 41 + 29])).toBeGreaterThan(1e-3); // the ring has reached 9 cells out
    for (let i = 0; i < 1500; i++) stepWater(W);
    expect(Math.max(...W.a.map(Math.abs))).toBeLessThan(0.01);
  });
  it('drops near the edge stay inside the grid', () => {
    const W = makeWater(10, 10);
    dropWater(W, 0, 0, 3, 1);
    expect([...W.a].every(Number.isFinite)).toBe(true);
    expect(W.a[0]).toBe(0);
  });
});

describe('vectors', () => {
  it('each solid has the right edge count and unit radius', () => {
    const want = { icosa: 30, cube: 12, octa: 12, torus: 18 * 9 * 2 };
    for (const name of VECTOR_ORDER) {
      const s = VECTOR_SHAPES[name]();
      if (want[name]) expect(s.edges.length).toBe(want[name]);
      expect(s.edges.length).toBeGreaterThan(10);
      for (const v of s.verts) expect(Math.hypot(...v)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
  it('projection is finite, and rotation by 2π is the identity', () => {
    const { verts } = VECTOR_SHAPES.cube();
    const a = projectSolid(verts, 0.3, 0.5, 0.1, 3);
    const b = projectSolid(verts, 0.3 + 2 * Math.PI, 0.5, 0.1, 3);
    expect([...a].every(Number.isFinite)).toBe(true);
    a.forEach((v, i) => expect(v).toBeCloseTo(b[i]));
  });
  it('shapes hold, then crossfade to the next and wrap around', () => {
    expect(shapeAt(3)).toEqual({ a: 0, b: 1, mix: 0 });
    expect(shapeAt(14 - 0.75).mix).toBeCloseTo(0.5);
    expect(shapeAt(14 * 5 + 1).a).toBe(0);
  });
});
