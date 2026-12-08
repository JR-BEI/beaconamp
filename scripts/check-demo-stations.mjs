#!/usr/bin/env node
// Checks the candidate demo stations for the static build. A station passes when a short GET
// answers 2xx with `Access-Control-Allow-Origin: *` (or the probe origin) and an audio content
// type: only then can a page on another origin read its samples, so the visualizer is real.
//
//   node scripts/check-demo-stations.mjs          check lib/beaconamp/demo-stations.js
//   node scripts/check-demo-stations.mjs --all    also check the extra candidates below
//
// Exit 1 when fewer than MIN_PASS of the demo stations pass.
import { DEMO_STATIONS } from '../lib/beaconamp/demo-stations.js';

const MIN_PASS = 3;
const ORIGIN = 'https://example.github.io';
const AUDIO = /^\s*(audio\/[\w.+-]+|application\/ogg)\s*(;|$)/i;
const TIMEOUT_MS = 10000;

// More stations worth trying when a demo station stops passing.
const CANDIDATES = [
  { title: 'SomaFM · Drone Zone', url: 'https://ice4.somafm.com/dronezone-128-mp3' },
  { title: 'SomaFM · Lush', url: 'https://ice4.somafm.com/lush-128-mp3' },
  { title: 'SomaFM · Space Station Soma', url: 'https://ice4.somafm.com/spacestation-128-mp3' },
  { title: 'SomaFM · DEF CON Radio', url: 'https://ice4.somafm.com/defcon-128-mp3' },
  { title: 'SomaFM · Beat Blender', url: 'https://ice4.somafm.com/beatblender-128-mp3' },
  { title: 'SomaFM · Indie Pop Rocks!', url: 'https://ice4.somafm.com/indiepop-128-mp3' },
  { title: 'Radio Paradise · Mellow Mix', url: 'https://stream.radioparadise.com/mellow-192' },
  { title: 'Radio Paradise · Rock Mix', url: 'https://stream.radioparadise.com/rock-192' },
  { title: 'KEXP 90.3 Seattle', url: 'https://kexp-mp3-128.streamguys1.com/kexp128.mp3' },
  { title: 'WWOZ 90.7 New Orleans', url: 'https://wwoz-sc.streamguys1.com/wwoz-hi.mp3' },
  { title: 'FIP (Radio France)', url: 'https://icecast.radiofrance.fr/fip-midfi.mp3' },
];

async function check(st) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(st.url, { headers: { Origin: ORIGIN, 'User-Agent': 'Mozilla/5.0 BeaconAmp station check' }, signal: ac.signal, redirect: 'follow' });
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
