import { describe, it, expect } from 'vitest';
import { cleanDock, snapRect, touching, attachedSet, settleDock, floatPos, clampFloat } from './dock';

const main = { x: 100, y: 100, w: 600, h: 300 };

describe('cleanDock', () => {
  it('keeps well-formed floats and drops the rest', () => {
    expect(cleanDock({ eq: { x: 1.4, y: 2, w: 500, attached: true }, pl: { x: 'a', y: 0, w: 1 }, junk: { x: 0, y: 0, w: 300 } }))
      .toEqual({ eq: { x: 1, y: 2, w: 500, attached: true } });
    expect(cleanDock({ vis: { x: 0, y: 0, w: 10 } }).vis.w).toBe(240);
    expect(cleanDock(null)).toEqual({});
  });
});

describe('snapRect', () => {
  it('snaps flush under main within 10px, aligned to its left', () => {
    const r = snapRect({ x: 106, y: 408, w: 600, h: 120 }, [{ id: 'main', ...main }], null);
    expect(r).toMatchObject({ x: 100, y: 400 });
    expect(r.guides.map((g) => g.axis).sort()).toEqual(['x', 'y']);
  });
  it('snaps to main’s right edge when beside it', () => {
    expect(snapRect({ x: 707, y: 150, w: 300, h: 120 }, [{ id: 'main', ...main }], null)).toMatchObject({ x: 700 });
  });
  it('leaves a rect alone when nothing is within reach', () => {
    expect(snapRect({ x: 900, y: 700, w: 200, h: 100 }, [{ id: 'main', ...main }], null)).toEqual({ x: 900, y: 700, guides: [] });
  });
  it('does not pull sideways toward a panel far above or below', () => {
    expect(snapRect({ x: 705, y: 900, w: 200, h: 100 }, [{ id: 'main', ...main }], null).x).toBe(705);
  });
  it('snaps to the desk edges', () => {
    expect(snapRect({ x: 6, y: 1000 - 104, w: 200, h: 100 }, [], { w: 1600, h: 1000 })).toMatchObject({ x: 0, y: 900 });
  });
});

describe('attachedSet / settleDock', () => {
  const eq = { x: 100, y: 400, w: 600, h: 120 };           // under main
  const pl = { x: 100, y: 520, w: 600, h: 200 };           // under eq: chained
  const vis = { x: 1200, y: 100, w: 300, h: 150 };         // alone
  it('finds floats joined to main through a chain', () => {
    expect([...attachedSet({ main, eq, pl, vis })].sort()).toEqual(['eq', 'pl']);
    expect(touching(main, eq)).toBe(true);
    expect(touching(main, vis)).toBe(false);
  });
  it('breaks the chain when the middle one moves away', () => {
    expect([...attachedSet({ main, eq: { ...eq, x: 1000 }, pl })]).toEqual([]);
  });
  it('stores attached floats as offsets from main, free ones in desktop coordinates', () => {
    expect(settleDock({ eq, vis }, main)).toEqual({
      eq: { x: 0, y: 300, w: 600, attached: true },
      vis: { x: 1200, y: 100, w: 300, attached: false },
    });
  });
  it('places attached floats relative to main, so they follow it', () => {
    expect(floatPos({ x: 0, y: 300, w: 600, attached: true }, { x: 400, y: 50 })).toEqual({ x: 400, y: 350 });
    expect(floatPos({ x: 7, y: 8, w: 600, attached: false }, { x: 400, y: 50 })).toEqual({ x: 7, y: 8 });
  });
});

describe('clampFloat', () => {
  it('keeps the strip on the desk', () => {
    expect(clampFloat({ x: 5000, y: -40 }, 300, { w: 1600, h: 900 })).toEqual({ x: 1480, y: 0 });
    expect(clampFloat({ x: -900, y: 5000 }, 300, { w: 1600, h: 900 })).toEqual({ x: 0, y: 872 });
  });
});
