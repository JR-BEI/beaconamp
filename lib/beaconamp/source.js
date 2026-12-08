// Where a track's audio comes from, in each build (pure).
//
// The analysed element is routed through Web Audio (createMediaElementSource). That routing is
// permanent, and a cross-origin stream without CORS played through it comes out SILENT, not just
// unanalysed. So:
//   full app:  radio plays through the same-origin relay; files from blob: URLs.
//   static:    radio plays direct with crossOrigin="anonymous". A station that sends CORS headers
//              loads and gets the real visualizer and the EQ. One that doesn't fails to load (it
//              never plays silently), and then plays on a second, plain element outside the
//              graph: audible, idle visualizer, no EQ.

export const relayUrl = (url) => `/api/beaconamp/relay?url=${encodeURIComponent(url)}`;

// The src for the analysed <audio> element.
export function mediaSrc(track, { isStatic }) {
  if (!track) return '';
  if (track.kind === 'radio') return isStatic ? track.url : relayUrl(track.url);
  return track.url;
}

// After the analysed element refuses a track: 'plain' (play it direct, outside the graph) or
// null (give up). Only radio has somewhere else to go.
export const fallbackFor = (track) => (track?.kind === 'radio' ? 'plain' : null);

// The notice shown when a station plays plain.
export const plainNotice = ({ isStatic }) => (isStatic
  ? 'This station blocks visualizers: playing it plain (EQ off)'
  : 'Playing direct: visualizer simulated, EQ off');

// Ask the station for its song titles? Only the relay can read them (ICY metadata).
export const pollsSongTitles = ({ isStatic }) => !isStatic;

// ─── background play (screen locked, app switched) ───────────────────────────
// iOS suspends Web Audio when the page is hidden, so anything playing through the analysed
// element goes quiet on lock. A plain <audio> element keeps playing (with lock-screen controls
// from Media Session). On touch devices the engine therefore hands playback to the plain element
// when the page hides, and back to the analysed one (real visualizer) when it shows again.
// Desktop browsers keep Web Audio running in background tabs, so they never hand off.

// What to do when visibility changes or a track starts: 'to-plain' | 'to-graph' | null.
export function handoffPlan({ touch, hidden, state, via, kind, handedOff }) {
  if (!touch || (kind !== 'radio' && kind !== 'file')) return null;
  if (hidden && state === 'playing' && via === 'webaudio') return 'to-plain';
  if (!hidden && handedOff && via === 'plain') return 'to-graph';
  return null;
}

// While the page is hidden on a touch device, new tracks (lock-screen next/prev) start on the
// plain element straight away.
export const startsPlain = ({ touch, hidden }) => !!touch && !!hidden;

// The plain element plays the station's own URL (no CORS needed) or the file's blob: URL.
export const plainSrc = (track) => (track && (track.kind === 'radio' || track.kind === 'file') ? track.url : '');

// A 0.1 s silent WAV as a data: URI. Playing it once inside a tap "unlocks" the plain element on
// iOS, so a later background handoff may start it without a tap.
export function silentWavUri() {
  const rate = 8000, n = 800;
  const b = new Uint8Array(44 + n * 2);
  const v = new DataView(b.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  let bin = '';
  for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
  return `data:audio/wav;base64,${btoa(bin)}`;
}
