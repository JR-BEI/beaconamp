'use client';
// BeaconAmp's visualizers: the full-size view and the docked one. Both are a LiveWallpaper
// renderer, driven by the music when the engine has a live FFT and by the idle signal otherwise.
// The page mounts this once. The full-size view shows while the engine's bigVisOpen is set (the
// player asks with engine.openBigVis()):
//   ←/→  change the visualizer (stored as the bigVis pref)
//   F    browser full screen on and off
//   Esc  close
//   Z X C V B, Space: the player's transport keys
// A caption (cover, song, transport and kind buttons) shows on mouse move or a key press, then fades.
//
// The docked visualizer: while the VIS section is shown, the player hands its host element to the
// engine (engine.setVisDock) and this portals a renderer into it, paused while the full-size view
// is open.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import LiveWallpaper from './LiveWallpaper';
import VisPicker from './VisPicker';
import { ANIMATED_KINDS, WALLPAPER_LABELS } from '../../lib/vis/currents';
import { useAmp, engine } from '../../lib/beaconamp/use-amp';
import { sizedArt } from '../../lib/beaconamp/cover-art';

const CAPTION_MS = 2600;
const KINDS = ANIMATED_KINDS;
const TRANSPORT = { z: engine.prev, x: engine.play, c: engine.pause, v: engine.stop, b: engine.next, ' ': engine.pause };
const PATH = {
  prev: 'M6 5v14M18 6l-9 6 9 6V6z',
  play: 'M7 5l12 7-12 7V5z',
  pause: 'M8 5v14M16 5v14',
  stop: 'M6 6h12v12H6z',
  next: 'M18 5v14M6 6l9 6-9 6V6z',
  left: 'M15 18l-6-6 6-6',
  right: 'M9 18l6-6-6-6',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
};
const BTN = { background: 'var(--bg-input)', color: 'var(--text-primary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm, 4px)' };

function Btn({ d, label, onClick, filled = false, amp, wide = false }) {
  return (
    <button type="button" data-amp={amp} aria-label={label} title={label} onClick={onClick}
      className={`${wide ? 'w-11' : 'w-9'} h-9 grid place-items-center hover:brightness-125`} style={BTN}>
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill={filled ? 'currentColor' : 'none'} stroke="currentColor"
        strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
    </button>
  );
}

function close() {
  engine.closeBigVis();
  document.querySelector('[data-beaconamp]')?.focus();
}

