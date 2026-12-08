import { describe, it, expect } from 'vitest';
import { MINI_VIS_IDS, normalizeVizMode, stepVizMode, makeMiniState, drawMini, vizLabel } from './mini-vis';

// A recording 2D context: enough surface for every mode, counting what each one draws.
function fakeCtx() {
  const calls = { fillRect: 0, stroke: 0, fillText: 0, drawImage: 0 };
  const grad = { addColorStop() {} };
  const g = {
    calls, fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1, globalCompositeOperation: 'source-over', font: '', textBaseline: '',
    fillRect: () => { calls.fillRect++; }, beginPath() {}, moveTo() {}, lineTo() {}, stroke: () => { calls.stroke++; },
    createLinearGradient: () => grad, measureText: (t) => ({ width: t.length * 6 }), fillText: () => { calls.fillText++; },
    drawImage: () => { calls.drawImage++; },
  };
  return g;
}
const COLORS = { low: '#0a0', mid: '#0c0', high: '#cc0', peak: '#fff', bg: '#000' };
const SRC = { bands: (n, out) => { out.fill(0.6); return out; }, wave: (n, out) => { for (let i = 0; i < n; i++) out[i] = Math.sin(i / 3) * 0.8; return out; } };

describe('mini visualizer modes', () => {
  it('maps the old stored numbers and rejects junk', () => {
    expect(normalizeVizMode(0)).toBe('bars');
    expect(normalizeVizMode(1)).toBe('scope');
    expect(normalizeVizMode(2)).toBe('off');
    expect(normalizeVizMode(9)).toBe('bars');
    expect(normalizeVizMode('waterfall')).toBe('waterfall');
    expect(normalizeVizMode('nope')).toBe('bars');
  });

  it('cycles both ways and wraps', () => {
    expect(stepVizMode('bars', 1)).toBe(MINI_VIS_IDS[1]);
    expect(stepVizMode('bars', -1)).toBe('off');
    expect(stepVizMode('off', 1)).toBe('bars');
    let id = 'bars';
    for (let i = 0; i < MINI_VIS_IDS.length; i++) id = stepVizMode(id, 1);
    expect(id).toBe('bars');
  });

  it('has a label for every mode', () => {
    for (const id of MINI_VIS_IDS) expect(vizLabel(id)).toMatch(/^[A-Z]+$/);
  });

  it('draws something in every mode but off (waterfall needs a DOM canvas)', () => {
    for (const id of MINI_VIS_IDS) {
      if (id === 'waterfall') continue;
      const g = fakeCtx();
      drawMini(g, id, 200, 40, 1, COLORS, makeMiniState(), SRC, 0);
      const drawn = g.calls.fillRect + g.calls.stroke;
      if (id === 'off') expect(drawn).toBe(1); // the background only
      else expect(drawn, id).toBeGreaterThan(1);
    }
  });

  it('flashes the new mode name after a change, not on first draw', () => {
    const st = makeMiniState();
    const g = fakeCtx();
    drawMini(g, 'bars', 200, 40, 1, COLORS, st, SRC, 1000);
    expect(g.calls.fillText).toBe(0);
    drawMini(g, 'fire', 200, 40, 1, COLORS, st, SRC, 1100);
    expect(g.calls.fillText).toBe(1);
    drawMini(g, 'fire', 200, 40, 1, COLORS, st, SRC, 5000);
    expect(g.calls.fillText).toBe(1);
  });
});
