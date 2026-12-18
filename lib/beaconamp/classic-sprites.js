// Classic mode's sprite map and layout: where each
// piece of a classic skin's main window sits in its bitmaps, and where it goes in the 275×116
// window. Coordinates are from Webamp (packages/webamp/js/skinSprites.ts and css/main-window.css),
// used under its MIT licence:
//
//   The MIT License (MIT) — Copyright (c) 2015 Jordan Eldredge
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software
//   and associated documentation files (the "Software"), to deal in the Software without
//   restriction, including without limitation the rights to use, copy, modify, merge, publish,
//   distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
//   Software is furnished to do so, subject to the following conditions: The above copyright
//   notice and this permission notice shall be included in all copies or substantial portions of
//   the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
//   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
//   PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
//   LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
//   OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
//   IN THE SOFTWARE.
//
// The drawing and behaviour (components/beaconamp/ClassicMain.js) are ours.

export const MAIN_W = 275;
export const MAIN_H = 116;

// The bitmaps a classic main window needs, by the base name inside the .wsz.
// numbers: nums_ex.bmp wins when present (it has a real minus sign); balance falls back to volume.
export const SHEETS = ['main', 'cbuttons', 'titlebar', 'numbers', 'nums_ex', 'text', 'posbar', 'volume', 'balance', 'shufrep', 'monoster', 'playpaus', 'eqmain', 'eq_ex', 'pledit'];

// [sheet, x, y, w, h] in the sheet's own pixels.
export const SPRITES = {
  bg: ['main', 0, 0, 275, 116],
  title: ['titlebar', 27, 15, 275, 14],
  titleOn: ['titlebar', 27, 0, 275, 14],
  shadeBg: ['titlebar', 27, 42, 275, 14],
  shadeBgOn: ['titlebar', 27, 29, 275, 14],
  optBtn: ['titlebar', 0, 0, 9, 9], optBtnDown: ['titlebar', 0, 9, 9, 9],
  minBtn: ['titlebar', 9, 0, 9, 9], minBtnDown: ['titlebar', 9, 9, 9, 9],
  shadeBtn: ['titlebar', 0, 18, 9, 9], shadeBtnDown: ['titlebar', 9, 18, 9, 9],
  unshadeBtn: ['titlebar', 0, 27, 9, 9], unshadeBtnDown: ['titlebar', 9, 27, 9, 9],
  closeBtn: ['titlebar', 18, 0, 9, 9], closeBtnDown: ['titlebar', 18, 9, 9, 9],
  clutter: ['titlebar', 304, 0, 8, 43],
  clutterO: ['titlebar', 304, 47, 8, 8], clutterA: ['titlebar', 312, 55, 8, 7], clutterI: ['titlebar', 320, 62, 8, 7],
  clutterD: ['titlebar', 328, 69, 8, 8], clutterV: ['titlebar', 336, 77, 8, 7],
  prev: ['cbuttons', 0, 0, 23, 18], prevDown: ['cbuttons', 0, 18, 23, 18],
  play: ['cbuttons', 23, 0, 23, 18], playDown: ['cbuttons', 23, 18, 23, 18],
  pause: ['cbuttons', 46, 0, 23, 18], pauseDown: ['cbuttons', 46, 18, 23, 18],
  stop: ['cbuttons', 69, 0, 23, 18], stopDown: ['cbuttons', 69, 18, 23, 18],
  next: ['cbuttons', 92, 0, 22, 18], nextDown: ['cbuttons', 92, 18, 22, 18],
  eject: ['cbuttons', 114, 0, 22, 16], ejectDown: ['cbuttons', 114, 16, 22, 16],
  stereo: ['monoster', 0, 12, 29, 12], stereoOn: ['monoster', 0, 0, 29, 12],
  mono: ['monoster', 29, 12, 27, 12], monoOn: ['monoster', 29, 0, 27, 12],
  playing: ['playpaus', 0, 0, 9, 9], paused: ['playpaus', 9, 0, 9, 9], stopped: ['playpaus', 18, 0, 9, 9],
  shadePos: ['titlebar', 0, 36, 17, 7], shadeThumb: ['titlebar', 20, 36, 3, 7],
  posBg: ['posbar', 0, 0, 248, 10], posThumb: ['posbar', 248, 0, 29, 10], posThumbDown: ['posbar', 278, 0, 29, 10],
  volThumb: ['volume', 15, 422, 14, 11], volThumbDown: ['volume', 0, 422, 14, 11],
  balThumb: ['balance', 15, 422, 14, 11], balThumbDown: ['balance', 0, 422, 14, 11],
  shuffle: ['shufrep', 28, 0, 47, 15], shuffleDown: ['shufrep', 28, 15, 47, 15],
  shuffleOn: ['shufrep', 28, 30, 47, 15], shuffleOnDown: ['shufrep', 28, 45, 47, 15],
  repeat: ['shufrep', 0, 0, 28, 15], repeatDown: ['shufrep', 0, 15, 28, 15],
  repeatOn: ['shufrep', 0, 30, 28, 15], repeatOnDown: ['shufrep', 0, 45, 28, 15],
  eq: ['shufrep', 0, 61, 23, 12], eqOn: ['shufrep', 0, 73, 23, 12],
  pl: ['shufrep', 23, 61, 23, 12], plOn: ['shufrep', 23, 73, 23, 12],
};

