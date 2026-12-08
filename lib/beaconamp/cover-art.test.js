import { describe, it, expect } from 'vitest';
import { parseSongTitle, normName, searchTerm, pickMatch, sizedArt, mediaMeta } from './cover-art';

describe('parseSongTitle', () => {
  it('splits Artist - Title on a spaced hyphen or dash', () => {
    expect(parseSongTitle('Babyface - Soon As I Get Home')).toEqual({ artist: 'Babyface', title: 'Soon As I Get Home' });
    expect(parseSongTitle('MC Serch – Beware of the Death Star')).toEqual({ artist: 'MC Serch', title: 'Beware of the Death Star' });
    expect(parseSongTitle('Jay-Z - 99 Problems')).toEqual({ artist: 'Jay-Z', title: '99 Problems' });
  });
  it('reads the album from the Spotify label', () => {
    expect(parseSongTitle('Bonobo — Kerala · Migration')).toEqual({ artist: 'Bonobo', title: 'Kerala', album: 'Migration' });
  });
  it('returns null without a separator or a side', () => {
    expect(parseSongTitle('Radio Paradise commercial free')).toBeNull();
    expect(parseSongTitle(' - Title')).toBeNull();
    expect(parseSongTitle('')).toBeNull();
    expect(parseSongTitle(null)).toBeNull();
  });
});

describe('normName / searchTerm', () => {
  it('drops case, accents, brackets, feat. tails and punctuation', () => {
    expect(normName('Beyoncé')).toBe('beyonce');
    expect(normName('Apple Juice (Clean) [Radio Edit]')).toBe('apple juice');
    expect(normName('Drake feat. Rihanna')).toBe('drake');
    expect(normName('Earth, Wind & Fire')).toBe('earth wind and fire');
  });
  it('builds the iTunes term without bracketed or feat. tails', () => {
    expect(searchTerm({ artist: 'Rapsody', title: 'Apple Juice (Clean)' })).toBe('Rapsody Apple Juice');
    expect(searchTerm({ artist: 'Drake ft. Rihanna', title: 'Take Care' })).toBe('Drake Take Care');
  });
});

describe('pickMatch', () => {
  const r = (artistName, trackName, extra = {}) => ({ artistName, trackName, collectionName: 'Album', artworkUrl100: 'https://is1-ssl.mzstatic.com/x/100x100bb.jpg', ...extra });
  const song = { artist: 'Babyface', title: 'Soon As I Get Home' };
  it('takes the first result whose artist and title both match', () => {
    const got = pickMatch([r('Faith Evans', 'Soon as I Get Home'), r('Babyface', 'Soon as I Get Home', { collectionName: 'Tender Lover' })], song);
    expect(got).toEqual({ artist: 'Babyface', title: 'Soon as I Get Home', album: 'Tender Lover', art: 'https://is1-ssl.mzstatic.com/x/100x100bb.jpg' });
  });
  it('accepts a longer artist credit or an edit suffix, refuses a different song', () => {
    expect(pickMatch([r('Babyface & Toni Braxton', 'Soon As I Get Home (Remastered)')], song)).not.toBeNull();
    expect(pickMatch([r('Babyface', 'Whip Appeal')], song)).toBeNull();
    expect(pickMatch([r('Babyfaces', 'Soon As I Get Home')], song)).toBeNull();
  });
  it('skips results with no https artwork; tolerates junk', () => {
    expect(pickMatch([r('Babyface', 'Soon As I Get Home', { artworkUrl100: 'http://x/1.jpg' })], song)).toBeNull();
    expect(pickMatch(null, song)).toBeNull();
    expect(pickMatch([null, 3], song)).toBeNull();
  });
});

describe('sizedArt', () => {
  it('resizes Apple artwork and leaves other URLs alone', () => {
    expect(sizedArt('https://a/mzi.jpg/100x100bb.jpg', 600)).toBe('https://a/mzi.jpg/600x600bb.jpg');
    expect(sizedArt('https://i.scdn.co/image/abc', 600)).toBe('https://i.scdn.co/image/abc');
  });
});

describe('mediaMeta', () => {
  const station = { kind: 'radio', title: 'Planet HipHop', url: 'https://s/1', favicon: 'https://s/logo.png' };
  it('is null with nothing loaded', () => {
    expect(mediaMeta({ current: null })).toBeNull();
  });
  it('radio: the matched song over the parsed title, the station as album, the cover in three sizes', () => {
    const m = mediaMeta({ current: station, nowTitle: 'babyface - soon as i get home', art: { artist: 'Babyface', title: 'Soon As I Get Home', album: 'Tender Lover', art: 'https://a/x/100x100bb.jpg' } });
    expect(m.title).toBe('Soon As I Get Home');
    expect(m.artist).toBe('Babyface');
    expect(m.album).toBe('Tender Lover');
    expect(m.artwork.map((a) => a.sizes)).toEqual(['96x96', '256x256', '512x512']);
    expect(m.artwork[2].src).toBe('https://a/x/512x512bb.jpg');
  });
  it('radio without a match: the parsed song, else the station; its logo as artwork', () => {
    expect(mediaMeta({ current: station, nowTitle: 'MC Serch - Beware' })).toMatchObject({ title: 'Beware', artist: 'MC Serch', album: 'Planet HipHop', artwork: [{ src: 'https://s/logo.png' }] });
    expect(mediaMeta({ current: station, nowTitle: 'Station ID jingle' })).toMatchObject({ title: 'Station ID jingle', artist: 'Planet HipHop' });
    expect(mediaMeta({ current: { ...station, favicon: undefined }, nowTitle: '' })).toEqual({ title: 'Planet HipHop', artist: 'Live radio', album: 'Planet HipHop', artwork: [] });
  });
  it('files read Artist - Title from the name; embeds name their source', () => {
    expect(mediaMeta({ current: { kind: 'file', title: 'Bonobo - Kerala' } })).toMatchObject({ title: 'Kerala', artist: 'Bonobo' });
    expect(mediaMeta({ current: { kind: 'file', title: 'track 01' } })).toMatchObject({ title: 'track 01', artist: '' });
    expect(mediaMeta({ current: { kind: 'yt', title: 'Lofi Girl' } })).toMatchObject({ title: 'Lofi Girl', artist: 'YouTube' });
    expect(mediaMeta({ current: { kind: 'sp', title: 'x' }, nowTitle: 'Bonobo — Kerala · Migration', art: { art: 'https://i.scdn.co/image/a' } }))
      .toEqual({ title: 'Kerala', artist: 'Bonobo', album: 'Migration', artwork: [{ src: 'https://i.scdn.co/image/a' }] });
  });
});
