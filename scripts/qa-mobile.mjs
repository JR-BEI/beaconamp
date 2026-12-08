#!/usr/bin/env node
// Phone checks against the static build (out/, served under /beaconamp), in Playwright's
// emulated iPhone 15 (WebKit) and Pixel 7 (Chromium):
//   - the page fits the screen (no sideways scroll) and the controls are big enough to tap
//   - a tap on the big Play starts the opening station with the real visualizer
//   - every starter station plays, and with the real visualizer (warn only: network). Safari
//     refuses a CORS redirect without CORS headers, so a station can play in Chrome and still
//     lose its visualizer in Safari; only a real play in each engine shows that.
//   - a local file plays with the real visualizer
//   - background play: when the page hides, playback moves to the plain element and keeps
//     playing; when it shows again, it moves back to the real visualizer
// Emulation is not a phone: it can't lock a screen, so "hidden" is simulated by overriding
// document.visibilityState and firing visibilitychange. Check a real phone before trusting it.
//   node scripts/qa-mobile.mjs [--url https://…/beaconamp/]   (default: serve out/ locally)
// Screenshots: qa-out/mobile-<device>-*.png. Needs `npm run build:static` first (unless --url).
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { writeWav } from './wav-fixture.mjs';

const OUT = 'qa-out';
const PORT = 3080;
const urlArg = process.argv.indexOf('--url');
let url = urlArg > 0 ? process.argv[urlArg + 1] : '';
mkdirSync(OUT, { recursive: true });
const wav = writeWav(join(OUT, 'mobile-fixture.wav'), { seconds: 30 });

let srv = null;
if (!url) {
  const root = join(process.cwd(), 'out');
  if (!existsSync(join(root, 'index.html'))) { console.error('qa-mobile: run `npm run build:static` first'); process.exit(1); }
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff' };
  srv = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/beaconamp/, '') || '/';
    if (p.includes('..')) { res.writeHead(400); return res.end(); }
    let f = join(root, p);
    if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
    if (!existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' });
    res.end(readFileSync(f));
  });
  await new Promise((r) => srv.listen(PORT, '127.0.0.1', r));
  url = `http://127.0.0.1:${PORT}/beaconamp/`;
}

let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };
const warn = (m) => console.log(`WARN  ${m}`);
const amp = (page) => page.evaluate(() => ({ state: window.__beaconamp?.state, via: window.__beaconamp?.via, signal: window.__beaconamp?.signal }));
const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

const RUNS = [
  { name: 'iphone', type: webkit, device: devices['iPhone 15'] },
  { name: 'pixel', type: chromium, device: devices['Pixel 7'], args: ['--autoplay-policy=no-user-gesture-required'] },
];

for (const run of RUNS) {
  console.log(`\n── ${run.name} (${run.device.viewport.width}×${run.device.viewport.height}): ${url}`);
  const browser = await run.type.launch({ args: run.args || [] });
  const page = await (await browser.newContext({ ...run.device })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-beaconamp]');
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(OUT, `mobile-${run.name}-load.png`) });
    const fit = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
    ok(fit.sw <= fit.w + 1, `${run.name}: fits the screen (page ${fit.sw}px, screen ${fit.w}px)`);
    const small = await page.evaluate(() => [...document.querySelectorAll('[data-amp="play"],[data-amp="pause"],[data-amp="stop"],[data-amp="next"],[data-amp="prev"]')]
      .map((b) => b.getBoundingClientRect()).filter((r) => r.width < 32 || r.height < 32).length);
    ok(small === 0, `${run.name}: transport buttons are at least 32 px to tap${small ? ` (${small} smaller)` : ''}`);
    ok(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), `${run.name}: reports a touch (coarse) pointer`);

    await page.tap('[data-amp="big-play"]');
    const st = await page.waitForFunction(() => window.__beaconamp?.state === 'playing', null, { timeout: 15000 }).then(() => true, () => false);
    await page.waitForTimeout(1500);
    const first = await amp(page);
    if (st && first.via === 'webaudio' && first.signal === 'live') console.log(`PASS  ${run.name}: tapping the big Play starts the station with the real visualizer (${JSON.stringify(first)})`);
    else warn(`${run.name}: the opening station ${st ? 'plays without the visualizer' : 'did not start'} (${JSON.stringify(first)}; network? run npm run check:stations)`);
    await page.tap('[data-amp="stop"]');

    const rows = page.locator('[data-amp-playlist] [data-current]');
    const n = await rows.count();
    for (let i = 0; i < n; i += 1) {
      const title = (await rows.nth(i).innerText()).split('\n').find((l) => /[a-z]/i.test(l) && !/^\d+\.?$/.test(l.trim()))?.trim() || `row ${i + 1}`;
      await rows.nth(i).dblclick();
      const on = await page.waitForFunction(() => window.__beaconamp?.state === 'playing', null, { timeout: 15000 }).then(() => true, () => false);
      await page.waitForTimeout(1500);
      const s = await amp(page);
      if (on && s.via === 'webaudio' && s.signal === 'live') console.log(`PASS  ${run.name}: station ${title}: real visualizer`);
      else warn(`${run.name}: station ${title}: ${on ? `plays without the visualizer (via ${s.via})` : 'did not play'}`);
      await page.tap('[data-amp="stop"]');
    }

    await page.setInputFiles('[data-amp-eject-input]', wav);
    await page.waitForFunction(() => window.__beaconamp?.state === 'playing', null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    let a = await amp(page);
    ok(a.via === 'webaudio' && a.signal === 'live', `${run.name}: a file plays with the real visualizer (${JSON.stringify(a)})`);
    await page.screenshot({ path: join(OUT, `mobile-${run.name}-playing.png`) });

    const posBefore = await page.evaluate(() => document.querySelector('audio')?.currentTime ?? null);
    await setHidden(page, true);
    await page.waitForTimeout(1500);
    a = await amp(page);
    ok(a.via === 'plain' && a.state === 'playing', `${run.name}: page hidden → keeps playing on the plain element (${JSON.stringify(a)})`);
    await page.waitForTimeout(1000);
    await setHidden(page, false);
    await page.waitForTimeout(1500);
    a = await amp(page);
    ok(a.via === 'webaudio' && a.state === 'playing', `${run.name}: page shown → back on the real visualizer (${JSON.stringify(a)})`);
    void posBefore;

    ok(errors.length === 0, `${run.name}: no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  } catch (e) {
    ok(false, `${run.name}: ${e?.message || e}`);
    await page.screenshot({ path: join(OUT, `mobile-${run.name}-error.png`) }).catch(() => {});
  } finally {
    await browser.close();
  }
}
srv?.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nqa-mobile: all checks passed');
process.exit(failures ? 1 : 0);
