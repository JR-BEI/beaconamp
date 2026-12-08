// Stations for the static demo: each one sends `Access-Control-Allow-Origin: *`, so a page on
// another origin can read its samples and the visualizer is real. The first is the demo's opening
// station. `node scripts/check-demo-stations.mjs` re-checks them (--all also tries the spares).
export const DEMO_STATIONS = Object.freeze([
  { kind: 'radio', title: 'SomaFM · Groove Salad', url: 'https://ice4.somafm.com/groovesalad-128-mp3', bitrate: 128, tags: 'ambient, downtempo' },
  { kind: 'radio', title: 'SomaFM · Secret Agent', url: 'https://ice4.somafm.com/secretagent-128-mp3', bitrate: 128, tags: 'lounge, spy jazz' },
  { kind: 'radio', title: 'Radio Paradise · Main Mix', url: 'https://stream.radioparadise.com/mp3-192', bitrate: 192, tags: 'eclectic, rock' },
  { kind: 'radio', title: 'KEXP 90.3 Seattle', url: 'https://kexp-mp3-128.streamguys1.com/kexp128.mp3', bitrate: 128, tags: 'indie, alternative' },
  { kind: 'radio', title: 'WWOZ 90.7 New Orleans', url: 'https://wwoz-sc.streamguys1.com/wwoz-hi.mp3', bitrate: 128, tags: 'jazz, blues, funk' },
  { kind: 'radio', title: 'FIP (Radio France)', url: 'https://icecast.radiofrance.fr/fip-midfi.mp3', bitrate: 128, tags: 'eclectic, french' },
].map((s) => Object.freeze(s)));