// Where things go in the window: [x, y, w, h].
export const LAYOUT = {
  title: [0, 0, 275, 14],
  optBtn: [6, 3, 9, 9], minBtn: [244, 3, 9, 9], shadeBtn: [254, 3, 9, 9], closeBtn: [264, 3, 9, 9],
  clutter: [10, 22, 8, 43],
  clutterO: [10, 25, 8, 8], clutterA: [10, 33, 8, 7], clutterI: [10, 40, 8, 7], clutterD: [10, 47, 8, 8], clutterV: [10, 55, 8, 7],
  playState: [26, 28, 9, 9],
  time: [39, 26, 59, 13],
  vis: [24, 43, 76, 16],
  marquee: [111, 27, 154, 6],
  kbps: [111, 43, 15, 6],
  khz: [156, 43, 10, 6],
  mono: [212, 41, 27, 12], stereo: [239, 41, 29, 12],
  volume: [107, 57, 68, 13],
  balance: [177, 57, 38, 13],
  eq: [219, 58, 23, 12], pl: [242, 58, 23, 12],
  position: [16, 72, 248, 10],
  shadeTime: [127, 4, 25, 6], shadePos: [226, 4, 17, 7],
  prev: [16, 88, 23, 18], play: [39, 88, 23, 18], pause: [62, 88, 23, 18], stop: [85, 88, 23, 18], next: [108, 88, 22, 18],
  eject: [136, 89, 22, 16],
  shuffle: [164, 89, 47, 15], repeat: [210, 89, 28, 15],
};
// Digit offsets inside LAYOUT.time; the minus sign sits at (-1, 6).
export const TIME_DIGIT_X = [9, 21, 39, 51];

// ─── text.bmp: 5×6 cells, rows of letters / digits+punctuation / extras ──────
export const CHAR_W = 5;
export const CHAR_H = 6;
const FONT_ROWS = [
  'abcdefghijklmnopqrstuvwxyz"@',
  '0123456789…' + '.:()-\'!_+\\/[]^&%,=$#',
  'ÅÖÄ?*',
];
const FONT = new Map();
FONT_ROWS.forEach((row, r) => [...row].forEach((ch, c) => FONT.set(ch, [c * CHAR_W, r * CHAR_H])));
FONT.set(' ', [30 * CHAR_W, 0]);
for (const [a, b] of [['<', '['], ['>', ']'], ['{', '['], ['}', ']']]) FONT.set(a, FONT.get(b));

// One character → its [x, y] in text.bmp (unknown characters are a space).
export function glyphAt(ch) {
  return FONT.get(String(ch).toLowerCase()) || FONT.get(' ');
}

