'use client';
/* design: v2 */
// Classic mode's EQ and playlist windows: drawn from
// the imported skin's eqmain.bmp, eq_ex.bmp and pledit.bmp, under the Classic main window
// (components/BeaconAmpClassic.js) and on the same engine. As there, one canvas draws each window
// and real controls sit over it. The playlist's track list is real text in the skin's pledit.txt
// colours (Winamp drew it with a system font too), so it reads and scrolls like a list.
// Sprite coordinates and layout are Webamp's (MIT, lib/beaconamp/classic-sprites.js).
import { useEffect, useMemo, useRef, useState } from 'react';
import { engine } from '@/lib/beaconamp/use-amp';
import { drawClassicVis, makeVisTap, cycleClassicVis, visHex, useRegionClip } from '@/components/BeaconAmpClassic';
import { EQ_BANDS, EQ_MIN, EQ_MAX, EQ_PRESETS } from '@/lib/beaconamp/constants';
import {
  SPRITES, EQ_LAYOUT, PL_MENUS, CHAR_W, CHAR_H, glyphAt, bandX, bandFrame, bandThumbY, dbToPercent, percentToDb, eqCurve,
  thumbX, plSize, PL_STEP, PL_MAX_STEPS, PL_TRACK_H, runningTime,
} from '@/lib/beaconamp/classic-sprites';

const W = 275;
const pickerOutline = { outlineColor: 'var(--semantic-positive)' };
const HIT = 'p-0 m-0 border-0 bg-transparent cursor-default focus-visible:outline focus-visible:outline-1';

// Draw sprites and text.bmp text from a skin's decoded sheets.
function kit(g, sheets) {
  return {
    spr(name, dx, dy, w, h) {
      const sp = SPRITES[name];
      const img = sp && sheets[sp[0]];
      if (!img) return false;
      g.drawImage(img, sp[1], sp[2], w ?? sp[3], h ?? sp[4], dx, dy, w ?? sp[3], h ?? sp[4]);
      return true;
    },
    text(str, x, y) {
      if (!sheets.text) return;
      [...str].forEach((ch, i) => { const [gx, gy] = glyphAt(ch); g.drawImage(sheets.text, gx, gy, CHAR_W, CHAR_H, x + i * CHAR_W, y, CHAR_W, CHAR_H); });
    },
  };
}
// One canvas, redrawn by `draw` whenever `deps` change (these windows only move on input).
function useCanvas(draw, deps) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, cv.width, cv.height);
    draw(g);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return ref;
}
// A sprite as its own tiny canvas (the playlist's pop-up menu items).
function SpriteBox({ sheet, sx, sy, w, h }) {
  const ref = useRef(null);
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g || !sheet) return;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, w, h);
    g.drawImage(sheet, sx, sy, w, h, 0, 0, w, h);
  }, [sheet, sx, sy, w, h]);
  return <canvas ref={ref} width={w} height={h} aria-hidden="true" className="block" style={{ width: w, height: h, imageRendering: 'pixelated' }} />;
}
// An open menu closes on a click outside its window.
function useCloseOnOutside(ref, open, close) {
  useEffect(() => {
    if (!open) return undefined;
    const fn = (e) => { if (!ref.current?.contains(e.target)) close(); };
    document.addEventListener('pointerdown', fn);
    return () => document.removeEventListener('pointerdown', fn);
  }, [ref, open, close]);
}
const box = ([x, y, w, h]) => ({ position: 'absolute', left: x, top: y, width: w, height: h });
const pressHandlers = (setDown, k) => ({
  onPointerDown: () => setDown(k), onPointerUp: () => setDown(''), onPointerLeave: () => setDown((d) => (d === k ? '' : d)),
});

