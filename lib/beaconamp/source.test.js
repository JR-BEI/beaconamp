import { describe, it, expect } from 'vitest';
import { mediaSrc, fallbackFor, plainNotice, pollsSongTitles, relayUrl } from './source';

const radio = { kind: 'radio', url: 'https://ice4.somafm.com/groovesalad-128-mp3' };
const file = { kind: 'file', url: 'blob:http://127.0.0.1:3077/abc' };

describe('mediaSrc', () => {
  it('full app: radio goes through the relay, files play their blob URL', () => {
    expect(mediaSrc(radio, { isStatic: false })).toBe(relayUrl(radio.url));
    expect(mediaSrc(radio, { isStatic: false })).toMatch(/^\/api\/beaconamp\/relay\?url=https%3A%2F%2F/);
    expect(mediaSrc(file, { isStatic: false })).toBe(file.url);
  });
  it('static: radio plays direct (the element carries crossOrigin), files unchanged', () => {
    expect(mediaSrc(radio, { isStatic: true })).toBe(radio.url);
    expect(mediaSrc(file, { isStatic: true })).toBe(file.url);
  });
  it('no track → empty', () => {
    expect(mediaSrc(null, { isStatic: true })).toBe('');
  });
});

describe('fallbackFor', () => {
  it('a refused station plays plain; a refused file gives up', () => {
    expect(fallbackFor(radio)).toBe('plain');
    expect(fallbackFor(file)).toBe(null);
    expect(fallbackFor(null)).toBe(null);
  });
});

describe('notices and titles', () => {
  it('says why the visualizer went idle in each build', () => {
    expect(plainNotice({ isStatic: true })).toMatch(/blocks visualizers/);
    expect(plainNotice({ isStatic: false })).toMatch(/direct/);
  });
  it('polls song titles only where the relay exists', () => {
    expect(pollsSongTitles({ isStatic: false })).toBe(true);
    expect(pollsSongTitles({ isStatic: true })).toBe(false);
  });
});