// ─── the moving parts ────────────────────────────────────────────────────────
// volume.bmp: 28 frames, 15px apart; frame from the level (0..1).
export function volumeOffset(v) {
  const sprite = Math.round(Math.max(0, Math.min(1, v)) * 28);
  return Math.max(0, sprite - 1) * 15;
}
// balance.bmp: 28 frames by how far off centre (-1..1); the sheet's frames start at x = 9.
export function balanceOffset(b) {
  return Math.floor(Math.min(1, Math.abs(b)) * 27) * 15;
}
export const BALANCE_SRC_X = 9;
// Thumb travel: volume 0..51 (a 65px track, 14px thumb), balance 0..24, position 0..219.
export const thumbX = (fraction, track, thumb) => Math.round(Math.max(0, Math.min(1, fraction)) * (track - thumb));

// mm:ss digits for the LCD (minutes cap at 99). remaining → a minus sign in front.
export function timeDigits(sec) {
  const t = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.min(99, Math.floor(t / 60)), s = t % 60;
  return [Math.floor(m / 10), m % 10, Math.floor(s / 10), s % 10];
}

// The marquee: 31 characters fit; longer text loops with a separator, one character a step.
export const MARQUEE_CHARS = 31;
export const MARQUEE_STEP_MS = 220;
export const MARQUEE_SEP = '  ***  ';
export function marqueeWindow(text, step) {
  const t = String(text || '');
  if (t.length < MARQUEE_CHARS) return t.padEnd(MARQUEE_CHARS, ' ');
  const loop = t + MARQUEE_SEP;
  const i = ((step % loop.length) + loop.length) % loop.length;
  return (loop + loop).slice(i, i + MARQUEE_CHARS);
}

// Winamp's title line: "3. Artist - Title (3:45)".
export function marqueeTitle(index, title, dur) {
  const n = index >= 0 ? `${index + 1}. ` : '';
  const d = Number.isFinite(dur) && dur > 0 ? ` (${Math.floor(dur / 60)}:${String(Math.floor(dur % 60)).padStart(2, '0')})` : '';
  return `${n}${title || ''}${d}`;
}

// The 76×16 spectrum: 19 bars of 3px with a 1px gap. A bar's pixel row y (0 = top) takes
// viscolor line 2 + y; peaks take line 23; the background line 0 with line 1's dots.
export const VIS_BARS = 19;
export const visRowColor = (y) => 2 + Math.max(0, Math.min(15, y));

