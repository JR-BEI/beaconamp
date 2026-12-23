'use client';
// BeaconAmp: a Winamp-style player for internet radio and local files. This component is only
// controls: the audio, EQ and analyser live in lib/beaconamp/engine.js.
//
// Top section: LCD (state, time, mini visualizer), marquee, chips, signal light, volume, balance,
// cover, seek, transport, and the clutterbar (options, pop-out, info, double size, visualizer).
// Below: the docked visualizer, the equalizer, and the playlist editor with its sources
// (Playlist / Radio / Files / YouTube / Spotify), each list scrolling in its own frame. Each section
// shades to a strip, and the visualizer and playlist resize from their bottom edge. When the
// current track is a YouTube or Spotify link, a stage hosts its embed; YouTube's terms want its
// player visible, so the stage stays on screen while it plays.
// A dropped or loaded .wsz skin recolours the player; one with its bitmaps can draw the classic
// windows from them (components/BeaconAmpClassic.js).
// Keyboard (only while focus is inside the player, never global): Z prev · X play · C pause ·
// V stop · B next · J jump · L open · Space pause/resume · ↑/↓ volume · ←/→ seek 5 s ·
// Ctrl+D double size · Ctrl+W shade.
import { Fragment, createContext, forwardRef, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAmp, engine } from '../lib/beaconamp/use-amp';
import { searchStations, linkTitle } from '../lib/beaconamp/client-api';
import { GENRES, EQ_BANDS, EQ_PRESETS, EQ_MIN, EQ_MAX } from '../lib/beaconamp/constants';
import { hostSettings } from '../lib/beaconamp/host';
import { parseYouTube, parseSpotify } from '../lib/beaconamp/links';
import { parsePlaylistText, toM3u } from '../lib/beaconamp/playlist-file';
import { drawText, textWidth, GLYPH_H, GLYPH_W, GAP } from '../lib/beaconamp/pixel-font';
import { fuzzyFilter } from '../lib/beaconamp/fuzzy';
import { importWsz } from '../lib/beaconamp/wsz';
import ClassicMain, { useClassicSkin, keepClassicSkin } from './BeaconAmpClassic';
import { ClassicEq, ClassicPlaylist } from './BeaconAmpClassicWindows';
import dynamic from 'next/dynamic';
import { SECTION_HEIGHTS, VIS_AUTO_PX, VIS_CYCLES, SLEEP_MINS, snapHeight } from '../lib/beaconamp/playlist';
import { DOCK_IDS, DETACH_PX, MIN_DOCK_VW, snapRect, settleDock, floatPos, clampFloat } from '../lib/beaconamp/dock';
import { monogram, isHlsTrack } from '../lib/beaconamp/stations';
import { sizedArt } from '../lib/beaconamp/cover-art';
import { drawMini, makeMiniState, vizLabel } from '../lib/beaconamp/mini-vis';
import { WALLPAPER_LABELS } from '../lib/vis/currents';
import { useSkin } from '../lib/skins/use-skin';
import { SKINS, SKIN_IDS, resolveTokens, applySkin, cycleSkinId, readCurrentSkinId } from '../lib/skins/index';
import { Button, Input } from './ui';
// Deck mode loads the kit (its CSS and scripts) only when it is switched on.
const BeaconAmpDeck = dynamic(() => import('./BeaconAmpDeck'), { ssr: false });

const ICON = {
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  eject: 'M5 14h14L12 6 5 14zM5 18h14',
  caret: 'M7 10l5 5 5-5',
  prev: 'M6 5v14M18 6l-9 6 9 6V6z',
  play: 'M7 5l12 7-12 7V5z',
  pause: 'M8 5v14M16 5v14',
  stop: 'M6 6h12v12H6z',
  next: 'M18 5v14M6 6l9 6-9 6V6z',
  plus: 'M12 5v14M5 12h14',
  x: 'M7 7l10 10M17 7L7 17',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5z',
  heart: 'M12 20s-7-4.4-9.2-8.6C1.3 8.4 3 5 6.4 5c2 0 3.3 1.1 4 2.3h3.2c.7-1.2 2-2.3 4-2.3C21 5 22.7 8.4 21.2 11.4 19 15.6 12 20 12 20z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  back: 'M15 18l-6-6 6-6',
  fwd: 'M9 18l6-6-6-6',
  up: 'M6 15l6-6 6 6',
};
function Icon({ d, size = 16, filled = false }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

const fmtTime = (s) => {
  if (!Number.isFinite(s) || s < 0) return '00:00';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60);
  return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m).padStart(2, '0')) + ':' + String(x).padStart(2, '0');
};
const STATE_GLYPH = { playing: '▶', paused: '‖', stopped: '■', loading: '…' };
const KIND_TAG = { radio: 'RADIO', file: 'FILE', yt: 'YT', sp: 'SPOT' };
const SOURCE = { radio: 'RADIO', file: 'FILE', yt: 'YOUTUBE', sp: 'SPOTIFY' };
// Winamp look: readouts wear the skin's LCD tokens in a
// sunken bevel; --glow rides alone (it may be `none`, which would void a combined shadow list).
const SUNKEN = { borderStyle: 'solid', borderWidth: 1, borderColor: 'var(--sh2) var(--hi1) var(--hi1) var(--sh2)', borderRadius: 2 };
const LCD = { ...SUNKEN, background: 'var(--lcdbg)', color: 'var(--lcd)' };
const LCD_GLOW = { ...LCD, boxShadow: 'var(--glow)' };
// Lists and embeds that hold ordinary UI text keep the input surface.
const INSET = { ...SUNKEN, background: 'var(--bg-input)' };
const RAISED = { borderStyle: 'solid', borderWidth: 1, borderColor: 'var(--hi2) var(--sh2) var(--sh2) var(--hi2)', borderRadius: 2 };
const SLIDER = { accentColor: 'var(--text-secondary)' };
const DIM = { opacity: 0.62 };
const prefersReducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Skin tokens → canvas colour strings (a scratch context normalises var()/color-mix output).
const VIS_TOKENS = { low: '--desktop-vis-low', mid: '--desktop-vis-mid', high: '--desktop-vis-high', peak: '--desktop-vis-peak', bg: '--lcdbg' };
// Read from `el` (the canvas), so BeaconAmp's own skin colours it, not the app's.
function readVisColors(el) {
  const cs = getComputedStyle(el);
  const scratch = document.createElement('canvas').getContext('2d');
  const out = {};
  for (const [k, token] of Object.entries(VIS_TOKENS)) {
    const raw = cs.getPropertyValue(token).trim();
    let v = '';
    if (scratch && raw) { scratch.fillStyle = 'transparent'; scratch.fillStyle = raw; v = scratch.fillStyle; }
    out[k] = v;
  }
  out.low ||= out.mid || out.peak; out.mid ||= out.low; out.high ||= out.mid; out.peak ||= out.high;
  return out;
}

// ─── top strip ───────────────────────────────────────────────────────────────
// The LCD's lit and unlit dot colours from the skin (BeaconAmp's own), re-read on a skin change.
function lcdPalette(el) {
  const sc = document.createElement('canvas').getContext('2d');
  const css = getComputedStyle(el);
  const raw = css.getPropertyValue('--lcd').trim() || css.getPropertyValue('--semantic-positive').trim();
  // The canvas normalises any opaque CSS colour to #rrggbb; unlit dots are the same at ~9% (hex alpha 17).
  let on = raw;
  if (sc && raw) { sc.fillStyle = raw; on = sc.fillStyle; }
  const off = /^#[0-9a-f]{6}$/i.test(on) ? `${on}17` : on;
  return { on, off };
}
function useLcdPalette(ref, onChange) {
  const pal = useRef({ on: '', off: '' });
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => { pal.current = lcdPalette(el); cb.current?.(); };
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-skin', 'style', 'class'] });
    const amp = el.closest('[data-amp-skin]');
    if (amp) mo.observe(amp, { attributes: true, attributeFilter: ['data-amp-skin', 'style'] });
    return () => mo.disconnect();
  }, [ref]);
  return pal;
}
const sizeCanvas = (c) => {
  const r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
  const W = Math.max(1, Math.round(r.width * d)), H = Math.max(1, Math.round(r.height * d));
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  return d;
};

// The scrolling title in BeaconAmp's dot-matrix font: it steps one dot at a time, loops
// with " *** ", and a drag scrubs it, as Winamp's did. Text that fits stays still.
const MARQUEE_DOT = 2;
const MARQUEE_SEP = '  ***  ';
function Marquee({ text }) {
  const canvasRef = useRef(null);
  const st = useRef({ off: 0, drag: null, text });
  st.current.text = text;
  const pal = useLcdPalette(canvasRef);
  useEffect(() => { st.current.off = 0; }, [text]);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return undefined;
    const still = prefersReducedMotion();
    let raf = 0, last = 0;
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden || now - last < 45) return;
      last = now;
      const d = sizeCanvas(c), px = Math.max(1, Math.round(MARQUEE_DOT * d));
      const g = c.getContext('2d');
      const t = st.current.text, loop = t + MARQUEE_SEP;
      const fits = textWidth(t) * px <= c.width - 2 * px;
      const loopW = textWidth(loop) + GAP;
      if (!fits && !still && !st.current.drag) st.current.off = (st.current.off + 1) % loopW;
      const off = fits ? 0 : st.current.off;
      g.clearRect(0, 0, c.width, c.height);
      const y = Math.round((c.height - GLYPH_H * px) / 2);
      const x0 = px - off * px;
      drawText(g, fits ? t : loop, x0, y, px, pal.current.on, pal.current.off);
      if (!fits) drawText(g, loop, x0 + loopW * px, y, px, pal.current.on, pal.current.off);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [pal]);
  const onDown = (e) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    st.current.drag = { x: e.clientX, off: st.current.off };
  };
  const onMove = (e) => {
    const dr = st.current.drag;
    if (!dr) return;
    const loopW = textWidth(st.current.text + MARQUEE_SEP) + GAP;
    st.current.off = (((Math.round(dr.off - (e.clientX - dr.x) / MARQUEE_DOT)) % loopW) + loopW) % loopW;
  };
  const onUp = () => { st.current.drag = null; };
  return (
    <div data-amp-marquee className="relative px-1 py-1 overflow-hidden" style={LCD_GLOW} title={text}>
      <canvas ref={canvasRef} aria-hidden="true" className="block w-full cursor-ew-resize" style={{ height: 22, touchAction: 'none' }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
      <span className="sr-only">{text}</span>
    </div>
  );
}

// Winamp's mono / stereo lights, lit from the stream's real channel count (unknown: both dark).
function StereoLight({ ch }) {
  const lit = (n) => ({ color: ch === n ? 'var(--lcd)' : 'var(--text-ghost)', opacity: ch === n ? 1 : 0.5 });
  return (
    <span data-amp-channels={ch || 'unknown'} className="inline-flex items-baseline gap-1.5 font-mono text-[10px] font-bold px-1.5 py-0.5" style={LCD}
      title={ch ? (ch === 2 ? 'Stereo stream' : 'Mono stream') : 'Channel count unknown for this source'}>
      <span style={lit(1)}>MONO</span><span style={lit(2)}>STEREO</span>
    </span>
  );
}

function SignalLight({ signal }) {
  const look = signal === 'live'
    ? { label: 'LIVE FFT', color: 'var(--semantic-positive)' }
    : signal === 'simulated'
      ? { label: 'SIMULATED', color: 'var(--semantic-caution)' }
      : { label: 'NO SIGNAL', color: 'var(--text-dim)' };
  return (
    <span data-amp-signal={signal} className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold px-2 py-0.5"
      style={{ ...LCD, color: look.color }}
      title="LIVE FFT: the visualizer reads the actual audio. SIMULATED: the source hides its audio from the page.">
      <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: signal === 'none' ? 'var(--text-ghost)' : look.color }} />
      {look.label}
    </span>
  );
}

function LcdChip({ value, unit }) {
  return (
    <span className="inline-flex items-baseline gap-1 font-mono text-[12px] px-2 py-0.5" style={LCD}>
      <b>{value}</b>{unit && <small style={DIM}>{unit}</small>}
    </span>
  );
}

function SliderRow({ label, title, disabled, fill, ...props }) {
  return (
    <label className="grid items-center gap-2 font-mono text-[10px] font-bold" title={title} style={{ gridTemplateColumns: '28px 1fr', color: 'var(--text-dim)', opacity: disabled ? 0.45 : 1 }}>
      <span>{label}</span>
      <input type="range" className="amp-range w-full" disabled={disabled} style={fill ? { '--amp-fill': fill } : undefined} {...props} />
    </label>
  );
}

// A Winamp toggle: a bevelled button with an LED. Pressed while on.
function Toggle({ on, children, className = '', ...props }) {
  return (
    <button type="button" aria-pressed={!!on} className={`amp-bevel inline-flex items-center gap-1.5 h-[22px] px-1.5 font-mono text-[10px] font-bold ${className}`} {...props}>
      <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: on ? 'var(--semantic-positive)' : 'var(--text-ghost)' }} />
      {children}
    </button>
  );
}

// A plain bevelled button (transport, playlist bar, source bar).
function Bevel({ children, className = '', ...props }) {
  return <button type="button" className={`amp-bevel inline-flex items-center justify-center gap-1 font-mono text-[10.5px] font-bold select-none ${className}`} {...props}>{children}</button>;
}

// Volume fill: green at the bottom of the travel, toward red at the top.
const volFill = (pct) => `linear-gradient(to right, color-mix(in srgb, var(--semantic-negative) ${pct}%, var(--semantic-positive)) ${pct}%, var(--lcdbg) ${pct}%)`;
const seekFill = (pct) => `linear-gradient(to right, var(--lcd) ${pct}%, var(--lcdbg) ${pct}%)`;

// The cover beside VOL/BAL: the song's matched cover, else the station's logo, else its initials
//.
const ART_PX = 68;
const LCD_VIS_PX = 40;
// ─── host options ─────────────────────────────────────────────────────────────
// A page that embeds the player passes `host` (see BeaconAmp's props); the parts below read it from
// here. Without one, the player is the public demo: a page layout, no desktop extras, Spotify by
// link only.
//   layout: 'page' | 'window'. 'window' fills a host window and shrinks its sections to fit it;
//     the window's body scrolls only once every section is at its floor.
//   desktop: true adds the desktop wallpaper's brightness ("Desktop bars") to the O menu.
//   spotify: an account integration, { Tab, useState, activate, refreshStatus, toggleSaved,
//     setShuffle, setRepeat, nextRepeat }. Tab replaces the Spotify link tab; useState() → { now,
//     saved, premium, mode, remoteName, unavailable } feeds the LCD chips, the Liked Songs heart and
//     Spotify's own SHUF/REP.
//   embedNotes: { pauseWhen, whileOpen }. When YouTube pauses ('when the player scrolls out of
//     view'), and whether embeds play only while the player is open.
const PUBLIC_HOST = Object.freeze({
  layout: 'page', desktop: false, spotify: null,
  embedNotes: Object.freeze({ pauseWhen: 'when the player scrolls out of view', whileOpen: false }),
});
const HostContext = createContext(PUBLIC_HOST);
const END_PAD = 12; // window layout: a 6px flex gap + a 6px spacer
const useHost = () => useContext(HostContext);
const NO_SP = Object.freeze({ unavailable: {} });
const useNoSpotify = () => NO_SP;

