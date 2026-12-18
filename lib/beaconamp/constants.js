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

// The classic preset names Winamp users know, with curves we drew ourselves, plus a
// few of our own. Bands: 60 170 310 600 1K 3K 6K 12K 14K 16K, in dB.
export const EQ_PRESETS = Object.freeze({
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Classical: [0, 0, 0, 0, 0, 0, -4, -4, -4, -6],
  Club: [0, 0, 4, 3, 3, 3, 2, 0, 0, 0],
  Dance: [6, 4, 1, 0, 0, -3, -4, -4, 0, 0],
  'Full Bass': [7, 7, 5, 2, 0, -2, -4, -6, -6, -6],
  'Full Bass & Treble': [5, 4, 0, -4, -3, 1, 5, 7, 8, 8],
  'Full Treble': [-6, -6, -6, -2, 1, 6, 9, 9, 9, 10],
  'Laptop / Headphones': [3, 7, 3, -2, -1, 1, 3, 6, 8, 9],
  'Large Hall': [6, 6, 3, 3, 0, -3, -3, -3, 0, 0],
  Live: [-3, 0, 2, 3, 3, 3, 2, 1, 1, 1],
  Party: [5, 5, 0, 0, 0, 0, 0, 0, 5, 5],
  Pop: [-1, 2, 4, 5, 3, 0, -1, -1, -1, -1],
  Reggae: [0, 0, -1, -4, 0, 4, 4, 0, 0, 0],
  Rock: [5, 4, -3, -5, -2, 2, 5, 6, 6, 6],
  Ska: [-2, -3, -3, -1, 2, 3, 5, 5, 6, 5],
  Soft: [3, 1, -1, -2, -1, 2, 5, 6, 7, 8],
  'Soft Rock': [3, 2, 1, -1, -2, -1, 1, 3, 5, 7],
  Techno: [5, 4, 0, -3, -3, 0, 5, 6, 6, 5],
  Jazz: [3, 2, 0, 2, -2, -2, 0, 2, 3, 4],
  Vocal: [-3, -2, 0, 3, 5, 5, 3, 1, 0, -2],
  'Late night': [-4, -2, 0, 1, 2, 2, 1, -2, -4, -6],
});

export const GENRES = Object.freeze(['ambient', 'jazz', 'lofi', 'classical', 'rock', 'indie', 'electronic', 'hip hop', 'soul', '80s', 'country', 'blues', 'reggae', 'metal', 'news', 'talk', 'sports']);

export const AUDIO_EXT = /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus|aiff?|webm)$/i;