// ─── Classic EQ and playlist windows ──────────────────────
// Sources, same licence as above: skinSprites.ts (EQMAIN, EQ_EX, PLEDIT), css/equalizer-window.css,
// css/playlist-window.css, EqualizerWindow/Band.tsx (band frames), EqGraph.tsx (the curve).
Object.assign(SPRITES, {
  eqBg: ['eqmain', 0, 0, 275, 116],
  eqTitle: ['eqmain', 0, 149, 275, 14], eqTitleOn: ['eqmain', 0, 134, 275, 14],
  eqThumb: ['eqmain', 0, 164, 11, 11], eqThumbOn: ['eqmain', 0, 176, 11, 11],
  eqCloseBtn: ['eqmain', 0, 116, 9, 9], eqCloseBtnDown: ['eqmain', 0, 125, 9, 9],
  eqShadeBtnDown: ['eqmain', 254, 152, 9, 9],
  eqOn: ['eqmain', 10, 119, 26, 12], eqOnDown: ['eqmain', 128, 119, 26, 12],
  eqOnSel: ['eqmain', 69, 119, 26, 12], eqOnSelDown: ['eqmain', 187, 119, 26, 12],
  eqAuto: ['eqmain', 36, 119, 32, 12], eqAutoDown: ['eqmain', 154, 119, 32, 12],
  eqAutoSel: ['eqmain', 95, 119, 32, 12], eqAutoSelDown: ['eqmain', 213, 119, 32, 12],
  eqGraphBg: ['eqmain', 0, 294, 113, 19], eqGraphColors: ['eqmain', 115, 294, 1, 19], eqPreampLine: ['eqmain', 0, 314, 113, 1],
  eqPresets: ['eqmain', 224, 164, 44, 12], eqPresetsDown: ['eqmain', 224, 176, 44, 12],
  eqShadeBg: ['eq_ex', 0, 15, 275, 14], eqShadeBgOn: ['eq_ex', 0, 0, 275, 14],
  eqShadeUnshadeDown: ['eq_ex', 1, 38, 9, 9], eqShadeCloseBtn: ['eq_ex', 11, 38, 9, 9], eqShadeCloseBtnDown: ['eq_ex', 11, 47, 9, 9],
  eqShadeVolThumb: ['eq_ex', 4, 30, 3, 7], eqShadeBalThumb: ['eq_ex', 14, 30, 3, 7],
  plTopTile: ['pledit', 127, 21, 25, 20], plTopTileOn: ['pledit', 127, 0, 25, 20],
  plTopLeft: ['pledit', 0, 21, 25, 20], plTopLeftOn: ['pledit', 0, 0, 25, 20],
  plTitle: ['pledit', 26, 21, 100, 20], plTitleOn: ['pledit', 26, 0, 100, 20],
  plTopRight: ['pledit', 153, 21, 25, 20], plTopRightOn: ['pledit', 153, 0, 25, 20],
  plLeft: ['pledit', 0, 42, 12, 29], plRight: ['pledit', 31, 42, 20, 29],
  plBottomTile: ['pledit', 179, 0, 25, 38], plBottomLeft: ['pledit', 0, 72, 125, 38], plBottomRight: ['pledit', 126, 72, 150, 38],
  plVisBg: ['pledit', 205, 0, 75, 38],
  plShadeBg: ['pledit', 72, 57, 25, 14], plShadeLeft: ['pledit', 72, 42, 25, 14],
  plShadeRight: ['pledit', 99, 57, 50, 14], plShadeRightOn: ['pledit', 99, 42, 50, 14],
  plHandle: ['pledit', 52, 53, 8, 18], plHandleOn: ['pledit', 61, 53, 8, 18],
  plCloseBtnDown: ['pledit', 52, 42, 9, 9], plShadeBtnDown: ['pledit', 62, 42, 9, 9], plExpandBtnDown: ['pledit', 150, 42, 9, 9],
});
// The playlist's pop-up menus: [id, normal sprite x, y] in pledit.bmp (22×18 each; pressed is x + 23),
// bottom item first, as Winamp stacks them upward, and each menu's 3px side bar.
export const PL_MENUS = {
  add: { x: 14, bar: [48, 111, 54], items: [['url', 0, 111], ['dir', 0, 130], ['file', 0, 149]] },
  rem: { x: 43, bar: [100, 111, 72], items: [['misc', 54, 168], ['all', 54, 111], ['crop', 54, 130], ['sel', 54, 149]] },
  sel: { x: 72, bar: [150, 111, 54], items: [['invert', 104, 111], ['zero', 104, 130], ['all', 104, 149]] },
  misc: { x: 101, bar: [200, 111, 54], items: [['sort', 154, 111], ['info', 154, 130], ['options', 154, 149]] },
  list: { right: 22, bar: [250, 111, 54], items: [['new', 204, 111], ['save', 204, 130], ['load', 204, 149]] },
};

export const EQ_LAYOUT = {
  eqCloseBtn: [264, 3, 9, 9], eqShadeBtn: [254, 3, 9, 9],
  eqOn: [14, 18, 26, 12], eqAuto: [40, 18, 32, 12], eqPresets: [217, 18, 44, 12],
  graph: [86, 17, 113, 19],
  preamp: [21, 38, 14, 63],
  band0: [78, 38, 14, 63], // band i at x = 78 + 18i
  shadeVol: [61, 4, 97, 6], shadeBal: [164, 4, 43, 6],
};
export const bandX = (i) => 78 + 18 * i;