function ArtTile({ s, px = ART_PX }) {
  const host = useHost();
  const cur = s.current;
  const song = s.art?.art ? sizedArt(s.art.art, px > 100 ? 400 : 200) : '';
  const logo = cur?.kind === 'radio' && cur.favicon ? cur.favicon : '';
  const src = song || logo;
  const [failed, setFailed] = useState('');
  const show = src && failed !== src;
  const kind = show ? (song ? 'song' : 'logo') : cur ? 'initials' : 'none';
  const title = s.art?.title
    ? `${s.art.artist} — ${s.art.title}${s.art.album ? ` · ${s.art.album}` : ''}\nCover from Apple’s iTunes search`
    : host.spotify && s.art?.art ? 'Cover from Spotify' : cur?.title || '';
  return (
    <div data-amp-art={kind} title={title || undefined} className="shrink-0 grid place-items-center overflow-hidden"
      style={{ ...LCD, width: px, height: px }}>
      {show
        ? <img key={src} src={src} alt="" width={px} height={px} referrerPolicy="no-referrer" onError={() => setFailed(src)}
            className={song ? 'w-full h-full object-cover' : 'w-4/5 h-4/5 object-contain'} />
        : <span aria-hidden="true" className="font-mono text-[18px] font-bold" style={{ color: 'var(--text-dim)' }}>{cur ? monogram(cur.title) : ''}</span>}
    </div>
  );
}

// Winamp's clutterbar: O options, A pop-out mini player, I track info, D double size,
// V visualizer.
function Popover({ face, label, amp, wide, children }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" data-amp-clutter={amp} aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen((v) => !v)}
        className="amp-bevel w-[12px] h-[14px] grid place-items-center font-mono text-[8px] font-bold leading-none">{face}</button>
      {open && (
        <div role="menu" data-amp-clutter-menu={amp} className={`absolute left-[16px] top-0 z-30 flex flex-col py-1 ${wide ? 'min-w-[260px]' : 'min-w-[190px]'}`}
          style={{ ...RAISED, background: 'var(--bg-elevated)', boxShadow: 'var(--shadow-2)' }}
          onClick={(e) => { if (e.target.closest('[role=menuitem]')) setOpen(false); }}
          onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
          {children}
        </div>
      )}
    </div>
  );
}
const Item = ({ children, on, ...p }) => (
  <button type="button" role="menuitem" className="text-left px-3 py-1 text-[12.5px] flex items-center gap-2 hover:[background:var(--bg-card-hover)] disabled:opacity-40" style={{ color: 'var(--text-primary)' }} {...p}>
    {on !== undefined && <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: on ? 'var(--semantic-positive)' : 'var(--text-ghost)' }} />}
    {children}
  </button>
);
// Sleep-timer minutes left, ticking on its own (the engine emits only when the timer changes).
function useSleepLeft(sleepAt) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!sleepAt) return undefined;
    const id = setInterval(() => setN((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [sleepAt]);
  return sleepAt ? Math.max(0, sleepAt - Date.now()) : 0;
}
const fmtLeft = (ms) => { const sec = Math.ceil(ms / 1000); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
function SleepChip({ sleepAt }) {
  const left = useSleepLeft(sleepAt);
  return left > 0 ? <span data-amp-sleep-chip title="Sleep timer: playback fades out over the last 30 seconds, then stops"><LcdChip value={fmtLeft(left)} unit="sleep" /></span> : null;
}

const MENU_LABEL = { color: 'var(--text-dim)' };
// Extras, in the O menu: sleep timer, wake-to-radio, the desktop bars' brightness (desktop hosts
// only), startup sound.
function ExtrasMenu({ s }) {
  const host = useHost();
  const left = useSleepLeft(s.sleepAt);
  const stations = s.items.filter((t) => t.kind === 'radio');
  const wake = s.wake;
  const toggleWake = () => {
    const on = !wake.on;
    // Ask once, on this click, so a blocked autoplay can still ring through a notification.
    if (on && window.Notification?.permission === 'default') { try { window.Notification.requestPermission(); } catch {} }
    engine.setWake({ on, id: wake.id || stations[0]?.id || '' });
  };
  return (
    <>
      <div className="px-3 pt-1.5 pb-0.5 text-[11px] font-semibold uppercase tracking-wide" style={MENU_LABEL}>
        Sleep timer{left > 0 ? ` · ${fmtLeft(left)} left` : ''}
      </div>
      <div className="flex gap-1 px-3 pb-1" data-amp="sleep">
        {SLEEP_MINS.map((m) => {
          const on = m ? left > 0 && Math.abs(s.sleepAt - Date.now() - m * 60000) < 1500 : !left;
          return (
            <button key={m} type="button" role="menuitem" data-amp-sleep={m} aria-pressed={on} onClick={() => engine.setSleep(m)}
              className="amp-bevel h-[20px] px-1.5 font-mono text-[10.5px]">{m ? `${m}m` : 'Off'}</button>
          );
        })}
      </div>
      <div className="px-3 pt-1.5 pb-0.5 text-[11px] font-semibold uppercase tracking-wide" style={MENU_LABEL}>Wake to radio</div>
      <Item on={wake.on} data-amp="wake-toggle" onClick={toggleWake} disabled={!stations.length && !wake.on}>
        {wake.on ? `On at ${wake.time}` : stations.length ? 'Off' : 'Add a station first'}
      </Item>
      <div className="flex items-center gap-1.5 px-3 py-1" onClick={(e) => e.stopPropagation()}>
        <input type="time" aria-label="Wake time" data-amp="wake-time" value={wake.time} onChange={(e) => e.target.value && engine.setWake({ time: e.target.value })}
          className="h-[24px] px-1 text-[12px] font-mono" style={{ background: 'var(--bg-input)', color: 'var(--text-primary)', border: '1px solid var(--border)' }} />
        <select aria-label="Wake station" data-amp="wake-station" value={wake.id} onChange={(e) => engine.setWake({ id: e.target.value })}
          className="h-[24px] min-w-0 flex-1 text-[12px]" style={{ background: 'var(--bg-input)', color: 'var(--text-primary)', border: '1px solid var(--border)' }}>
          {!stations.some((t) => t.id === wake.id) && <option value="">First station in the playlist</option>}
          {stations.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
      </div>
      <p className="px-3 pb-1 m-0 text-[11px] leading-snug max-w-[300px]" style={MENU_LABEL}>
        Works while this tab stays open, and only after a click on the page since it loaded (the browser’s autoplay rule). Otherwise you get a notification instead.
      </p>
      {host.desktop && (
        <>
          <div className="px-3 pt-1.5 pb-0.5 text-[11px] font-semibold uppercase tracking-wide" style={MENU_LABEL}>Desktop bars</div>
          <label className="flex items-center gap-2 px-3 py-1 text-[12px]" style={{ color: 'var(--text-primary)' }} onClick={(e) => e.stopPropagation()}>
            Brightness
            <input type="range" min={10} max={100} step={5} data-amp="wall-bright" value={Math.round(s.wallBright * 100)}
              onChange={(e) => engine.setLayout({ wallBright: Number(e.target.value) / 100 })} className="flex-1" />
            <span className="font-mono tabular-nums w-[34px] text-right">{Math.round(s.wallBright * 100)}%</span>
          </label>
        </>
      )}
      <Item on={s.sting} data-amp="sting" onClick={() => { const on = !s.sting; engine.setLayout({ sting: on }); if (on) engine.playSting(true); }}>Startup sound</Item>
    </>
  );
}

function Clutterbar({ s }) {
  // Document Picture-in-Picture is Chromium-only: no API, no A button. Read after mount so
  // the server render and the first client render agree.
  const [pipOk, setPipOk] = useState(false);
  useEffect(() => { setPipOk(typeof window.documentPictureInPicture?.requestWindow === 'function'); }, []);
  const cur = s.current;
  const info = cur ? [
    ['Title', s.nowTitle || cur.title],
    ['Source', SOURCE[cur.kind] || cur.kind],
    ['Address', cur.url && !cur.url.startsWith('blob:') ? cur.url : cur.uri || (cur.vid ? `youtube.com/watch?v=${cur.vid}` : '')],
    ['Bitrate', s.streamInfo?.br ? `${s.streamInfo.br} kbps` : cur.bitrate ? `${cur.bitrate} kbps` : ''],
    ['Sample rate', s.streamInfo?.sr ? `${s.streamInfo.sr} Hz` : ''],
    ['Channels', s.streamInfo?.ch ? (s.streamInfo.ch === 2 ? 'Stereo' : 'Mono') : ''],
    ['Length', cur.kind === 'radio' ? 'Live' : Number.isFinite(cur.dur) ? fmtTime(cur.dur) : ''],
    ['Visualizer', s.signal === 'live' ? 'Reads the real audio' : s.signal === 'simulated' ? 'Simulated (the source hides its audio)' : ''],
  ].filter(([, v]) => v) : [];
  return (
    <div data-amp-clutterbar className="flex flex-col gap-[2px] pt-0.5">
      <Popover face="O" label="Options" amp="o" wide>
        <Item onClick={engine.resetLayout}>Reset layout</Item>
        <Item on={s.doubleSize} onClick={() => engine.setLayout({ doubleSize: !s.doubleSize })}>Double size (Ctrl+D)</Item>
        <Item on={s.eqAuto} onClick={() => engine.setEqAuto(!s.eqAuto)}>EQ: auto per track</Item>
        <Item onClick={() => engine.flash('Keys: Z prev · X play · C pause · V stop · B next · J jump · L open · Ctrl+D double · Ctrl+W shade')}>Keyboard shortcuts</Item>
        <ExtrasMenu s={s} />
      </Popover>
      {pipOk && (
        <button type="button" data-amp-clutter="a" aria-label="Pop out the mini player (stays on top)" title="Pop out the mini player (stays on top)"
          // requestWindow needs this click's user activation, so the event is sent synchronously.
          onClick={() => window.dispatchEvent(new CustomEvent('beaconamp:popout'))}
          className="amp-bevel w-[12px] h-[14px] grid place-items-center font-mono text-[8px] font-bold leading-none">A</button>
      )}
      <Popover face="I" label="Track info" amp="i" wide>
        {info.length ? (
          <dl className="px-3 py-1 grid gap-x-3 gap-y-0.5 text-[12px]" style={{ gridTemplateColumns: 'auto minmax(0,1fr)', color: 'var(--text-primary)' }}>
            {info.map(([k, v]) => <Fragment key={k}><dt style={{ color: 'var(--text-dim)' }}>{k}</dt><dd className="m-0 break-all">{v}</dd></Fragment>)}
          </dl>
        ) : <span className="px-3 py-1 text-[12px]" style={{ color: 'var(--text-dim)' }}>Nothing loaded.</span>}
      </Popover>
      <button type="button" data-amp-clutter="d" aria-pressed={!!s.doubleSize} aria-label="Double size" title="Double size (Ctrl+D)"
        onClick={() => engine.setLayout({ doubleSize: !s.doubleSize })}
        className="amp-bevel w-[12px] h-[14px] grid place-items-center font-mono text-[8px] font-bold leading-none">D</button>
      <Popover face="V" label="Visualizer" amp="v">
        <Item onClick={() => engine.cycleViz(1)}>LCD: next style ({vizLabel(s.vizMode)})</Item>
        <Item on={s.showVis} onClick={() => engine.setLayout({ showVis: !s.showVis })}>Visualizer section</Item>
        <Item onClick={engine.openBigVis}>Full-size visualizer</Item>
      </Popover>
    </div>
  );
}

const BAL_OFF = 'Balance works on Radio and Files only: YouTube and Spotify play outside the page’s audio, so it can’t be panned.';

function TopStrip({ s, onBigVis, onEject }) {
  const host = useHost();
  const useSp = host.spotify?.useState || useNoSpotify;
  const sp = useSp();
  const canvasRef = useRef(null);
  const timeRef = useRef(null);
  const clockRef = useRef(null);
  const clockText = useRef('');
  const clockPal = useLcdPalette(clockRef, () => { clockText.current = ''; });
  const seekRef = useRef(null);
  const seeking = useRef(false);
  const [remaining, setRemaining] = useState(false);
  const remRef = useRef(remaining);
  remRef.current = remaining;
  const sRef = useRef(s);
  sRef.current = s;

  // One rAF loop: mini visualizer, clock and seek position (none of it goes through React).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const g = canvas.getContext('2d');
    let colors = readVisColors(canvas);
    const mo = new MutationObserver(() => { colors = readVisColors(canvas); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-skin', 'style', 'class'] });
    const ampRoot = canvas.closest('[data-beaconamp]');
    if (ampRoot) mo.observe(ampRoot, { attributes: true, attributeFilter: ['data-amp-skin', 'style'] });
    const mini = makeMiniState();
    const still = prefersReducedMotion();
    let raf = 0, lastDraw = 0;

    const draw = (now) => {
      const r = canvas.getBoundingClientRect(), d = window.devicePixelRatio || 1;
      const W = Math.max(1, Math.round(r.width * d)), H = Math.max(1, Math.round(r.height * d));
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      drawMini(g, sRef.current.vizMode, W, H, d, colors, mini, engine, now);
    };

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const { pos, dur } = engine.times();
      const st = sRef.current.state;
      const showRem = remRef.current && Number.isFinite(dur);
      // The clock in the dot-matrix font, redrawn only when its text changes.
      const tx = st === 'stopped' ? '00:00' : (showRem ? '-' : '') + fmtTime(showRem ? dur - pos : pos);
      const ck = clockRef.current;
      if (ck && tx !== clockText.current) {
        clockText.current = tx;
        if (timeRef.current) timeRef.current.textContent = tx;
        const d = sizeCanvas(ck), g = ck.getContext('2d');
        const px = Math.max(1, Math.min(Math.floor(ck.height / GLYPH_H), Math.floor(ck.width / Math.max(1, textWidth(tx)))));
        g.clearRect(0, 0, ck.width, ck.height);
        drawText(g, tx, 0, Math.round((ck.height - GLYPH_H * px) / 2), px, clockPal.current.on, clockPal.current.off);
        void d;
      }
      if (seekRef.current && !seeking.current) {
        const v = Number.isFinite(dur) && dur > 0 ? Math.round((pos / dur) * 1000) : 0;
        seekRef.current.value = String(v);
        seekRef.current.style.setProperty('--amp-fill', seekFill(v / 10));
      }
      if (still && now - lastDraw < 500) return; // reduced motion: 2 fps
      lastDraw = now;
      if (!document.hidden) draw(now);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); mo.disconnect(); };
  }, []);

  const cur = s.current;
  const viaSp = !!host.spotify && s.via === 'spotify' && cur?.kind === 'sp';
  const spNow = viaSp ? sp.now : null;
  const marquee = s.notice?.fresh
    ? s.notice.text
    : viaSp && s.nowTitle
      ? `${s.index + 1}. ${s.nowTitle}`
      : cur
      ? `${s.index + 1}. ${cur.title}${s.nowTitle && s.nowTitle !== cur.title ? `  ·  ${s.nowTitle}` : ''}${cur.dur ? ` (${fmtTime(cur.dur)})` : ''}`
      : 'BEACONAMP  ·  pick a station or drop some files';

  return (
    <div className="flex flex-col gap-1.5 shrink-0">
      <div data-amp-top className="grid gap-2" style={{ gridTemplateColumns: '12px 176px minmax(0, 1fr)' }}>
        <Clutterbar s={s} />
        <div className="flex flex-col gap-1 p-2" style={LCD_GLOW}>
          <div className="flex items-center gap-2 font-mono">
            <span data-amp-state={s.state} className="text-[16px] w-4 text-center" style={{ opacity: s.state === 'paused' ? 0.6 : 1 }}>{STATE_GLYPH[s.state]}</span>
            <button type="button" onClick={() => { setRemaining((v) => !v); clockText.current = ''; }} title="Elapsed / remaining" data-amp-clock
              className="flex-1 min-w-0" style={{ opacity: s.state === 'paused' ? 0.6 : 1 }}>
              <canvas ref={clockRef} aria-hidden="true" className="block w-full" style={{ height: 28 }} />
              <span ref={timeRef} className="sr-only">00:00</span>
            </button>
          </div>
          <canvas ref={canvasRef} data-amp-viz={s.vizMode} onClick={(e) => engine.cycleViz(e.shiftKey ? -1 : 1)}
            role="button" aria-label={`Visualizer: ${vizLabel(s.vizMode)}. Click for the next style`}
            title={`${vizLabel(s.vizMode)} · Click: next style (Shift: back)`} className="block w-full cursor-pointer" style={{ height: LCD_VIS_PX }} />
        </div>
        <div className="flex flex-col gap-1.5 min-w-0">
          <Marquee text={marquee} />
          <div className="flex gap-2 min-w-0">
            <div className="flex flex-col gap-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {viaSp ? (
                  <>
                    <LcdChip value="SPOTIFY" />
                    {sp.premium && <span data-amp-premium><LcdChip value="PREMIUM" /></span>}
                    {sp.mode === 'remote' && sp.remoteName && <LcdChip value={sp.remoteName.toUpperCase().slice(0, 18)} unit="remote" />}
                  </>
                ) : (
                  <>
                    <LcdChip value={s.streamInfo?.br || cur?.bitrate || '---'} unit="kbps" />
                    <LcdChip value={s.streamInfo?.sr ? Math.round(s.streamInfo.sr / 100) / 10 : s.sampleRate ? Math.round(s.sampleRate / 1000) : '--'} unit="kHz" />
                    <StereoLight ch={s.streamInfo?.ch} />
                    <LcdChip value={cur ? (s.via === 'plain' ? 'DIRECT' : cur.kind === 'radio' && isHlsTrack(cur) ? 'HLS' : SOURCE[cur.kind] || cur.kind.toUpperCase()) : 'IDLE'} />
                  </>
                )}
                <SignalLight signal={s.signal} />
                <SleepChip sleepAt={s.sleepAt} />
              </div>
              <SliderRow label="VOL" aria-label="Volume" min={0} max={100} value={Math.round(s.volume * 100)} fill={volFill(Math.round(s.volume * 100))}
                onChange={(e) => engine.setVolume(Number(e.target.value) / 100)} />
              <SliderRow label="BAL" aria-label="Balance" min={-100} max={100} value={Math.round(s.balance * 100)} data-amp-bal
                disabled={!s.graph} title={s.graph ? 'Balance (double-click centres it)' : BAL_OFF}
                onChange={(e) => engine.setBalance(Number(e.target.value) / 100)} onDoubleClick={() => engine.setBalance(0)} />
            </div>
            <ArtTile s={s} />
          </div>
        </div>
      </div>
      {s.seekable || (cur && cur.kind !== 'radio') ? (
        <input ref={seekRef} type="range" min={0} max={1000} defaultValue={0} disabled={!s.seekable} aria-label="Seek" data-amp-seek
          className="amp-range w-full"
          onInput={() => { seeking.current = true; }}
          onChange={(e) => {
            const { dur } = engine.times();
            if (Number.isFinite(dur)) engine.seek((Number(e.target.value) / 1000) * dur);
            seeking.current = false;
          }} />
      ) : (
        // Live radio (or nothing loaded) has no position to seek to: a quiet strip, not a dead knob.
        <div data-amp-live-strip className="flex items-center gap-2 h-[14px] font-mono text-[10px] font-bold tracking-wider" style={{ color: 'var(--text-dim)' }}
          title={cur ? 'Live stream: there is nothing to seek' : undefined}>
          {cur && (
            <span className="inline-flex items-center gap-1.5 shrink-0" style={{ color: s.state === 'playing' ? 'var(--semantic-positive)' : 'var(--text-dim)' }}>
              <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor' }} />
              LIVE
            </span>
          )}
          <span aria-hidden="true" className="flex-1 h-[6px]" style={LCD} />
        </div>
      )}
      <div data-amp-transport className="flex items-center gap-1">
        {[
          ['prev', 'Previous (Z)', engine.prev],
          ['play', 'Play (X)', engine.play],
          ['pause', 'Pause (C)', engine.pause],
          ['stop', 'Stop (V)', engine.stop],
          ['next', 'Next (B)', engine.next],
        ].map(([k, label, fn]) => (
          <Bevel key={k} className="w-[30px] h-[22px]" aria-label={label} title={label} data-amp={k} onClick={fn}>
            <Icon d={ICON[k]} size={13} filled={k === 'play' || k === 'stop' || k === 'prev' || k === 'next'} />
          </Bevel>
        ))}
        <Bevel className="w-[30px] h-[22px] ml-1.5" aria-label="Open files (eject)" title="Open files" data-amp="eject" onClick={onEject}>
          <Icon d={ICON.eject} size={13} />
        </Bevel>
        <span className="flex-1" />
        {spNow && /^spotify:(track|episode):/.test(spNow.uri || '') && (
          <Button size="xs" variant="ghost" data-amp="sp-heart" aria-pressed={sp.saved === true}
            disabled={!!sp.unavailable['library-save']}
            aria-label={sp.saved ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
            title={sp.unavailable['library-save'] ? `Liked Songs unavailable: ${sp.unavailable['library-save']}` : sp.saved === null ? 'Save to Liked Songs' : sp.saved ? 'In your Liked Songs' : 'Save to Liked Songs'}
            onClick={host.spotify.toggleSaved} style={{ color: sp.saved ? 'var(--semantic-positive)' : 'var(--text-dim)' }}>
            <Icon d={ICON.heart} size={14} filled={sp.saved === true} />
          </Button>
        )}
        {spNow ? (
          <>
            <Toggle on={spNow.shuffle} data-amp="shuffle" title="Spotify’s shuffle" onClick={() => host.spotify.setShuffle(!spNow.shuffle)}>SHUF</Toggle>
            <Toggle on={spNow.repeat !== 'off'} data-amp="repeat" title={`Spotify’s repeat: ${spNow.repeat}`} onClick={() => host.spotify.setRepeat(host.spotify.nextRepeat(spNow.repeat))}>{spNow.repeat === 'track' ? 'REP 1' : 'REP'}</Toggle>
          </>
        ) : (
          <>
            <Toggle on={s.shuffle} data-amp="shuffle" onClick={() => engine.toggle('shuffle')}>SHUF</Toggle>
            <Toggle on={s.repeat} data-amp="repeat" onClick={() => engine.toggle('repeat')}>REP</Toggle>
          </>
        )}
        <span aria-hidden="true" className="w-1" />
        <Toggle on={s.showEq} data-amp="eq-toggle" title="Show or hide the equalizer" onClick={() => engine.setLayout({ showEq: !s.showEq })}>EQ</Toggle>
        <Toggle on={s.showPl} data-amp="pl-toggle" title="Show or hide the playlist editor" onClick={() => engine.setLayout({ showPl: !s.showPl })}>PL</Toggle>
        <Toggle on={s.showVis} data-amp="vis-toggle" title="Show or hide the visualizer" onClick={() => engine.setLayout({ showVis: !s.showVis })}>VIS</Toggle>
        <Bevel className="w-[24px] h-[22px]" data-amp="big-vis" onClick={onBigVis}
          aria-label="Full-size visualizer" title="Full-size visualizer (← → change, F full screen, Esc close)">
          <Icon d={ICON.expand} size={11} />
        </Bevel>
      </div>
    </div>
  );
}

