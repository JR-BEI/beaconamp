'use client';
// BeaconAmp: a Winamp-style player for internet radio and local files. This component is only
// controls: the audio, EQ and analyser live in lib/beaconamp/engine.js.
//
// Top section: LCD (state, time, mini visualizer), marquee, chips, signal light, volume, balance,
// cover, seek, transport. Below: the docked visualizer, the equalizer, and the playlist editor
// with its sources (Playlist / Radio / Files / YouTube / Spotify), each list scrolling in its own
// frame. When the current track is a YouTube or Spotify link, a stage hosts its embed; YouTube's
// terms want its player visible, so the stage stays on screen while it plays.
// Keyboard (only while focus is inside the player, never global): Z prev · X play · C pause ·
// V stop · B next · Space pause/resume · ↑/↓ volume · ←/→ seek 5 s.
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAmp, engine } from '@/lib/beaconamp/use-amp';
import { searchStations, linkTitle } from '@/lib/beaconamp/client-api';
import { PICKS, GENRES, EQ_BANDS, EQ_PRESETS, EQ_MIN, EQ_MAX } from '@/lib/beaconamp/constants';
import { parseYouTube, parseSpotify } from '@/lib/beaconamp/links';
import { monogram, isHlsTrack } from '@/lib/beaconamp/stations';
import { sizedArt } from '@/lib/beaconamp/cover-art';
import { drawMini, makeMiniState, vizLabel } from '@/lib/beaconamp/mini-vis';
import { WALLPAPER_LABELS } from '@/lib/vis/currents';
import { useSkin } from '@/lib/skins/use-skin';
import { Button, Input } from '@/components/ui';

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
  back: 'M15 18l-6-6 6-6',
  fwd: 'M9 18l6-6-6-6',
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
// Readouts wear the skin's LCD tokens in a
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
function readVisColors() {
  const cs = getComputedStyle(document.documentElement);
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
function Marquee({ text }) {
  const boxRef = useRef(null);
  const spanRef = useRef(null);
  useEffect(() => {
    const box = boxRef.current, span = spanRef.current;
    if (!box || !span) return undefined;
    span.textContent = text;
    if (prefersReducedMotion()) return undefined;
    const loop = `${text}   ***   `;
    let off = 0;
    const id = setInterval(() => {
      span.textContent = text;
      if (span.scrollWidth <= box.clientWidth) return;
      off = (off + 1) % loop.length;
      span.textContent = loop.slice(off) + loop.slice(0, off);
    }, 170);
    return () => clearInterval(id);
  }, [text]);
  return (
    <div ref={boxRef} data-amp-marquee className="font-mono text-[15px] px-2 py-1 overflow-hidden whitespace-pre" style={LCD_GLOW} title={text}>
      <span ref={spanRef} />
    </div>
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
function ArtTile({ s }) {
  const cur = s.current;
  const song = s.art?.art ? sizedArt(s.art.art, 200) : '';
  const logo = cur?.kind === 'radio' && cur.favicon ? cur.favicon : '';
  const src = song || logo;
  const [failed, setFailed] = useState('');
  const show = src && failed !== src;
  const kind = show ? (song ? 'song' : 'logo') : cur ? 'initials' : 'none';
  const title = s.art?.title
    ? `${s.art.artist} — ${s.art.title}${s.art.album ? ` · ${s.art.album}` : ''}\nCover from Apple’s iTunes search`
    : cur?.title || '';
  return (
    <div data-amp-art={kind} title={title || undefined} className="shrink-0 grid place-items-center overflow-hidden"
      style={{ ...LCD, width: ART_PX, height: ART_PX }}>
      {show
        ? <img key={src} src={src} alt="" width={ART_PX} height={ART_PX} referrerPolicy="no-referrer" onError={() => setFailed(src)}
            className={song ? 'w-full h-full object-cover' : 'w-4/5 h-4/5 object-contain'} />
        : <span aria-hidden="true" className="font-mono text-[18px] font-bold" style={{ color: 'var(--text-dim)' }}>{cur ? monogram(cur.title) : ''}</span>}
    </div>
  );
}

const BAL_OFF = 'Balance works on Radio and Files only: YouTube and Spotify play outside the page’s audio, so it can’t be panned.';

function TopStrip({ s, onBigVis, onEject }) {
  const canvasRef = useRef(null);
  const timeRef = useRef(null);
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
    let colors = readVisColors();
    const mo = new MutationObserver(() => { colors = readVisColors(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-skin', 'style', 'class'] });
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
      if (timeRef.current) timeRef.current.textContent = st === 'stopped' ? '00:00' : (showRem ? '-' : '') + fmtTime(showRem ? dur - pos : pos);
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
  const marquee = s.notice?.fresh
    ? s.notice.text
    : cur
      ? `${s.index + 1}. ${cur.title}${s.nowTitle && s.nowTitle !== cur.title ? `  ·  ${s.nowTitle}` : ''}${cur.dur ? ` (${fmtTime(cur.dur)})` : ''}`
      : 'BEACONAMP  ·  pick a station or drop some files';

  return (
    <div className="flex flex-col gap-1.5 shrink-0">
      <div data-amp-top className="grid gap-2" style={{ gridTemplateColumns: '176px minmax(0, 1fr)' }}>
        <div className="flex flex-col gap-1 p-2" style={LCD_GLOW}>
          <div className="flex items-center gap-2 font-mono">
            <span data-amp-state={s.state} className="text-[16px] w-4 text-center" style={{ opacity: s.state === 'paused' ? 0.6 : 1 }}>{STATE_GLYPH[s.state]}</span>
            <button type="button" ref={timeRef} onClick={() => setRemaining((v) => !v)} title="Elapsed / remaining"
              className="text-[28px] leading-none tracking-wider font-mono tabular-nums" style={{ color: 'var(--lcd)', opacity: s.state === 'paused' ? 0.6 : 1 }}>
              00:00
            </button>
          </div>
          <canvas ref={canvasRef} data-amp-viz={s.vizMode} onClick={(e) => engine.cycleViz(e.shiftKey ? -1 : 1)} onDoubleClick={onBigVis}
            role="button" aria-label={`Visualizer: ${vizLabel(s.vizMode)}. Click for the next style`}
            title={`${vizLabel(s.vizMode)} · Click: next style (Shift: back) · Double-click: full size`} className="block w-full cursor-pointer" style={{ height: 40 }} />
        </div>
        <div className="flex flex-col gap-1.5 min-w-0">
          <Marquee text={marquee} />
          <div className="flex gap-2 min-w-0">
            <div className="flex flex-col gap-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <LcdChip value={cur?.bitrate || '---'} unit="kbps" />
                <LcdChip value={s.sampleRate ? Math.round(s.sampleRate / 1000) : '--'} unit="kHz" />
                <LcdChip value={cur ? (s.via === 'plain' ? 'DIRECT' : cur.kind === 'radio' && isHlsTrack(cur) ? 'HLS' : SOURCE[cur.kind] || cur.kind.toUpperCase()) : 'IDLE'} />
                <SignalLight signal={s.signal} />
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
        <Toggle on={s.shuffle} data-amp="shuffle" onClick={() => engine.toggle('shuffle')}>SHUF</Toggle>
        <Toggle on={s.repeat} data-amp="repeat" onClick={() => engine.toggle('repeat')}>REP</Toggle>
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

// The playlist editor's list: LCD colours, the current track bold, the selection lit; a bottom bar
// with ADD ▾ (sources), REM, CLEAR and the total time.
function PlaylistTab({ s, onAdd }) {
  const listRef = useRef(null);
  const [addOpen, setAddOpen] = useState(false);
  useEffect(() => {
    listRef.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [s.index]);
  const onKeyDown = (e) => {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); engine.remove(s.sel); }
    else if (e.key === 'Enter' && s.sel >= 0) { e.preventDefault(); engine.playTrack(s.sel); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); engine.moveSel(e.key === 'ArrowDown' ? 1 : -1); }
  };
  const total = s.items.reduce((a, t) => a + (t.kind !== 'radio' && Number.isFinite(t.dur) ? t.dur : 0), 0);
  const live = s.items.some((t) => t.kind === 'radio');
  const ADD = [['radio', 'Station…'], ['files', 'Files…'], ['folder', 'Folder…'], ['yt', 'YouTube link…'], ['sp', 'Spotify…']];
  return (
    <div className="flex flex-col gap-1.5 h-full min-h-0">
      <Frame lcd ref={listRef} tabIndex={0} onKeyDown={onKeyDown} data-amp-playlist className="py-1 outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-bright)]">
        {!s.items.length && <div className="p-3 font-mono text-[12px]" style={DIM}>Empty. ADD a station, or drop some files.</div>}
        {s.items.map((t, i) => {
          const isCur = i === s.index, isSel = i === s.sel;
          return (
            <div key={t.id} data-current={isCur} data-selected={isSel} onClick={() => engine.select(i)} onDoubleClick={() => engine.playTrack(i)}
              className="group grid items-center gap-2 px-2 py-0.5 font-mono text-[12.5px] cursor-default select-none"
              style={{
                gridTemplateColumns: '28px minmax(0,1fr) auto auto 20px',
                background: isSel ? 'color-mix(in srgb, var(--lcd) 22%, var(--lcdbg))' : 'transparent',
                color: 'var(--lcd)',
                fontWeight: isCur ? 700 : 400,
                opacity: isCur || isSel ? 1 : 0.82,
              }}>
              <span className="text-right" style={DIM}>{i + 1}.</span>
              <span className="truncate" title={t.title}>{t.title}</span>
              <span className="text-[10px]" style={DIM}>{KIND_TAG[t.kind] || t.kind}</span>
              <span className="text-[11px] tabular-nums" style={DIM}>{t.kind === 'radio' ? 'LIVE' : t.dur ? fmtTime(t.dur) : ''}</span>
              <button type="button" aria-label={`Remove ${t.title}`} title="Remove" onClick={(e) => { e.stopPropagation(); engine.remove(i); }}
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" style={{ color: 'var(--lcd)' }}>
                <Icon d={ICON.x} size={13} />
              </button>
            </div>
          );
        })}
      </Frame>
      <div className="flex items-center gap-1 shrink-0">
        <div className="relative">
          <Bevel className="h-[22px] px-2" data-amp="pl-add" aria-haspopup="menu" aria-expanded={addOpen} onClick={() => setAddOpen((v) => !v)}>
            ADD <Icon d={ICON.caret} size={10} />
          </Bevel>
          {addOpen && (
            <div role="menu" data-amp-add-menu className="absolute left-0 bottom-[26px] z-20 flex flex-col py-1 min-w-[150px]"
              style={{ ...RAISED, background: 'var(--bg-elevated)', boxShadow: 'var(--shadow-2)' }}
              onKeyDown={(e) => { if (e.key === 'Escape') setAddOpen(false); }}>
              {ADD.map(([k, label]) => (
                <button key={k} type="button" role="menuitem" className="text-left px-3 py-1 text-[12.5px] hover:[background:var(--bg-card-hover)]"
                  style={{ color: 'var(--text-primary)' }} onClick={() => { setAddOpen(false); onAdd(k); }}>{label}</button>
              ))}
            </div>
          )}
        </div>
        <Bevel className="h-[22px] px-2" data-amp="pl-rem" disabled={s.sel < 0} title="Remove the selected item (Del)" onClick={() => engine.remove(s.sel)}>REM</Bevel>
        <Bevel className="h-[22px] px-2" data-amp="pl-clear" disabled={!s.items.length} title="Clear the playlist" onClick={engine.clear}>CLEAR</Bevel>
        <span className="flex-1" />
        <span data-amp-pl-total className="font-mono text-[11px] px-2 py-0.5 tabular-nums" style={LCD}>
          {s.items.length} {s.items.length === 1 ? 'item' : 'items'} · {fmtTime(total)}{live ? ' + live' : ''}
        </span>
      </div>
    </div>
  );
}

// The station this row is, as the player sees it: 'playing' | 'paused' | 'loading' | null.
const onAirState = (s, url) => (s.current?.kind === 'radio' && s.current.url === url && s.state !== 'stopped' ? s.state : null);

function StationRow({ st, fav, onAir }) {
  // Keyed to the logo URL: the same station (same row key) can arrive with and without one.
  const [failedIcon, setFailedIcon] = useState('');
  const imgOk = !!st.favicon && failedIcon !== st.favicon;
  const meta = [st.tags, st.codec, st.bitrate ? `${st.bitrate}k` : '', st.country, st.votes ? `${st.votes} votes` : ''].filter(Boolean).join(' · ');
  const live = onAir === 'playing';
  return (
    <div data-amp-station={st.url} data-on-air={onAir || undefined} onDoubleClick={() => (onAir ? engine.pause() : engine.addStation(st, true))}
      className="grid items-center gap-2 px-2 py-1"
      style={{
        gridTemplateColumns: '24px minmax(0,1fr) auto',
        borderBottom: '1px solid color-mix(in srgb, var(--lcd) 14%, var(--lcdbg))',
        color: 'var(--lcd)',
        background: onAir ? 'color-mix(in srgb, var(--lcd) 16%, var(--lcdbg))' : undefined,
        boxShadow: onAir ? `inset 3px 0 0 ${live ? 'var(--semantic-positive)' : 'var(--text-dim)'}` : undefined,
      }}>
      {imgOk
        ? <img src={st.favicon} alt="" width={24} height={24} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedIcon(st.favicon)} className="w-6 h-6 object-contain rounded-sm" />
        : <span aria-hidden="true" className="w-6 h-6 rounded-sm grid place-items-center font-mono text-[10px] font-bold"
            style={{ background: 'color-mix(in srgb, var(--lcd) 12%, var(--lcdbg))', color: 'var(--lcd)', border: '1px solid color-mix(in srgb, var(--lcd) 25%, var(--lcdbg))' }}>{monogram(st.name)}</span>}
      <div className="min-w-0">
        <div className="truncate text-[13px]" style={{ fontWeight: onAir ? 700 : undefined }} title={st.name}>{st.name}</div>
        {meta && <div className="truncate font-mono text-[10.5px]" style={DIM}>{meta}</div>}
      </div>
      <div className="flex items-center gap-1">
        {onAir ? (
          <Bevel data-amp="station-pause" aria-label={`${live ? 'Pause' : 'Resume'} ${st.name}`} onClick={engine.pause}
            className="min-w-[68px] h-[22px]" style={{ color: live ? 'var(--semantic-positive)' : 'var(--text-secondary)' }}>
            {onAir === 'loading' ? 'TUNING' : live ? <><Icon d={ICON.pause} size={11} /> PAUSE</> : <><Icon d={ICON.play} size={11} filled /> RESUME</>}
          </Bevel>
        ) : (
          <Bevel data-amp="station-play" aria-label={`Play ${st.name}`} onClick={() => engine.addStation(st, true)} className="min-w-[68px] h-[22px]">
            <Icon d={ICON.play} size={11} filled /> PLAY
          </Bevel>
        )}
        <Bevel className="w-[24px] h-[22px]" aria-label={`Add ${st.name} to the playlist`} title="Add to playlist" onClick={() => engine.addStation(st, false)}>
          <Icon d={ICON.plus} size={12} />
        </Bevel>
        <Bevel className="w-[24px] h-[22px]" aria-pressed={fav} aria-label={fav ? `Unfavourite ${st.name}` : `Favourite ${st.name}`} title="Favourite"
          onClick={() => engine.toggleFavourite(st)} style={{ color: fav ? 'var(--semantic-caution)' : 'var(--text-dim)' }}>
          <Icon d={ICON.star} size={12} filled={fav} />
        </Bevel>
      </div>
    </div>
  );
}

const PICK_ROWS = PICKS.map((p) => ({ name: p.title, url: p.url, bitrate: p.bitrate, tags: p.tags }));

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
  const rows = view.mode === 'picks' ? PICK_ROWS : view.mode === 'favs' ? favRows : view.rows || [];
  const heading = view.mode === 'picks' ? 'Picks' : view.mode === 'favs' ? 'Favourites' : view.label;

  const chip = (key, label, onClick, active) => (
    <Bevel key={key} className="shrink-0 h-[20px] px-1.5 font-normal" aria-pressed={active} onClick={onClick}>{label}</Bevel>
  );

  return (
    <div className="flex flex-col gap-2 h-full min-h-0">
      <form className="flex gap-2 shrink-0" onSubmit={(e) => { e.preventDefault(); const v = q.trim(); if (v) search({ name: v }); else setView({ mode: 'picks' }); }}>
        <Input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ~50,000 stations by name (jazz, KEXP, SomaFM…)" aria-label="Search stations" className="h-8 text-[12.5px]" />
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

function EqSlider({ label, value, onChange, title }) {
  return (
    <div className="flex flex-col items-center gap-1 min-w-0">
      <input type="range" min={EQ_MIN} max={EQ_MAX} step={0.5} value={value} aria-label={title} title={`${title}: ${value > 0 ? '+' : ''}${value} dB`}
        onChange={(e) => onChange(Number(e.target.value))} className="amp-range amp-range-v" style={{ height: 78 }} />
      <span className="font-mono text-[9.5px] font-bold" style={{ color: 'var(--text-dim)' }}>{label}</span>
    </div>
  );
}

// The response, drawn as Winamp does above its sliders: one point per band, ±12 dB.
function EqCurve({ eq, on }) {
  const pts = eq.map((v, i) => `${(i / (eq.length - 1)) * 100},${20 - (v / EQ_MAX) * 17}`).join(' ');
  return (
    <svg data-amp-eq-curve viewBox="0 0 100 40" preserveAspectRatio="none" className="w-full h-[40px] block" style={{ ...LCD, opacity: on ? 1 : 0.5 }} aria-hidden="true">
      <line x1="0" y1="20" x2="100" y2="20" stroke="var(--lcd)" strokeOpacity="0.25" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
      <polyline points={pts} fill="none" stroke="var(--lcd)" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function EqTab({ s }) {
  const preset = Object.keys(EQ_PRESETS).find((k) => EQ_PRESETS[k].every((v, i) => v === s.eq[i])) || '';
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1 shrink-0">
        <Toggle on={s.eqOn} data-amp="eq-on" onClick={() => engine.setEqOn(!s.eqOn)}>ON</Toggle>
        {!s.graph && <span data-amp-eq-note className="text-[11.5px] font-semibold ml-1" style={{ color: 'var(--semantic-caution)' }}>EQ applies to Radio and Files only</span>}
        <span className="flex-1" />
        <select aria-label="EQ preset" data-amp-preset value={preset} onChange={(e) => { const p = EQ_PRESETS[e.target.value]; if (p) engine.setEq(p); }}
          className="amp-bevel h-[22px] px-1 font-mono text-[10.5px] font-bold">
          <option value="">{preset ? 'PRESETS' : 'CUSTOM'}</option>
          {Object.keys(EQ_PRESETS).map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        <Bevel className="h-[22px] px-2" onClick={engine.resetEq}>RESET</Bevel>
      </div>
      <div className="grid gap-2 items-end" style={{ gridTemplateColumns: '34px 1fr' }}>
        <div className="flex flex-col items-center" style={{ opacity: s.eqOn ? 1 : 0.55 }}>
          <EqSlider label="PRE" title="Preamp" value={s.preamp} onChange={engine.setPreamp} />
        </div>
        <div className="flex flex-col gap-1.5 min-w-0">
          <EqCurve eq={s.eq} on={s.eqOn} />
          <div className="flex items-end justify-between gap-1 px-1" style={{ opacity: s.eqOn ? 1 : 0.55 }}>
            {EQ_BANDS.map((f, i) => (
              <EqSlider key={f} label={f >= 1000 ? `${f / 1000}K` : String(f)} title={`${f} Hz`} value={s.eq[i]} onChange={(v) => engine.setEqBand(i, v)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── YouTube / Spotify ───────────────────────────────────────────────────────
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
          ? 'Spotify: visualizer simulated (the audio is copy-protected); volume is the Spotify player’s own control.'
          : 'YouTube: visualizer simulated (the page can’t read its audio). Pauses when the player scrolls out of view.'}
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
    note: 'Plays in YouTube’s own player above the tabs, which has to stay visible: it pauses when the player scrolls out of view. Signed in to YouTube Premium in this browser means no ads. The visualizer is simulated and the EQ is off.',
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
      <Note>{cfg.note}</Note>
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

// One of the classic player's windows, as a framed section with a small caption strip. `extra` sits at the
// strip's right end (the skin picker, the visualizer's kind stepper).
function Section({ label, extra, children, className = '', style, ...props }) {
  return (
    <div role="group" aria-label={label} className={`flex flex-col gap-1.5 p-1.5 ${className}`}
      style={{ ...RAISED, background: 'var(--bg-panel)', ...style }} {...props}>
      <div className="flex items-center gap-2 font-mono text-[9px] font-bold select-none" style={{ color: 'var(--text-dim)' }}>
        <span aria-hidden="true" className="tracking-[0.28em]">{label}</span>
        <span aria-hidden="true" className="flex-1 h-[3px]" style={{ borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }} />
        {extra}
      </div>
      {children}
    </div>
  );
}

// The skin picker. Ctrl+Alt+S cycles too (the hotkey lives in the page's own useSkin).
function SkinPicker() {
  const { skin, skins, setSkin, cycle } = useSkin({ hotkey: false });
  return (
    <div data-amp-skin-picker className="flex items-center gap-0.5">
      <span aria-hidden="true" className="tracking-[0.2em] mr-1">SKIN</span>
      <Bevel className="w-[16px] h-[16px]" aria-label="Previous skin" title="Previous skin" onClick={() => cycle(-1)}><Icon d={ICON.back} size={9} /></Bevel>
      <select aria-label="Skin" data-amp-skin value={skin.id} onChange={(e) => setSkin(e.target.value)}
        title="The app’s skin (Ctrl+Alt+S cycles)" className="amp-bevel h-[16px] px-1 font-mono text-[9px] font-bold uppercase" style={{ maxWidth: 150 }}>
        {skins.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
      </select>
      <Bevel className="w-[16px] h-[16px]" aria-label="Next skin" title="Next skin" onClick={() => cycle(1)}><Icon d={ICON.fwd} size={9} /></Bevel>
    </div>
  );
}

// The docked visualizer's caption controls: ‹ kind › and full size.
function VisControls({ s }) {
  return (
    <div className="flex items-center gap-0.5">
      <Bevel className="w-[16px] h-[16px]" aria-label="Previous visualizer" title="Previous visualizer" onClick={() => engine.stepBigVis(-1)}><Icon d={ICON.back} size={9} /></Bevel>
      <span data-amp-vis-kind className="h-[16px] px-1.5 min-w-[92px] inline-flex items-center justify-center text-[9.5px] uppercase" style={LCD}>
        {WALLPAPER_LABELS[s.bigVis] || s.bigVis}
      </span>
      <Bevel className="w-[16px] h-[16px]" aria-label="Next visualizer" title="Next visualizer" onClick={() => engine.stepBigVis(1)}><Icon d={ICON.fwd} size={9} /></Bevel>
      <Bevel className="w-[18px] h-[16px] ml-1" aria-label="Full-size visualizer" title="Full size (Esc closes)" onClick={engine.openBigVis}><Icon d={ICON.expand} size={9} /></Bevel>
    </div>
  );
}

// The first thing a visitor sees: one big Play on the docked visualizer, naming what it will play.
function BigPlay({ s }) {
  const t = s.items[s.index >= 0 ? s.index : s.sel >= 0 ? s.sel : 0];
  return (
    <div className="absolute inset-0 grid place-items-center pointer-events-none">
      <button type="button" data-amp="big-play" onClick={engine.play} aria-label={`Play ${t?.title || ''}`}
        className="amp-bevel pointer-events-auto inline-flex items-center gap-3 px-5 h-[52px] font-mono text-[15px] font-bold"
        style={{ boxShadow: 'var(--shadow-2)' }}>
        <Icon d={ICON.play} size={22} filled />
        <span className="flex flex-col items-start leading-tight">
          <span>PLAY</span>
          <span className="text-[11px] font-normal max-w-[260px] truncate" style={DIM}>{t?.title}</span>
        </span>
      </button>
    </div>
  );
}

export default function BeaconAmp() {
  const snap = useAmp();
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const rootRef = useRef(null);
  const filesRef = useRef(null);
  const dirRef = useRef(null);
  // Unmounting the player closes the full-size overlay.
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
  const onAdd = (k) => {
    if (k === 'files') filesRef.current?.click();
    else if (k === 'folder') dirRef.current?.click();
    else setView(k);
  };

  const onKeyDown = (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t.closest?.('input:not([type=range]), textarea, select, [contenteditable="true"]')) return;
    const k = e.key.toLowerCase();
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
    engine.addFiles(await filesFromDrop(e.dataTransfer), true);
    setView('playlist');
  };
  const pickFiles = (e) => { engine.addFiles(e.target.files, true); e.target.value = ''; setView('playlist'); };

  return (
    <div ref={rootRef} data-beaconamp tabIndex={-1} onKeyDown={onKeyDown} onDragEnter={onDragEnter} onDragLeave={onDragLeave} onDragOver={onDragOver} onDrop={onDrop}
      className="relative flex flex-col gap-1.5 outline-none"
      style={{ height: '100%', maxWidth: 1100, width: '100%' }}>
      {/* Eject and ADD ▾ open these (the Files source has its own pair). */}
      <input ref={filesRef} data-amp-eject-input type="file" accept="audio/*,.flac,.m4a,.opus" multiple hidden onChange={pickFiles} />
      <input ref={dirRef} type="file" webkitdirectory="" directory="" multiple hidden onChange={pickFiles} />
      <Section label="BEACONAMP" className="shrink-0" extra={<SkinPicker />}>
        {/* The full-size visualizer is components/vis/AmpBigVis.js, mounted by the page. */}
        <TopStrip s={s} onBigVis={engine.openBigVis} onEject={() => filesRef.current?.click()} />
      </Section>
      <EmbedStage s={s} rootRef={rootRef} />
      {s.showVis && (
        // The docked visualizer: this hands its host to the engine, and the page's AmpBigVis draws
        // into it. Until something plays, a big Play button sits on top (browsers block autoplay).
        <Section label="VISUALIZER" data-amp-vis-section extra={<VisControls s={s} />}
          className={s.showPl ? 'shrink-0' : 'min-h-0'} style={s.showPl ? undefined : { flex: '1 1 0', minHeight: 160 }}>
          <div className="relative" style={{ height: s.showPl ? 190 : undefined, flex: s.showPl ? undefined : '1 1 0' }}>
            <div ref={engine.setVisDock} data-amp-vis-dock onDoubleClick={engine.openBigVis} title="Double-click: full size"
              className="absolute inset-0 overflow-hidden" style={{ ...SUNKEN, background: 'var(--desktop-bg)' }} />
            {s.state === 'stopped' && s.items.length > 0 && <BigPlay s={s} />}
          </div>
        </Section>
      )}
      {s.showEq && (
        <Section label="EQUALIZER" className="shrink-0" data-amp-eq-section>
          <EqTab s={s} />
        </Section>
      )}
      {s.showPl && (
        <Section label="PLAYLIST EDITOR" className="min-h-0" data-amp-pl-section style={{ flex: '1 1 0', minHeight: 170 }}>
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
            {view === 'sp' && <LinkTab key={view} kind="sp" />}
          </div>
        </Section>
      )}
      {dragging && (
        <div aria-hidden="true" className="absolute inset-0 grid place-items-center rounded-md pointer-events-none text-[16px] font-semibold"
          style={{ border: '2px dashed var(--border-bright)', background: 'color-mix(in srgb, var(--bg-panel) 85%, transparent)', color: 'var(--text-primary)' }}>
          Drop audio files or folders to queue them
        </div>
      )}
    </div>
  );
}
