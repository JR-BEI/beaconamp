import { describe, it, expect } from 'vitest';
import { parsePlaylistText, toM3u } from './playlist-file';

describe('parsePlaylistText', () => {
  it('reads an extended m3u with titles, links and skipped local paths', () => {
    const { tracks, skipped } = parsePlaylistText([
      '#EXTM3U',
      '#EXTINF:-1,Radio BOB Nu Metal',
      'https://streams.radiobob.de/numetal/mp3-192/',
      '#EXTINF:212,Some video',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'C:\\Music\\song.mp3',
      'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
      'https://cdn.example.com/live/master.m3u8',
    ].join('\r\n'));
    expect(tracks).toEqual([
      { kind: 'radio', title: 'Radio BOB Nu Metal', url: 'https://streams.radiobob.de/numetal/mp3-192/' },
      { kind: 'yt', title: 'Some video', vid: 'dQw4w9WgXcQ', list: null },
      { kind: 'sp', title: 'Spotify', uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC' },
      { kind: 'radio', title: 'cdn.example.com/live/master.m3u8', url: 'https://cdn.example.com/live/master.m3u8', hls: true },
    ]);
    expect(skipped).toBe(1);
  });
  it('reads a pls in file-number order', () => {
    const { tracks } = parsePlaylistText('[playlist]\nFile2=http://b.test/2\nTitle2=Two\nFile1=http://a.test/1\nTitle1=One\nNumberOfEntries=2\n');
    expect(tracks.map((t) => t.title)).toEqual(['One', 'Two']);
  });
  it('survives junk', () => {
    expect(parsePlaylistText('')).toEqual({ tracks: [], skipped: 0 });
    expect(parsePlaylistText('javascript:alert(1)\nftp://x/y').tracks).toEqual([]);
  });
});

describe('toM3u', () => {
  it('writes radio, YouTube and Spotify entries and leaves files out', () => {
    const text = toM3u([
      { kind: 'radio', title: 'A', url: 'https://a.test/s' },
      { kind: 'file', title: 'local', url: 'blob:x', dur: 10 },
      { kind: 'yt', title: 'V', vid: 'dQw4w9WgXcQ', dur: 212.4 },
      { kind: 'sp', title: 'S', uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC' },
    ]);
    expect(text).toBe('#EXTM3U\n#EXTINF:-1,A\nhttps://a.test/s\n#EXTINF:212,V\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ\n#EXTINF:-1,S\nhttps://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC\n');
  });
  it('round-trips through the parser', () => {
    const items = [{ kind: 'radio', title: 'A', url: 'https://a.test/s' }, { kind: 'yt', title: 'V', vid: 'dQw4w9WgXcQ', list: null }];
    expect(parsePlaylistText(toM3u(items)).tracks).toEqual(items);
  });
});
