'use client';
/* design: v2 */
// BeaconAmp's Classic mode: the 275×116 main window
// drawn pixel for pixel from an imported .wsz skin's own bitmaps, on the same engine. One canvas
// draws everything; real buttons and sliders sit over it, invisible, so it works by keyboard and
// screen reader. Sprite coordinates are Webamp's (MIT, see lib/beaconamp/classic-sprites.js); the
// drawing and behaviour are ours. Shading (title bar double-click, or the shade button) folds it to
// the 14px strip, like Modern's Ctrl+W.
import { useEffect, useId, useRef, useState } from 'react';
import { engine } from '../lib/beaconamp/use-amp';
import { saveSkin, loadSkin } from '../lib/beaconamp/skin-store';
import { extractSheets, readTextEntry } from '../lib/beaconamp/wsz';
import { parseRegion, regionFor } from '../lib/beaconamp/region';
import {
  MAIN_W, MAIN_H, SHEETS, SPRITES, LAYOUT, TIME_DIGIT_X, CHAR_W, CHAR_H, glyphAt, volumeOffset, balanceOffset,
  BALANCE_SRC_X, thumbX, timeDigits, marqueeWindow, marqueeTitle, MARQUEE_STEP_MS, visRowColor,
} from '../lib/beaconamp/classic-sprites';

const hex = (c) => `#${c.map((v) => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0')).join('')}`;
// A skin without viscolor.txt: a plain green-to-red ramp, built here rather than written as colours.
const DEFAULT_VIS = Array.from({ length: 24 }, (_, i) => {
  if (i === 0) return [0, 0, 0];
  if (i === 1) return [24, 33, 41];
  if (i >= 2 && i <= 17) { const t = (i - 2) / 15; return [Math.round(239 - t * 200), Math.round(49 + t * 160), 16]; }
  if (i <= 22) return [255 - (i - 18) * 40, 255 - (i - 18) * 40, 255 - (i - 18) * 40];
  return [150, 150, 150];
});

// Keep the .wsz for Classic mode; the panel calls this on import.
export async function keepClassicSkin(name, bytes, vis) {
  return saveSkin({ name, bytes, vis });
}

// Load the kept skin's bitmaps once Classic mode is on. → { sheets, vis } | { error } | null (loading).
export function useClassicSkin(on, name) {
  const [skin, setSkin] = useState(null);
  useEffect(() => {
    if (!on) { setSkin(null); return undefined; }
    let dead = false;
    (async () => {
      const rec = await loadSkin();
      if (!rec || (name && rec.name !== name)) { if (!dead) setSkin({ error: 'The skin file isn’t stored on this browser any more. Load the .wsz again.' }); return; }
      try {
        const raw = await extractSheets(rec.bytes, SHEETS);
        if (!raw) throw new Error('No main.bmp in that skin');
        const sheets = {};
        for (const [k, bytes] of Object.entries(raw)) {
          try { sheets[k] = await createImageBitmap(new Blob([bytes], { type: 'image/bmp' })); } catch { /* a sheet the browser can't decode is drawn as missing */ }
        }
        if (!sheets.main) throw new Error('This browser can’t read the skin’s main.bmp');
        if (!sheets.balance && sheets.volume) sheets.balance = sheets.volume;
        // region.txt (shaped windows) is optional; a broken one just leaves the windows square.
        let regions = {};
        try { regions = parseRegion(await readTextEntry(rec.bytes, 'region.txt')); } catch { regions = {}; }
        if (!dead) setSkin({ sheets, regions, vis: Array.isArray(rec.vis) && rec.vis.length >= 18 ? rec.vis : DEFAULT_VIS });
      } catch (err) {
        if (!dead) setSkin({ error: String(err?.message || err) });
      }
    })();
    return () => { dead = true; };
  }, [on, name]);
  return skin;
}

// One visualizer mode for every Classic window, as in Winamp: 0 spectrum, 1 oscilloscope, 2 off.
export const classicVis = { mode: 0 };
export const cycleClassicVis = () => { classicVis.mode = (classicVis.mode + 1) % 3; };

