// Fixed data for BeaconAmp: starter stations, EQ bands and presets, genre chips, the storage key.

import { DEMO_STATIONS } from './demo-stations';

export const STORAGE_KEY = 'beacon.amp.v1';

// Starter stations: the demo stations, every one CORS-friendly so the static build's visualizer
// is real too. The playlist starts with them.
export const PICKS = DEMO_STATIONS;

// lowshelf, 8 × peaking (Q 1.1), highshelf.
export const EQ_BANDS = Object.freeze([60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000]);
export const EQ_MIN = -12;
export const EQ_MAX = 12;

export const EQ_PRESETS = Object.freeze({
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Rock: [5, 4, -3, -5, -2, 2, 5, 6, 6, 6],
  Pop: [-1, 2, 4, 5, 3, 0, -1, -1, -1, -1],
  Jazz: [3, 2, 0, 2, -2, -2, 0, 2, 3, 4],
  Classical: [0, 0, 0, 0, 0, 0, -4, -4, -4, -6],
  'Bass boost': [7, 6, 4, 2, 0, 0, 0, 0, 0, 0],
  Vocal: [-3, -2, 0, 3, 5, 5, 3, 1, 0, -2],
  'Late night': [-4, -2, 0, 1, 2, 2, 1, -2, -4, -6],
  Loudness: [6, 4, 0, 0, -2, 0, -1, 2, 5, 4],
});

export const GENRES = Object.freeze(['ambient', 'jazz', 'lofi', 'classical', 'rock', 'indie', 'electronic', 'hip hop', 'soul', '80s', 'country', 'blues', 'reggae', 'metal', 'news', 'talk', 'sports']);

export const AUDIO_EXT = /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus|aiff?|webm)$/i;
