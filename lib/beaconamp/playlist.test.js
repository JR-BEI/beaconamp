import { describe, it, expect } from 'vitest';
import { emptyPlaylist, playlistReducer as r, nextIndex, prevIndex, restoreStored, serializeStored, defaultPrefs, rotatedStart, snapHeight, cleanEqMap, trackKey, cleanBright, cleanWake, sleepFactor, wakeDue } from './playlist';
import { PICKS } from './constants';

const T = (id, kind = 'radio') => ({ id, kind, title: id.toUpperCase(), url: kind === 'file' ? `blob:x/${id}` : `https://s.test/${id}` });
const three = () => r(emptyPlaylist(), { type: 'add', items: [T('a'), T('b'), T('c')] });

describe('playlistReducer', () => {
  it('add selects the first item of an empty list', () => {
    const s = three();
    expect(s.items.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(s.sel).toBe(0); expect(s.index).toBe(-1);
  });
  it('remove keeps the current track pointing at the same item', () => {
    let s = r(three(), { type: 'play', index: 2 });
    s = r(s, { type: 'remove', index: 0 });
    expect(s.index).toBe(1); expect(s.items[s.index].id).toBe('c');
  });
  it('removing the current track unsets it', () => {
    let s = r(three(), { type: 'play', index: 1 });
    s = r(s, { type: 'remove', index: 1 });
    expect(s.index).toBe(-1); expect(s.items.map((t) => t.id)).toEqual(['a', 'c']);
  });
  it('selection clamps and moves', () => {
    let s = r(three(), { type: 'select', index: 2 });
    s = r(s, { type: 'remove', index: 2 });
    expect(s.sel).toBe(1);
    s = r(s, { type: 'move-sel', by: 5 }); expect(s.sel).toBe(1);
    s = r(s, { type: 'move-sel', by: -5 }); expect(s.sel).toBe(0);
    expect(r(s, { type: 'select', index: 9 })).toBe(s);
    expect(r(r(s, { type: 'clear' }), { type: 'remove', index: 0 }).items).toEqual([]);
  });
  it('shift swaps neighbours and keeps the current track and selection on their items', () => {
    let s = r(r(three(), { type: 'play', index: 1 }), { type: 'shift', index: 1, by: -1 });
    expect(s.items.map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(s.index).toBe(0); expect(s.sel).toBe(0);
    s = r(s, { type: 'shift', index: 1, by: 1 });
    expect(s.items.map((x) => x.id)).toEqual(['b', 'c', 'a']);
    expect(s.index).toBe(0);
    expect(r(s, { type: 'shift', index: 0, by: -1 })).toBe(s);
    expect(r(s, { type: 'shift', index: 2, by: 1 })).toBe(s);
  });
  it('set-dur and toggles', () => {
    let s = r(three(), { type: 'set-dur', id: 'b', dur: 42 });
    expect(s.items[1].dur).toBe(42);
    s = r(s, { type: 'toggle', key: 'shuffle' }); expect(s.shuffle).toBe(true);
    expect(r(s, { type: 'toggle', key: 'nope' })).toBe(s);
  });
});

describe('next / prev', () => {
  it('walks forward and stops at the end without repeat', () => {
    let s = r(three(), { type: 'play', index: 0 });
    expect(nextIndex(s)).toBe(1);
    s = r(s, { type: 'play', index: 2 });
    expect(nextIndex(s)).toBe(-1);
    expect(nextIndex(r(s, { type: 'toggle', key: 'repeat' }))).toBe(0);
  });
  it('shuffle never repeats the current track', () => {
    let s = r(r(three(), { type: 'play', index: 1 }), { type: 'toggle', key: 'shuffle' });
    const seq = [0.4, 0.4, 0.9]; let k = 0;
    expect(nextIndex(s, () => seq[k++])).toBe(2); // 0.4*3=1 is the current, skipped
  });
  it('prev floors at 0; empty list gives -1', () => {
    expect(prevIndex(r(three(), { type: 'play', index: 0 }))).toBe(0);
    expect(prevIndex(r(three(), { type: 'play', index: 2 }))).toBe(1);
    expect(nextIndex(emptyPlaylist())).toBe(-1);
    expect(prevIndex(emptyPlaylist())).toBe(-1);
  });
});

describe('rotatedStart', () => {
  const list = ['a', 'b', 'c', 'd'];
  it('rotates left by the injected rand', () => {
    expect(rotatedStart(list, () => 0)).toEqual(['a', 'b', 'c', 'd']);
    expect(rotatedStart(list, () => 0.5)).toEqual(['c', 'd', 'a', 'b']);
    expect(rotatedStart(list, () => 0.999)).toEqual(['d', 'a', 'b', 'c']);
  });
  it('clamps rand() === 1 to the last offset', () => {
    expect(rotatedStart(list, () => 1)).toEqual(['d', 'a', 'b', 'c']);
  });
  it('returns a new array and leaves the input alone', () => {
    const before = [...list];
    const out = rotatedStart(list, () => 0);
    expect(out).not.toBe(list);
    expect(list).toEqual(before);
  });
  it('returns lists of 0 or 1 items unchanged', () => {
    const empty = [];
    const one = ['a'];
    expect(rotatedStart(empty, () => 0.5)).toBe(empty);
    expect(rotatedStart(one, () => 0.5)).toBe(one);
  });
  it('rotates the starters without changing defaultPrefs()', () => {
    const ids = defaultPrefs().playlist.map((t) => t.id);
    const out = rotatedStart(defaultPrefs().playlist, () => 0.5).map((t) => t.id);
    expect([...out].sort()).toEqual([...ids].sort());
    expect(defaultPrefs().playlist.map((t) => t.id)).toEqual(ids);
  });
});

describe('stored prefs', () => {
  it('drops a retired starter station but keeps what the visitor added', () => {
    const retired = { kind: 'radio', id: 'pick-0', title: 'Old starter', url: 'https://old.example/stream' };
    const current = { ...defaultPrefs().playlist[0], id: 'pick-2' };
    const mine = { kind: 'radio', id: 'r-mine', title: 'Mine', url: 'https://mine.example/stream' };
    const back = restoreStored(JSON.stringify({ v: 1, playlist: [retired, current, mine] }));
    expect(back.playlist.map((t) => t.title)).toEqual([current.title, 'Mine']);
  });

  it('falls back to the starters when every saved track was a retired starter', () => {
    const retired = { kind: 'radio', id: 'pick-1', title: 'Old', url: 'https://old.example/stream' };
    expect(restoreStored(JSON.stringify({ v: 1, playlist: [retired] })).playlist).toEqual(defaultPrefs().playlist);
    expect(restoreStored(JSON.stringify({ v: 1, playlist: [] })).playlist).toEqual([]);
  });

  it('defaults when nothing or junk is stored', () => {
    expect(restoreStored(null)).toEqual(defaultPrefs());
    expect(restoreStored('{nope')).toEqual(defaultPrefs());
    expect(restoreStored('{"v":2}')).toEqual(defaultPrefs());
    expect(defaultPrefs().playlist.map((t) => t.url)).toEqual(PICKS.map((p) => p.url));
  });
  it('round-trips and drops file tracks', () => {
    const p = { ...defaultPrefs(), playlist: [T('a'), T('f', 'file'), T('b')], volume: 0.3, eq: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], preamp: -3, vizMode: 'waterfall', shuffle: true, favourites: [T('a')] };
    const back = restoreStored(serializeStored(p));
    expect(back.playlist.map((t) => t.id)).toEqual(['a', 'b']);
    expect(back).toMatchObject({ volume: 0.3, eq: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], preamp: -3, vizMode: 'waterfall', shuffle: true, repeat: false, eqOn: true });
    expect(back.favourites.map((t) => t.url)).toEqual(['https://s.test/a']);
  });
  it('stores YouTube and Spotify links, validated', () => {
    const p = { ...defaultPrefs(), playlist: [
      { id: 'y', kind: 'yt', title: 'Lofi', vid: 'lTRiuFIWV54', list: null },
      { id: 'y2', kind: 'yt', title: 'bad', vid: 'nope' },
      { id: 's', kind: 'sp', title: 'Hits', uri: 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M' },
      { id: 's2', kind: 'sp', title: 'bad', uri: 'spotify:user:x' },
    ] };
    const back = restoreStored(serializeStored(p));
    expect(back.playlist).toEqual([
      { id: 'y', kind: 'yt', title: 'Lofi', vid: 'lTRiuFIWV54', list: null },
      { id: 's', kind: 'sp', title: 'Hits', uri: 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M' },
    ]);
    expect(r(r(emptyPlaylist([T('a')]), { type: 'set-title', id: 'a', title: 'New' }), { type: 'set-title', id: 'a', title: '' }).items[0].title).toBe('New');
  });
  it('keeps a station logo only when it is https', () => {
    const p = { ...defaultPrefs(), playlist: [{ ...T('a'), favicon: 'https://s.test/a.png' }, { ...T('b'), favicon: 'http://s.test/b.png' }], favourites: [{ ...T('a'), favicon: 'https://s.test/a.png' }] };
    const back = restoreStored(serializeStored(p));
    expect(back.playlist.map((t) => t.favicon)).toEqual(['https://s.test/a.png', undefined]);
    expect(back.favourites[0].favicon).toBe('https://s.test/a.png');
  });
  it('stores the full-size visualizer, falling back to MilkDrop', () => {
    expect(restoreStored(serializeStored({ ...defaultPrefs(), bigVis: 'tunnel' })).bigVis).toBe('tunnel');
    expect(restoreStored(serializeStored({ ...defaultPrefs(), bigVis: 'Bad kind!' })).bigVis).toBe('milkdrop');
    expect(restoreStored(serializeStored({ ...defaultPrefs(), bigVis: 42 })).bigVis).toBe('milkdrop');
    expect(defaultPrefs().bigVis).toBe('milkdrop');
  });
  it('stores the EQ and playlist sections and the editor source', () => {
    expect(defaultPrefs()).toMatchObject({ showEq: false, showPl: true, showVis: true, plView: 'playlist' });
    expect(restoreStored(serializeStored({ ...defaultPrefs(), showVis: false }))).toMatchObject({ showVis: false });
    expect(restoreStored(serializeStored({ ...defaultPrefs(), showEq: true, showPl: false, plView: 'sp' }))).toMatchObject({ showEq: true, showPl: false, plView: 'sp' });
    expect(restoreStored(JSON.stringify({ v: 1, showEq: 'yes', plView: 'eq' }))).toMatchObject({ showEq: false, showPl: true, plView: 'playlist' });
  });
  it('stores dragged section heights, clamped, and drops bad ones', () => {
    expect(defaultPrefs().heights).toEqual({});
    expect(restoreStored(serializeStored({ ...defaultPrefs(), heights: { vis: 300.4, eq: 5, pl: null, junk: 9 } })).heights).toEqual({ vis: 300 });
    expect(restoreStored(JSON.stringify({ v: 1, heights: { main: '80', pl: 99999 } })).heights).toEqual({ pl: 1600 });
  });
  it('drops stored main and EQ heights: those sections no longer resize (R1, B1)', () => {
    expect(restoreStored(JSON.stringify({ v: 1, heights: { main: 120, eq: 300, vis: 200 } })).heights).toEqual({ vis: 200 });
  });
  it('stores shaded sections, true only', () => {
    expect(defaultPrefs().shaded).toEqual({});
    expect(restoreStored(serializeStored({ ...defaultPrefs(), shaded: { main: true, eq: false, pl: 'yes', junk: true } })).shaded).toEqual({ main: true });
  });
});

describe('snapHeight', () => {
  const lim = { min: 96, max: 600, points: [144] };
  it('lands on the default size within 8px', () => {
    expect(snapHeight(150, lim)).toBe(144);
    expect(snapHeight(137, lim)).toBe(144);
    expect(snapHeight(153, lim)).toBe(153);
  });
  it('lands on min and max within 8px, and clamps past them', () => {
    expect(snapHeight(102, lim)).toBe(96);
    expect(snapHeight(40, lim)).toBe(96);
    expect(snapHeight(595, lim)).toBe(600);
    expect(snapHeight(900, lim)).toBe(600);
  });
  it('moves the playlist in whole rows above its chrome', () => {
    const rows = { min: 120, max: 1600, step: 30, base: 70 };
    expect(snapHeight(70 + 30 * 6 + 14, rows)).toBe(70 + 30 * 6);
    expect(snapHeight(70 + 30 * 6 + 16, rows)).toBe(70 + 30 * 7);
    expect((snapHeight(333, rows) - 70) % 30).toBe(0);
  });
  it('never goes below the first whole row past min, or above the last one under max', () => {
    expect(snapHeight(10, { min: 160, max: 400, step: 30, base: 70 })).toBe(160);
    expect(snapHeight(10, { min: 161, max: 400, step: 30, base: 70 })).toBe(190);
    expect(snapHeight(999, { min: 160, max: 390, step: 30, base: 70 })).toBe(370);
  });
  it('keeps the hls flag only when it is true', () => {
    const back = restoreStored(serializeStored({ ...defaultPrefs(), playlist: [{ ...T('a'), hls: true }, { ...T('b'), hls: 'yes' }] }));
    expect(back.playlist.map((t) => t.hls)).toEqual([true, undefined]);
  });
  it('clamps and repairs bad fields', () => {
    const back = restoreStored(JSON.stringify({ v: 1, playlist: [{ kind: 'radio', title: 'x', url: 'javascript:1' }, T('ok'), T('ok')], volume: 7, eq: [99], preamp: -40, vizMode: 9, eqOn: false }));
    expect(back.playlist.map((t) => t.id)).toEqual(['ok']);
    expect(back).toMatchObject({ volume: 1, eq: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: -12, vizMode: 'bars', eqOn: false });
  });
});

describe('EQ presets and Auto (R5)', () => {
  const z = Array(10).fill(0);
  it('keeps well-formed entries, newest last, up to the cap', () => {
    const o = { a: { eq: z, preamp: 3 }, b: { eq: [1], preamp: 0 }, c: { eq: z.map(() => 99), preamp: -40 }, '': { eq: z } };
    expect(cleanEqMap(o, 40, /^.{1,24}$/)).toEqual({ a: { eq: z, preamp: 3 }, c: { eq: z.map(() => 12), preamp: -12 } });
    expect(Object.keys(cleanEqMap({ a: { eq: z }, b: { eq: z }, c: { eq: z } }, 2, /^.+$/))).toEqual(['b', 'c']);
  });
  it('round-trips through storage', () => {
    const back = restoreStored(serializeStored({ ...defaultPrefs(), eqAuto: true, eqPresets: { Mine: { eq: z, preamp: 2 } }, eqByTrack: { 'https://s/1': { eq: z, preamp: 0 } } }));
    expect(back).toMatchObject({ eqAuto: true, eqPresets: { Mine: { eq: z, preamp: 2 } }, eqByTrack: { 'https://s/1': { eq: z, preamp: 0 } } });
  });
  it('keys a track by its address, a file by its name', () => {
    expect(trackKey({ kind: 'radio', url: 'https://s/1' })).toBe('https://s/1');
    expect(trackKey({ kind: 'file', title: 'a.mp3', url: 'blob:x' })).toBe('file:a.mp3');
    expect(trackKey({ kind: 'yt', vid: 'abcdefghijk' })).toBe('yt:abcdefghijk');
    expect(trackKey(null)).toBe('');
  });
});

describe('playlistReducer: R5c actions', () => {
  const four = () => r(r(emptyPlaylist(), { type: 'add', items: [T('d'), T('b'), T('a'), T('c')] }), { type: 'play', index: 1 });
  it('removes several by id, keeping the current track on its item', () => {
    const s = r(four(), { type: 'remove-ids', ids: ['d', 'c'] });
    expect(s.items.map((t) => t.id)).toEqual(['b', 'a']);
    expect(s.index).toBe(0);
    expect(r(four(), { type: 'remove-ids', ids: ['b'] }).index).toBe(-1);
  });
  it('moves an item, and the current track follows', () => {
    const s = r(four(), { type: 'move', from: 1, to: 3 });
    expect(s.items.map((t) => t.id)).toEqual(['d', 'a', 'c', 'b']);
    expect(s.index).toBe(3);
    expect(r(four(), { type: 'move', from: 0, to: 9 })).toEqual(four());
  });
  it('sorts by title, reverses, shuffles', () => {
    expect(r(four(), { type: 'sort', by: 'title' }).items.map((t) => t.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(r(four(), { type: 'sort', by: 'title' }).index).toBe(1);
    expect(r(four(), { type: 'sort', by: 'reverse' }).items.map((t) => t.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(r(four(), { type: 'sort', by: 'random', rand: () => 0 }).items.map((t) => t.id).sort()).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('R7 extras prefs', () => {
  it('cleans brightness to 10–100% in 5% steps, default 60%', () => {
    expect(cleanBright(undefined)).toBe(0.6);
    expect(cleanBright('x')).toBe(0.6);
    expect(cleanBright(0)).toBe(0.1);
    expect(cleanBright(2)).toBe(1);
    expect(cleanBright(0.43)).toBe(0.45);
  });
  it('cleans the wake setting', () => {
    expect(cleanWake(null)).toEqual({ on: false, time: '07:00', id: '' });
    expect(cleanWake({ on: true, time: '24:00', id: 'a' })).toEqual({ on: true, time: '07:00', id: 'a' });
    expect(cleanWake({ on: 'yes', time: '06:30', id: 'x'.repeat(81) })).toEqual({ on: false, time: '06:30', id: '' });
  });
  it('round-trips the extras through storage', () => {
    const p = { ...defaultPrefs(), wallBright: 0.35, wake: { on: true, time: '06:45', id: 't1' }, sting: true };
    const back = restoreStored(serializeStored(p));
    expect(back.wallBright).toBe(0.35);
    expect(back.wake).toEqual({ on: true, time: '06:45', id: 't1' });
    expect(back.sting).toBe(true);
    const d = restoreStored(JSON.stringify({ v: 1 }));
    expect([d.wallBright, d.wake.on, d.sting]).toEqual([0.6, false, false]);
  });
  it('fades the sleep timer over the last 30 s', () => {
    expect(sleepFactor(60000)).toBe(1);
    expect(sleepFactor(15000)).toBe(0.5);
    expect(sleepFactor(0)).toBe(0);
    expect(sleepFactor(-5)).toBe(0);
  });
  it('wakes once at the set minute', () => {
    const w = { on: true, time: '07:05' };
    const at = new Date(2026, 11, 18, 7, 5, 20);
    expect(wakeDue(w, at, '')).toBe('2026-12-18 07:05');
    expect(wakeDue(w, at, '2026-12-18 07:05')).toBe(null);
    expect(wakeDue(w, new Date(2026, 11, 18, 7, 6), '')).toBe(null);
    expect(wakeDue({ ...w, on: false }, at, '')).toBe(null);
  });
});
