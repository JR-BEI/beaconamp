'use client';
// One visualizer canvas: Currents (flow-field particles) and the classic-player-style
// visualizers (Spectrum, Oscilloscope, MilkDrop, Warp, Plasma, Fire, Lissajous, Radial, Tunnel,
// Lava Lamp, Horizon, Ridges, Fireworks, Life, Corridor, Flyover, Skyline, Ripples, Vectors),
// drawn by ./wallpaper-renderers.js, ./wallpaper-scenes.js and ./wallpaper-worlds.js. It fills its
// positioned parent, with pointer-events off. kind="shuffle" rotates through every renderer.
//
// The signal. While BeaconAmp plays with a live FFT (radio through the relay or a CORS-friendly
// stream, or a local file), the audio drives it: energy and kick come from the bass
// (lib/beaconamp/signal.js audioSignal), Spectrum and Ridges draw the real bands, Oscilloscope the
// real waveform. When playback stops, the last audio frame fades to nothing over a second, then
// the idle signal takes over (lib/vis/vis.js idleSignal): a slow drift plus a fixed IDLE_BPM beat.
// data-wallpaper-signal on the canvas says which: "audio" | "fade" | "idle".
//
// A host can feed its own signal instead of the idle one: the `signal` prop, { name, read(t, noise)
// → { cpu, mem, disk, down } in [0, 1], bpm? }. Its name replaces "idle" in data-wallpaper-signal.
// Without a fixed bpm the beat follows the signal's energy. A new `signal` object redraws a still
// frame. `dimAudio`: while audio drives it, the canvas sits at the player's wallBright pref.
//
// It does not animate (and says so in data-state) when:
//   still:  prefers-reduced-motion: reduce. It draws one pre-simulated frame and runs no rAF.
//           The CSS reduced-motion guard can't reach JS, so this component does it itself.
//   paused: document.hidden, or the `paused` prop (the docked view while the full-size one is open).
// QA hooks: data-kind (the renderer actually drawing), data-shuffle, data-wallpaper-signal (audio|fade|idle),
// data-state (running|paused|still), data-frame-ms (rolling mean of script ms per frame, updated
// about once a second).
//
// Containing-block guard: no transform / filter / will-change on the canvas or its parents.
// MilkDrop's half-resolution backing store is stretched by width/height: 100%, not a transform.
import { useEffect, useRef, useState } from 'react';
import { makeNoise, easeToward, SHUFFLE_KINDS } from '../../lib/vis/currents';
import { idleSignal, parseColor } from '../../lib/vis/vis';
import { makeBeat, stepBeat, shuffleNext, SHUFFLE_PERIOD_S, IDLE_BPM } from '../../lib/vis/vis-modes';
import { engine as ampEngine } from '../../lib/beaconamp/engine';
import { audioSignal } from '../../lib/beaconamp/signal';
import { RENDERERS as BASE_RENDERERS } from './wallpaper-renderers';
import { SCENE_RENDERERS } from './wallpaper-scenes';
import { WORLD_RENDERERS } from './wallpaper-worlds';
import { METER_RENDERERS } from './wallpaper-meters';
import ButterchurnVis from './ButterchurnVis';

const RENDERERS = { ...BASE_RENDERERS, ...SCENE_RENDERERS, ...WORLD_RENDERERS, ...METER_RENDERERS };

const TOKENS = ['currents-1', 'currents-2', 'currents-3', 'vis-low', 'vis-mid', 'vis-high', 'vis-peak'];
const FALLBACK = [160, 200, 255, 1];
const MAX_DT = 1 / 20;
// When playback stops, the audio-driven picture fades out over this long before the idle signal takes over.
const AUDIO_FADE_S = 1;

// Resolve the wallpaper tokens to [r,g,b,a]. getComputedStyle substitutes var() in custom
// properties; a scratch 2D context normalises whatever colour syntax the skin used.
function readColors(el) {
  const cs = getComputedStyle(el);
  const scratch = document.createElement('canvas').getContext('2d');
  const out = {};
  for (const k of TOKENS) {
    const raw = cs.getPropertyValue(`--desktop-${k}`).trim();
    let c = parseColor(raw);
    if (!c && scratch && raw) {
      scratch.fillStyle = 'transparent';
      scratch.fillStyle = raw; // an unparsable value leaves 'transparent' in place
      c = parseColor(scratch.fillStyle);
      if (c && c[3] === 0 && !/transparent/i.test(raw)) c = null;
    }
    out[k] = c || FALLBACK;
  }
  return out;
}

