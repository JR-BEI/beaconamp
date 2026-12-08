import { describe, it, expect } from 'vitest';
import { mediaSrc, fallbackFor, plainNotice, pollsSongTitles, relayUrl, handoffPlan, startsPlain, plainSrc, silentWavUri } from './source';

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


describe('background play handoff', () => {
  const base = { touch: true, hidden: true, state: 'playing', via: 'webaudio', kind: 'radio', handedOff: false };
  it('hands radio and files to the plain element when a touch device hides the page', () => {
    expect(handoffPlan(base)).toBe('to-plain');
    expect(handoffPlan({ ...base, kind: 'file' })).toBe('to-plain');
  });
  it('hands back to the visualizer path when the page shows again', () => {
    expect(handoffPlan({ ...base, hidden: false, via: 'plain', handedOff: true })).toBe('to-graph');
  });
  it('leaves desktop, embeds, paused players and stations already plain alone', () => {
    expect(handoffPlan({ ...base, touch: false })).toBe(null);
    expect(handoffPlan({ ...base, kind: 'yt' })).toBe(null);
    expect(handoffPlan({ ...base, kind: 'sp' })).toBe(null);
    expect(handoffPlan({ ...base, state: 'paused' })).toBe(null);
    expect(handoffPlan({ ...base, via: 'plain' })).toBe(null);
    // a station that was plain for CORS reasons is not handed back to the graph
    expect(handoffPlan({ ...base, hidden: false, via: 'plain', handedOff: false })).toBe(null);
  });
  it('starts new tracks plain only while hidden on a touch device', () => {
    expect(startsPlain({ touch: true, hidden: true })).toBe(true);
    expect(startsPlain({ touch: true, hidden: false })).toBe(false);
    expect(startsPlain({ touch: false, hidden: true })).toBe(false);
  });
  it('plays the station URL or the blob URL', () => {
    expect(plainSrc({ kind: 'radio', url: 'https://s.example/a' })).toBe('https://s.example/a');
    expect(plainSrc({ kind: 'file', url: 'blob:x' })).toBe('blob:x');
    expect(plainSrc({ kind: 'yt' })).toBe('');
  });
});

describe('silentWavUri', () => {
  it('is a small, valid-looking WAV data URI', () => {
    const u = silentWavUri();
    expect(u).toMatch(/^data:audio\/wav;base64,UklGR/); // "RIFF"
    expect(atob(u.split(',')[1]).slice(8, 12)).toBe('WAVE');
    expect(u.length).toBeLessThan(3000);
  });
});
