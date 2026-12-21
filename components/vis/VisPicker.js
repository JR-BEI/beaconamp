'use client';
/* design: v2 */
// BeaconAmp's visualizer picker: every kind as a card with a
// still preview drawn by its own renderer, in BeaconAmp's skin colours. Opened from the panel with
// engine.openVisPicker() (panels may not import shell code); the page's AmpBigVis mounts this.
// Click a card to pick it; Esc or the backdrop closes.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ANIMATED_KINDS, WALLPAPER_LABELS } from '../../lib/vis/currents';
import { engine } from '../../lib/beaconamp/use-amp';
import { drawStillThumb } from './LiveWallpaper';

const NOTES = { butterchurn: 'Real MilkDrop presets (WebGL)', shuffle: 'A new one every so often' };

function Card({ kind, active, signal }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const colorRoot = document.querySelector('[data-beaconamp]') || document.documentElement;
    // Let the grid paint first; each still costs a few ms.
    const id = requestAnimationFrame(() => { c.dataset.thumb = drawStillThumb(c, kind, colorRoot, signal) ? 'drawn' : 'none'; });
    return () => cancelAnimationFrame(id);
  }, [kind, signal]);
  return (
    <button type="button" data-amp-pick={kind} aria-pressed={active} onClick={() => { engine.setBigVis(kind); engine.closeVisPicker(); }}
      className="flex flex-col gap-1 p-1.5 text-left hover:brightness-125 focus-visible:ring-2"
      style={{ background: 'var(--bg-input)', border: `1px solid ${active ? 'var(--semantic-positive)' : 'var(--border)'}`, borderRadius: 'var(--radius-sm, 4px)' }}>
      <span className="relative block w-full overflow-hidden" style={{ aspectRatio: '16 / 9', background: 'var(--desktop-bg)', borderRadius: 2 }}>
        <canvas ref={ref} width={192} height={108} aria-hidden="true" className="absolute inset-0 w-full h-full" />
        {NOTES[kind] && <span className="absolute inset-0 grid place-items-center p-2 text-center text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>{NOTES[kind]}</span>}
      </span>
      <span className="text-[12px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{WALLPAPER_LABELS[kind] || kind}</span>
    </button>
  );
}

export default function VisPicker({ current, signal }) {
  const rootRef = useRef(null);
  useEffect(() => {
    rootRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); engine.closeVisPicker(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return createPortal(
    <div ref={rootRef} tabIndex={-1} role="dialog" aria-label="Pick a visualizer" data-amp-vis-picker
      onPointerDown={(e) => { if (e.target === e.currentTarget) engine.closeVisPicker(); }}
      className="outline-none grid place-items-center p-6"
      style={{ position: 'fixed', inset: 0, zIndex: 19000, background: 'color-mix(in srgb, var(--bg-primary) 70%, transparent)' }}>
      <div className="flex flex-col gap-3 p-4 w-[min(960px,94vw)] max-h-[88vh] overflow-auto"
        style={{ background: 'var(--bg-panel)', border: '1px solid var(--border-bright)', borderRadius: 'var(--radius-lg, 8px)', boxShadow: 'var(--shadow-2)' }}>
        <div className="flex items-center gap-2">
          <span className="text-[14px] font-semibold flex-1" style={{ color: 'var(--text-primary)' }}>Visualizers</span>
          <button type="button" onClick={engine.closeVisPicker} aria-label="Close" className="h-8 px-3 text-[12px]"
            style={{ background: 'var(--bg-input)', color: 'var(--text-primary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm, 4px)' }}>Close</button>
        </div>
        <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
          {ANIMATED_KINDS.map((k) => <Card key={k} kind={k} active={k === current} signal={signal} />)}
        </div>
      </div>
    </div>,
    document.body,
  );
}
