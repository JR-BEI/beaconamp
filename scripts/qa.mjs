#!/usr/bin/env node
// End-to-end check of both builds in headless Chromium (Playwright).
//
//   npm run qa                 build both, check both
//   npm run qa -- --no-build   check what's already built (.next for full, out/ for static)
//   npm run qa -- full|static  check one build only
//
// For each build: load a generated WAV through the file input, assert the docked visualizer runs
// on the audio (data-wallpaper-signal="audio") and that two canvas snapshots 500 ms apart differ;
// switch three skins and screenshot each; open the full-size visualizer and cycle three kinds,
// screenshotting each. Then a demo station: it only warns (it needs the network).
// Writes qa-out/<build>-*.png. Exit 1 on any failed assertion.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { chromium } from 'playwright';
import { writeWav } from './wav-fixture.mjs';

const OUT = 'qa-out';
const FULL_PORT = 3077;
const STATIC_PORT = 3078;
const BASE = '/beaconamp';
const SKINS = ['archiver-night', 'classic-chrome', 'daylight'];
const args = process.argv.slice(2);
const noBuild = args.includes('--no-build');
const only = args.find((a) => a === 'full' || a === 'static');
const builds = only ? [only] : ['static', 'full']; // static first: the full build's .next then stays

mkdirSync(OUT, { recursive: true });
const wav = join(OUT, 'fixture.wav');
writeWav(wav, { seconds: 12 });

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures += 1; };
const warn = (msg) => console.log(`WARN  ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function run(cmd, cmdArgs) {
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit', env: process.env });
  if (r.status !== 0) { console.error(`${cmd} ${cmdArgs.join(' ')} failed`); process.exit(1); }
}

async function waitFor(url, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.ok) return true; } catch {}
    await sleep(300);
  }
  return false;
}

// out/ served under /beaconamp, as GitHub Pages will.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
function staticServer() {
  const root = join(process.cwd(), 'out');
  return createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!path.startsWith(BASE)) { res.writeHead(404); return res.end(); }
    let rel = normalize(path.slice(BASE.length) || '/');
    if (rel.includes('..')) { res.writeHead(400); return res.end(); }
    let file = join(root, rel);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
}

async function check(build, url) {
  console.log(`\n── ${build} build: ${url}`);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await (await browser.newContext({ viewport: { width: 1180, height: 860 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-beaconamp]');
    ok(await page.locator('[data-amp="big-play"]').count() === 1, `${build}: a big Play waits on first load (nothing auto-plays)`);
    ok(await page.evaluate(() => window.__beaconamp?.state) === 'stopped', `${build}: nothing plays before the visitor asks`);

    // A local file: the real visualizer in either build.
    await page.setInputFiles('[data-amp-eject-input]', wav);
    await page.waitForFunction(() => window.__beaconamp?.state === 'playing', null, { timeout: 15000 });
    const dock = '[data-amp-vis-dock] canvas[data-live-wallpaper]';
    const audio = await page.waitForSelector(`${dock}[data-wallpaper-signal="audio"]`, { timeout: 10000 }).then(() => true, () => false);
    ok(audio, `${build}: docked visualizer runs on the audio (signal=audio)`);
    ok(await page.evaluate(() => window.__beaconamp.signal) === 'live', `${build}: the engine reads a live FFT`);
    const snap = () => page.evaluate((sel) => document.querySelector(sel)?.toDataURL() || '', dock);
    const a = await snap(); await sleep(500); const b = await snap();
    ok(a.length > 1000 && a !== b, `${build}: two canvas snapshots 500 ms apart differ`);

    for (const id of SKINS) {
      await page.selectOption('[data-amp-skin]', id);
      await page.waitForFunction((v) => document.documentElement.getAttribute('data-skin') === v, id);
      await sleep(600);
      await page.screenshot({ path: join(OUT, `${build}-skin-${id}.png`) });
      ok(true, `${build}: skin ${id} screenshot`);
    }

    await page.click('[data-amp="big-vis"]');
    await page.waitForSelector('[data-amp-bigvis]');
    for (let i = 0; i < 3; i++) {
      if (i) await page.keyboard.press('ArrowRight');
      await sleep(900);
      const kind = await page.getAttribute('[data-amp-bigvis]', 'data-kind');
      const sig = await page.getAttribute('[data-amp-bigvis] canvas[data-live-wallpaper]', 'data-wallpaper-signal');
      await page.screenshot({ path: join(OUT, `${build}-vis-${kind}.png`) });
      ok(sig === 'audio', `${build}: full-size ${kind} runs on the audio`);
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-amp-bigvis]', { state: 'detached' });

    // A station (network): warn only. SomaFM refuses headless browsers (403), so this plays the
    // first demo station from another network; real browsers play SomaFM fine.
    await page.click('[data-amp="stop"]');
    await page.locator('[data-amp-playlist] [data-current]').filter({ hasNotText: 'SomaFM' }).first().dblclick();
    const played = await page.waitForFunction(() => window.__beaconamp?.state === 'playing', null, { timeout: 20000 }).then(() => true, () => false);
    if (!played) warn(`${build}: a demo station did not start within 20 s (network?)`);
    else {
      await sleep(2500);
      const sig = await page.evaluate(() => window.__beaconamp.signal);
      (sig === 'live' ? (m) => console.log(`PASS  ${m}`) : warn)(`${build}: demo station plays, signal=${sig}`);
    }
    ok(errors.length === 0, `${build}: no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  } catch (e) {
    ok(false, `${build}: ${e?.message || e}`);
    await page.screenshot({ path: join(OUT, `${build}-error.png`) }).catch(() => {});
  } finally {
    await browser.close();
  }
}

for (const build of builds) {
  if (build === 'static') {
    if (!noBuild) run('npm', ['run', 'build:static']);
    const srv = staticServer();
    await new Promise((r) => srv.listen(STATIC_PORT, '127.0.0.1', r));
    await check('static', `http://127.0.0.1:${STATIC_PORT}${BASE}/`);
    srv.close();
  } else {
    if (!noBuild) run('npm', ['run', 'build']);
    const srv = spawn('npx', ['next', 'start', '-H', '127.0.0.1', '-p', String(FULL_PORT)], { stdio: 'ignore', env: process.env });
    try {
      if (!(await waitFor(`http://127.0.0.1:${FULL_PORT}/`))) { ok(false, `full: next start did not answer on :${FULL_PORT}`); continue; }
      await check('full', `http://127.0.0.1:${FULL_PORT}/`);
    } finally {
      srv.kill();
    }
  }
}

writeFileSync(join(OUT, 'result.txt'), failures ? `${failures} failed\n` : 'all passed\n');
console.log(failures ? `\n${failures} check(s) failed` : '\nqa: all checks passed');
process.exit(failures ? 1 : 0);