// ─── tabs ────────────────────────────────────────────────────────────────────
const Frame = forwardRef(function Frame({ children, className = '', lcd = false, ...props }, ref) {
  return <div ref={ref} className={`flex-1 min-h-0 overflow-auto ${className}`} style={lcd ? LCD : INSET} {...props}>{children}</div>;
});
const Note = ({ children }) => <p className="text-[12px] m-0" style={{ color: 'var(--text-dim)' }}>{children}</p>;

// The station this row is, as the player sees it: 'playing' | 'paused' | 'loading' | null.
const onAirState = (s, url) => (s.current?.kind === 'radio' && s.current.url === url && s.state !== 'stopped' ? s.state : null);

// A row's 24px art: the station's logo, else its initials.
function RowArt({ src, name }) {
  // Keyed to the logo URL: the same station (same row key) can arrive with and without one.
  const [failedIcon, setFailedIcon] = useState('');
  return src && failedIcon !== src
    ? <img src={src} alt="" width={24} height={24} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedIcon(src)} className="w-6 h-6 object-contain rounded-sm" />
    : <span aria-hidden="true" className="w-6 h-6 rounded-sm grid place-items-center font-mono text-[10px] font-bold"
        style={{ background: 'color-mix(in srgb, var(--lcd) 12%, var(--lcdbg))', color: 'var(--lcd)', border: '1px solid color-mix(in srgb, var(--lcd) 25%, var(--lcdbg))' }}>{monogram(name)}</span>;
}

// The row chrome Radio and Playlist share: a hairline under each, a lit bar on the one that's on.
// pl: the playlist's own rows, which an imported .wsz can colour (R8a: --amp-pl-current for the
// current row's text, --amp-pl-sel for the selected row); other lists ignore those.
const rowStyle = (onAir, lit, pl) => ({
  borderBottom: '1px solid color-mix(in srgb, var(--lcd) 14%, var(--lcdbg))',
  color: pl?.cur ? 'var(--amp-pl-current, var(--lcd))' : 'var(--lcd)',
  background: pl?.sel ? `var(--amp-pl-sel, color-mix(in srgb, var(--lcd) ${lit}%, var(--lcdbg)))` : lit ? `color-mix(in srgb, var(--lcd) ${lit}%, var(--lcdbg))` : undefined,
  boxShadow: onAir ? `inset 3px 0 0 ${onAir === 'playing' ? 'var(--semantic-positive)' : 'var(--text-dim)'}` : undefined,
});

// PLAY, or PAUSE / RESUME on the row that's on.
function PlayButton({ name, onAir, onPlay, amp }) {
  const live = onAir === 'playing';
  return onAir ? (
    <Bevel data-amp={`${amp}-pause`} aria-label={`${live ? 'Pause' : 'Resume'} ${name}`} onClick={engine.pause}
      className="min-w-[68px] h-[22px]" style={{ color: live ? 'var(--semantic-positive)' : 'var(--text-secondary)' }}>
      {onAir === 'loading' ? 'TUNING' : live ? <><Icon d={ICON.pause} size={11} /> PAUSE</> : <><Icon d={ICON.play} size={11} filled /> RESUME</>}
    </Bevel>
  ) : (
    <Bevel data-amp={`${amp}-play`} aria-label={`Play ${name}`} onClick={onPlay} className="min-w-[68px] h-[22px]">
      <Icon d={ICON.play} size={11} filled /> PLAY
    </Bevel>
  );
}

function FavButton({ name, fav, onClick }) {
  return (
    <Bevel className="w-[24px] h-[22px]" aria-pressed={fav} aria-label={fav ? `Unfavourite ${name}` : `Favourite ${name}`} title="Favourite"
      onClick={onClick} style={{ color: fav ? 'var(--semantic-caution)' : 'var(--text-dim)' }}>
      <Icon d={ICON.star} size={12} filled={fav} />
    </Bevel>
  );
}

function StationRow({ st, fav, onAir }) {
  const meta = [st.tags, st.codec, st.bitrate ? `${st.bitrate}k` : '', st.country, st.votes ? `${st.votes} votes` : ''].filter(Boolean).join(' · ');
  return (
    <div data-amp-station={st.url} data-on-air={onAir || undefined} onDoubleClick={() => (onAir ? engine.pause() : engine.addStation(st, true))}
      className="grid items-center gap-2 px-2 py-1"
      style={{ gridTemplateColumns: '24px minmax(0,1fr) auto', ...rowStyle(onAir, onAir ? 16 : 0) }}>
      <RowArt src={st.favicon} name={st.name} />
      <div className="min-w-0">
        <div className="truncate text-[13px]" style={{ fontWeight: onAir ? 700 : undefined }} title={st.name}>{st.name}</div>
        {meta && <div className="truncate font-mono text-[10.5px]" style={DIM}>{meta}</div>}
      </div>
      <div className="flex items-center gap-1">
        <PlayButton amp="station" name={st.name} onAir={onAir} onPlay={() => engine.addStation(st, true)} />
        <Bevel className="w-[24px] h-[22px]" aria-label={`Add ${st.name} to the playlist`} title="Add to playlist" onClick={() => engine.addStation(st, false)}>
          <Icon d={ICON.plus} size={12} />
        </Bevel>
        <FavButton name={st.name} fav={fav} onClick={() => engine.toggleFavourite(st)} />
      </div>
    </div>
  );
}