// The classic visualizer in a `width`×16 box at (vx, vy), in viscolor's colours: 4px per bar
// (76 → 19 bars in the main window, 72 → 18 in the playlist's). `tap` holds this box's peaks and
// buffers between frames (makeVisTap).
export function makeVisTap(width) {
  const bars = Math.floor(width / 4);
  return { bars, peaks: new Float32Array(bars), bands: new Float32Array(bars), wave: new Float32Array(width) };
}
export function drawClassicVis(g, vx, vy, width, vis, tap, playing) {
  g.fillStyle = vis[0]; g.fillRect(vx, vy, width, 16);
  g.fillStyle = vis[1];
  for (let y = 1; y < 16; y += 2) for (let x = 1; x < width; x += 2) g.fillRect(vx + x, vy + y, 1, 1);
  if (classicVis.mode === 0) {
    engine.bands(tap.bars, tap.bands);
    for (let i = 0; i < tap.bars; i++) {
      const h = playing ? Math.round(Math.min(1, tap.bands[i]) * 16) : 0;
      tap.peaks[i] = Math.max(h, tap.peaks[i] - 0.35);
      for (let y = 16 - h; y < 16; y++) { g.fillStyle = vis[visRowColor(y)]; g.fillRect(vx + i * 4, vy + y, 3, 1); }
      const py = Math.round(16 - tap.peaks[i]);
      if (tap.peaks[i] >= 1 && py < 16) { g.fillStyle = vis[23] || vis[2]; g.fillRect(vx + i * 4, Math.max(vy, vy + py - 1), 3, 1); }
    }
  } else if (classicVis.mode === 1 && playing) {
    engine.wave(width, tap.wave);
    for (let x = 0; x < width; x++) {
      const v = Math.max(-1, Math.min(1, tap.wave[x]));
      g.fillStyle = vis[18 + Math.min(4, Math.floor(Math.abs(v) * 5))] || vis[18];
      g.fillRect(vx + x, vy + Math.round(7.5 - v * 7.5), 1, 1);
    }
  }
}
export const visHex = (rows) => rows.map(hex);

