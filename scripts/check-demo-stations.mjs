#!/usr/bin/env node
// Checks the candidate demo stations for the static build. A station passes when a short GET
// answers 2xx with `Access-Control-Allow-Origin: *` (or the probe origin) and an audio content
// type: only then can a page on another origin read its samples, so the visualizer is real.
// The GET carries the Origin, Referer and Range a browser sends from a GitHub Pages page:
// some stations (SomaFM) answer 403 to a page on another site, and the check must see that.
// A header check can't see everything (Radio Paradise redirects Safari without CORS headers),
// so `npm run qa:mobile` also plays each station in WebKit and Chromium.
//
//   node scripts/check-demo-stations.mjs          check lib/beaconamp/demo-stations.js
//   node scripts/check-demo-stations.mjs --all    also check the extra candidates below
//
// Exit 1 when any demo station fails.
import { DEMO_STATIONS } from '../lib/beaconamp/demo-stations.js';

const MIN_PASS = DEMO_STATIONS.length; // every starter station must play
const ORIGIN = 'https://example.github.io';
const AUDIO = /^\s*(audio\/[\w.+-]+|application\/ogg)\s*(;|$)/i;
const TIMEOUT_MS = 10000;

// More stations worth trying when a demo station stops passing.
const CANDIDATES = [
  { title: 'SomaFM · Groove Salad (expect 403)', url: 'https://ice4.somafm.com/groovesalad-128-mp3' },
  { title: 'Radio Paradise · Main Mix (Safari: no visualizer)', url: 'https://stream.radioparadise.com/mp3-192' },
  { title: 'Radio Paradise · Global Mix', url: 'https://stream.radioparadise.com/global-192' },
  { title: 'FIP Électro', url: 'https://icecast.radiofrance.fr/fipelectro-midfi.mp3' },
  { title: 'FIP Reggae', url: 'https://icecast.radiofrance.fr/fipreggae-midfi.mp3' },
  { title: 'Jazz24', url: 'https://live.wostreaming.net/direct/ppm-jazz24mp3-ibc1' },
  { title: 'Radio Paradise · Rock Mix', url: 'https://stream.radioparadise.com/rock-192' },
  { title: 'KEXP (AAC; its old MP3 address answers 502)', url: 'https://kexp.streamguys1.com/kexp160.aac' },
  { title: 'WXPN', url: 'https://wxpn.xpn.org/xpnmp3hi' },
];

async function check(st) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(st.url, { headers: { Origin: ORIGIN, Referer: `${ORIGIN}/`, Range: 'bytes=0-', 'User-Agent': 'Mozilla/5.0 BeaconAmp station check' }, signal: ac.signal, redirect: 'follow' });
    const acao = r.headers.get('access-control-allow-origin') || '';
    const type = r.headers.get('content-type') || '';
    try { await r.body?.cancel(); } catch {}
    const why = !r.ok ? `HTTP ${r.status}`
      : !(acao === '*' || acao === ORIGIN) ? `no CORS (Access-Control-Allow-Origin: ${acao || 'missing'})`
        : !AUDIO.test(type) ? `not audio (${type || 'no content type'})`
          : '';
    return { ok: !why, why: why || `${type}, ACAO ${acao}` };
  } catch (e) {
    return { ok: false, why: e?.name === 'AbortError' ? 'timed out' : String(e?.message || e) };
  } finally {
    clearTimeout(timer);
  }
}

const all = process.argv.includes('--all');
const list = [...DEMO_STATIONS.map((s) => ({ ...s, demo: true })), ...(all ? CANDIDATES.filter((c) => !DEMO_STATIONS.some((d) => d.url === c.url)) : [])];
let pass = 0;
for (const st of list) {
  const r = await check(st);
  if (r.ok && st.demo) pass += 1;
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${st.demo ? '' : '(candidate) '}${st.title}  ${st.url}  ${r.why}`);
}
console.log(`${pass} of ${DEMO_STATIONS.length} demo stations pass (need ${MIN_PASS})`);
process.exit(pass >= MIN_PASS ? 0 : 1);
