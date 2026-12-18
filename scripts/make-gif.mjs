#!/usr/bin/env node
// Records docs/beaconamp.gif (~8 s) from the static build in headless Chromium: a file playing
// with the docked visualizer, a skin switch, then the full-size view through a few kinds.
// Needs `npm run build:static` first. Frames: Playwright screenshots → pngjs → gifenc.
//   node scripts/make-gif.mjs [--width 880] [--height 640] [--fps 9]
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { chromium } from 'playwright';
import pngjs from 'pngjs';
import gifenc from 'gifenc';
import { writeWav } from './wav-fixture.mjs';

const { PNG } = pngjs;
const { GIFEncoder, quantize, applyPalette } = gifenc;
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const W = arg('width', 880), H = arg('height', 640), FPS = arg('fps', 9);
const OUT = 'docs/beaconamp.gif';
const PORT = 3079;
const ROOT = join(process.cwd(), 'out');
if (!existsSync(join(ROOT, 'index.html'))) { console.error('make-gif: run `npm run build:static` first'); process.exit(1); }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/beaconamp/, '') || '/';
  if (p.includes('..')) { res.writeHead(400); return res.end(); }
  let f = join(ROOT, p);
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
  if (!existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' });
  res.end(readFileSync(f));
});
await new Promise((r) => srv.listen(PORT, '127.0.0.1', r));

mkdirSync('qa-out', { recursive: true });
const wav = writeWav('qa-out/Test tone 120 BPM.wav', { seconds: 20 });
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })).newPage();
await page.addInitScript(() => { try { localStorage.setItem('beacon.skin', 'archiver-night'); } catch {} });
await page.goto(`http://127.0.0.1:${PORT}/beaconamp/`, { waitUntil: 'networkidle' });
await page.setInputFiles('[data-amp-eject-input]', wav);
await page.waitForFunction(() => window.__beaconamp?.state === 'playing');
await page.waitForTimeout(1200);

// The script: [seconds from start, action].
const steps = [
  [2.4, () => page.selectOption('select[data-amp-skin]', 'classic-chrome')],
  [4.0, () => page.click('[data-amp="big-vis"]')],
  [5.6, () => page.keyboard.press('ArrowRight')],
  [7.0, () => page.keyboard.press('ArrowRight')],
];
const frames = [];
const t0 = Date.now();
const dur = 8.4;
let next = 0;
while ((Date.now() - t0) / 1000 < dur) {
  const t = (Date.now() - t0) / 1000;
  while (next < steps.length && steps[next][0] <= t) { await steps[next][1](); next += 1; }
  const shot = await page.screenshot({ type: 'png' });
  frames.push({ at: Date.now(), png: shot });
  const wait = t0 + frames.length * (1000 / FPS) - Date.now();
  if (wait > 0) await page.waitForTimeout(wait);
}
await browser.close();
srv.close();

const gif = GIFEncoder();
frames.forEach((f, i) => {
  const { data, width, height } = PNG.sync.read(f.png);
  const palette = quantize(data, 256, { format: 'rgb565' });
  const index = applyPalette(data, palette, 'rgb565');
  const delay = i + 1 < frames.length ? frames[i + 1].at - f.at : 1000 / FPS;
  gif.writeFrame(index, width, height, { palette, delay: Math.round(delay) });
});
gif.finish();
const bytes = gif.bytes();
writeFileSync(OUT, bytes);
console.log(`make-gif: ${frames.length} frames, ${(bytes.length / 1048576).toFixed(2)} MB → ${OUT}`);
if (bytes.length > 8 * 1048576) { console.error('make-gif: over 8 MB; try --fps 7 or a smaller --width'); process.exit(1); }
