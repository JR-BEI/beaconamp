import { afterEach, describe, expect, it } from 'vitest';
import { setSkinAliases, currentSkinId, skinAliases } from './aliases';
import { readStoredSkinId, bootstrapScript } from './index';
import { restoreStored } from '../beaconamp/playlist';

// Made-up old ids: the point is the mechanism, not any real rename.
const OLD = { 'old-chrome': 'classic-chrome', 'old-green': 'phosphor-green' };

afterEach(() => { setSkinAliases({}); localStorage.clear(); document.documentElement.removeAttribute('data-skin'); });

describe('skin aliases', () => {
  it('start empty and refuse bad pairs', () => {
    expect(skinAliases()).toEqual({});
    expect(currentSkinId('old-chrome')).toBe('old-chrome');
    expect(() => setSkinAliases({ 'Bad Id': 'beacon' })).toThrow(TypeError);
    expect(() => setSkinAliases({ beacon: 'beacon' })).toThrow(TypeError);
    setSkinAliases(OLD);
    expect(currentSkinId('toString')).toBe('toString');
  });

  it("the page's stored skin keeps working under its old id", () => {
    setSkinAliases(OLD);
    localStorage.setItem('beacon.skin', 'old-chrome');
    expect(readStoredSkinId()).toBe('classic-chrome');
  });

  it('the pre-paint script maps the old id before it paints', () => {
    setSkinAliases(OLD);
    localStorage.setItem('beacon.skin', 'old-green');
    new Function(bootstrapScript())();
    expect(document.documentElement.getAttribute('data-skin')).toBe('phosphor-green');
  });

  it("the player's own skin and a .wsz's base skin keep working", () => {
    setSkinAliases(OLD);
    const p = restoreStored(JSON.stringify({ v: 1, ampSkin: 'old-chrome', ampCustom: { name: 'Mine', base: 'old-green', tokens: { lcd: '#00ff00' } } }));
    expect(p.ampSkin).toBe('classic-chrome');
    expect(p.ampCustom?.base).toBe('phosphor-green');
  });
});
