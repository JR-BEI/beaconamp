// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createIcyDemuxer, parseMetadata } from './icy';

// Build an ICY stream: blocks of `metaint` audio bytes, each followed by a metadata block.
function icyStream(metaint, blocks) {
  const parts = [];
  for (const { audio, meta } of blocks) {
    parts.push(Buffer.from(audio));
    if (meta == null) { parts.push(Buffer.from([0])); continue; }
    const m = Buffer.isBuffer(meta) ? meta : Buffer.from(meta, 'utf8');
    const len = Math.ceil(m.length / 16);
    const padded = Buffer.alloc(len * 16); m.copy(padded);
    parts.push(Buffer.from([len]), padded);
  }
  return Buffer.concat(parts);
}
const feed = (demux, stream, sizes) => {
  const audio = []; const titles = [];
  let i = 0, k = 0;
  while (i < stream.length) {
    const n = sizes[k++ % sizes.length];
    const r = demux.push(stream.subarray(i, i + n));
    audio.push(...r.audio); if (r.title) titles.push(r.title);
    i += n;
  }
  return { audio: Buffer.concat(audio), titles };
};

describe('createIcyDemuxer', () => {
  const A = Buffer.alloc(8, 0xaa), B = Buffer.alloc(8, 0xbb);

  it('strips metadata and keeps the title, whole chunks', () => {
    const s = icyStream(8, [{ audio: A, meta: "StreamTitle='Air - La Femme';StreamUrl='';" }, { audio: B, meta: null }]);
    const r = feed(createIcyDemuxer(8), s, [s.length]);
    expect(r.audio).toEqual(Buffer.concat([A, B]));
    expect(r.titles).toEqual(['Air - La Femme']);
  });

  it('handles a title split across chunks (1-byte and 3-byte feeds)', () => {
    const s = icyStream(8, [{ audio: A, meta: "StreamTitle='Boards of Canada - Roygbiv';" }, { audio: B, meta: null }]);
    for (const sizes of [[1], [3], [5, 2, 11]]) {
      const r = feed(createIcyDemuxer(8), s, sizes);
      expect(r.audio).toEqual(Buffer.concat([A, B]));
      expect(r.titles).toEqual(['Boards of Canada - Roygbiv']);
    }
  });

  it('passes zero-length metadata through with no title', () => {
    const s = icyStream(8, [{ audio: A, meta: null }, { audio: B, meta: null }]);
    const r = feed(createIcyDemuxer(8), s, [7]);
    expect(r.audio).toEqual(Buffer.concat([A, B]));
    expect(r.titles).toEqual([]);
  });

  it('decodes a latin-1 title', () => {
    const meta = Buffer.concat([Buffer.from("StreamTitle='Beyonc"), Buffer.from([0xe9]), Buffer.from(" - Halo';")]);
    const s = icyStream(8, [{ audio: A, meta }]);
    expect(feed(createIcyDemuxer(8), s, [4]).titles).toEqual(['Beyoncé - Halo']);
  });

  it('decodes a utf-8 title', () => {
    const s = icyStream(8, [{ audio: A, meta: "StreamTitle='Sigur Rós - Hoppípolla';" }]);
    expect(feed(createIcyDemuxer(8), s, [64]).titles).toEqual(['Sigur Rós - Hoppípolla']);
  });

  it('metaint 0 is pass-through', () => {
    const d = createIcyDemuxer(0);
    const r = d.push(Buffer.from("StreamTitle='x';"));
    expect(Buffer.concat(r.audio).toString()).toBe("StreamTitle='x';");
    expect(r.title).toBeUndefined();
    expect(createIcyDemuxer(undefined).push(Buffer.from([1, 2])).audio).toHaveLength(1);
  });

  it('ignores an empty title', () => {
    expect(parseMetadata(Buffer.from("StreamTitle='';"))).toBeNull();
    expect(parseMetadata(Buffer.from('nothing here'))).toBeNull();
  });
});

describe('streamInfo', () => {
  it('reads icy-br, icy-sr and ice-audio-info', async () => {
    const { streamInfo } = await import('./icy');
    expect(streamInfo({ 'icy-br': '192', 'icy-sr': '44100' })).toEqual({ br: 192, sr: 44100 });
    expect(streamInfo({ 'icy-br': '128,128' })).toEqual({ br: 128 });
    expect(streamInfo({ 'ice-audio-info': 'ice-samplerate=48000;ice-bitrate=96;ice-channels=1' })).toEqual({ br: 96, sr: 48000, ch: 1 });
    expect(streamInfo({ 'ice-audio-info': 'ice-channels=2', 'icy-br': '320' })).toEqual({ br: 320, ch: 2 });
  });
  it('drops missing and implausible values', async () => {
    const { streamInfo } = await import('./icy');
    expect(streamInfo({})).toEqual({});
    expect(streamInfo({ 'icy-br': 'abc', 'icy-sr': '12', 'ice-audio-info': 'ice-channels=6' })).toEqual({});
  });
});