// ─── component ───────────────────────────────────────────────────────────────
// The signal when the host gives none: a slow drift and a fixed beat.
export const IDLE_SIGNAL = Object.freeze({ name: 'idle', read: idleSignal, bpm: IDLE_BPM });

// A still preview of one kind into a small canvas, for BeaconAmp's visualizer picker.
// Uses the renderer's own reduced-motion still; colours from `colorRoot` (BeaconAmp's skin).
// → false when the kind has no 2D renderer (Butterchurn, Shuffle).
export function drawStillThumb(canvas, kind, colorRoot, signal = IDLE_SIGNAL) {
  const R = RENDERERS[kind];
  if (!R || !canvas) return false;
  const ctx = canvas.getContext('2d');
  const noise = makeNoise(20261129);
  const env = {
    ctx, w: canvas.width, h: canvas.height, t: 0, wall: 0, noise,
    colors: readColors(colorRoot || document.documentElement),
    sig: { ...(signal || IDLE_SIGNAL).read(0, noise), energy: 0.62, kick: 0.35 }, beat: makeBeat(),
  };
  try { R.init(env); R.still(env); } catch { return false; }
  return true;
}

// Butterchurn (real MilkDrop presets, WebGL) is its own component; every other kind draws on this
// file's 2D canvas.
export default function LiveWallpaper(props) {
  return props.kind === 'butterchurn' ? <ButterchurnVis paused={props.paused} /> : <CanvasWallpaper {...props} />;
}

