import { describe, it, expect } from 'vitest';
import { stationQuery, normalizeStations, monogram, isHlsTrack, RB_MIRRORS, shuffledMirrors } from './stations';

describe('stationQuery', () => {
  it('needs a name or a tag', () => {
    expect(stationQuery({})).toBeNull();
    expect(stationQuery({ name: '  ' })).toBeNull();
  });
  it('builds the radio-browser query', () => {
    const p = new URLSearchParams(stationQuery({ tag: 'Jazz' }));
    expect(Object.fromEntries(p)).toEqual({ hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: '120', tag: 'jazz' });
    expect(new URLSearchParams(stationQuery({ name: 'KEXP' })).get('name')).toBe('KEXP');
  });
});

describe('shuffledMirrors', () => {
  const [a, b, c, d] = RB_MIRRORS;
  it('shuffles by the injected rand', () => {
    expect(shuffledMirrors(() => 0)).toEqual([b, c, d, a]);
    expect(shuffledMirrors(() => 0.5)).toEqual([a, d, b, c]);
    expect(shuffledMirrors(() => 0.999)).toEqual([a, b, c, d]);
  });
  it('keeps every mirror once and is safe when rand() is 1', () => {
    expect([...shuffledMirrors(() => 1)].sort()).toEqual([...RB_MIRRORS].sort());
    expect([...shuffledMirrors()].sort()).toEqual([...RB_MIRRORS].sort());
  });
  it('returns a copy and never reorders RB_MIRRORS', () => {
    const before = [...RB_MIRRORS];
    const out = shuffledMirrors(() => 0);
    expect(out).not.toBe(RB_MIRRORS);
    expect(RB_MIRRORS).toEqual(before);
  });
});

describe('normalizeStations', () => {
  const row = (o) => ({ name: 'S', url_resolved: 'https://a.test/s', codec: 'MP3', bitrate: 128, countrycode: 'us', tags: 'a,b,c,d', favicon: 'https://a.test/i.png', votes: 5, hls: 0, ...o });
  it('keeps MP3/AAC/AAC+/OGG and HLS (any codec), drops other codecs', () => {
    const out = normalizeStations([
      row({ url_resolved: 'https://a.test/1' }), row({ url_resolved: 'https://a.test/2', codec: 'AAC+' }),
      row({ url_resolved: 'https://a.test/3', codec: 'ogg' }), row({ url_resolved: 'https://a.test/4', codec: 'FLAC' }),
      row({ url_resolved: 'https://a.test/5', hls: 1 }), row({ url_resolved: 'https://a.test/6', codec: '' }),
    ]);
    expect(out.map((s) => s.url)).toEqual(['https://a.test/1', 'https://a.test/2', 'https://a.test/3', 'https://a.test/5']);
    expect(out[3]).toMatchObject({ codec: 'HLS', hls: true });
    expect(out[0].hls).toBeUndefined();
  });
  it('flags HLS by directory or by .m3u8 url, even with an unknown codec', () => {
    const out = normalizeStations([row({ url_resolved: 'http://b.test/live.m3u8?x=1', codec: 'UNKNOWN', hls: 0 }), row({ url_resolved: 'https://b.test/2', codec: 'UNKNOWN', hls: 1 })]);
    expect(out.map((s) => [s.codec, s.hls])).toEqual([['HLS', true], ['HLS', true]]);
    expect(isHlsTrack({ url: 'https://x/a.m3u8' })).toBe(true);
    expect(isHlsTrack({ url: 'https://x/a', hls: true })).toBe(true);
    expect(isHlsTrack({ url: 'https://x/a.mp3' })).toBe(false);
    expect(isHlsTrack(null)).toBe(false);
  });
  it('de-duplicates by url and shapes the row', () => {
    const out = normalizeStations([row({}), row({ name: 'dup' })]);
    expect(out).toEqual([{ name: 'S', url: 'https://a.test/s', codec: 'MP3', bitrate: 128, country: 'US', tags: 'a, b, c', favicon: 'https://a.test/i.png', votes: 5 }]);
  });
  it('drops non-http urls, http favicons; caps at 60', () => {
    expect(normalizeStations([row({ url_resolved: 'rtsp://x' })])).toEqual([]);
    expect(normalizeStations([row({ favicon: 'http://a.test/i.png' })])[0].favicon).toBeNull();
    const many = Array.from({ length: 100 }, (_, i) => row({ url_resolved: `https://a.test/${i}` }));
    expect(normalizeStations(many)).toHaveLength(60);
    expect(normalizeStations({ error: 'x' })).toEqual([]);
  });
});

describe('monogram', () => {
  it('takes the first letters of the first two lettered words', () => {
    expect(monogram('Virgin Radio Romania')).toBe('VR');
    expect(monogram('.100 Hip hop and RNB FM')).toBe('HH');
    expect(monogram('# RdMix DJSET 70s 80s 90s')).toBe('RD');
    expect(monogram('100% ACID JAZZ')).toBe('AJ');
    expect(monogram("Friends of 'CSB")).toBe('FO');
    expect(monogram('0R - LO-FI || LoFi')).toBe('RL');
  });
  it('uses two characters of a single word, digits as a last resort, empty for nothing', () => {
    expect(monogram('KEXP')).toBe('KE');
    expect(monogram('radio1')).toBe('RA');
    expect(monogram('1077')).toBe('10');
    expect(monogram('  ')).toBe('');
    expect(monogram(null)).toBe('');
  });
});