// The playlist editor's list, rows built like Radio's: play, move up / down, favourite (stations),
// remove. ADD ▾ (sources and playlist files), SORT ▾, SAVE (.m3u), CLEAR and the total time act on
// the whole list, so they head it. R5c: Ctrl/⌘-click and Shift-click pick several (Delete removes
// them), rows drag to reorder, and each row shows its time.
function MenuButton({ label, items, amp }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <Bevel className="h-[22px] px-2" data-amp={amp} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {label} <Icon d={ICON.caret} size={10} />
      </Bevel>
      {open && (
        <div role="menu" data-amp-menu={amp} className="absolute left-0 top-[26px] z-20 flex flex-col py-1 min-w-[170px]"
          style={{ ...RAISED, background: 'var(--bg-elevated)', boxShadow: 'var(--shadow-2)' }}
          onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
          {items.map(([k, text, fn, disabled]) => (
            <button key={k} type="button" role="menuitem" disabled={disabled} className="text-left px-3 py-1 text-[12.5px] hover:[background:var(--bg-card-hover)] disabled:opacity-40"
              style={{ color: 'var(--text-primary)' }} onClick={() => { setOpen(false); fn(); }}>{text}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PlaylistTab({ s, onAdd }) {
  const listRef = useRef(null);
  const plFileRef = useRef(null);
  const [picked, setPicked] = useState(() => new Set());
  const [dragFrom, setDragFrom] = useState(-1);
  const [dropAt, setDropAt] = useState(-1);
  useEffect(() => {
    listRef.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [s.index]);
  // Picks follow their items: drop ids that have left the list.
  useEffect(() => {
    setPicked((p) => { const ids = new Set(s.items.map((t) => t.id)); const n = new Set([...p].filter((id) => ids.has(id))); return n.size === p.size ? p : n; });
  }, [s.items]);
  const pickedIds = () => (picked.size ? [...picked] : s.sel >= 0 && s.items[s.sel] ? [s.items[s.sel].id] : []);
  const onRowClick = (e, i) => {
    const id = s.items[i].id;
    if (e.metaKey || e.ctrlKey) {
      setPicked((p) => { const n = new Set(p.size ? p : s.sel >= 0 && s.items[s.sel] ? [s.items[s.sel].id] : []); if (n.has(id)) n.delete(id); else n.add(id); return n; });
    } else if (e.shiftKey && s.sel >= 0) {
      const [a, b] = [Math.min(s.sel, i), Math.max(s.sel, i)];
      setPicked(new Set(s.items.slice(a, b + 1).map((t) => t.id)));
      return; // keep the anchor where it is
    } else setPicked(new Set());
    engine.select(i);
  };
  const onKeyDown = (e) => {
    if (e.target.closest('button')) return; // a row's own button keeps Enter for itself
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); const ids = pickedIds(); if (ids.length) engine.removeIds(ids); setPicked(new Set()); }
    else if (e.key === 'Enter' && s.sel >= 0) { e.preventDefault(); engine.playTrack(s.sel); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setPicked(new Set()); engine.moveSel(e.key === 'ArrowDown' ? 1 : -1); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); setPicked(new Set(s.items.map((t) => t.id))); }
  };
  const total = s.items.reduce((a, t) => a + (t.kind !== 'radio' && Number.isFinite(t.dur) ? t.dur : 0), 0);
  const live = s.items.some((t) => t.kind === 'radio');
  const favUrls = useMemo(() => new Set(s.favourites.map((f) => f.url)), [s.favourites]);
  const importFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const { tracks, skipped } = parsePlaylistText(await f.text());
    if (tracks.length) engine.add(tracks, false);
    engine.flash(tracks.length ? `Imported ${tracks.length} from ${f.name}${skipped ? ` (${skipped} local file${skipped > 1 ? 's' : ''} skipped)` : ''}` : `Nothing playable in ${f.name}`);
  };
  const ADD = [['radio', 'Station…'], ['files', 'Files…'], ['folder', 'Folder…'], ['yt', 'YouTube link…'], ['sp', 'Spotify…']]
    .map(([k, label]) => [k, label, () => onAdd(k)]).concat([['plfile', 'Playlist file (.m3u / .pls)…', () => plFileRef.current?.click()]]);
  const SORT = [
    ['title', 'Sort by title', () => engine.sortBy('title')],
    ['reverse', 'Reverse the list', () => engine.sortBy('reverse')],
    ['random', 'Randomise the list', () => engine.sortBy('random')],
    ['picked', `Remove picked${picked.size ? ` (${picked.size})` : ''}`, () => { engine.removeIds(pickedIds()); setPicked(new Set()); }, !picked.size],
  ];
  const rowTime = (t) => (t.kind === 'radio' ? 'LIVE' : Number.isFinite(t.dur) ? fmtTime(t.dur) : '');
  return (
    <div className="flex flex-col gap-1.5 h-full min-h-0">
      <input ref={plFileRef} type="file" accept=".m3u,.m3u8,.pls,audio/x-mpegurl,audio/x-scpls" hidden onChange={importFile} data-amp-pl-import />
      <div className="flex items-center gap-1 shrink-0">
        <MenuButton label="ADD" amp="pl-add" items={ADD} />
        <MenuButton label="SORT" amp="pl-sort" items={SORT} />
        <Bevel className="h-[22px] px-2" data-amp="pl-save" disabled={!s.items.some((t) => t.kind !== 'file')} title="Save the playlist as an .m3u file (files on this computer are left out)"
          onClick={() => download('beaconamp.m3u', toM3u(s.items), 'audio/x-mpegurl')}>SAVE</Bevel>
        <Bevel className="h-[22px] px-2" data-amp="pl-clear" disabled={!s.items.length} title="Clear the playlist" onClick={engine.clear}>CLEAR</Bevel>
        <span className="flex-1" />
        <span data-amp-pl-total className="font-mono text-[11px] px-2 py-0.5 tabular-nums" style={LCD}>
          {picked.size > 1 ? `${picked.size} picked · ` : ''}{s.items.length} {s.items.length === 1 ? 'item' : 'items'} · {fmtTime(total)}{live ? ' + live' : ''}
        </span>
      </div>
      <Frame lcd ref={listRef} tabIndex={0} onKeyDown={onKeyDown} data-amp-playlist className="outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-bright)]">
        {!s.items.length && <div className="p-3 font-mono text-[12px]" style={DIM}>Empty. ADD a station, or drop some files.</div>}
        {s.items.map((t, i) => {
          const isCur = i === s.index, isSel = picked.size ? picked.has(t.id) : i === s.sel;
          const onAir = isCur && s.state !== 'stopped' ? s.state : null;
          const meta = [KIND_TAG[t.kind] || t.kind, t.tags, t.bitrate ? `${t.bitrate}k` : ''].filter(Boolean).join(' · ');
          const drop = dragFrom >= 0 && dropAt === i && dropAt !== dragFrom;
          return (
            <div key={t.id} data-current={isCur} data-selected={isSel} data-on-air={onAir || undefined} data-amp-row={i}
              draggable onDragStart={(e) => { setDragFrom(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-beaconamp-row', String(i)); }}
              onDragOver={(e) => { if (dragFrom < 0) return; e.preventDefault(); e.stopPropagation(); if (dropAt !== i) setDropAt(i); }}
              onDrop={(e) => { if (dragFrom < 0) return; e.preventDefault(); e.stopPropagation(); engine.moveTo(dragFrom, i); setDragFrom(-1); setDropAt(-1); }}
              onDragEnd={() => { setDragFrom(-1); setDropAt(-1); }}
              onClick={(e) => onRowClick(e, i)} onDoubleClick={() => (onAir ? engine.pause() : engine.playTrack(i))}
              className="grid items-center gap-2 px-2 py-1 cursor-default select-none"
              style={{ gridTemplateColumns: '24px 24px minmax(0,1fr) 44px auto', ...rowStyle(onAir, isSel ? 22 : onAir ? 16 : 0, { cur: isCur, sel: isSel }), opacity: dragFrom === i ? 0.5 : undefined,
                boxShadow: drop ? `inset 0 ${dragFrom < i ? -2 : 2}px 0 var(--lcd)` : rowStyle(onAir, 0).boxShadow }}>
              <span className="text-right font-mono text-[11px] tabular-nums" style={DIM}>{i + 1}.</span>
              <RowArt src={t.favicon} name={t.title} />
              <div className="min-w-0">
                <div className="truncate text-[13px]" style={{ fontWeight: isCur ? 700 : undefined }} title={t.title}>{t.title}</div>
                <div className="truncate font-mono text-[10.5px]" style={DIM}>{meta}</div>
              </div>
              <span data-amp-row-time className="text-right font-mono text-[11px] tabular-nums" style={DIM}>{rowTime(t)}</span>
              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                <PlayButton amp="pl-row" name={t.title} onAir={onAir} onPlay={() => engine.playTrack(i)} />
                <Bevel className="w-[24px] h-[22px]" data-amp="pl-up" disabled={i === 0} aria-label={`Move ${t.title} up`} title="Move up (or drag the row)" onClick={() => engine.shift(i, -1)}>
                  <Icon d={ICON.up} size={12} />
                </Bevel>
                <Bevel className="w-[24px] h-[22px]" data-amp="pl-down" disabled={i === s.items.length - 1} aria-label={`Move ${t.title} down`} title="Move down (or drag the row)" onClick={() => engine.shift(i, 1)}>
                  <Icon d={ICON.caret} size={12} />
                </Bevel>
                {/* Favourites are stations only; the gap keeps the other rows' buttons in line. */}
                {t.kind === 'radio'
                  ? <FavButton name={t.title} fav={favUrls.has(t.url)} onClick={() => engine.toggleFavourite(t)} />
                  : <span aria-hidden="true" className="w-[24px]" />}
                <Bevel className="w-[24px] h-[22px]" data-amp="pl-rem" aria-label={`Remove ${t.title}`} title="Remove (Del)" onClick={() => engine.remove(i)}>
                  <Icon d={ICON.x} size={12} />
                </Bevel>
              </div>
            </div>
          );
        })}
      </Frame>
    </div>
  );
}

// The host's starter stations (the public demo's unless configure() set others).
const pickRows = () => hostSettings().starters.map((p) => ({ name: p.title, url: p.url, bitrate: p.bitrate, tags: p.tags }));

function RadioTab({ s }) {
  const [view, setView] = useState({ mode: 'picks' });
  const [q, setQ] = useState('');
  const abortRef = useRef(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const search = useCallback(async ({ name = '', tag = '' }) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const label = tag ? `Tag: ${tag}` : `Search: ${name}`;
    setView({ mode: 'search', label, loading: true, rows: [] });
    try {
      const data = await searchStations({ name, tag }, ac.signal);
      setView({ mode: 'search', label, rows: data });
    } catch (e) {
      if (e?.name === 'AbortError') return;
      setView({ mode: 'search', label, rows: [], error: String(e?.message || e) });
    }
  }, []);

  const favUrls = useMemo(() => new Set(s.favourites.map((f) => f.url)), [s.favourites]);
  const favRows = useMemo(() => s.favourites.map((f) => ({ name: f.title, url: f.url, bitrate: f.bitrate, tags: f.tags, favicon: f.favicon, hls: f.hls, codec: f.hls ? 'HLS' : undefined })), [s.favourites]);
  const rows = view.mode === 'picks' ? pickRows() : view.mode === 'favs' ? favRows : view.rows || [];
  const heading = view.mode === 'picks' ? 'Picks' : view.mode === 'favs' ? 'Favourites' : view.label;

  const chip = (key, label, onClick, active) => (
    <Bevel key={key} className="shrink-0 h-[20px] px-1.5 font-normal" aria-pressed={active} onClick={onClick}>{label}</Bevel>
  );

  return (
    <div className="flex flex-col gap-2 h-full min-h-0">
      <form className="flex gap-2 shrink-0" onSubmit={(e) => { e.preventDefault(); const v = q.trim(); if (v) search({ name: v }); else setView({ mode: 'picks' }); }}>
        <Input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ~50,000 stations by name (jazz, KEXP, FIP…)" aria-label="Search stations" className="h-8 text-[12.5px]" />
        <Bevel type="submit" className="h-8 px-3 text-[11px]">Search</Bevel>
      </form>
      <div data-amp-genres className="flex flex-wrap gap-1 shrink-0">
        {chip('picks', 'Picks', () => setView({ mode: 'picks' }), view.mode === 'picks')}
        {chip('favs', `Favourites${s.favourites.length ? ` (${s.favourites.length})` : ''}`, () => setView({ mode: 'favs' }), view.mode === 'favs')}
        {GENRES.map((g) => chip(g, g, () => search({ tag: g }), view.mode === 'search' && view.label === `Tag: ${g}`))}
      </div>
      <Frame lcd data-amp-results>
        <div className="sticky top-0 z-[1] px-2 pt-1.5 pb-1 font-mono text-[10.5px] uppercase tracking-wider" style={{ color: 'var(--lcd)', background: 'var(--lcdbg)', borderBottom: '1px solid color-mix(in srgb, var(--lcd) 25%, var(--lcdbg))' }}>
          {heading}{view.loading ? ' · tuning…' : ` · ${rows.length} station${rows.length === 1 ? '' : 's'}`}
        </div>
        {view.error && <div className="px-2 py-1 text-[12px]" style={{ color: 'var(--semantic-negative)' }}>Station search failed: {view.error}</div>}
        {!view.loading && !view.error && !rows.length && (
          <div className="px-2 py-1 font-mono text-[12px]" style={DIM}>{view.mode === 'favs' ? 'No favourites yet. Star a station to keep it here.' : 'Nothing playable found.'}</div>
        )}
        {rows.map((st) => <StationRow key={st.url} st={st} fav={favUrls.has(st.url)} onAir={onAirState(s, st.url)} />)}
      </Frame>
    </div>
  );
}

function FilesTab() {
  const filesRef = useRef(null);
  const dirRef = useRef(null);
  return (
    <div className="flex flex-col gap-2 h-full min-h-0">
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 p-4 text-center rounded-md"
        style={{ border: '2px dashed var(--border-bright)', color: 'var(--text-secondary)' }}>
        <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Drop audio files or whole folders anywhere on the player</div>
        <Note>MP3, AAC/M4A, FLAC, WAV, OGG, Opus. They stay on this computer: nothing is uploaded.</Note>
        <div className="flex gap-2 mt-1">
          <Bevel className="h-7 px-3" onClick={() => filesRef.current?.click()}>Choose files…</Bevel>
          <Bevel className="h-7 px-3" onClick={() => dirRef.current?.click()}>Choose folder…</Bevel>
        </div>
        <input ref={filesRef} data-amp-files type="file" accept="audio/*,.flac,.m4a,.opus" multiple hidden
          onChange={(e) => { engine.addFiles(e.target.files, true); e.target.value = ''; }} />
        <input ref={dirRef} type="file" webkitdirectory="" directory="" multiple hidden
          onChange={(e) => { engine.addFiles(e.target.files, true); e.target.value = ''; }} />
      </div>
      <Note>Local files get the real visualizer and the EQ. They drop out of the playlist on reload, because the browser forgets the file handles.</Note>
    </div>
  );
}

// Winamp's groove colour says where a slider sits: green at the bottom, yellow at 0, red at the top.
const eqColor = (v) => `hsl(${v >= 0 ? 50 - (v / EQ_MAX) * 50 : 50 + (v / EQ_MIN) * 70} 85% 52%)`;
const EQ_TRACK_PX = 92;

function EqSlider({ label, value, onChange, title, px, disabled }) {
  return (
    <div className="flex flex-col items-center gap-1 min-w-0">
      <input type="range" min={EQ_MIN} max={EQ_MAX} step={0.5} value={value} aria-label={title} title={`${title}: ${value > 0 ? '+' : ''}${value} dB`} disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))} className="amp-range amp-range-v amp-range-eq" style={{ height: px, '--amp-fill': eqColor(value) }} />
      <span className="font-mono text-[9.5px] font-bold" style={{ color: 'var(--text-dim)' }}>{label}</span>
    </div>
  );
}

// A smooth line through the points (Catmull-Rom as Béziers), like Winamp's spline.
const splinePath = (p) => p.slice(1).reduce((d, [x, y], i) => {
  const [x0, y0] = p[i - 1] || p[i], [x1, y1] = p[i], [x3, y3] = p[i + 2] || p[i + 1];
  return `${d} C${x1 + (x - x0) / 6},${y1 + (y - y0) / 6} ${x - (x3 - x1) / 6},${y - (y3 - y1) / 6} ${x},${y}`;
}, `M${p[0][0]},${p[0][1]}`);

// The response, drawn as Winamp does above its sliders: one point per band, ±12 dB, over a grid.
function EqCurve({ eq, on }) {
  const x = (i) => 3 + (i / (eq.length - 1)) * 94;
  const d = splinePath(eq.map((v, i) => [x(i), 16 - (v / EQ_MAX) * 13]));
  return (
    <svg data-amp-eq-curve viewBox="0 0 100 32" preserveAspectRatio="none" className="w-full h-[32px] block" style={{ ...LCD, opacity: on ? 1 : 0.5 }} aria-hidden="true">
      <defs>
        <linearGradient id="amp-eq-grad" gradientUnits="userSpaceOnUse" x1="0" y1="3" x2="0" y2="29">
          <stop offset="0" stopColor={eqColor(EQ_MAX)} />
          <stop offset="0.5" stopColor={eqColor(0)} />
          <stop offset="1" stopColor={eqColor(EQ_MIN)} />
        </linearGradient>
      </defs>
      {eq.map((_, i) => <line key={i} x1={x(i)} y1="0" x2={x(i)} y2="32" stroke="var(--lcd)" strokeOpacity="0.18" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
      <line x1="0" y1="16" x2="100" y2="16" stroke="var(--lcd)" strokeOpacity="0.3" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      <path d={d} fill="none" stroke="url(#amp-eq-grad)" strokeWidth="1.6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// Laid out as Winamp's equalizer window: ON, the curve and PRESETS on top; below, the preamp, the
// dB scale and the ten bands. As there, clicking +0 db flattens the EQ (preamp too).
// Honest EQ: when the source's audio doesn't pass through the page's Web Audio
// graph, ON reads N/A and the sliders go inert, with the reason for this source.
const eqOffReason = (s) => {
  const cur = s.current;
  if (!cur || s.graph) return '';
  if (cur.kind === 'radio') return 'Direct stream: this station won’t pass through the relay, so the EQ can’t reach its audio.';
  return `EQ needs direct audio. Not available for ${cur.kind === 'sp' ? 'Spotify' : 'YouTube'}: it plays outside the page.`;
};
function EqTab({ s }) {
  const px = EQ_TRACK_PX;
  const mine = s.eqPresets || {};
  const same = (eq) => eq.every((v, i) => v === s.eq[i]);
  const minePick = Object.keys(mine).find((k) => same(mine[k].eq) && mine[k].preamp === s.preamp);
  const preset = minePick ? `mine:${minePick}` : Object.keys(EQ_PRESETS).find((k) => same(EQ_PRESETS[k])) || '';
  const onPreset = (v) => {
    if (v === '+save') {
      const name = window.prompt('Save this EQ as a preset. Name:', minePick || '');
      if (name && name.trim()) engine.saveEqPreset(name);
    } else if (v === '+delete' && minePick) engine.deleteEqPreset(minePick);
    else if (v.startsWith('mine:')) { const p = mine[v.slice(5)]; if (p) engine.setEq(p.eq, p.preamp); }
    else if (EQ_PRESETS[v]) engine.setEq(EQ_PRESETS[v]);
  };
  const na = !s.graph;
  const why = eqOffReason(s);
  const off = { opacity: na ? 0.35 : s.eqOn ? 1 : 0.55, pointerEvents: na ? 'none' : undefined };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 shrink-0">
          <Toggle on={s.eqOn && !na} data-amp="eq-on" disabled={na} title={na ? why : undefined} onClick={() => engine.setEqOn(!s.eqOn)}>{na ? 'N/A' : 'ON'}</Toggle>
          <Toggle on={s.eqAuto} data-amp="eq-auto" onClick={() => engine.setEqAuto(!s.eqAuto)}
            title={s.eqAuto ? `AUTO on: each track keeps its own EQ${s.eqAutoSaved ? ' (this one has one saved)' : ''}` : 'AUTO: remember an EQ per track and bring it back when it plays'}>
            AUTO{s.eqAuto && s.eqAutoSaved ? '•' : ''}
          </Toggle>
        </div>
        <div className="flex-1 max-w-[300px] min-w-0"><EqCurve eq={s.eq} on={s.eqOn} /></div>
        {/* The real <select> lies invisible over a PRESETS button face. */}
        <div className="relative shrink-0" title={preset ? `Preset: ${preset.replace(/^mine:/, '')}` : 'Custom curve'}>
          <span aria-hidden="true" className="amp-bevel h-[22px] px-2 inline-flex items-center font-mono text-[10.5px] font-bold">PRESETS</span>
          <select aria-label="EQ preset" data-amp-preset value={preset} onChange={(e) => onPreset(e.target.value)}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer peer">
            <option value="" disabled>Custom</option>
            <optgroup label="Presets">
              {Object.keys(EQ_PRESETS).map((k) => <option key={k} value={k}>{k}</option>)}
            </optgroup>
            {Object.keys(mine).length > 0 && (
              <optgroup label="Yours">
                {Object.keys(mine).map((k) => <option key={k} value={`mine:${k}`}>{k}</option>)}
              </optgroup>
            )}
            <optgroup label="Manage">
              <option value="+save">Save current as…</option>
              {minePick && <option value="+delete">Delete “{minePick}”</option>}
            </optgroup>
          </select>
          <span aria-hidden="true" className="absolute inset-0 pointer-events-none rounded-sm peer-focus-visible:ring-1 peer-focus-visible:ring-[var(--border-bright)]" />
        </div>
      </div>
      {na && why && <span data-amp-eq-note className="text-[11.5px] font-semibold" style={{ color: 'var(--semantic-caution)' }}>{why}</span>}
      <div className="flex items-start gap-2" title={na ? why : undefined} aria-disabled={na || undefined}>
        <div className="shrink-0 w-[48px] flex justify-center" style={off}>
          <EqSlider px={px} disabled={na} label="PREAMP" title="Preamp" value={s.preamp} onChange={engine.setPreamp} />
        </div>
        <div className="shrink-0 flex flex-col justify-between items-end font-mono text-[9.5px] font-bold" style={{ height: px, color: 'var(--text-dim)' }}>
          <span aria-hidden="true">+12 db</span>
          <button type="button" data-amp="eq-reset" title="Flatten the EQ and preamp" aria-label="Reset the EQ" onClick={engine.resetEq}
            className="font-bold hover:underline focus-visible:underline" style={{ color: 'var(--text-secondary)' }}>+0 db</button>
          <span aria-hidden="true">-12 db</span>
        </div>
        <div className="flex-1 min-w-0 flex justify-between gap-1 pl-3 pr-1" style={off}>
          {EQ_BANDS.map((f, i) => (
            <EqSlider key={f} px={px} disabled={na} label={f >= 1000 ? `${f / 1000}K` : String(f)} title={`${f} Hz`} value={s.eq[i]} onChange={(v) => engine.setEqBand(i, v)} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── YouTube / Spotify (S3) ──────────────────────────────────────────────────
// Each API script loads once per page; players are made per mount and destroyed on unmount.
let ytApi = null;
function loadYouTubeApi() {
  if (ytApi) return ytApi;
  ytApi = new Promise((resolve) => {
    if (window.YT?.Player) { resolve(window.YT); return; }
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { try { prev?.(); } catch {} resolve(window.YT); };
    const sc = document.createElement('script');
    sc.src = 'https://www.youtube.com/iframe_api'; sc.async = true;
    document.head.append(sc);
  });
  return ytApi;
}
let spApi = null;
function loadSpotifyApi() {
  if (spApi) return spApi;
  spApi = new Promise((resolve) => {
    window.onSpotifyIframeApiReady = (api) => resolve(api);
    const sc = document.createElement('script');
    sc.src = 'https://open.spotify.com/embed/iframe-api/v1'; sc.async = true;
    document.head.append(sc);
  });
  return spApi;
}
const currentIs = (t) => engine.getSnapshot().current === t;
// Spotify's embed draws a fixed-height card (80, 152 or 352 px) and leaves the rest of its iframe
// white, so its stage is sized to the card rather than stretched like YouTube's.
const SP_EMBED_H = 152;

function EmbedStage({ s, rootRef }) {
  const { embedNotes } = useHost();
  const ytHost = useRef(null);
  const spHost = useRef(null);

  useEffect(() => {
    let dead = false;
    let yt = null, ytReady = null, sp = null, spReady = null;
    const spT = { pos: 0, dur: 0, at: 0, playing: false };

    const onYtState = (ev) => {
      const P = window.YT?.PlayerState || {};
      const t = engine.getSnapshot().current;
      if (ev.data === P.PLAYING) {
        engine.embedEvent('yt', 'playing');
        const d = yt.getDuration?.();
        engine.embedEvent('yt', 'duration', d > 0 ? d : NaN);
        const title = yt.getVideoData?.()?.title;
        if (title) engine.embedEvent('yt', 'title', title);
      } else if (ev.data === P.PAUSED) engine.embedEvent('yt', 'paused');
      else if (ev.data === P.BUFFERING) engine.embedEvent('yt', 'loading');
      else if (ev.data === P.ENDED && !t?.list) engine.embedEvent('yt', 'ended');
    };
    const onYtError = (ev) => engine.embedEvent('yt', 'error', `YouTube error ${ev.data}${ev.data >= 100 ? ': video unavailable or not embeddable' : ''}`);

    async function playYouTube(t) {
      const YT = await loadYouTubeApi();
      if (dead || !currentIs(t)) return;
      if (!ytReady) {
        const el = document.createElement('div');
        ytHost.current.append(el);
        ytReady = new Promise((resolve) => {
          const p = new YT.Player(el, {
            width: '100%', height: '100%',
            videoId: t.vid || undefined,
            playerVars: { autoplay: 1, playsinline: 1, rel: 0, origin: window.location.origin, ...(t.list ? { listType: 'playlist', list: t.list } : {}) },
            events: { onReady: () => resolve(p), onStateChange: onYtState, onError: onYtError },
          });
        });
        yt = await ytReady;
        if (dead) return;
        yt.setVolume(Math.round(engine.getSnapshot().volume * 100));
        if (currentIs(t)) yt.playVideo();
        return;
      }
      yt = await ytReady;
      if (dead || !currentIs(t)) return;
      if (t.list) yt.loadPlaylist({ list: t.list, listType: 'playlist', index: 0 });
      else yt.loadVideoById(t.vid);
    }

    const onSpUpdate = (ev) => {
      const d = ev?.data || {};
      spT.pos = d.position || 0; spT.dur = d.duration || 0; spT.at = performance.now(); spT.playing = !d.isPaused && !d.isBuffering;
      engine.embedEvent('sp', 'duration', spT.dur > 0 ? spT.dur / 1000 : NaN);
      if (d.isBuffering) engine.embedEvent('sp', 'loading');
      else if (d.isPaused) { if (spT.pos > 0) engine.embedEvent('sp', 'paused'); }
      else engine.embedEvent('sp', 'playing');
    };

    async function playSpotify(t) {
      const api = await loadSpotifyApi();
      if (dead || !currentIs(t)) return;
      if (!spReady) {
        const el = document.createElement('div');
        spHost.current.append(el);
        spReady = new Promise((resolve) => {
          api.createController(el, { uri: t.uri, width: '100%', height: SP_EMBED_H }, (c) => {
            c.addListener('playback_update', onSpUpdate);
            let done = false;
            const fin = () => { if (!done) { done = true; resolve(c); } };
            c.addListener('ready', fin);
            setTimeout(fin, 4000);
          });
        });
        sp = await spReady;
      } else {
        sp = await spReady;
        sp.loadUri(t.uri);
        await new Promise((r) => setTimeout(r, 700));
      }
      if (!dead && currentIs(t)) sp.play();
    }

    const kindNow = () => engine.getSnapshot().current?.kind;
    const detach = engine.attachEmbed({
      play: (t) => { (t.kind === 'yt' ? playYouTube(t) : playSpotify(t)).catch((err) => engine.embedEvent(t.kind, 'error', String(err?.message || err))); },
      pause: () => { if (kindNow() === 'yt') yt?.pauseVideo?.(); else sp?.pause?.(); },
      resume: () => { if (kindNow() === 'yt') yt?.playVideo?.(); else sp?.resume?.(); },
      stop: () => { try { yt?.stopVideo?.(); } catch {} try { sp?.pause?.(); } catch {} },
      seek: (sec) => { if (kindNow() === 'yt') yt?.seekTo?.(sec, true); else if (sp) { sp.seek(sec); spT.pos = sec * 1000; spT.at = performance.now(); } },
      setVolume: (v) => { try { yt?.setVolume?.(Math.round(v * 100)); } catch {} }, // Spotify's embed has no volume
      times: () => {
        if (kindNow() === 'yt' && yt?.getCurrentTime) { const d = yt.getDuration(); return { pos: yt.getCurrentTime(), dur: d > 0 ? d : NaN }; }
        if (kindNow() === 'sp') return { pos: spT.pos / 1000 + (spT.playing ? (performance.now() - spT.at) / 1000 : 0), dur: spT.dur > 0 ? spT.dur / 1000 : NaN };
        return { pos: 0, dur: NaN };
      },
    });

    // YouTube pauses when the player leaves the screen: its terms want a visible player.
    const root = rootRef.current;
    const io = root && typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((entries) => {
      const hidden = entries.every((en) => !en.isIntersecting);
      const snap = engine.getSnapshot();
      if (hidden && snap.current?.kind === 'yt' && snap.state === 'playing') engine.pause();
    }) : null;
    if (root) io?.observe(root);

    return () => {
      dead = true;
      io?.disconnect();
      detach();
      try { yt?.destroy?.(); } catch {}
      try { sp?.destroy?.(); } catch {}
      if (ytHost.current) ytHost.current.textContent = '';
      if (spHost.current) spHost.current.textContent = '';
    };
  }, [rootRef]);

  const kind = s.embedKind;
  return (
    <div data-amp-stage={kind || 'none'} className="flex flex-col gap-1 min-h-0" style={{ display: kind ? 'flex' : 'none', ...(kind === 'sp' ? { flex: '0 0 auto' } : { flex: '1 1 0', minHeight: 170 }) }}>
      <div className={`relative min-h-0 overflow-hidden ${kind === 'sp' ? '' : 'flex-1'}`} style={{ ...INSET, background: 'var(--bg-primary)', ...(kind === 'sp' ? { boxSizing: 'content-box', height: SP_EMBED_H } : {}) }}>
        <div ref={ytHost} data-amp-embed="yt" className="absolute inset-0 [&>iframe]:w-full [&>iframe]:h-full" style={{ display: kind === 'yt' ? 'block' : 'none' }} />
        <div ref={spHost} data-amp-embed="sp" className="absolute inset-0 [&>iframe]:w-full [&>iframe]:h-full" style={{ display: kind === 'sp' ? 'block' : 'none' }} />
      </div>
      <Note>
        {kind === 'sp'
          ? `Spotify: visualizer simulated (the audio is copy-protected); volume is the Spotify player’s own control.${embedNotes.whileOpen ? ' Plays only while BeaconAmp is open.' : ''}`
          : `YouTube: visualizer simulated (the page can’t read its audio). Pauses ${embedNotes.pauseWhen}${embedNotes.whileOpen ? '; plays only while BeaconAmp is open' : ''}.`}
      </Note>
    </div>
  );
}

const LINK_TABS = {
  yt: {
    parse: parseYouTube,
    placeholder: 'Paste a YouTube or YouTube Music link (video or playlist)',
    example: ['https://www.youtube.com/watch?v=lTRiuFIWV54', 'Lofi Girl · 1 A.M Study Session'],
    fallback: (p) => (p.list && !p.vid ? 'YouTube playlist' : 'YouTube video'),
    track: (p, title) => ({ kind: 'yt', title: (p.list ? '[list] ' : '') + title, vid: p.vid, list: p.list }),
    bad: 'That doesn’t look like a YouTube link.',
    note: (n) => `Plays in YouTube’s own player above the tabs, which has to stay visible: it pauses ${n.pauseWhen}. Signed in to YouTube Premium in this browser means no ads. The visualizer is simulated and the EQ is off.`,
  },
  sp: {
    parse: parseSpotify,
    placeholder: 'Paste a Spotify link: track, album, playlist, artist or episode',
    example: ['https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', 'Today’s Top Hits'],
    fallback: (p) => `Spotify ${p.type}`,
    track: (p, title) => ({ kind: 'sp', title, uri: p.uri }),
    bad: 'That doesn’t look like a Spotify link.',
    note: 'Uses Spotify’s embed player, no developer app. For full tracks instead of 30-second previews, sign in at open.spotify.com in this browser. The audio is copy-protected, so the visualizer is simulated, and the embed has no volume control: use the Spotify player’s own.',
  },
};

function LinkTab({ kind, onQueued }) {
  const { embedNotes } = useHost();
  const cfg = LINK_TABS[kind];
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (playNow, value = q) => {
    const p = cfg.parse(value);
    if (!p) { engine.flash(cfg.bad); return; }
    setBusy(true);
    const title = (await linkTitle(p.href)) || cfg.fallback(p);
    setBusy(false);
    engine.add(cfg.track(p, title), playNow);
    setQ('');
    if (!playNow) onQueued?.();
  };
  return (
    <div className="flex flex-col gap-2 h-full min-h-0">
      <form className="flex gap-2 shrink-0" onSubmit={(e) => { e.preventDefault(); go(true); }}>
        <Input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder={cfg.placeholder} aria-label={cfg.placeholder} className="h-8 text-[12.5px]" data-amp-link={kind} />
        <Button size="sm" variant="outline" type="submit" disabled={busy} data-amp={`${kind}-play`}>Play</Button>
        <Button size="sm" variant="ghost" type="button" disabled={busy} onClick={() => go(false)}>Add</Button>
      </form>
      <div className="flex items-center gap-2 shrink-0">
        <Note>Try:</Note>
        <Button size="xs" variant="outline" disabled={busy} data-amp={`${kind}-example`} onClick={() => go(true, cfg.example[0])}>{cfg.example[1]}</Button>
      </div>
      <Note>{typeof cfg.note === 'function' ? cfg.note(embedNotes) : cfg.note}</Note>
    </div>
  );
}

// Winamp's J: type part of a title, Enter plays the best match. ↑/↓ choose, Esc closes.
function JumpBox({ s, onClose }) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const hits = useMemo(() => fuzzyFilter(q, s.items), [q, s.items]);
  const play = (h) => { if (h) { engine.playTrack(h.i); onClose(); } };
  return (
    <div data-amp-jump className="absolute left-1/2 top-[56px] -translate-x-1/2 z-40 w-[min(460px,90%)] flex flex-col gap-1 p-2"
      style={{ ...RAISED, background: 'var(--bg-elevated)', boxShadow: 'var(--shadow-2)' }}>
      <span className="font-mono text-[9px] font-bold tracking-[0.2em]" style={{ color: 'var(--text-dim)' }}>JUMP TO FILE</span>
      <Input autoFocus value={q} placeholder="Type part of a title…" aria-label="Jump to file" className="h-8 text-[12.5px]"
        onChange={(e) => { setQ(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          else if (e.key === 'Enter') { e.preventDefault(); play(hits[at]); }
          else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((v) => Math.max(0, Math.min(hits.length - 1, v + (e.key === 'ArrowDown' ? 1 : -1)))); }
        }} onBlur={(e) => { if (!e.currentTarget.parentElement.contains(e.relatedTarget)) onClose(); }} />
      <div role="listbox" className="max-h-[240px] overflow-auto" style={LCD}>
        {!hits.length && <div className="px-2 py-1 font-mono text-[12px]" style={DIM}>No match.</div>}
        {hits.map((h, k) => (
          <button key={h.item.id} type="button" role="option" aria-selected={k === at} tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()} onClick={() => play(h)}
            className="w-full text-left px-2 py-0.5 font-mono text-[12px] truncate block"
            style={{ color: 'var(--lcd)', background: k === at ? 'color-mix(in srgb, var(--lcd) 22%, var(--lcdbg))' : undefined }}>
            {h.i + 1}. {h.item.title}
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── drag and drop ───────────────────────────────────────────────────────────
async function filesFromDrop(dt) {
  const entries = [...(dt.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...(dt.files || [])];
  const out = [];
  async function walk(entry) {
    if (entry.isFile) out.push(await new Promise((res, rej) => entry.file(res, rej)));
    else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const c of batch) await walk(c);
      } while (batch.length);
    }
  }
  for (const entry of entries) await walk(entry);
  return out;
}

// ─── panel ───────────────────────────────────────────────────────────────────
// The playlist editor's sources. The EQ has its own section.
const SOURCES = [['playlist', 'Playlist'], ['radio', 'Radio'], ['files', 'Files'], ['yt', 'YouTube'], ['sp', 'Spotify']];
const NOTICE_MS = 3500;

// One of Winamp's windows, as a framed section with a small caption strip. `extra` sits at the
// strip's right end (the skin picker, the visualizer's kind stepper), then shade (▔) and the × when
// it can close. Double-clicking the caption puts the section back to its default size, unshaded
//. Shaded, only the caption shows, plus `strip` (the main section's mini transport).
// `grip` is the bottom edge's drag handle.
function Section({ id, label, extra, onClose, grip, shaded, strip, floating, onCaptionDown, children, className = '', style, ...props }) {
  const name = label.toLowerCase();
  const restore = (e) => {
    if (e.target.closest('button, select, input')) return;
    const patch = {};
    if (shaded) patch.shaded = { [id]: false };
    if (grip && grip.height != null) patch.heights = { [id]: null };
    if (floating) patch.dock = { [id]: null }; // back to its slot in the stack
    if (patch.shaded || patch.heights || patch.dock) engine.setLayout(patch);
  };
  return (
    <div role="group" aria-label={label} data-amp-section={id} data-shaded={shaded || undefined}
      className={`relative flex flex-col gap-1.5 p-1.5 ${shaded ? '' : 'pb-2.5'} ${shaded ? 'shrink-0' : className}`}
      style={{ ...RAISED, background: 'var(--bg-panel)', ...(shaded ? {} : style) }} {...props}>
      <div className="flex items-center gap-2 font-mono text-[9px] font-bold select-none"
        onDoubleClick={restore} onPointerDown={onCaptionDown} data-amp-caption={id}
        title={onCaptionDown ? 'Drag out to float it · double-click: default size and place' : 'Double-click: default size'}
        style={{ color: 'var(--text-dim)', cursor: onCaptionDown ? 'grab' : undefined, touchAction: onCaptionDown ? 'none' : undefined }}>
        <span aria-hidden="true" className="tracking-[0.28em] shrink-0">{label}</span>
        {shaded && strip ? strip : <span aria-hidden="true" className="flex-1 h-[3px]" style={{ borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }} />}
        {!shaded && extra}
        <Bevel className="w-[16px] h-[16px]" data-amp="section-shade" aria-pressed={!!shaded}
          aria-label={shaded ? `Restore the ${name}` : `Shade the ${name}`} title={`${shaded ? 'Restore' : 'Shade'} (Ctrl+W)`}
          onClick={() => engine.setLayout({ shaded: { [id]: !shaded } })}>
          <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true"><rect x="1" y="1" width="7" height={shaded ? 7 : 2} fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
        </Bevel>
        {onClose && (
          <Bevel className="w-[16px] h-[16px]" data-amp="section-close" aria-label={`Close the ${name}`} title={`Close the ${name} (its button above brings it back)`} onClick={onClose}>
            <Icon d={ICON.x} size={9} />
          </Bevel>
        )}
      </div>
      {!shaded && children}
      {!shaded && grip && <Grip name={name} {...grip} />}
    </div>
  );
}

// The main section's windowshade: mini transport, the title and the clock on one line.
function ShadeStrip({ s }) {
  const timeRef = useRef(null);
  // A timer, not rAF: this strip is also the pop-out mini player, which must keep counting
  // while the main tab is hidden and rAF stops.
  useEffect(() => {
    const tick = () => {
      const { pos } = engine.times();
      if (timeRef.current) timeRef.current.textContent = engine.getSnapshot().state === 'stopped' ? '00:00' : fmtTime(pos);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, []);
  const cur = s.current;
  return (
    <span data-amp-shade-strip className="flex-1 min-w-0 flex items-center gap-1">
      {[['prev', engine.prev], ['play', engine.play], ['pause', engine.pause], ['stop', engine.stop], ['next', engine.next]].map(([k, fn]) => (
        <Bevel key={k} className="w-[18px] h-[16px]" aria-label={k} title={k} onClick={fn}><Icon d={ICON[k]} size={8} filled={k !== 'pause'} /></Bevel>
      ))}
      <span className="flex-1 min-w-0 truncate px-1.5 h-[16px] leading-[16px] text-[10px] font-normal" style={LCD}>
        {cur ? `${s.index + 1}. ${s.nowTitle || cur.title}` : 'BEACONAMP'}
      </span>
      <span ref={timeRef} className="px-1.5 h-[16px] leading-[16px] text-[10px] tabular-nums" style={LCD}>00:00</span>
    </span>
  );
}

// Drag a section's bottom edge to change its height. The edge snaps: within SNAP_PX
// of the default size, min or max it lands there, and the playlist moves in whole rows. Double-
// click (or Enter / Home) puts back the default size; ↑/↓ step, Shift+↑/↓ go to min / max. A chip
// shows the live size while dragging and a hint after a moment's hover; both sit inside the section.
// `measure()` returns { h, step, base, auto } from what's on screen at drag start: the height to
// start from, and for the playlist its row height and fixed chrome (fixed-size parts, so this never
// measures a stretched default the way the pre-R1 grip did).
function Grip({ name, id, height, onDrag, onSet, measure }) {
  const from = useRef(null);
  const hoverT = useRef(0);
  const [chip, setChip] = useState('');
  const [hint, setHint] = useState(false);
  const [min0, max0] = SECTION_HEIGHTS[id];
  const limits = (m) => {
    const vh = typeof window !== 'undefined' ? window.innerHeight : 1000;
    const max = id === 'vis' ? Math.min(max0, Math.round(vh * 0.6)) : m.step ? Math.min(max0, m.base + m.rows * m.step) : max0;
    const min = m.step ? Math.max(min0, m.base + 3 * m.step) : min0;
    return { min, max: Math.max(min, max) };
  };
  const snap = (px, m) => snapHeight(px, { ...limits(m), points: m.auto ? [m.auto] : [], step: m.step || 0, base: m.base || 0 });
  const label = (h, m) => (m.step ? `${Math.round((h - m.base) / m.step)} rows` : `${h}px`);
  const at = (e) => snap(from.current.h + e.clientY - from.current.y, from.current.m);
  const end = (e, keep) => {
    if (!from.current) return;
    // A plain click moves nothing, so it must not pin a default height.
    if (keep && e.clientY !== from.current.y) onSet(at(e));
    from.current = null;
    setChip('');
    onDrag(null);
  };
  useEffect(() => () => clearTimeout(hoverT.current), []);
  return (
    <div role="separator" aria-orientation="horizontal" aria-label={`Resize the ${name}`} tabIndex={0} data-amp-grip={id}
      aria-valuemin={min0} aria-valuemax={max0} aria-valuenow={height ?? undefined}
      className="amp-grip absolute inset-x-0 bottom-0 h-[9px] grid place-items-center"
      onPointerEnter={() => { clearTimeout(hoverT.current); hoverT.current = setTimeout(() => setHint(true), 600); }}
      onPointerLeave={() => { clearTimeout(hoverT.current); setHint(false); }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        clearTimeout(hoverT.current); setHint(false);
        const m = measure();
        from.current = { y: e.clientY, h: height ?? m.h, m };
      }}
      onPointerMove={(e) => {
        if (!from.current || e.clientY === from.current.y) return;
        const h = at(e);
        setChip(label(h, from.current.m));
        onDrag(h);
      }}
      onPointerUp={(e) => end(e, true)} onPointerCancel={(e) => end(e, false)}
      onDoubleClick={() => onSet(null)}
      onKeyDown={(e) => {
        if (e.key === 'Home' || e.key === 'Enter') { e.preventDefault(); onSet(null); return; }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const m = measure();
        const { min, max } = limits(m);
        const down = e.key === 'ArrowDown';
        if (e.shiftKey) { onSet(down ? max : min); return; }
        const cur = height ?? m.h;
        const by = m.step || 10;
        onSet(snapHeight(cur + (down ? by : -by), { min, max, step: m.step || 0, base: m.base || 0 }));
      }}>
      <span aria-hidden="true" />
      {(chip || hint) && (
        <span role="status" data-amp-grip-chip className="absolute bottom-[10px] left-1/2 -translate-x-1/2 whitespace-nowrap px-1.5 py-0.5 font-mono text-[10px] font-bold pointer-events-none z-10"
          style={{ ...LCD, boxShadow: 'var(--shadow-2)' }}>
          {chip || 'Drag to resize · double-click: default size'}
        </span>
      )}
    </div>
  );
}

// BeaconAmp's skin. By default it is BeaconAmp's own: its
// tokens sit as inline style on the panel root, so only BeaconAmp changes colour. LINK on brings
// back the old behaviour: the picker sets the app's skin, and
// BeaconAmp follows it.
// Import a classic .wsz skin's colours: worn by BeaconAmp only,
// on top of the skin it wore at the time (`base`).
const WSZ_MAX_BYTES = 16 * 1024 * 1024;
async function importSkinFile(file, base) {
  if (!file) return;
  if (file.size > WSZ_MAX_BYTES) { engine.flash('That skin file is too big (16 MB at most).'); return; }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { name, tokens, classic, vis } = await importWsz(bytes, file.name);
    // Classic mode needs the bitmaps later, so the file itself is kept in IndexedDB.
    const kept = classic && await keepClassicSkin(name, bytes, vis);
    engine.setLayout({ ampCustom: { name, base, tokens, classic: !!kept }, ampSkin: 'wsz', ampSkinLinked: false, classic: !!kept });
    engine.flash(kept ? `Skin: ${name} in Classic mode (the O button on its title bar goes back to Modern)` : `Skin: ${name} (colours from its viscolor.txt and pledit.txt)`);
  } catch (err) {
    engine.flash(`Couldn’t load that skin: ${err?.message || err}`);
  }
}

function SkinPicker({ id, linked, custom, base, classic }) {
  const fileRef = useRef(null);
  const pick = (next) => {
    if (next === '__load') { fileRef.current?.click(); return; }
    if (linked) applySkin(next); else engine.setLayout({ ampSkin: next });
  };
  // An imported skin isn't one of the built-in skins, so ‹ › and LINK go from the skin under it.
  const real = id === 'wsz' ? base : id;
  const cycle = (dir) => pick(cycleSkinId(real, dir));
  const setLinked = (on) => {
    if (on) { engine.setLayout({ ampSkinLinked: true }); applySkin(real); } // the app takes BeaconAmp's skin
    else engine.setLayout({ ampSkinLinked: false, ampSkin: readCurrentSkinId() });
  };
  return (
    <div data-amp-skin-picker className="flex items-center gap-0.5">
      <span aria-hidden="true" className="tracking-[0.2em] mr-1">SKIN</span>
      <Bevel className="w-[16px] h-[16px]" aria-label="Previous skin" title="Previous skin" onClick={() => cycle(-1)}><Icon d={ICON.back} size={9} /></Bevel>
      <select aria-label="BeaconAmp skin" data-amp-skin value={id} onChange={(e) => pick(e.target.value)}
        title={linked ? 'The page’s skin (LINK is on)' : 'The player’s skin (the page around it keeps its own)'} className="amp-bevel h-[16px] px-1 font-mono text-[9px] font-bold uppercase" style={{ maxWidth: 150 }}>
        {SKINS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        {custom && !linked && <option value="wsz">WSZ: {custom.name}</option>}
        {!linked && <option value="__load">Load .wsz skin…</option>}
      </select>
      {id === 'wsz' && custom?.classic && (
        <button type="button" aria-pressed={!!classic} data-amp="classic" onClick={() => engine.setLayout({ classic: !classic })}
          title="Classic: draw the windows from the skin’s own bitmaps"
          className="amp-bevel inline-flex items-center h-[16px] px-1 ml-0.5 font-mono text-[8.5px] font-bold">CLASSIC</button>
      )}
      <input ref={fileRef} type="file" accept=".wsz,.zip" hidden data-amp="wsz-input"
        onChange={(e) => { importSkinFile(e.target.files?.[0], real); e.target.value = ''; }} />
      <Bevel className="w-[16px] h-[16px]" aria-label="Next skin" title="Next skin" onClick={() => cycle(1)}><Icon d={ICON.fwd} size={9} /></Bevel>
      <button type="button" aria-pressed={!!linked} data-amp="skin-link" onClick={() => setLinked(!linked)}
        title={linked ? 'LINK on: this picker sets the whole page’s skin. Click to give the player its own.' : 'LINK off: the player has its own skin. Click to match the page’s skin.'}
        className="amp-bevel inline-flex items-center gap-1 h-[16px] px-1 ml-0.5 font-mono text-[8.5px] font-bold">
        <span aria-hidden="true" style={{ width: 5, height: 5, borderRadius: '50%', background: linked ? 'var(--semantic-positive)' : 'var(--text-ghost)' }} />
        LINK
      </button>
    </div>
  );
}

// The docked visualizer's caption controls: ‹ kind ›, the picker grid, auto-cycle and full size.
const CYCLE_LABEL = { 0: 'LOCK', 15: '15s', 30: '30s', 60: '60s' };
function VisControls({ s }) {
  return (
    <div className="flex items-center gap-0.5">
      <Bevel className="w-[16px] h-[16px]" aria-label="Previous visualizer" title="Previous visualizer" onClick={() => engine.stepBigVis(-1)}><Icon d={ICON.back} size={9} /></Bevel>
      <button type="button" data-amp-vis-kind onClick={engine.openVisPicker} title="Pick a visualizer"
        className="h-[16px] px-1.5 min-w-[92px] inline-flex items-center justify-center text-[9.5px] uppercase" style={LCD}>
        {WALLPAPER_LABELS[s.bigVis] || s.bigVis}
      </button>
      <Bevel className="w-[16px] h-[16px]" aria-label="Next visualizer" title="Next visualizer" onClick={() => engine.stepBigVis(1)}><Icon d={ICON.fwd} size={9} /></Bevel>
      <Bevel className="h-[16px] px-1 ml-1 text-[8.5px]" data-amp="vis-cycle" aria-label="Auto-cycle"
        title={s.visCycle ? `Auto-cycle every ${s.visCycle} s${s.bigVis === 'butterchurn' ? ' (presets, on the beat)' : ''}. Click to change; LOCK keeps this one.` : 'Locked on this one. Click to auto-cycle.'}
        onClick={() => engine.setLayout({ visCycle: VIS_CYCLES[(VIS_CYCLES.indexOf(s.visCycle) + 1) % VIS_CYCLES.length] })}>
        {CYCLE_LABEL[s.visCycle] ?? 'LOCK'}
      </Bevel>
      <Bevel className="w-[18px] h-[16px] ml-1" aria-label="Pick a visualizer" title="All visualizers" data-amp="vis-picker" onClick={engine.openVisPicker}>
        <Icon d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" size={9} />
      </Bevel>
      <Bevel className="w-[18px] h-[16px] ml-1" aria-label="Full-size visualizer" title="Full size (Esc closes)" onClick={engine.openBigVis}><Icon d={ICON.expand} size={9} /></Bevel>
    </div>
  );
}

// MilkDrop Presets: the preset browser under the docked visualizer's caption.
// The list arrives once Butterchurn has loaded (engine.bcNames); the renderer listens for
// `beaconamp:bc` window events.
const bc = (detail) => window.dispatchEvent(new CustomEvent('beaconamp:bc', { detail }));
function PresetBar({ s }) {
  const names = s.bcNames || [];
  return (
    <div data-amp-bc-bar className="flex items-center gap-1 shrink-0 font-mono text-[10px]">
      <span className="font-bold tracking-[0.2em]" style={{ color: 'var(--text-dim)' }}>PRESET</span>
      <Bevel className="w-[18px] h-[18px]" aria-label="Previous preset" onClick={() => bc({ step: -1 })}><Icon d={ICON.back} size={9} /></Bevel>
      <select aria-label="MilkDrop preset" data-amp-bc-preset value={names.includes(s.bcPreset) ? s.bcPreset : ''} disabled={!names.length}
        onChange={(e) => bc({ name: e.target.value })} className="amp-bevel h-[18px] px-1 min-w-0 flex-1 text-[10px]" style={{ maxWidth: 420 }}>
        {!names.length && <option value="">Loading presets…</option>}
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <Bevel className="w-[18px] h-[18px]" aria-label="Next preset" onClick={() => bc({ step: 1 })}><Icon d={ICON.fwd} size={9} /></Bevel>
      <Bevel className="h-[18px] px-1.5" aria-label="Random preset" title="Random preset" onClick={() => bc({ random: true })}>RND</Bevel>
      <span style={{ color: 'var(--text-dim)' }}>{names.length ? `${names.length} presets` : ''}</span>
    </div>
  );
}

// The pop-out mini player: a Document Picture-in-Picture window that stays on top, showing
// the shaded Main strip. The page's stylesheets and skin tokens are copied in; React renders into
// it through a portal, so it runs off the same engine. Closing either side just drops the window.
function usePopout() {
  const [win, setWin] = useState(null);
  const winRef = useRef(null);
  useEffect(() => {
    const open = async () => {
      const api = window.documentPictureInPicture;
      if (!api) return;
      if (winRef.current && !winRef.current.closed) { winRef.current.focus?.(); return; }
      let w;
      try { w = await api.requestWindow({ width: 520, height: 64 }); } catch (err) { engine.flash(`Pop-out failed: ${err?.message || err}`); return; }
      const d = w.document;
      for (const sheet of document.styleSheets) {
        try {
          const st = d.createElement('style');
          st.textContent = [...sheet.cssRules].map((r) => r.cssText).join('\n');
          d.head.append(st);
        } catch {
          if (sheet.href) { const l = d.createElement('link'); l.rel = 'stylesheet'; l.href = sheet.href; d.head.append(l); }
        }
      }
      for (const a of document.documentElement.attributes) d.documentElement.setAttribute(a.name, a.value);
      d.title = 'BeaconAmp';
      d.body.style.margin = '0';
      d.body.style.background = 'var(--bg-panel)';
      w.addEventListener('pagehide', () => { winRef.current = null; setWin(null); });
      winRef.current = w;
      setWin(w);
    };
    window.addEventListener('beaconamp:popout', open);
    return () => { window.removeEventListener('beaconamp:popout', open); try { winRef.current?.close(); } catch {} };
  }, []);
  return win;
}

// The first thing a visitor sees: one big Play on the docked visualizer, naming what it will play.
function BigPlay({ s }) {
  const t = s.items[s.index >= 0 ? s.index : s.sel >= 0 ? s.sel : 0];
  return (
    // A size container, so the button never outgrows the picture: in a window shrunk to the
    // visualizer's 48px floor it caps 8px short of the picture's height and width.
    <div className="absolute inset-0 grid place-items-center pointer-events-none" style={{ containerType: 'size' }}>
      <button type="button" data-amp="big-play" onClick={engine.play} aria-label={`Play ${t?.title || ''}`}
        className="amp-bevel pointer-events-auto inline-flex items-center gap-3 px-5 font-mono text-[15px] font-bold overflow-hidden"
        style={{ boxShadow: 'var(--shadow-2)', height: 'min(52px, calc(100cqh - 8px))', maxWidth: 'calc(100cqw - 8px)' }}>
        <Icon d={ICON.play} size={22} filled />
        <span className="flex flex-col items-start leading-tight min-w-0">
          <span>PLAY</span>
          <span className="text-[11px] font-normal max-w-[260px] truncate" style={DIM}>{t?.title}</span>
        </span>
      </button>
    </div>
  );
}

// host: optional options for a page that embeds the player (see "host options" above). Only the
// keys given change; the rest stay as in the public demo.
export default function BeaconAmp({ host: hostIn } = {}) {
  const host = useMemo(() => (hostIn ? {
    ...PUBLIC_HOST, ...hostIn,
    embedNotes: { ...PUBLIC_HOST.embedNotes, ...(hostIn.embedNotes || {}) },
  } : PUBLIC_HOST), [hostIn]);
  const snap = useAmp();
  const { skin: appSkin } = useSkin({ hotkey: false });
  // First run: the player's own skin starts as whatever the page wears, so nothing jumps.
  useEffect(() => { if (!engine.getSnapshot().ampSkin) engine.setLayout({ ampSkin: readCurrentSkinId() }); }, []);
  const custom = snap.ampCustom && SKIN_IDS.includes(snap.ampCustom.base) ? snap.ampCustom : null;
  const wearsWsz = !snap.ampSkinLinked && snap.ampSkin === 'wsz' && !!custom;
  const ampSkinId = wearsWsz ? 'wsz' : snap.ampSkinLinked || !SKIN_IDS.includes(snap.ampSkin) ? appSkin.id : snap.ampSkin;
  const baseSkinId = wearsWsz ? custom.base : ampSkinId;
  const classicOn = wearsWsz && !!custom.classic && !!snap.classic;
  const classicSkin = useClassicSkin(classicOn, custom?.name);
  // Deck mode: the Script Wizards kit front panel (its own EQ and playlist). Classic wins if both are on.
  const deckOn = !!snap.deck && !classicOn;
  const skinStyle = useMemo(() => (snap.ampSkinLinked ? null
    : Object.fromEntries(Object.entries({ ...resolveTokens(baseSkinId), ...(wearsWsz ? custom.tokens : {}) }).map(([k, v]) => [`--${k}`, v]))),
  [snap.ampSkinLinked, baseSkinId, wearsWsz, custom]);
  const [dragging, setDragging] = useState(false);
  const [jump, setJump] = useState(false);
  const pip = usePopout();
  // The startup sound, if it is on: once per page load, on the first open.
  useEffect(() => { engine.playSting(); }, []);
  // A host's Spotify account: status decides whether a Spotify entry plays here or in the embed.
  useEffect(() => { host.spotify?.refreshStatus?.(); }, [host.spotify]);
  const dragDepth = useRef(0);
  const rootRef = useRef(null);
  const filesRef = useRef(null);
  const dirRef = useRef(null);
  const plListRef = useRef(null);
  // Leaving BeaconAmp (sidebar navigation, a layout switch, the window closing) closes the overlay.
  useEffect(() => () => engine.closeBigVis(), []);

  // A notice shows in the marquee for NOTICE_MS.
  const [freshNotice, setFreshNotice] = useState(0);
  useEffect(() => {
    if (!snap.notice) return undefined;
    setFreshNotice(snap.notice.id);
    const t = setTimeout(() => setFreshNotice(0), NOTICE_MS);
    return () => clearTimeout(t);
  }, [snap.notice]);
  const s = useMemo(() => ({ ...snap, notice: snap.notice && { ...snap.notice, fresh: snap.notice.id === freshNotice } }), [snap, freshNotice]);
  const view = s.plView;
  const setView = (v) => engine.setLayout({ plView: v, showPl: true });
  // ─── docking ─────────────────────────────
  // When the player sits in a window on a desktop host (`[data-shell-desktop]` around a
  // `section[data-window-key]` frame), EQ / playlist / visualizer can float beside it, wear its
  // skin, take the window's z and hide while it is minimised; attached floats follow the window as
  // it is dragged. This app's own page has no such host, so every section stays docked.
  const [desk, setDesk] = useState(null);
  const frameRef = useRef(null);
  const mainPos = useRef({ x: 0, y: 0, w: 0, h: 0 });
  const [frameLook, setFrameLook] = useState({ z: 1, hidden: false });
  const [vw, setVw] = useState(typeof window !== 'undefined' ? window.innerWidth : 1600);
  useEffect(() => {
    const d = rootRef.current?.closest('[data-shell-desktop]') || null;
    const f = rootRef.current?.closest('section[data-window-key]') || null;
    frameRef.current = f;
    setDesk(d);
    const onResize = () => setVw(window.innerWidth);
    window.addEventListener('resize', onResize);
    if (!f) return () => window.removeEventListener('resize', onResize);
    const read = () => {
      mainPos.current = { x: f.offsetLeft, y: f.offsetTop, w: f.offsetWidth, h: f.offsetHeight };
      const z = Number(f.style.zIndex) || 1, hidden = f.style.display === 'none';
      setFrameLook((o) => (o.z === z && o.hidden === hidden ? o : { z, hidden }));
      // Attached floats ride along, written straight to the DOM (no React work while dragging).
      for (const el of d?.querySelectorAll('[data-amp-float][data-attached="true"]') || []) {
        el.style.left = `${mainPos.current.x + Number(el.dataset.dx)}px`;
        el.style.top = `${mainPos.current.y + Number(el.dataset.dy)}px`;
      }
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(f, { attributes: true, attributeFilter: ['style'] });
    return () => { mo.disconnect(); window.removeEventListener('resize', onResize); };
  }, []);
  const canDock = !!desk && !!frameRef.current && vw >= MIN_DOCK_VW;
  // Classic mode stacks its own EQ and playlist windows under its main window; only VIS floats.
  const classicWin = (id) => !!(classicOn && classicSkin?.sheets && ((id === 'eq' && classicSkin.sheets.eqmain) || (id === 'pl' && classicSkin.sheets.pledit)));
  // Deck mode carries its own EQ and playlist, so those two sections step aside; VIS stays.
  const deckHides = (id) => deckOn && (id === 'eq' || id === 'pl');
  const isFloating = (id) => canDock && !!s.dock?.[id] && !classicWin(id) && !deckHides(id);
  const guideX = useRef(null), guideY = useRef(null);
  // A drag on a section's caption: past DETACH_PX a docked section pops out under the pointer;
  // floats move, snapping to main, each other and the desk edges. Dropped over the BeaconAmp
  // window it re-docks; elsewhere every float settles as attached (joined to main) or free.
  const startCaptionDrag = (id) => (e) => {
    if (!canDock || e.button !== 0 || e.target.closest('button, select, input')) return;
    const sec = e.currentTarget.closest('[data-amp-section]');
    if (!sec) return;
    const startX = e.clientX, startY = e.clientY;
    let started = false, grab = null, size = null, pos = null;
    const deskBox = () => desk.getBoundingClientRect();
    const floatEl = () => desk.querySelector(`[data-amp-float="${id}"]`);
    const rectOf = (el) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
    const showGuides = (guides) => {
      for (const [axis, el] of [['x', guideX.current], ['y', guideY.current]]) {
        if (!el) continue;
        const g = guides.find((k) => k.axis === axis);
        el.style.display = g ? 'block' : 'none';
        if (g && axis === 'x') Object.assign(el.style, { left: `${g.at}px`, top: `${g.from}px`, width: '1px', height: `${g.to - g.from}px` });
        if (g && axis === 'y') Object.assign(el.style, { left: `${g.from}px`, top: `${g.at}px`, width: `${g.to - g.from}px`, height: '1px' });
      }
    };
    const move = (ev) => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (!started) {
        if (Math.hypot(dx, dy) < (s.dock?.[id] ? 3 : DETACH_PX)) return;
        started = true;
        const b = sec.getBoundingClientRect(), db = deskBox();
        grab = { x: startX - b.left, y: startY - b.top };
        size = { w: Math.round(b.width), h: Math.round(b.height) };
        if (!s.dock?.[id]) engine.setLayout({ dock: { [id]: { x: b.left - db.left, y: b.top - db.top, w: size.w, attached: false } } });
        document.body.style.cursor = 'grabbing';
      }
      const db = deskBox();
      const el = floatEl();
      if (el) size = { w: el.offsetWidth, h: el.offsetHeight };
      const targets = [{ id: 'main', ...mainPos.current }];
      for (const other of desk.querySelectorAll('[data-amp-float]')) {
        if (other.dataset.ampFloat !== id && other.style.display !== 'none') targets.push({ id: other.dataset.ampFloat, ...rectOf(other) });
      }
      const raw = { x: ev.clientX - db.left - grab.x, y: ev.clientY - db.top - grab.y, ...size };
      const snapped = snapRect(raw, targets, { w: desk.clientWidth, h: desk.clientHeight });
      pos = { x: Math.round(snapped.x), y: Math.round(snapped.y) };
      showGuides(snapped.guides);
      if (el) { el.style.left = `${pos.x}px`; el.style.top = `${pos.y}px`; el.dataset.attached = 'false'; }
    };
    const up = (ev) => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      document.body.style.cursor = '';
      showGuides([]);
      if (!started || !pos) return;
      const db = deskBox(), m = mainPos.current;
      const px = ev.clientX - db.left, py = ev.clientY - db.top;
      if (px >= m.x && px <= m.x + m.w && py >= m.y && py <= m.y + m.h) { engine.setLayout({ dock: { [id]: null } }); return; }
      const rects = {};
      for (const other of desk.querySelectorAll('[data-amp-float]')) rects[other.dataset.ampFloat] = rectOf(other);
      rects[id] = { x: pos.x, y: pos.y, ...size };
      engine.setLayout({ dock: settleDock(rects, m), dockReplace: true });
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  };

  // Section heights: the one being dragged lives here, and is stored when the drag ends.
  const [drag, setDrag] = useState(null);
  const heightOf = (id) => (drag?.id === id ? drag.h : s.heights[id] ?? null);
  // What a grip starts from. The visualizer: its dock's height, default VIS_AUTO_PX.
  // The playlist: the section's height, plus its row height and the chrome around the list, so it
  // moves in whole rows (one rendered row is measured; rows are a fixed height).
  const measureFor = (id) => () => {
    const sel = `[data-amp-section="${id}"]`;
    const sec = rootRef.current?.querySelector(sel) || desk?.querySelector(`[data-amp-float] ${sel}`);
    if (id === 'vis') {
      const dock = sec?.querySelector('[data-amp-vis-dock]');
      return { h: dock ? Math.round(dock.getBoundingClientRect().height) : VIS_AUTO_PX, auto: s.showPl && !s.shaded?.pl ? VIS_AUTO_PX : null };
    }
    const h = sec ? Math.round(sec.getBoundingClientRect().height) : 300;
    const list = sec?.querySelector('[data-amp-playlist], [data-amp-results], [data-amp-tab] [class*="overflow-auto"]');
    const row = list?.querySelector('[data-current], [data-amp-station]');
    const step = row ? row.getBoundingClientRect().height : 0; // fractional: rounding it would drift over many rows
    if (!list || !step) return { h };
    const base = h - list.clientHeight;
    const rows = Math.max(3, list.querySelectorAll('[data-current], [data-amp-station]').length);
    return { h, step, base, rows };
  };
  const gripFor = (id) => ({
    id, height: heightOf(id), measure: measureFor(id),
    onDrag: (h) => setDrag(h === null ? null : { id, h }),
    onSet: (h) => engine.setLayout({ heights: { [id]: h } }),
  });
  const shaded = s.shaded || {};
  const plFills = s.showPl && !shaded.pl && !isFloating('pl');
  const visH = heightOf('vis') ?? (plFills ? VIS_AUTO_PX : null); // null: fill what's left
  const plH = heightOf('pl');
  // Window layout: a sized section (dragged, or the visualizer's default beside the playlist) is a
  // flex basis that gives way when the window is shorter, so the stack shrinks to fit the window,
  // each section down to its floor, before the window's body has to scroll. Floats keep their size.
  const fits = host.layout === 'window';
  const FIT_FLOOR = { vis: 48, pl: 170 };
  // The × goes away with its section, so hand focus back to the panel for its keys.
  const closeSection = (patch) => { engine.setLayout(patch); rootRef.current?.focus({ preventScroll: true }); };
  const onAdd = (k) => {
    if (k === 'files') filesRef.current?.click();
    else if (k === 'folder') dirRef.current?.click();
    else setView(k);
  };

  // One section's element, for the stack or a float. Floats size themselves: no flex fill.
  const sectionFor = (id) => {
    const fl = isFloating(id);
    const common = { id, shaded: shaded[id], floating: fl, onCaptionDown: canDock ? startCaptionDrag(id) : undefined };
    if (id === 'vis') {
      if (!s.showVis) return null;
      const h = fl ? (heightOf('vis') ?? VIS_AUTO_PX) : visH;
      const give = h && fits && !fl;
      // The docked visualizer: this hands its host to the engine, and the page's AmpBigVis draws
      // into it. Until something plays, a big Play button sits on top (browsers block autoplay).
      return (
        <Section key="vis" {...common} label="VISUALIZER" data-amp-vis-section extra={<VisControls s={s} />}
          onClose={() => closeSection({ showVis: false })} grip={gripFor('vis')}
          // Giving way, the section stops at its caption (+ preset bar) over the picture's floor:
          // 18 padding/border, 16 caption, 6 gap; the MilkDrop preset bar adds about 26.
          className={h && !give ? 'shrink-0' : 'min-h-0'}
          style={give ? { flex: '0 1 auto', minHeight: FIT_FLOOR.vis + 40 + (s.bigVis === 'butterchurn' ? 26 : 0) } : h ? undefined : { flex: '1 1 0', minHeight: 160 }}>
          {s.bigVis === 'butterchurn' && <PresetBar s={s} />}
          <div className="relative" style={give ? { flex: `0 1 ${h}px`, minHeight: FIT_FLOOR.vis } : { height: h ?? undefined, flex: h ? undefined : '1 1 0' }}>
            <div ref={engine.setVisDock} data-amp-vis-dock
              className="absolute inset-0 overflow-hidden" style={{ ...SUNKEN, background: 'var(--desktop-bg)' }} />
            {s.state === 'stopped' && s.items.length > 0 && <BigPlay s={s} />}
          </div>
        </Section>
      );
    }
    if (id === 'eq') {
      if (!s.showEq) return null;
      return (
        <Section key="eq" {...common} label="EQUALIZER" className="shrink-0" data-amp-eq-section onClose={() => closeSection({ showEq: false })}>
          <EqTab s={s} />
        </Section>
      );
    }
    if (!s.showPl) return null;
    const h = fl ? (plH ?? 320) : plH;
    const give = h && fits && !fl;
    return (
      <Section key="pl" {...common} label="PLAYLIST EDITOR" className={h && !give ? 'shrink-0' : 'min-h-0'} data-amp-pl-section
        onClose={() => closeSection({ showPl: false })} grip={gripFor('pl')}
        style={give ? { flex: `0 1 ${h}px`, minHeight: FIT_FLOOR.pl } : h ? { height: h } : { flex: '1 1 0', minHeight: FIT_FLOOR.pl }}>
        <div role="group" aria-label="Playlist editor source" className="flex items-center gap-1 shrink-0">
          {SOURCES.map(([k, label]) => (
            <Bevel key={k} aria-pressed={view === k} className="h-[22px] px-2" onClick={() => setView(k)}>{label}</Bevel>
          ))}
        </div>
        <div className="min-h-0 flex-1" data-amp-tab={view}>
          {view === 'playlist' && <PlaylistTab s={s} onAdd={onAdd} />}
          {view === 'radio' && <RadioTab s={s} />}
          {view === 'files' && <FilesTab />}
          {view === 'yt' && <LinkTab key={view} kind={view} />}
          {view === 'sp' && (host.spotify?.Tab ? <host.spotify.Tab s={s} /> : <LinkTab key={view} kind="sp" />)}
        </div>
      </Section>
    );
  };
  const floats = canDock ? DOCK_IDS.filter((id) => s.dock?.[id] && !classicWin(id) && !deckHides(id) && sectionFor(id)) : [];
  const deskSize = desk ? { w: desk.clientWidth, h: desk.clientHeight } : { w: 0, h: 0 };

  const onKeyDown = (e) => {
    // Ctrl+W: shade or restore the section holding focus (the main one when it's the panel itself).
    if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'w') {
      e.preventDefault();
      const id = e.target.closest?.('[data-amp-section]')?.getAttribute('data-amp-section') || 'main';
      engine.setLayout({ shaded: { [id]: !shaded[id] } });
      return;
    }
    // Ctrl+D: double size.
    if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'd') { e.preventDefault(); engine.setLayout({ doubleSize: !s.doubleSize }); return; }
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t.closest?.('input:not([type=range]), textarea, select, [contenteditable="true"]')) return;
    const k = e.key.toLowerCase();
    if (k === 'j') { e.preventDefault(); setJump(true); return; }
    if (k === 'l') { e.preventDefault(); filesRef.current?.click(); return; }
    const map = { z: engine.prev, x: engine.play, c: engine.pause, v: engine.stop, b: engine.next, ' ': engine.pause };
    if (map[k]) { e.preventDefault(); map[k](); return; }
    if (t.closest?.('input[type=range]')) return; // sliders keep their own arrows
    if (k === 'arrowup' || k === 'arrowdown') { e.preventDefault(); engine.setVolume(snap.volume + (k === 'arrowup' ? 0.05 : -0.05)); }
    else if (k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); engine.seekBy(k === 'arrowright' ? 5 : -5); }
  };

  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  const onDragEnter = (e) => { if (!hasFiles(e)) return; dragDepth.current += 1; setDragging(true); };
  const onDragLeave = (e) => { if (!hasFiles(e)) return; dragDepth.current -= 1; if (dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false); } };
  const onDragOver = (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } };
  const onDrop = async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current = 0; setDragging(false);
    const files = await filesFromDrop(e.dataTransfer);
    const skin = [...(files || [])].find((f) => /\.wsz$/i.test(f?.name || ''));
    if (skin) { importSkinFile(skin, baseSkinId); return; }
    engine.addFiles(files, true);
    setView('playlist');
  };
  const pickFiles = (e) => { engine.addFiles(e.target.files, true); e.target.value = ''; setView('playlist'); };

  const windowed = host.layout === 'window';
  return (
    <HostContext.Provider value={host}>
    <div ref={rootRef} data-beaconamp data-amp-layout={host.layout} data-amp-skin={ampSkinId} data-amp-skin-linked={s.ampSkinLinked || undefined} tabIndex={-1} onKeyDown={onKeyDown} onPointerDown={host.spotify?.activate} onDragEnter={onDragEnter} onDragLeave={onDragLeave} onDragOver={onDragOver} onDrop={onDrop}
      className="relative flex flex-col gap-1.5 outline-none"
      // Page: taller than the page once sections are dragged big, so the player scrolls inside
      // itself. Window: the player fills the window and its sections shrink to fit it (`fits`);
      // only below their floors does the host window's body scroll. END_PAD keeps the last grip
      // clear of the window's own resize edge, sitting in the body's padding.
      style={windowed
        ? { ...skinStyle, zoom: s.doubleSize && !classicOn ? 2 : undefined, height: `calc(100% + ${END_PAD}px)`, marginBottom: -END_PAD, maxHeight: s.doubleSize ? 'calc(50vh - 60px)' : undefined, maxWidth: 1100 }
        : { ...skinStyle, zoom: s.doubleSize && !classicOn ? 2 : undefined, height: '100%', maxHeight: s.doubleSize && !classicOn ? 'calc(50dvh - 24px)' : undefined, maxWidth: 1100, width: '100%', overflowY: 'auto' }}>
      {/* Eject and ADD ▾ open these (the Files source has its own pair). */}
      <input ref={filesRef} data-amp-eject-input type="file" accept="audio/*,.flac,.m4a,.opus" multiple hidden onChange={pickFiles} />
      <input ref={dirRef} type="file" webkitdirectory="" directory="" multiple hidden onChange={pickFiles} />
      <input ref={plListRef} type="file" accept=".m3u,.m3u8,.pls" hidden data-amp="classic-list-input" onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (!f) return;
        const { tracks, skipped } = parsePlaylistText(await f.text());
        if (tracks.length) engine.add(tracks, false);
        engine.flash(tracks.length ? `Imported ${tracks.length} from ${f.name}${skipped ? ` (${skipped} local skipped)` : ''}` : `Nothing playable in ${f.name}`);
      }} />
      {classicOn ? (
        // Classic mode: the skin's own main window; D doubles it alone (zoom on this box only).
        <div className="shrink-0" style={{ zoom: s.doubleSize ? 2 : undefined }}>
          <ClassicMain s={s} skin={classicSkin} shaded={!!shaded.main} onEject={() => filesRef.current?.click()}
            onExit={() => engine.setLayout({ classic: false })}
            onPopout={typeof window !== 'undefined' && window.documentPictureInPicture ? () => window.dispatchEvent(new CustomEvent('beaconamp:popout')) : null}
            onToggleVisSection={() => engine.setLayout({ showVis: !s.showVis })} />
          {classicWin('eq') && s.showEq && <ClassicEq s={s} skin={classicSkin} shaded={!!shaded.eq} />}
          {classicWin('pl') && s.showPl && (
            <ClassicPlaylist s={s} skin={classicSkin} shaded={!!shaded.pl} steps={s.classicPl}
              onAddFiles={() => filesRef.current?.click()} onAddDir={() => dirRef.current?.click()}
              onLoadList={() => plListRef.current?.click()} onSaveList={() => download('beaconamp.m3u', toM3u(s.items), 'audio/x-mpegurl')}
              onAddUrl={() => { const url = window.prompt('Add a stream or file URL (http or https):'); if (url && /^https?:\/\//i.test(url.trim())) engine.addStation({ url: url.trim(), title: url.trim() }, false); }}
              onInfo={() => { const c = s.current; engine.flash(c ? `${c.title}${s.nowTitle ? ` · ${s.nowTitle}` : ''}${s.streamInfo?.br ? ` · ${s.streamInfo.br} kbps` : ''}` : 'Nothing loaded.'); }} />
          )}
        </div>
      ) : deckOn ? (
        <BeaconAmpDeck s={s} onEject={() => filesRef.current?.click()} onExit={() => engine.setLayout({ deck: false })} />
      ) : (
      <Section id="main" label="BEACONAMP" className="shrink-0" shaded={shaded.main} strip={<ShadeStrip s={s} />}
        extra={<><SkinPicker id={ampSkinId} linked={s.ampSkinLinked} custom={custom} base={baseSkinId} classic={s.classic} /><button type="button" data-amp="deck" onClick={() => engine.setLayout({ deck: true, classic: false })}
          title="Deck: a hardware-style front panel (controls from the Script Wizards kit)"
          className="amp-bevel inline-flex items-center h-[16px] px-1 ml-1 font-mono text-[8.5px] font-bold">DECK</button><Bevel className="w-[16px] h-[16px] ml-1" data-amp="reset-layout" aria-label="Reset layout" title="Reset layout: every section back to its default size" onClick={engine.resetLayout}><Icon d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4" size={9} /></Bevel></>}>
        {/* The full-size visualizer is components/vis/AmpBigVis.js, mounted by the page. */}
        <TopStrip s={s} onBigVis={engine.openBigVis} onEject={() => filesRef.current?.click()} />
      </Section>
      )}
      <EmbedStage s={s} rootRef={rootRef} />
      {DOCK_IDS.map((id) => (isFloating(id) || classicWin(id) || deckHides(id) ? null : sectionFor(id)))}
      {windowed && <div aria-hidden="true" className="shrink-0" style={{ height: END_PAD - 6 }} />}
      {jump && <JumpBox s={s} onClose={() => { setJump(false); rootRef.current?.focus({ preventScroll: true }); }} />}
      {dragging && (
        <div aria-hidden="true" className="absolute inset-0 grid place-items-center rounded-md pointer-events-none text-[16px] font-semibold"
          style={{ border: '2px dashed var(--border-bright)', background: 'color-mix(in srgb, var(--bg-panel) 85%, transparent)', color: 'var(--text-primary)' }}>
          Drop audio files or folders to queue them, or a .wsz skin to wear it
        </div>
      )}
      {pip && createPortal(
        <div data-beaconamp data-amp-mini data-amp-skin={ampSkinId} className="h-screen flex items-center gap-1 px-2"
          style={{ ...skinStyle, background: 'var(--bg-panel)', color: 'var(--text-primary)' }}>
          <ShadeStrip s={s} />
        </div>,
        pip.document.body,
      )}
      {floats.length > 0 && createPortal(
        <>
          {floats.map((id) => {
            const f = s.dock[id];
            const p = f.attached ? floatPos(f, mainPos.current) : clampFloat(floatPos(f, null), f.w, deskSize);
            return (
              <div key={id} data-amp-float={id} data-attached={f.attached ? 'true' : 'false'} data-dx={f.x} data-dy={f.y}
                data-amp-skin={ampSkinId} className="flex flex-col"
                style={{ ...skinStyle, position: 'absolute', left: p.x, top: p.y, width: f.w, zIndex: frameLook.z, display: frameLook.hidden ? 'none' : undefined, boxShadow: 'var(--window-shadow)' }}>
                {sectionFor(id)}
              </div>
            );
          })}
          {['x', 'y'].map((a) => (
            <div key={a} ref={a === 'x' ? guideX : guideY} aria-hidden="true" data-amp-snap-guide={a}
              style={{ display: 'none', position: 'absolute', zIndex: 9998, pointerEvents: 'none', background: 'var(--semantic-positive)' }} />
          ))}
        </>,
        desk,
      )}
    </div>
    </HostContext.Provider>
  );
}

// Parts a host's own add-on UI can reuse (a host's Spotify account tab, say), so it looks like the
// player without copying it. `LinkTab` is the paste-a-link tab ('yt' | 'sp').
export { Frame, ICON, INSET, Icon, LinkTab, Note, SliderRow, Toggle };
