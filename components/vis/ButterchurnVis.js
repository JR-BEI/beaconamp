'use client';
/* design: v2 */
// Real MilkDrop presets through Butterchurn (MIT, github.com/jberg/butterchurn). A
// wallpaper kind like the others ('butterchurn'), so it can fill BeaconAmp's docked visualizer, the
// full-size view or the desktop. Butterchurn and its preset pack load on first use (their own
// chunks; nothing loads for the other kinds).
//
// Audio: lib/beaconamp/engine.js visTap() hands over the analyser when BeaconAmp has a live FFT,
// or a quiet synthesized pulse when the source is simulated, so presets always move with the music
// they can see. The tap is re-checked every second (a track change can switch live ↔ simulated).
//
// Presets: the engine stores the one shown (bcPreset) and the cycle time (visCycle, 0 = locked).
// While cycling, a switch waits for the next bass hit (up to 2 s) so transitions land on the beat.
// The panel steps presets with a `beaconamp:bc` window event { step: ±1 } or { name }.
// prefers-reduced-motion: one frame, no animation. No WebGL 2: a note instead.
// QA hooks on the canvas: data-bc-state (loading|running|paused|still|unsupported), data-bc-preset.
import { useEffect, useRef, useState } from 'react';
import { useAmp, engine } from '../../lib/beaconamp/use-amp';

const BLEND_S = 2.7;
const BEAT_WAIT_MS = 2000;

export default function ButterchurnVis({ paused }) {
  const canvasRef = useRef(null);
  const s = useAmp();
  const live = useRef({ paused, cycle: s.visCycle, preset: s.bcPreset });
  live.current.paused = paused;
  live.current.cycle = s.visCycle;
  const [note, setNote] = useState('');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const host = canvas.parentElement;
    let viz = null, raf = 0, dead = false, presets = null, names = [], tap = null, tapTimer = 0;
    let nextAt = 0, dueSince = 0, lastBass = 0;
    const bands = new Float32Array(8);
    const setState = (v) => { canvas.dataset.bcState = v; };
    setState('loading');
    const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const size = () => {
      const r = host.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
      canvas.width = w; canvas.height = h;
      viz?.setRendererSize(w, h);
    };
    const show = (name, blend) => {
      if (!presets?.[name]) return;
      viz.loadPreset(presets[name], blend);
      canvas.dataset.bcPreset = name;
      live.current.preset = name;
      if (engine.getSnapshot().bcPreset !== name) engine.setLayout({ bcPreset: name });
      nextAt = performance.now() + (live.current.cycle || 0) * 1000;
      dueSince = 0;
    };
    const step = (by) => {
      if (!names.length) return;
      const i = names.indexOf(live.current.preset);
      show(names[(((Math.max(0, i) + by) % names.length) + names.length) % names.length], BLEND_S);
    };
    const random = () => names.length && show(names[Math.floor(Math.random() * names.length)], BLEND_S);
    const onCmd = (ev) => { const d = ev.detail || {}; if (d.name) show(d.name, BLEND_S); else if (d.step) step(d.step); else if (d.random) random(); };
    const connect = () => {
      const t = engine.visTap();
      if (!t || (tap && t.node === tap.node)) return;
      try { if (tap) viz.disconnectAudio(tap.node); } catch {}
      viz.connectAudio(t.node);
      tap = t;
      canvas.dataset.bcAudio = t.live ? 'live' : 'simulated';
    };

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (live.current.paused || document.hidden) return;
      viz.render();
      const cyc = live.current.cycle;
      if (cyc > 0 && engine.getSnapshot().state === 'playing' && now >= nextAt) {
        // Wait for a bass hit to switch on, as MilkDrop's beat-locked transitions did.
        engine.bands(bands.length, bands);
        const bass = bands[0] + bands[1];
        if (!dueSince) dueSince = now;
        if ((bass > 0.55 && bass > lastBass * 1.25) || now - dueSince > BEAT_WAIT_MS) random();
        lastBass = bass;
      }
    };

    (async () => {
      try {
        const [{ default: isSupported }, bcMod, presetMod] = await Promise.all([
          import('butterchurn/lib/isSupported.min').catch(() => ({ default: () => true })),
          import('butterchurn'),
          import('butterchurn-presets'),
        ]);
        if (dead) return;
        const ok = typeof isSupported === 'function' ? isSupported() : true;
        if (!ok) { setState('unsupported'); setNote('MilkDrop Presets need WebGL 2, which this browser doesn’t offer.'); return; }
        const butterchurn = bcMod.default || bcMod;
        const pack = presetMod.default || presetMod;
        presets = pack.getPresets();
        names = Object.keys(presets).sort((a, b) => a.localeCompare(b));
        engine.setBcNames(names);
        const t = engine.visTap();
        if (!t) { setState('unsupported'); setNote('No audio context in this browser.'); return; }
        size();
        viz = butterchurn.createVisualizer(t.ctx, canvas, { width: canvas.width, height: canvas.height, pixelRatio: 1, textureRatio: 1 });
        connect();
        const want = live.current.preset && presets[live.current.preset] ? live.current.preset : names[Math.floor(Math.random() * names.length)];
        show(want, 0);
        if (still) { viz.render(); setState('still'); return; }
        tapTimer = setInterval(connect, 1000);
        setState('running');
        raf = requestAnimationFrame(frame);
      } catch (err) {
        if (dead) return;
        setState('unsupported');
        setNote(`MilkDrop Presets could not start: ${err?.message || err}`);
      }
    })();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => size()) : null;
    ro?.observe(host);
    window.addEventListener('beaconamp:bc', onCmd);
    return () => {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      clearInterval(tapTimer);
      ro?.disconnect();
      window.removeEventListener('beaconamp:bc', onCmd);
      try { if (tap && viz) viz.disconnectAudio(tap.node); } catch {}
    };
  }, []);

  useEffect(() => { if (canvasRef.current) canvasRef.current.dataset.bcState = paused ? 'paused' : canvasRef.current.dataset.bcState === 'paused' ? 'running' : canvasRef.current.dataset.bcState; }, [paused]);

  return (
    <>
      <canvas ref={canvasRef} aria-hidden="true" data-live-wallpaper data-kind="butterchurn"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', display: 'block', background: 'var(--desktop-bg)' }} />
      {note && (
        <div className="absolute inset-0 grid place-items-center p-4 text-center text-[13px]" style={{ color: 'var(--text-secondary)' }}>{note}</div>
      )}
    </>
  );
}
