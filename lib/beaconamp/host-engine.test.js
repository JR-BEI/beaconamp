// configure() before the engine's first load reaches both snapshots; after it, it waits.
import { afterAll, expect, it, vi } from 'vitest';
import { configure, resetHost } from './host';
import { engine } from './engine';

afterAll(() => resetHost());

it('a host configured before first use gets its starters and defaults', () => {
  expect(configure({
    starters: [{ title: 'A', url: 'https://a.example/s' }, { title: 'B', url: 'https://b.example/s' }, { title: 'C', url: 'https://c.example/s' }],
    startCount: 2, rotateStart: false, defaults: { showVis: false, plView: 'radio' },
  })).toBe(true);
  expect(engine.getServerSnapshot().items.map((t) => t.url)).toEqual(['https://a.example/s', 'https://b.example/s']);
  const s = engine.getSnapshot(); // first use: loads (empty storage)
  expect(s.items.map((t) => t.url)).toEqual(['https://a.example/s', 'https://b.example/s']);
  expect(s).toMatchObject({ showVis: false, plView: 'radio' });

  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(configure({ startCount: 1 })).toBe(false);
  expect(warn).toHaveBeenCalledOnce();
  expect(engine.getSnapshot().items).toHaveLength(2);
});
