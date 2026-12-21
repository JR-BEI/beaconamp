import { afterEach, describe, expect, it, vi } from 'vitest';
import { configure, hostSettings, onConfigure, resetHost } from './host';
import { defaultPrefs, restoreStored } from './playlist';
import { DEMO_STATIONS } from './demo-stations';

const MINE = [
  { title: 'Station A', url: 'https://a.example/stream' },
  { title: 'Station B', url: 'https://b.example/stream', bitrate: 128, tags: 'jazz' },
  { title: 'Station C', url: 'https://c.example/stream' },
];
const stored = (playlist) => JSON.stringify({ v: 1, playlist });

afterEach(() => { resetHost(); vi.restoreAllMocks(); });

describe('configure', () => {
  it('starts as the public demo', () => {
    expect(hostSettings().starters).toBe(DEMO_STATIONS);
    expect(hostSettings().retireStarters).toBe(true);
    expect(hostSettings().rotateStart).toBe(true);
  });

  it('refuses unknown settings and bad values', () => {
    expect(() => configure({ startrs: MINE })).toThrow(/unknown setting/);
    expect(() => configure({ starters: [] })).toThrow(TypeError);
    expect(() => configure({ starters: [{ title: 'x', url: 'javascript:alert(1)' }] })).toThrow(TypeError);
    expect(() => configure({ startCount: 0 })).toThrow(TypeError);
    expect(() => configure({ retireStarters: 'no' })).toThrow(TypeError);
    expect(() => configure({ defaults: { volume: 0.2 } })).toThrow(/defaults\.volume/);
    expect(() => configure({ defaults: { plView: 'grid' } })).toThrow(/defaults\.plView/);
  });

  it('gives a first visit the host starters and defaults', () => {
    configure({ starters: MINE, startCount: 2, defaults: { showVis: false, plView: 'radio', ampSkinLinked: false } });
    const d = defaultPrefs();
    expect(d.playlist.map((t) => [t.id, t.url])).toEqual([['pick-0', MINE[0].url], ['pick-1', MINE[1].url]]);
    expect(d.playlist[1]).toMatchObject({ kind: 'radio', bitrate: 128, tags: 'jazz' });
    expect(d).toMatchObject({ showVis: false, plView: 'radio', ampSkinLinked: false });
  });

  it('stored prefs still win over host defaults', () => {
    configure({ defaults: { showVis: false } });
    expect(restoreStored(JSON.stringify({ v: 1, showVis: true })).showVis).toBe(true);
  });

  it('keeps a stored starter that left the list when retireStarters is off', () => {
    const old = [{ id: 'pick-0', kind: 'radio', title: 'Old', url: 'https://old.example/s' }, { id: 'pick-1', kind: 'radio', title: 'A', url: MINE[0].url }];
    configure({ starters: MINE });
    expect(restoreStored(stored(old)).playlist.map((t) => t.id)).toEqual(['pick-1']);
    configure({ retireStarters: false });
    expect(restoreStored(stored(old)).playlist.map((t) => t.id)).toEqual(['pick-0', 'pick-1']);
  });

  it('tells the listeners, and warns when one says it is too late', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const off1 = onConfigure(() => true);
    expect(configure({ rotateStart: false })).toBe(true);
    const off2 = onConfigure(() => false);
    expect(configure({ rotateStart: true })).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    expect(hostSettings().rotateStart).toBe(true); // still kept, for the next page load
    off1(); off2();
  });
});