function CanvasWallpaper({ kind, paused, signal, dimAudio }) {
  const shuffle = kind === 'shuffle';
  const [shuffled, setShuffled] = useState(() => shuffleNext(null, SHUFFLE_KINDS));
  const renderKind = shuffle ? shuffled : kind;
  const canvasRef = useRef(null);
  const pausedRef = useRef(!!paused);
  const syncRef = useRef(() => {});
  useEffect(() => { pausedRef.current = !!paused; syncRef.current(); }, [paused]);
  const sigRef = useRef(signal || IDLE_SIGNAL);
  const refreshStillRef = useRef(() => {});
  useEffect(() => { sigRef.current = signal || IDLE_SIGNAL; refreshStillRef.current(); }, [signal]);
  const dimRef = useRef(!!dimAudio);
  dimRef.current = !!dimAudio;

  // Shuffle: a new renderer every SHUFFLE_PERIOD_S, but only while it is actually animating
  // (never while still under reduced motion, paused or hidden).
  useEffect(() => {
    if (!shuffle) return undefined;
    const id = setInterval(() => {
      if (canvasRef.current?.dataset.state === 'running') setShuffled((k) => shuffleNext(k, SHUFFLE_KINDS));
    }, SHUFFLE_PERIOD_S * 1000);
    return () => clearInterval(id);
  }, [shuffle]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const R = RENDERERS[renderKind];
    if (!canvas || !R) return undefined;
    const ctx = canvas.getContext('2d');
    const host = canvas.parentElement;
    // Inside BeaconAmp's docked visualizer, its own skin colours it; elsewhere the shell's.
    const shellRoot = canvas.closest('[data-amp-skin]') || canvas.closest('[data-shell-root]') || document.documentElement;
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const env = { ctx, w: 0, h: 0, t: 0, wall: 0, noise: makeNoise(20261129), colors: readColors(shellRoot), sig: null, beat: makeBeat() };
    let idle = sigRef.current.read(0, env.noise);
    let raf = 0, last = 0, state = '', energy = idle.cpu;
    let samples = [], lastReport = 0;
    const aBands = new Float32Array(64), aWave = new Float32Array(256);
    let aud = null, source = '', fadeLeft = 0, fading = false, look = -1;
    const fBands = new Float32Array(aBands.length), fWave = new Float32Array(aWave.length);
    const setSource = (s) => { if (s !== source) { source = s; canvas.dataset.wallpaperSignal = s; } };
    setSource(sigRef.current.name);

    const setState = (s) => { if (s !== state) { state = s; canvas.dataset.state = s; } };
    const sigNow = (eased) => ({ ...idle, energy: eased ? energy : idle.cpu, kick: eased ? env.beat.kick : 0 });

    const size = () => {
      const r = host.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width * R.res)), h = Math.max(1, Math.round(r.height * R.res));
      if (w === env.w && h === env.h) return false;
      canvas.width = w; canvas.height = h; // DPR capped at 1 (plan: ~14 MP per fade at DPR 2)
      env.w = w; env.h = h;
      env.sig = sigNow(true);
      R.init(env);
      return true;
    };

    const drawStill = () => { env.sig = sigNow(false); R.still(env); };

    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(MAX_DT, Math.max(0, (now - last) / 1000));
      last = now;
      const t0 = performance.now();
      const audioOn = ampEngine.isReal() && ampEngine.getSnapshot().state === 'playing';
      if (audioOn) {
        ampEngine.bands(aBands.length, aBands);
        ampEngine.wave(aWave.length, aWave);
        aud = audioSignal(aBands, aWave, aud, dt);
        energy = aud.energy;
        fadeLeft = AUDIO_FADE_S; fading = false;
      } else if (aud && fadeLeft > 0) {
        // Playback just stopped: the last frame of audio sinks to nothing instead of cutting out.
        if (!fading) { fBands.set(aBands); fWave.set(aWave); fading = true; }
        fadeLeft = Math.max(0, fadeLeft - dt);
        const k = fadeLeft / AUDIO_FADE_S;
        for (let i = 0; i < aBands.length; i++) aBands[i] = fBands[i] * k;
        for (let i = 0; i < aWave.length; i++) aWave[i] = fWave[i] * k;
        aud = audioSignal(aBands, aWave, aud, dt);
        energy = aud.energy;
        if (fadeLeft === 0) { aud = null; fading = false; }
      } else {
        aud = null;
        energy = easeToward(energy, idle.cpu, dt);
      }
      stepBeat(env.beat, dt, energy, audioOn ? undefined : sigRef.current.bpm);
      env.wall += dt;
      idle = sigRef.current.read(env.wall, env.noise);
      env.sig = aud ? { ...idle, energy, kick: aud.kick, bands: aBands, wave: aWave } : sigNow(true);
      setSource(audioOn ? 'audio' : aud ? 'fade' : sigRef.current.name);
      const want = dimRef.current && aud ? ampEngine.getSnapshot().wallBright : 1;
      if (want !== look) { look = want; canvas.style.opacity = want === 1 ? '' : String(want); }
      R.frame(env, dt);
      samples.push(performance.now() - t0);
      if (now - lastReport > 1000) {
        lastReport = now;
        const mean = samples.reduce((a, b) => a + b, 0) / (samples.length || 1);
        canvas.dataset.frameMs = mean.toFixed(2);
        samples = [];
      }
    };

    const sync = () => {
      if (mq && mq.matches) {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        if (state !== 'still') { drawStill(); setState('still'); }
        return;
      }
      if (document.hidden || pausedRef.current) {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        setState('paused');
        return;
      }
      if (!raf) { last = performance.now(); lastReport = last; samples = []; raf = requestAnimationFrame(loop); }
      setState('running');
    };
    syncRef.current = sync;
    // A new host signal while nothing animates: redraw the still with it.
    refreshStillRef.current = () => { idle = sigRef.current.read(env.wall, env.noise); if (state === 'still') drawStill(); };

    size();
    sync();

    // Re-colour when the skin changes (tokens are written onto <html>, then data-skin is stamped).
    const mo = new MutationObserver(() => {
      env.colors = readColors(shellRoot);
      R.recolor(env);
      if (state !== 'running') drawStill();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-skin', 'style', 'class'] });
    if (shellRoot !== document.documentElement) mo.observe(shellRoot, { attributes: true, attributeFilter: ['data-amp-skin', 'style'] });

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (size() && state !== 'running') drawStill(); }) : null;
    ro?.observe(host);
    const onMq = () => { state = state === 'still' ? 'paused' : state; sync(); };
    mq?.addEventListener?.('change', onMq);
    document.addEventListener('visibilitychange', sync);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      mo.disconnect();
      ro?.disconnect();
      mq?.removeEventListener?.('change', onMq);
      document.removeEventListener('visibilitychange', sync);
      syncRef.current = () => {};
      refreshStillRef.current = () => {};
    };
  }, [renderKind]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-live-wallpaper
      data-kind={renderKind}
      data-shuffle={shuffle ? '' : undefined}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', display: 'block', transition: 'opacity 1s' }}
    />
  );
}