// A window's region.txt shape: an SVG clipPath in the window's own box units (so it scales
// with double size, as Webamp does it), and the style that applies it. Clipping also stops clicks
// outside the shape. → [style, <svg> to render inside the window] or [null, null].
export function useRegionClip(regions, win, shaded, w, h) {
  const id = `amp-region-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const polys = regionFor(regions, win, shaded);
  if (!polys) return [null, null];
  const svg = (
    <svg width={0} height={0} aria-hidden="true" style={{ position: 'absolute' }} data-classic-region={win}>
      <defs>
        <clipPath id={id} clipPathUnits="objectBoundingBox" transform={`scale(${1 / w} ${1 / h})`}>
          {polys.map((p, i) => <polygon key={i} points={p.map(([x, y]) => `${x},${y}`).join(' ')} />)}
        </clipPath>
      </defs>
    </svg>
  );
  return [{ clipPath: `url(#${id})` }, svg];
}

const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export default function ClassicMain({ s, skin, shaded, onEject, onExit, onPopout, onToggleVisSection }) {
  const canvasRef = useRef(null);
  const boxRef = useRef(null);
  const sRef = useRef(s);
  sRef.current = s;
  const ui = useRef({ down: '', text: '', remaining: false, seek: null });
  const H = shaded ? LAYOUT.title[3] : MAIN_H;
  const [regionStyle, regionSvg] = useRegionClip(skin?.regions, 'main', shaded, MAIN_W, H);

  // ─── drawing ───────────────────────────────────────────────────────────────
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !skin?.sheets) return undefined;
    const g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    const { sheets } = skin;
    const vis = skin.vis.map(hex);
    const visTap = makeVisTap(76);
    const spr = (name, dx, dy, opt) => {
      const sp = SPRITES[name];
      const img = sp && sheets[sp[0]];
      if (!img) return;
      const sx = sp[1] + (opt?.sx || 0), sy = sp[2] + (opt?.sy || 0);
      const w = opt?.w ?? sp[3], h = opt?.h ?? sp[4];
      g.drawImage(img, sx, sy, w, h, dx, dy, w, h);
    };
    const at = (k) => LAYOUT[k];
    const text = (str, x, y) => {
      if (!sheets.text) return;
      [...str].forEach((ch, i) => { const [gx, gy] = glyphAt(ch); g.drawImage(sheets.text, gx, gy, CHAR_W, CHAR_H, x + i * CHAR_W, y, CHAR_W, CHAR_H); });
    };
    const digits = sheets.nums_ex || sheets.numbers;
    let raf = 0, last = 0;
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 33) return; // ~30 fps is plenty for 76×16 bars
      last = now;
      const st = sRef.current, u = ui.current;
      const snap = engine.getSnapshot();
      const { pos, dur } = engine.times();
      const playing = snap.state === 'playing', stopped = snap.state === 'stopped';
      const cur = snap.current;
      const title = cur ? (snap.nowTitle && cur.kind === 'radio' ? `${cur.title} - ${snap.nowTitle}` : cur.title) : 'BeaconAmp';
      const line = u.text || marqueeTitle(cur ? snap.index : -1, title, dur);
      g.clearRect(0, 0, MAIN_W, MAIN_H);
      if (shaded) {
        spr('shadeBgOn', 0, 0);
        spr(u.down === 'shadeBtn' ? 'unshadeBtnDown' : 'unshadeBtn', ...at('shadeBtn'));
        if (!stopped) text(`${String(Math.floor(pos / 60)).padStart(2, ' ')}:${String(Math.floor(pos % 60)).padStart(2, '0')}`, LAYOUT.shadeTime[0], LAYOUT.shadeTime[1]);
        if (snap.seekable && Number.isFinite(dur) && dur > 0) spr('shadeThumb', LAYOUT.shadePos[0] + thumbX(pos / dur, 17, 3), LAYOUT.shadePos[1]);
        return;
      }
      spr('bg', 0, 0);
      spr('titleOn', 0, 0);
      for (const b of ['optBtn', 'minBtn', 'shadeBtn', 'closeBtn']) spr(u.down === b ? `${b}Down` : b, at(b)[0], at(b)[1]);
      spr('clutter', ...at('clutter'));
      for (const k of ['O', 'A', 'I', 'D', 'V']) if (u.down === `clutter${k}` || (k === 'D' && st.doubleSize)) spr(`clutter${k}`, at(`clutter${k}`)[0], at(`clutter${k}`)[1]);
      spr(playing ? 'playing' : stopped ? 'stopped' : 'paused', ...at('playState'));
      // Time: hidden when stopped, blinking when paused.
      if (digits && !stopped && !(snap.state === 'paused' && Math.floor(now / 500) % 2)) {
        const remain = u.remaining && Number.isFinite(dur) && dur > 0;
        const d = timeDigits(remain ? dur - pos : pos);
        const [tx, ty] = at('time');
        d.forEach((n, i) => g.drawImage(digits, n * 9, 0, 9, 13, tx + TIME_DIGIT_X[i], ty, 9, 13));
        if (remain) {
          if (sheets.nums_ex) g.drawImage(sheets.nums_ex, 99, 0, 9, 13, tx, ty, 9, 13);
          else if (sheets.numbers) g.drawImage(sheets.numbers, 20, 6, 5, 1, tx + 3, ty + 6, 5, 1);
        }
      }
      // Visualizer: spectrum, oscilloscope or off (click it to change).
      drawClassicVis(g, ...at('vis').slice(0, 2), 76, vis, visTap, playing);
      text(marqueeWindow(line, u.text ? 0 : Math.floor(now / MARQUEE_STEP_MS)), ...at('marquee').slice(0, 2));
      if (!stopped && cur) {
        const br = snap.streamInfo?.br || cur.bitrate;
        const sr = snap.streamInfo?.sr || snap.sampleRate;
        if (br) text(String(Math.round(br)).padStart(3, ' ').slice(-3), ...at('kbps').slice(0, 2));
        if (sr) text(String(Math.round(sr / 1000)).padStart(2, ' ').slice(-2), ...at('khz').slice(0, 2));
      }
      const ch = !stopped ? snap.streamInfo?.ch : 0;
      spr(ch === 1 ? 'monoOn' : 'mono', ...at('mono').slice(0, 2));
      spr(ch === 2 ? 'stereoOn' : 'stereo', ...at('stereo').slice(0, 2));
      // Volume and balance: the frame by level, then the thumb.
      const [volX, volY] = at('volume');
      if (sheets.volume) g.drawImage(sheets.volume, 0, volumeOffset(snap.volume), 68, 13, volX, volY, 68, 13);
      spr(u.down === 'volume' ? 'volThumbDown' : 'volThumb', volX + thumbX(snap.volume, 65, 14), volY + 1);
      const [balX, balY] = at('balance');
      if (sheets.balance) g.drawImage(sheets.balance, BALANCE_SRC_X, balanceOffset(snap.balance), 38, 13, balX, balY, 38, 13);
      spr(u.down === 'balance' ? 'balThumbDown' : 'balThumb', balX + thumbX((snap.balance + 1) / 2, 38, 14), balY + 1);
      spr(st.showEq ? 'eqOn' : 'eq', ...at('eq').slice(0, 2));
      spr(st.showPl ? 'plOn' : 'pl', ...at('pl').slice(0, 2));
      // Position: the thumb only where seeking means something.
      const [px, py] = at('position');
      spr('posBg', px, py);
      if (snap.seekable && Number.isFinite(dur) && dur > 0) {
        const f = u.seek != null ? u.seek : pos / dur;
        spr(u.down === 'position' ? 'posThumbDown' : 'posThumb', px + thumbX(f, 248, 29), py);
      }
      for (const b of ['prev', 'play', 'pause', 'stop', 'next', 'eject']) spr(u.down === b ? `${b}Down` : b, ...at(b).slice(0, 2));
      const shufName = `shuffle${snap.shuffle ? 'On' : ''}${u.down === 'shuffle' ? 'Down' : ''}`;
      const repName = `repeat${snap.repeat ? 'On' : ''}${u.down === 'repeat' ? 'Down' : ''}`;
      spr(shufName, ...at('shuffle').slice(0, 2));
      spr(repName, ...at('repeat').slice(0, 2));
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [skin, shaded]);

  // ─── controls over the canvas ──────────────────────────────────────────────
  const press = (name) => ({
    onPointerDown: () => { ui.current.down = name; },
    onPointerUp: () => { ui.current.down = ''; },
    onPointerLeave: () => { if (ui.current.down === name) ui.current.down = ''; },
  });
  const box = (k) => { const [x, y, w, h] = LAYOUT[k]; return { position: 'absolute', left: x, top: y, width: w, height: h }; };
  // A plain function, not a component: a component defined in render would remount (and drop focus) every render.
  const btn = (k, label, onClick, pressed) => (
    <button key={k} type="button" aria-label={label} title={label} aria-pressed={pressed} data-classic={k} onClick={onClick} {...press(k)}
      className="p-0 m-0 border-0 bg-transparent cursor-default focus-visible:outline focus-visible:outline-1" style={{ ...box(k), outlineColor: 'var(--semantic-positive)' }} />
  );
  // Sliders: drag anywhere on the track; the marquee shows the value while dragging, as Winamp does.
  const slider = (k, { label, value, toFrac, fromFrac, track, thumb, say, commit }) => {
    const [x0] = LAYOUT[k];
    const fracAt = (e) => {
      const r = boxRef.current.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * MAIN_W - x0 - thumb / 2;
      return Math.max(0, Math.min(1, x / (track - thumb)));
    };
    const move = (e) => { const f = fracAt(e); ui.current.text = say(fromFrac(f)); commit(fromFrac(f), false); };
    return (
      <div role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(toFrac(value) * 100)} data-classic={k}
        className="focus-visible:outline focus-visible:outline-1" style={{ ...box(k), outlineColor: 'var(--semantic-positive)', touchAction: 'none' }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); ui.current.down = k; move(e); }}
        onPointerMove={(e) => { if (ui.current.down === k) move(e); }}
        onPointerUp={(e) => { if (ui.current.down !== k) return; ui.current.down = ''; ui.current.text = ''; commit(fromFrac(fracAt(e)), true); }}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.05 : 0;
          if (!step) return;
          e.preventDefault(); e.stopPropagation();
          commit(fromFrac(Math.max(0, Math.min(1, toFrac(value) + step))), true);
        }} />
    );
  };
  const { pos, dur } = engine.times();
  const seekable = s.seekable && Number.isFinite(dur) && dur > 0;
  const info = () => {
    const cur = s.current;
    engine.flash(cur ? `${cur.title}${s.nowTitle ? ` · ${s.nowTitle}` : ''}${s.streamInfo?.br ? ` · ${s.streamInfo.br} kbps` : ''}` : 'Nothing loaded.');
  };

  if (!skin) return <div data-classic-main="loading" style={{ width: MAIN_W, height: MAIN_H }} />;
  if (skin.error) {
    return (
      <div data-classic-main="error" className="flex items-center gap-2 p-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
        <span>Classic mode can’t draw this skin: {skin.error}</span>
        <button type="button" className="amp-bevel h-[20px] px-2 text-[11px]" onClick={onExit}>Modern layout</button>
      </div>
    );
  }
  return (
    <div ref={boxRef} data-classic-main="ready" data-shaped={regionStyle ? '' : undefined} className="relative shrink-0 select-none" style={{ width: MAIN_W, height: H, ...regionStyle }}
      onDoubleClick={(e) => {
        // A double-click on the title bar shades, as in Winamp (measured in window pixels, so zoom doesn't matter).
        const r = boxRef.current.getBoundingClientRect();
        if (e.target === canvasRef.current && ((e.clientY - r.top) / r.height) * H < 14) engine.setLayout({ shaded: { main: !shaded } });
      }}>
      {regionSvg}
      <canvas ref={canvasRef} width={MAIN_W} height={H} aria-hidden="true" className="absolute inset-0 block" style={{ imageRendering: 'pixelated', width: MAIN_W, height: H }} />
      {btn('optBtn', "Back to the Modern layout", onExit)}
      {btn('minBtn', shaded ? 'Unshade' : 'Shade (windowshade)', () => engine.setLayout({ shaded: { main: !shaded } }))}
      {btn('shadeBtn', shaded ? 'Unshade' : 'Shade (windowshade)', () => engine.setLayout({ shaded: { main: !shaded } }))}
      {btn('closeBtn', "Back to the Modern layout", onExit)}
      {!shaded && (
        <>
          {btn('clutterO', "Keyboard shortcuts", () => engine.flash('Keys: Z prev · X play · C pause · V stop · B next · J jump · L open · Ctrl+D double · Ctrl+W shade'))}
          {btn('clutterA', onPopout ? 'Pop out the mini player' : 'Pop-out needs Chrome or Edge', () => onPopout?.())}
          {btn('clutterI', "Track info", info)}
          {btn('clutterD', "Double size", () => engine.setLayout({ doubleSize: !s.doubleSize }), !!s.doubleSize)}
          {btn('clutterV', "Visualizer section", onToggleVisSection, !!s.showVis)}
          <button type="button" aria-label="Elapsed or remaining time" data-classic="time" className="p-0 m-0 border-0 bg-transparent" style={box('time')}
            onClick={() => { ui.current.remaining = !ui.current.remaining; }} />
          <button type="button" aria-label="Visualizer: spectrum, oscilloscope or off" data-classic="vis" className="p-0 m-0 border-0 bg-transparent" style={box('vis')}
            onClick={cycleClassicVis} />
          {slider('volume', { label: 'Volume', value: s.volume, toFrac: (v) => v, fromFrac: (f) => f, track: 65, thumb: 14,
            say: (v) => `Volume: ${Math.round(v * 100)}%`, commit: (v) => engine.setVolume(v) })}
          {slider('balance', { label: 'Balance', value: s.balance, toFrac: (b) => (b + 1) / 2, fromFrac: (f) => f * 2 - 1, track: 38, thumb: 14,
            say: (b) => (Math.abs(b) < 0.08 ? 'Balance: Center' : `Balance: ${Math.round(Math.abs(b) * 100)}% ${b < 0 ? 'Left' : 'Right'}`), commit: (b) => engine.setBalance(b) })}
          {btn('eq', "Equalizer section", () => engine.setLayout({ showEq: !s.showEq }), !!s.showEq)}
          {btn('pl', "Playlist section", () => engine.setLayout({ showPl: !s.showPl }), !!s.showPl)}
          {seekable && slider('position', { label: 'Seek', value: pos / dur, toFrac: (f) => f, fromFrac: (f) => f, track: 248, thumb: 29,
            say: (f) => `Seek to: ${fmt(f * dur)}/${fmt(dur)} (${Math.round(f * 100)}%)`,
            commit: (f, done) => { ui.current.seek = done ? null : f; if (done) engine.seek(f * dur); } })}
          {btn('prev', "Previous", engine.prev)}
          {btn('play', "Play", engine.play)}
          {btn('pause', "Pause", engine.pause)}
          {btn('stop', "Stop", engine.stop)}
          {btn('next', "Next", engine.next)}
          {btn('eject', "Open files", onEject)}
          {btn('shuffle', "Shuffle", () => engine.toggle('shuffle'), !!s.shuffle)}
          {btn('repeat', "Repeat", () => engine.toggle('repeat'), !!s.repeat)}
        </>
      )}
    </div>
  );
}
