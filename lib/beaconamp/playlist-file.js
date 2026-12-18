/* lib: beaconamp */
// .m3u / .m3u8 / .pls import and .m3u export. Pure.
// Only what BeaconAmp can play from an address comes in: http(s) streams (as radio) and YouTube /
// Spotify links. Local file paths can't be opened from a page, so they are counted and skipped.
import { parseYouTube, parseSpotify } from './links';

const MAX = 500;
const cleanTitle = (s, fallback) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200) || fallback;

function entryFor(url, title) {
  const yt = parseYouTube(url);
  if (yt && /youtu/i.test(url)) return { kind: 'yt', title: cleanTitle(title, 'YouTube'), vid: yt.vid, list: yt.list };
  const sp = parseSpotify(url);
  if (sp) return { kind: 'sp', title: cleanTitle(title, 'Spotify'), uri: sp.uri };
  if (/^https?:\/\/[^\s]+$/i.test(url)) {
    const t = { kind: 'radio', title: cleanTitle(title, url.replace(/^https?:\/\//i, '').slice(0, 80)), url };
    if (/\.m3u8(\?|$)/i.test(url)) t.hls = true;
    return t;
  }
  return null;
}

// → { tracks: [...], skipped: n }
export function parsePlaylistText(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim());
  const tracks = [];
  let skipped = 0;
  if (lines.some((l) => /^\[playlist\]$/i.test(l))) {
    const files = {}, titles = {};
    for (const l of lines) {
      const m = l.match(/^(File|Title)(\d+)=(.*)$/i);
      if (!m) continue;
      (m[1].toLowerCase() === 'file' ? files : titles)[m[2]] = m[3].trim();
    }
    for (const n of Object.keys(files).sort((a, b) => a - b)) {
      const t = entryFor(files[n], titles[n]);
      if (t) tracks.push(t); else skipped++;
    }
  } else {
    let title = '';
    for (const l of lines) {
      if (!l) continue;
      if (/^#EXTINF:/i.test(l)) { title = l.replace(/^#EXTINF:[^,]*,?/i, ''); continue; }
      if (l.startsWith('#')) continue;
      const t = entryFor(l, title);
      if (t) tracks.push(t); else skipped++;
      title = '';
    }
  }
  return { tracks: tracks.slice(0, MAX), skipped: skipped + Math.max(0, tracks.length - MAX) };
}

const hrefOf = (t) => {
  if (t.kind === 'radio') return t.url;
  if (t.kind === 'yt') return t.vid ? `https://www.youtube.com/watch?v=${t.vid}${t.list ? `&list=${t.list}` : ''}` : t.list ? `https://www.youtube.com/playlist?list=${t.list}` : '';
  if (t.kind === 'sp' && t.uri) { const [, type, id] = t.uri.split(':'); return `https://open.spotify.com/${type}/${id}`; }
  return ''; // files have no address outside this page
};

// Items → .m3u text. Files are left out (their blob: address means nothing elsewhere).
export function toM3u(items) {
  const out = ['#EXTM3U'];
  for (const t of items || []) {
    const href = hrefOf(t);
    if (!href) continue;
    const secs = t.kind === 'radio' || !Number.isFinite(t.dur) ? -1 : Math.round(t.dur);
    out.push(`#EXTINF:${secs},${String(t.title || '').replace(/[\r\n]/g, ' ')}`, href);
  }
  return `${out.join('\n')}\n`;
}