// A band slider's value is 0..100 (100 = top, +max dB). → { sx, sy } in eqmain.bmp for its background.
export function bandFrame(value) {
  const n = Math.round((Math.max(0, Math.min(100, value)) / 100) * 27);
  return { sx: 13 + (n % 14) * 15, sy: 164 + Math.floor(n / 14) * 65 };
}
// Thumb top inside the 63px band: 0 at +max, 51 at -max.
export const bandThumbY = (value) => Math.round((1 - Math.max(0, Math.min(100, value)) / 100) * 51);
export const dbToPercent = (db, min, max) => ((Math.max(min, Math.min(max, db)) - min) / (max - min)) * 100;
export const percentToDb = (p, min, max) => min + (Math.max(0, Math.min(100, p)) / 100) * (max - min);

// A natural cubic spline through (xs, ys), sampled at every whole x from xs[0] to the last xs.
export function splineSample(xs, ys) {
  const n = xs.length - 1;
  const h = xs.slice(1).map((x, i) => x - xs[i]);
  // Second derivatives M (natural ends: M0 = Mn = 0) by the tridiagonal (Thomas) algorithm.
  const a = new Array(n + 1).fill(0), b = new Array(n + 1).fill(1), c = new Array(n + 1).fill(0), d = new Array(n + 1).fill(0);
  for (let i = 1; i < n; i++) {
    a[i] = h[i - 1]; b[i] = 2 * (h[i - 1] + h[i]); c[i] = h[i];
    d[i] = 6 * ((ys[i + 1] - ys[i]) / h[i] - (ys[i] - ys[i - 1]) / h[i - 1]);
  }
  for (let i = 1; i <= n; i++) { const m = a[i] / b[i - 1]; b[i] -= m * c[i - 1]; d[i] -= m * d[i - 1]; }
  const M = new Array(n + 1).fill(0);
  M[n] = d[n] / b[n];
  for (let i = n - 1; i >= 0; i--) M[i] = (d[i] - c[i] * M[i + 1]) / b[i];
  M[0] = 0; M[n] = 0;
  const out = [];
  let k = 0;
  for (let x = xs[0]; x <= xs[n]; x++) {
    while (k < n - 1 && x > xs[k + 1]) k++;
    const t0 = xs[k + 1] - x, t1 = x - xs[k];
    out.push((M[k] * t0 ** 3 + M[k + 1] * t1 ** 3) / (6 * h[k]) + (ys[k] / h[k] - (M[k] * h[k]) / 6) * t0 + (ys[k + 1] / h[k] - (M[k + 1] * h[k]) / 6) * t1);
  }
  return out;
}
// The EQ graph's curve (113×19): bands every 12px from x = 2; a band at 100 sits at the top.
export function eqCurve(values) {
  const xs = values.map((_, i) => i * 12);
  const ys = values.map((v) => ((100 - Math.max(0, Math.min(100, v))) / 100) * 18);
  return splineSample(xs, ys).map((y) => Math.max(0, Math.min(18, Math.round(y))));
}

// The playlist window grows in 25×29 steps from 275×116.
export const PL_BASE = [275, 116];
export const PL_STEP = [25, 29];
export const PL_MAX_STEPS = [20, 24];
export const plSize = ([sw, sh]) => ({ w: PL_BASE[0] + sw * PL_STEP[0], h: PL_BASE[1] + sh * PL_STEP[1] });
export const cleanPlSteps = (v) => (Array.isArray(v) && v.length === 2
  ? [Math.max(0, Math.min(PL_MAX_STEPS[0], Math.round(Number(v[0]) || 0))), Math.max(0, Math.min(PL_MAX_STEPS[1], Math.round(Number(v[1]) || 0)))]
  : [0, 2]);
export const PL_TRACK_H = 13;

// "1:23/4:56:07": the selection's length / the whole list's, as the playlist's running-time box shows it.
export function runningTime(selSec, totalSec, live) {
  const f = (t) => { t = Math.floor(t); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };
  return `${f(selSec)}/${f(totalSec)}${live ? '+' : ''}`;
}
