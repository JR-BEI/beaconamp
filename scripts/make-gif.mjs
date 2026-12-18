#!/usr/bin/env node
// Records docs/beaconamp.gif (~12 s) from the static build in headless Chromium: a file playing
// with the docked visualizer, the visualizer picker (VU meters), a skin switch, then real MilkDrop
// presets (Butterchurn) at full size.
// Needs `npm run build:static` first. Frames: Playwright screenshots → pngjs → gifenc.
//   npm run make-gif [-- --width 880 --height 640 --fps 7]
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
const W = arg('width', 880), H = arg('height', 640), FPS = arg('fps', 7);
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
// SwiftShader gives headless Chromium the WebGL that Butterchurn needs.
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })).newPage();
await page.addInitScript(() => { try { localStorage.setItem('beacon.skin', 'archiver-night'); } catch {} });
await page.goto(`http://127.0.0.1:${PORT}/beaconamp/`, { waitUntil: 'networkidle' });
await page.setInputFiles('[data-amp-eject-input]', wav);
await page.waitForFunction(() => window.__beaconamp?.state === 'playing');
// Load Butterchurn once off camera, so the later switch to it is instant.
const ampEngine = (fn, arg) => page.evaluate(([f, a]) => window[Symbol.for('beaconamp.engine')][f](a), [fn, arg]);
await ampEngine('setBigVis', 'butterchurn');
await page.waitForSelector('[data-amp-vis-dock] canvas[data-bc-state="running"]', { timeout: 60000 });
// Under SwiftShader the first screenshot of a new view pays a one-off cost (~6 s for the picker),
// so open the picker and the full-size view once off camera too.
await page.screenshot({ timeout: 120000 });
await page.click('[data-amp="big-vis"]');
await page.waitForSelector('[data-amp-bigvis]');
await page.screenshot({ timeout: 120000 });
await page.keyboard.press('Escape');
await page.waitForSelector('[data-amp-bigvis]', { state: 'detached' });
await ampEngine('setBigVis', 'milkdrop');
await page.click('[data-amp="vis-picker"]');
await page.waitForFunction(() => document.querySelectorAll('[data-thumb]').length >= 22, null, { timeout: 60000 });
await page.screenshot({ timeout: 120000 });
await page.keyboard.press('Escape');
await page.waitForSelector('[data-amp-vis-picker]', { state: 'detached' });
await page.waitForTimeout(1200);

// The script: [seconds from start, action].
const steps = [
  [1.6, () => page.click('[data-amp="vis-picker"]')],
  [3.2, () => page.click('[data-amp-pick="vu"]')],
  [4.6, () => page.selectOption('select[data-amp-skin]', 'classic-chrome')],
  [6.0, async () => { await ampEngine('setBigVis', 'butterchurn'); await page.click('[data-amp="big-vis"]'); }],
];
const frames = [];
const t0 = Date.now();
const dur = 12; // MilkDrop presets build up from black, so the full-size view gets ~6 s
let next = 0;
// Paced by frame count, not the clock: a slow screenshot (a busy machine, SwiftShader's first
// frame of a new view) then costs a small jump in the animation, never a frozen frame.
while (frames.length < dur * FPS) {
  const t = frames.length / FPS;
  while (next < steps.length && steps[next][0] <= t) { await steps[next][1](); next += 1; }
  const shot = await page.screenshot({ type: 'png', timeout: 120000 }); // a busy machine is slow, not broken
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
  gif.writeFrame(index, width, height, { palette, delay: Math.round(1000 / FPS) });
});
gif.finish();
const bytes = gif.bytes();
writeFileSync(OUT, bytes);
const gaps = frames.slice(1).map((f, i) => f.at - frames[i].at);
console.log(`make-gif: longest real gap between screenshots ${Math.max(0, ...gaps)} ms`);
const slow = gaps.map((g, i) => [((frames[i].at - t0) / 1000).toFixed(1), g]).filter(([, g]) => g > 400);
if (slow.length) console.log(`make-gif: gaps over 400 ms at ${slow.map(([s, g]) => `${s}s (${g} ms)`).join(', ')}`);
console.log(`make-gif: ${frames.length} frames, ${(bytes.length / 1048576).toFixed(2)} MB → ${OUT}`);
if (bytes.length > 8 * 1048576) { console.error('make-gif: over 8 MB; try --fps 6 or a smaller --width'); process.exit(1); }
