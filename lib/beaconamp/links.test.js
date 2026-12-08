import { describe, it, expect } from 'vitest';
import { parseYouTube, parseSpotify, oembedEndpoint } from './links';

const ID = 'lTRiuFIWV54';

describe('parseYouTube', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42`,
    `youtube.com/watch?v=${ID}`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}&feature=share`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    ID,
  ])('finds the video in %s', (s) => expect(parseYouTube(s)).toMatchObject({ vid: ID }));

  it('keeps a list, alone or with a video', () => {
    expect(parseYouTube('https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG'))
      .toEqual({ vid: null, list: 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG', href: 'https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG' });
    expect(parseYouTube(`https://music.youtube.com/watch?v=${ID}&list=RDAMVM${ID}`)).toMatchObject({ vid: ID, list: `RDAMVM${ID}` });
  });

  it('refuses other hosts and junk', () => {
    for (const s of ['', 'hello', 'https://vimeo.com/123', `https://evilyoutube.com/watch?v=${ID}`, 'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/']) {
      expect(parseYouTube(s), s).toBeNull();
    }
  });
});

describe('parseSpotify', () => {
  const pl = '37i9dQZF1DXcBWIGoYBM5M';
  it.each([
    [`https://open.spotify.com/playlist/${pl}`, 'playlist'],
    [`https://open.spotify.com/playlist/${pl}?si=abc`, 'playlist'],
    [`https://open.spotify.com/intl-de/track/4uLU6hMCjMI75M1A2tKUQC`, 'track'],
    [`https://open.spotify.com/intl-pt-br/album/1DFixLWuPkv3KT3TnV35m3`, 'album'],
    [`https://open.spotify.com/embed/artist/0OdUWJ0sBjDrqHygGUXeCF`, 'artist'],
    [`open.spotify.com/episode/512ojhOuo1ktJprKbVcKyQ`, 'episode'],
    [`https://open.spotify.com/show/2MAi0BvDc6GTFvKFPXnkCL`, 'show'],
    [`spotify:track:4uLU6hMCjMI75M1A2tKUQC`, 'track'],
  ])('parses %s', (s, type) => {
    const r = parseSpotify(s);
    expect(r.type).toBe(type);
    expect(r.uri).toMatch(new RegExp(`^spotify:${type}:[A-Za-z0-9]+$`));
    expect(r.href).toBe(`https://open.spotify.com/${type}/${r.uri.split(':')[2]}`);
  });
  it('refuses others', () => {
    for (const s of ['', 'spotify:user:abc', 'https://open.spotify.com/user/abcdefghijkl', 'https://evil.com/open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC']) expect(parseSpotify(s), s).toBeNull();
  });
});

describe('oembedEndpoint', () => {
  it('allows only YouTube and Spotify over https', () => {
    expect(oembedEndpoint(`https://www.youtube.com/watch?v=${ID}`)).toMatch(/^https:\/\/www\.youtube\.com\/oembed\?format=json&url=/);
    expect(oembedEndpoint(`https://youtu.be/${ID}`)).toMatch(/^https:\/\/www\.youtube\.com\/oembed/);
    expect(oembedEndpoint('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC')).toMatch(/^https:\/\/open\.spotify\.com\/oembed\?url=/);
    for (const s of ['http://www.youtube.com/watch?v=x', 'https://evilyoutube.com/x', 'https://127.0.0.1/', 'nope']) expect(oembedEndpoint(s), s).toBeNull();
  });
});