function Overlay({ s, signal }) {
  const rootRef = useRef(null);
  const [awake, setAwake] = useState(true);
  const [failed, setFailed] = useState('');
  const timer = useRef(0);
  const kind = KINDS.includes(s.bigVis) ? s.bigVis : 'milkdrop';

  const wake = useCallback(() => {
    setAwake(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setAwake(false), CAPTION_MS);
  }, []);
  useEffect(() => {
    wake();
    rootRef.current?.focus();
    return () => {
      clearTimeout(timer.current);
      if (document.fullscreenElement && document.fullscreenElement === rootRef.current) document.exitFullscreen?.().catch(() => {});
    };
  }, [wake]);

  const step = (by) => engine.stepBigVis(by);
  const toggleFull = () => {
    const el = rootRef.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else el.requestFullscreen?.().catch(() => {});
  };
  const onKeyDown = (e) => {
    wake();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if ((k === ' ' || k === 'Enter') && e.target.closest?.('button')) return; // the button's own click
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (k === 'ArrowRight' || k === 'ArrowLeft') { e.preventDefault(); step(k === 'ArrowRight' ? 1 : -1); }
    else if (k === 'f') { e.preventDefault(); toggleFull(); }
    else if (TRANSPORT[k]) { e.preventDefault(); TRANSPORT[k](); }
  };

  const cur = s.current;
  const src = s.art?.art ? sizedArt(s.art.art, 200) : cur?.kind === 'radio' && cur.favicon ? cur.favicon : '';
  const art = src && src !== failed ? src : '';
  const song = s.art?.title ? `${s.art.artist} — ${s.art.title}` : s.nowTitle || '';
  const fade = { opacity: awake ? 1 : 0, transition: 'opacity 400ms ease', pointerEvents: awake ? 'auto' : 'none' };

  return createPortal(
    <div ref={rootRef} data-amp-bigvis data-kind={kind} tabIndex={-1} role="dialog" aria-label="BeaconAmp visualizer"
      onKeyDown={onKeyDown} onPointerMove={wake} onPointerDown={wake}
      className="outline-none" style={{ position: 'fixed', inset: 0, zIndex: 20000, background: 'var(--desktop-bg)', cursor: awake ? 'default' : 'none' }}>
      <LiveWallpaper kind={kind} signal={signal} />
      <button type="button" data-amp="big-vis-close" aria-label="Close the visualizer (Esc)" title="Close (Esc)" onClick={close}
        className="absolute top-4 right-4 h-9 w-9 grid place-items-center"
        style={{ ...fade, background: 'var(--bg-panel)', color: 'var(--text-primary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm, 4px)' }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
      </button>
      <div data-amp-bigvis-caption className="absolute left-6 bottom-6 flex items-center gap-3 p-3 max-w-[min(720px,88vw)]"
        style={{ ...fade, background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md, 6px)' }}>
        {art && <img key={art} src={art} alt="" width={56} height={56} referrerPolicy="no-referrer" onError={() => setFailed(art)} className="w-14 h-14 object-cover rounded-sm shrink-0" />}
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{song || cur?.title || 'Nothing playing'}</div>
          {song && cur?.title && <div className="truncate text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>{cur.title}</div>}
          <div data-amp-bigvis-transport className="flex flex-wrap items-center gap-1.5 mt-2">
            <Btn amp="bigvis-prev" d={PATH.prev} filled label="Previous (Z)" onClick={engine.prev} />
            {s.state === 'playing'
              ? <Btn amp="bigvis-pause" d={PATH.pause} label="Pause (Space)" onClick={engine.pause} wide />
              : <Btn amp="bigvis-play" d={PATH.play} filled label={s.state === 'paused' ? 'Resume (Space)' : 'Play (X)'} onClick={s.state === 'paused' ? engine.pause : engine.play} wide />}
            <Btn amp="bigvis-stop" d={PATH.stop} filled label="Stop (V)" onClick={engine.stop} />
            <Btn amp="bigvis-next" d={PATH.next} filled label="Next (B)" onClick={engine.next} />
            <span aria-hidden="true" className="w-2" />
            <Btn amp="bigvis-kind-prev" d={PATH.left} label="Previous visualizer (←)" onClick={() => step(-1)} />
            <span data-amp-bigvis-kind className="font-mono text-[12px] min-w-[96px] text-center" style={{ color: 'var(--text-secondary)' }}>{WALLPAPER_LABELS[kind] || kind}</span>
            <Btn amp="bigvis-kind-next" d={PATH.right} label="Next visualizer (→)" onClick={() => step(1)} />
            <Btn amp="bigvis-full" d={PATH.full} label="Full screen (F)" onClick={toggleFull} />
          </div>
          <div className="font-mono text-[10.5px] mt-1.5" style={{ color: 'var(--text-dim)' }}>
            Z X C V B transport · ← → change · F full screen · Esc close
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// signal: optional host signal for when no audio drives the picture (see LiveWallpaper).
export default function AmpBigVis({ signal } = {}) {
  const s = useAmp();
  const kind = KINDS.includes(s.bigVis) ? s.bigVis : 'milkdrop';
  const dock = s.showVis && s.visDock && s.visDock.isConnected ? s.visDock : null;
  return (
    <>
      {dock && createPortal(<LiveWallpaper kind={kind} signal={signal} paused={s.bigVisOpen} />, dock)}
      {s.bigVisOpen && <Overlay s={s} signal={signal} />}
      {s.visPicker && <VisPicker current={kind} signal={signal} />}
    </>
  );
}
