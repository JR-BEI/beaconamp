import { describe, it, expect } from 'vitest';
import { WORLD_RENDERERS } from './wallpaper-worlds';

// Corridor writes pixels straight into an ImageData, so a fake 2D context is enough: no canvas.
function env(sig) {
  const ctx = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData(img) { this.last = img.data.slice(); },
  };
  const c = (r, g, b) => [r, g, b, 1];
  return {
    ctx, w: 64, h: 40, t: 0, wall: 0,
    colors: {
      'currents-1': c(90, 160, 255), 'currents-2': c(140, 150, 170), 'currents-3': c(200, 120, 255),
      'vis-low': c(96, 165, 250), 'vis-mid': c(34, 197, 94), 'vis-high': c(245, 158, 11), 'vis-peak': c(232, 232, 237),
    },
    sig: { cpu: 0.5, mem: 0.5, disk: 0.5, down: 0, energy: 0.5, kick: 0, ...sig },
    beat: { phase: 0, count: 0, hit: false, accent: false, kick: 0 },
  };
}

describe('Corridor still frame (reduced motion)', () => {
  it('is identical across redraws, whatever the signal', () => {
    const shots = [
      { energy: 0.1, cpu: 0.1, down: 0 },
      { energy: 0.9, cpu: 0.9, down: 0 },
      { energy: 0.4, cpu: 0.4, down: 1 },
      { energy: 0.4, cpu: 0.4, down: 1 },
    ].map((sig) => { const e = env(sig); WORLD_RENDERERS.corridor.still(e); return e.ctx.last; });
    expect(shots[0].some((v) => v > 0)).toBe(true);
    expect(shots[1]).toEqual(shots[0]);         // the signal doesn't move the camera
    expect(shots[3]).toEqual(shots[2]);         // offline flicker is seeded, not random
  });
});
