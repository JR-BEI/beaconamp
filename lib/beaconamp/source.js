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
