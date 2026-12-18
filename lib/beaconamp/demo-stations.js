// Stations for the static demo: each one plays for a page on another site and sends
// `Access-Control-Allow-Origin`, so the page can read its samples and the visualizer is real.
// SomaFM is not here: it answers 403 to a page on another site. Radio Paradise is not here:
// it answers Safari with a redirect that carries no CORS headers, so Safari plays it without
// the visualizer. `npm run qa:mobile` plays every station in WebKit and Chromium. The first is the demo's opening
// station. `node scripts/check-demo-stations.mjs` re-checks them (--all also tries the spares).
export const DEMO_STATIONS = Object.freeze([
  { kind: 'radio', title: 'The Current (Minnesota)', url: 'https://current.stream.publicradio.org/current.mp3', bitrate: 128, tags: 'indie, alternative' },
  { kind: 'radio', title: 'KCRW Eclectic24', url: 'https://streams.kcrw.com/e24_mp3', bitrate: 128, tags: 'eclectic, indie' },
  { kind: 'radio', title: 'WWOZ 90.7 New Orleans', url: 'https://wwoz-sc.streamguys1.com/wwoz-hi.mp3', bitrate: 128, tags: 'jazz, blues, funk' },
  { kind: 'radio', title: 'FIP (Radio France)', url: 'https://icecast.radiofrance.fr/fip-midfi.mp3', bitrate: 128, tags: 'eclectic, french' },
  { kind: 'radio', title: 'FIP Groove', url: 'https://icecast.radiofrance.fr/fipgroove-midfi.mp3', bitrate: 128, tags: 'funk, soul, hip-hop' },
  { kind: 'radio', title: 'FIP Jazz', url: 'https://icecast.radiofrance.fr/fipjazz-midfi.mp3', bitrate: 128, tags: 'jazz' },
].map((s) => Object.freeze(s)));