// ─── EQ window ───────────────────────────────────────────────────────────────
const BAND_NAMES = ['60', '170', '310', '600', '1K', '3K', '6K', '12K', '14K', '16K'];
export function ClassicEq({ s, skin, shaded }) {
  const [down, setDown] = useState('');
  const [menu, setMenu] = useState(false);
  const rootRef = useRef(null);
  const { sheets } = skin;
  const pct = (db) => dbToPercent(db, EQ_MIN, EQ_MAX);
  // The graph's line colours: one per row, read once from eqmain.bmp's 1×19 strip.
  const lineColors = useMemo(() => {
    const sp = SPRITES.eqGraphColors;
    if (!sheets.eqmain || typeof OffscreenCanvas === 'undefined') return null;
    const oc = new OffscreenCanvas(1, 19).getContext('2d');
    oc.drawImage(sheets.eqmain, sp[1], sp[2], 1, 19, 0, 0, 1, 19);
    const d = oc.getImageData(0, 0, 1, 19).data;
    return Array.from({ length: 19 }, (_, y) => `#${[d[y * 4], d[y * 4 + 1], d[y * 4 + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
  }, [sheets]);
  const H = shaded ? 14 : 116;
  const [regionStyle, regionSvg] = useRegionClip(skin.regions, 'eq', shaded, W, H);
  // Without the strip (no OffscreenCanvas), the curve takes the skin's first oscilloscope colour.
  const fallbackLine = useMemo(() => { const c = skin.vis?.[18] || [255, 255, 255]; return `#${c.map((v) => (v | 0).toString(16).padStart(2, '0')).join('')}`; }, [skin]);
  useCloseOnOutside(rootRef, menu, () => setMenu(false));
  const ref = useCanvas((g) => {
    const k = kit(g, sheets);
    if (shaded) {
      if (!k.spr('eqShadeBgOn', 0, 0)) k.spr('eqTitleOn', 0, 0);
      if (sheets.eq_ex) {
        k.spr('eqShadeVolThumb', EQ_LAYOUT.shadeVol[0] + thumbX(s.volume, 97, 3), 4);
        k.spr('eqShadeBalThumb', EQ_LAYOUT.shadeBal[0] + thumbX((s.balance + 1) / 2, 43, 3), 4);
        if (down === 'eqCloseBtn') k.spr('eqShadeCloseBtnDown', 264, 3);
        if (down === 'eqShadeBtn') k.spr('eqShadeUnshadeDown', 254, 3);
      }
      return;
    }
    k.spr('eqBg', 0, 0);
    k.spr('eqTitleOn', 0, 0);
    if (down === 'eqCloseBtn') k.spr('eqCloseBtnDown', 264, 3);
    if (down === 'eqShadeBtn') k.spr('eqShadeBtnDown', 254, 3);
    k.spr(`eq${s.eqOn ? 'OnSel' : 'On'}${down === 'eqOn' ? 'Down' : ''}`, ...EQ_LAYOUT.eqOn.slice(0, 2));
    k.spr(`eqAuto${s.eqAuto ? 'Sel' : ''}${down === 'eqAuto' ? 'Down' : ''}`, ...EQ_LAYOUT.eqAuto.slice(0, 2));
    k.spr(down === 'eqPresets' || menu ? 'eqPresetsDown' : 'eqPresets', ...EQ_LAYOUT.eqPresets.slice(0, 2));
    // Graph: background, preamp line, then the curve through the ten bands.
    const [gx, gy] = EQ_LAYOUT.graph;
    k.spr('eqGraphBg', gx, gy);
    k.spr('eqPreampLine', gx, gy + Math.round(((100 - pct(s.preamp)) / 100) * 18));
    const ys = eqCurve(s.eq.map(pct));
    let last = ys[0];
    ys.forEach((y, x) => {
      g.fillStyle = (lineColors && lineColors[y]) || fallbackLine;
      g.fillRect(gx + 2 + x, gy + Math.min(y, last), 1, Math.abs(last - y) + 1);
      last = y;
    });
    // Sliders: preamp, then the ten bands.
    const slider = (x, value, on) => {
      const f = bandFrame(value);
      if (sheets.eqmain) g.drawImage(sheets.eqmain, f.sx, f.sy, 14, 63, x, 38, 14, 63);
      k.spr(on ? 'eqThumbOn' : 'eqThumb', x + 1, 38 + bandThumbY(value));
    };
    slider(EQ_LAYOUT.preamp[0], pct(s.preamp), down === 'preamp');
    s.eq.forEach((db, i) => slider(bandX(i), pct(db), down === `band${i}`));
  }, [sheets, shaded, s.eq, s.preamp, s.eqOn, s.eqAuto, s.volume, s.balance, down, menu, lineColors, fallbackLine]);

  const bandSlider = (key, x, label, value, set) => {
    const at = (e) => {
      const r = rootRef.current.getBoundingClientRect();
      const y = ((e.clientY - r.top) / r.height) * H - 38 - 5.5;
      return percentToDb(100 - (y / 51) * 100, EQ_MIN, EQ_MAX);
    };
    return (
      <div key={key} role="slider" tabIndex={0} aria-label={label} aria-orientation="vertical" aria-valuemin={EQ_MIN} aria-valuemax={EQ_MAX}
        aria-valuenow={Math.round(value * 10) / 10} aria-valuetext={`${value > 0 ? '+' : ''}${value.toFixed(1)} dB`} data-classic-eq={key}
        className="focus-visible:outline focus-visible:outline-1" style={{ ...box([x, 38, 14, 63]), ...pickerOutline, touchAction: 'none' }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDown(key); set(at(e)); }}
        onPointerMove={(e) => { if (e.buttons) set(at(e)); }}
        onPointerUp={() => setDown('')}
        onDoubleClick={() => set(0)}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
          if (!d) return;
          e.preventDefault(); e.stopPropagation();
          set(Math.max(EQ_MIN, Math.min(EQ_MAX, value + d)));
        }} />
    );
  };
  const presetEntries = [
    ...Object.entries(EQ_PRESETS).map(([name, eq]) => [name, () => engine.setEq(eq, 0)]),
    ...Object.entries(s.eqPresets || {}).map(([name, p]) => [`Yours: ${name}`, () => engine.setEq(p.eq, p.preamp)]),
  ];
  const toggleShade = () => engine.setLayout({ shaded: { eq: !shaded } });

  return (
    <div ref={rootRef} data-classic-eq-window data-shaped={regionStyle ? '' : undefined} className="relative shrink-0 select-none" style={{ width: W, height: H, ...regionStyle }}
      onDoubleClick={(e) => {
        const r = rootRef.current.getBoundingClientRect();
        if (e.target === ref.current && ((e.clientY - r.top) / r.height) * H < 14) toggleShade();
      }}>
      {regionSvg}
      <canvas ref={ref} width={W} height={H} aria-hidden="true" className="absolute inset-0 block" style={{ width: W, height: H, imageRendering: 'pixelated' }} />
      <button type="button" aria-label="Close the equalizer" title="Close the equalizer" data-classic-eq="close" className={HIT} style={{ ...box(EQ_LAYOUT.eqCloseBtn), ...pickerOutline }}
        onClick={() => engine.setLayout({ showEq: false })} {...pressHandlers(setDown, 'eqCloseBtn')} />
      <button type="button" aria-label={shaded ? 'Unshade the equalizer' : 'Shade the equalizer'} data-classic-eq="shade" className={HIT} style={{ ...box(EQ_LAYOUT.eqShadeBtn), ...pickerOutline }}
        onClick={toggleShade} {...pressHandlers(setDown, 'eqShadeBtn')} />
      {!shaded && (
        <>
          <button type="button" aria-label="Equalizer on" aria-pressed={!!s.eqOn} data-classic-eq="on" className={HIT} style={{ ...box(EQ_LAYOUT.eqOn), ...pickerOutline }}
            onClick={() => engine.setEqOn(!s.eqOn)} {...pressHandlers(setDown, 'eqOn')} />
          <button type="button" aria-label="Auto: remember the EQ per track" aria-pressed={!!s.eqAuto} data-classic-eq="auto" className={HIT} style={{ ...box(EQ_LAYOUT.eqAuto), ...pickerOutline }}
            onClick={() => engine.setEqAuto(!s.eqAuto)} {...pressHandlers(setDown, 'eqAuto')} />
          <button type="button" aria-label="Presets" aria-expanded={menu} data-classic-eq="presets" className={HIT} style={{ ...box(EQ_LAYOUT.eqPresets), ...pickerOutline }}
            onClick={() => setMenu((m) => !m)} {...pressHandlers(setDown, 'eqPresets')} />
          {bandSlider('preamp', EQ_LAYOUT.preamp[0], 'Preamp', s.preamp, (db) => engine.setPreamp(db))}
          {s.eq.map((db, i) => bandSlider(`band${i}`, bandX(i), `${BAND_NAMES[i] || EQ_BANDS[i]} Hz`, db, (v) => engine.setEqBand(i, v)))}
          {menu && (
            <div role="menu" data-classic-eq-presets className="absolute z-30 flex flex-col py-1 max-h-[220px] overflow-auto text-[11px]"
              style={{ left: 150, top: 31, width: 130, background: 'var(--bg-elevated)', border: '1px solid var(--border-bright)', boxShadow: 'var(--shadow-2)', color: 'var(--text-primary)' }}
              onKeyDown={(e) => { if (e.key === 'Escape') setMenu(false); }}>
              {presetEntries.map(([name, apply]) => (
                <button key={name} type="button" role="menuitem" className="text-left px-2 py-0.5 hover:[background:var(--bg-card-hover)]"
                  onClick={() => { apply(); setMenu(false); }}>{name}</button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ─── Playlist window ─────────────────────────────────────────────────────────
// The playlist's mini visualizer (Webamp: .visualizer-wrapper, 72px wide at (2, 12) in the 75px
// area): the same spectrum / oscilloscope / off as the main window, on its own small canvas so
// the rest of the window isn't redrawn every frame. Webamp only runs it while the main window is
// closed; BeaconAmp's main window never closes, so it runs whenever it shows.
const MINI_VIS_W = 72;
function PlaylistMiniVis({ x, y, vis }) {
  const ref = useRef(null);
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return undefined;
    const colors = visHex(vis);
    const tap = makeVisTap(MINI_VIS_W);
    let raf = 0, last = 0;
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 33) return;
      last = now;
      drawClassicVis(g, 0, 0, MINI_VIS_W, colors, tap, engine.getSnapshot().state === 'playing');
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [vis]);
  return (
    <>
      <canvas ref={ref} width={MINI_VIS_W} height={16} aria-hidden="true" data-classic-pl-vis
        className="absolute block" style={{ left: x, top: y, width: MINI_VIS_W, height: 16, imageRendering: 'pixelated' }} />
      <button type="button" aria-label="Visualizer: spectrum, oscilloscope or off" data-classic-pl="vis" className={HIT}
        style={{ ...box([x, y, MINI_VIS_W, 16]), ...pickerOutline }} onClick={cycleClassicVis} />
    </>
  );
}

const fmtDur = (t) => (Number.isFinite(t?.dur) && t.dur > 0 ? `${Math.floor(t.dur / 60)}:${String(Math.floor(t.dur % 60)).padStart(2, '0')}` : '');

export function ClassicPlaylist({ s, skin, shaded, steps, onAddFiles, onAddDir, onLoadList, onSaveList, onAddUrl, onInfo }) {
  const { sheets } = skin;
  const { w, h } = plSize(steps);
  const H = shaded ? 14 : h;
  const [down, setDown] = useState('');
  const [menu, setMenu] = useState('');
  const [hot, setHot] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const [anchor, setAnchor] = useState(-1);
  const [scroll, setScroll] = useState(0);
  const rootRef = useRef(null);
  const listRef = useRef(null);
  const listH = h - 58 - 6; // the track area, less its 3px padding top and bottom
  const perPage = Math.max(1, Math.floor(listH / PL_TRACK_H));
  const maxScroll = Math.max(0, s.items.length - perPage);
  const first = Math.min(scroll, maxScroll);
  const total = s.items.reduce((a, t) => a + (Number.isFinite(t.dur) ? t.dur : 0), 0);
  const selTotal = s.items.reduce((a, t) => a + (picked.has(t.id) && Number.isFinite(t.dur) ? t.dur : 0), 0);
  const live = s.items.some((t) => t.kind === 'radio');
  useCloseOnOutside(rootRef, menu, () => setMenu(''));
  const [now, setNow] = useState(0);
  useEffect(() => { const id = setInterval(() => setNow((n) => n + 1), 500); return () => clearInterval(id); }, []);

  const ref = useCanvas((g) => {
    const k = kit(g, sheets);
    if (shaded) {
      k.spr('plShadeLeft', 0, 0);
      for (let x = 25; x < w - 50; x += 25) k.spr('plShadeBg', x, 0);
      k.spr('plShadeRightOn', w - 50, 0);
      const cur = s.current;
      const label = cur ? `${s.index + 1}. ${s.nowTitle && cur.kind === 'radio' ? s.nowTitle : cur.title}` : '';
      const room = Math.floor((w - 5 - 60) / CHAR_W);
      k.text(label.slice(0, room), 5, 4);
      const { pos } = engine.times();
      if (s.state !== 'stopped') { const t = `${Math.floor(pos / 60)}:${String(Math.floor(pos % 60)).padStart(2, '0')}`; k.text(t, w - 30 - t.length * CHAR_W, 4); }
      return;
    }
    // Frame: top tiles, corners and the title, then the sides, then the bottom pieces.
    for (let x = 0; x < w; x += 25) k.spr('plTopTileOn', x, 0);
    k.spr('plTopLeftOn', 0, 0);
    k.spr('plTitleOn', Math.round((w - 100) / 2), 0);
    k.spr('plTopRightOn', w - 25, 0);
    for (let y = 20; y < h - 38; y += 29) { k.spr('plLeft', 0, y); k.spr('plRight', w - 20, y); }
    for (let x = 125; x < w - 150; x += 25) k.spr('plBottomTile', x, h - 38);
    k.spr('plBottomLeft', 0, h - 38);
    k.spr('plBottomRight', w - 150, h - 38);
    if (steps[0] > 2) k.spr('plVisBg', w - 225, h - 38);
    if (down === 'plClose') k.spr('plCloseBtnDown', w - 11, 3);
    if (down === 'plShade') k.spr('plShadeBtnDown', w - 21, 3);
    // Scroll handle, running time and the mini time.
    const trackH = h - 58 - 18;
    k.spr(down === 'scroll' ? 'plHandleOn' : 'plHandle', w - 15, 20 + (maxScroll ? Math.round((first / maxScroll) * trackH) : 0));
    k.text(runningTime(selTotal, total, live), w - 150 + 7, h - 38 + 10);
    const { pos } = engine.times();
    if (s.state !== 'stopped') k.text(`${String(Math.floor(pos / 60)).padStart(2, ' ')}:${String(Math.floor(pos % 60)).padStart(2, '0')}`, w - 150 + 66, h - 38 + 23);
  }, [sheets, shaded, w, h, steps, down, first, maxScroll, selTotal, total, live, s.state, s.index, s.current, s.nowTitle, now]);

  const playAt = (i) => engine.playTrack(i);
  const onRow = (e, i) => {
    const id = s.items[i].id;
    if (e.shiftKey && anchor >= 0) {
      const [a, b] = [Math.min(anchor, i), Math.max(anchor, i)];
      setPicked(new Set(s.items.slice(a, b + 1).map((t) => t.id)));
    } else if (e.metaKey || e.ctrlKey) {
      setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
      setAnchor(i);
    } else { setPicked(new Set([id])); setAnchor(i); }
  };
  const ids = () => s.items.filter((t) => picked.has(t.id)).map((t) => t.id);
  const ACTIONS = {
    add: { url: onAddUrl, dir: onAddDir, file: onAddFiles },
    rem: {
      misc: () => engine.flash('Remove misc: nothing to tidy (dead entries are not tracked yet).'),
      all: () => { engine.clear(); setPicked(new Set()); },
      crop: () => { engine.removeIds(s.items.filter((t) => !picked.has(t.id)).map((t) => t.id)); },
      sel: () => { engine.removeIds(ids()); setPicked(new Set()); },
    },
    sel: {
      invert: () => setPicked(new Set(s.items.filter((t) => !picked.has(t.id)).map((t) => t.id))),
      zero: () => setPicked(new Set()),
      all: () => setPicked(new Set(s.items.map((t) => t.id))),
    },
    misc: { sort: () => engine.sortBy('title'), info: onInfo, options: () => engine.sortBy('reverse') },
    list: { new: () => { engine.clear(); setPicked(new Set()); }, save: onSaveList, load: onLoadList },
  };
  const LABELS = {
    add: { url: 'Add a URL', dir: 'Add a folder', file: 'Add files' },
    rem: { misc: 'Remove misc', all: 'Remove all', crop: 'Crop (keep the selected)', sel: 'Remove the selected' },
    sel: { invert: 'Invert the selection', zero: 'Select none', all: 'Select all' },
    misc: { sort: 'Sort by title', info: 'Track info', options: 'Reverse the list' },
    list: { new: 'New list (clears it)', save: 'Save the list (.m3u)', load: 'Load a list (.m3u / .pls)' },
  };
  const menuX = (m) => (PL_MENUS[m].right != null ? w - PL_MENUS[m].right - 22 : PL_MENUS[m].x);
  const startResize = (e) => {
    e.preventDefault();
    const r = rootRef.current.getBoundingClientRect();
    const scale = r.width / w;
    const from = { x: e.clientX, y: e.clientY, steps };
    const move = (ev) => {
      const sw = Math.max(0, Math.min(PL_MAX_STEPS[0], from.steps[0] + Math.round((ev.clientX - from.x) / scale / PL_STEP[0])));
      const sh = Math.max(0, Math.min(PL_MAX_STEPS[1], from.steps[1] + Math.round((ev.clientY - from.y) / scale / PL_STEP[1])));
      if (sw !== steps[0] || sh !== steps[1]) engine.setLayout({ classicPl: [sw, sh] });
    };
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };
  const startScroll = (e) => {
    e.preventDefault();
    setDown('scroll');
    const r = rootRef.current.getBoundingClientRect();
    const scale = r.height / h;
    const at = (ev) => {
      const y = (ev.clientY - r.top) / scale - 20 - 9;
      setScroll(Math.round(Math.max(0, Math.min(1, y / (h - 58 - 18))) * maxScroll));
    };
    at(e);
    const up = () => { setDown(''); document.removeEventListener('pointermove', at); document.removeEventListener('pointerup', up); };
    document.addEventListener('pointermove', at);
    document.addEventListener('pointerup', up);
  };
  const toggleShade = () => engine.setLayout({ shaded: { pl: !shaded } });
  const mini = [['prev', 'Previous', engine.prev], ['play', 'Play', engine.play], ['pause', 'Pause', engine.pause], ['stop', 'Stop', engine.stop], ['next', 'Next', engine.next], ['eject', 'Add files', onAddFiles]];

  return (
    <div ref={rootRef} data-classic-pl-window className="relative shrink-0 select-none" style={{ width: w, height: H }}
      onDoubleClick={(e) => {
        const r = rootRef.current.getBoundingClientRect();
        if (e.target === ref.current && ((e.clientY - r.top) / r.height) * H < (shaded ? 14 : 20)) toggleShade();
      }}>
      <canvas ref={ref} width={w} height={H} aria-hidden="true" className="absolute inset-0 block" style={{ width: w, height: H, imageRendering: 'pixelated' }} />
      <button type="button" aria-label="Close the playlist" data-classic-pl="close" className={HIT} style={{ ...box([w - 11, 3, 9, 9]), ...pickerOutline }}
        onClick={() => engine.setLayout({ showPl: false })} {...pressHandlers(setDown, 'plClose')} />
      <button type="button" aria-label={shaded ? 'Unshade the playlist' : 'Shade the playlist'} data-classic-pl="shade" className={HIT} style={{ ...box([w - 21, 3, 9, 9]), ...pickerOutline }}
        onClick={toggleShade} {...pressHandlers(setDown, 'plShade')} />
      {!shaded && (
        <>
          <div ref={listRef} role="listbox" tabIndex={0} aria-label="Playlist" aria-multiselectable="true" data-classic-pl-list
            className="absolute overflow-hidden focus-visible:outline focus-visible:outline-1"
            style={{ left: 12, top: 20, width: w - 32, height: h - 58, padding: '3px 0', background: 'var(--lcdbg)', ...pickerOutline, fontFamily: 'Arial, Helvetica, sans-serif', fontSize: 9 }}
            onWheel={(e) => setScroll((v) => Math.max(0, Math.min(maxScroll, v + Math.sign(e.deltaY) * 2)))}
            onKeyDown={(e) => {
              const at = anchor >= 0 ? anchor : s.index;
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault(); e.stopPropagation();
                const i = Math.max(0, Math.min(s.items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
                if (s.items[i]) { setPicked(new Set([s.items[i].id])); setAnchor(i); if (i < first) setScroll(i); else if (i >= first + perPage) setScroll(i - perPage + 1); }
              } else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); e.stopPropagation(); playAt(at); }
              else if ((e.key === 'Delete' || e.key === 'Backspace') && picked.size) { e.preventDefault(); e.stopPropagation(); ACTIONS.rem.sel(); }
            }}>
            {s.items.slice(first, first + perPage).map((t, k) => {
              const i = first + k, cur = i === s.index, sel = picked.has(t.id);
              return (
                <div key={t.id} role="option" aria-selected={sel} data-classic-pl-row={i} onClick={(e) => onRow(e, i)} onDoubleClick={() => playAt(i)}
                  className="flex items-center gap-1 px-[3px] whitespace-nowrap"
                  style={{ height: PL_TRACK_H, lineHeight: `${PL_TRACK_H}px`, color: cur ? 'var(--amp-pl-current, var(--lcd))' : 'var(--lcd)', background: sel ? 'var(--amp-pl-sel, transparent)' : undefined }}>
                  <span className="flex-1 min-w-0 overflow-hidden text-ellipsis">{i + 1}. {cur && s.nowTitle && t.kind === 'radio' ? `${t.title} - ${s.nowTitle}` : t.title}</span>
                  <span className="pr-[3px]">{fmtDur(t)}</span>
                </div>
              );
            })}
          </div>
          <div role="scrollbar" aria-label="Scroll the playlist" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={maxScroll} aria-valuenow={first}
            data-classic-pl="scroll" style={box([w - 20, 20, 20, h - 58])} onPointerDown={startScroll} />
          {Object.keys(PL_MENUS).map((m) => (
            <button key={m} type="button" aria-label={`${m.toUpperCase()} menu`} aria-expanded={menu === m} data-classic-pl={`menu-${m}`} className={HIT}
              style={{ ...box([menuX(m), h - 12 - 18, 22, 18]), ...pickerOutline }} onClick={() => setMenu((v) => (v === m ? '' : m))} />
          ))}
          {menu && (
            <div role="menu" data-classic-pl-menu={menu} className="absolute z-30 flex flex-col-reverse" style={{ left: menuX(menu), bottom: 12, width: 22 }}
              onPointerLeave={() => setHot('')} onKeyDown={(e) => { if (e.key === 'Escape') setMenu(''); }}>
              <div aria-hidden="true" className="absolute" style={{ left: -3, bottom: 0 }}>
                <SpriteBox sheet={sheets.pledit} sx={PL_MENUS[menu].bar[0]} sy={PL_MENUS[menu].bar[1]} w={3} h={PL_MENUS[menu].bar[2]} />
              </div>
              {PL_MENUS[menu].items.map(([id, sx, sy]) => (
                <button key={id} type="button" role="menuitem" aria-label={LABELS[menu][id]} title={LABELS[menu][id]} data-classic-pl-item={`${menu}-${id}`}
                  className="p-0 m-0 border-0 bg-transparent block" onPointerEnter={() => setHot(id)} onFocus={() => setHot(id)}
                  onClick={() => { setMenu(''); ACTIONS[menu][id]?.(); }}>
                  <SpriteBox sheet={sheets.pledit} sx={hot === id ? sx + 23 : sx} sy={sy} w={22} h={18} />
                </button>
              ))}
            </div>
          )}
          {mini.map(([k, label, fn], i) => (
            <button key={k} type="button" aria-label={label} data-classic-pl={`mini-${k}`} className={HIT} style={{ ...box([w - 150 + 3 + i * 10, h - 38 + 22, 10, 10]), ...pickerOutline }} onClick={fn} />
          ))}
          {steps[0] > 2 && <PlaylistMiniVis x={w - 225 + 2} y={h - 38 + 12} vis={skin.vis} />}
          <div aria-hidden="true" data-classic-pl="resize" className="absolute cursor-nwse-resize" style={{ right: 0, bottom: 0, width: 20, height: 20, touchAction: 'none' }} onPointerDown={startResize} />
        </>
      )}
    </div>
  );
}
