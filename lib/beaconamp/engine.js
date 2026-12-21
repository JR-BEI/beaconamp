// The BeaconAmp player engine: a client module singleton, outside React. The audio element,
// AudioContext, EQ and analyser live here, so the music doesn't depend on any component staying
// mounted. The player UI is only controls subscribed to it (lib/beaconamp/use-amp.js). A page
// reload ends it.
//
//   <audio> → preamp → 10 EQ filters → StereoPanner → analyser → speakers
//
// Radio, full app: through /api/beaconamp/relay (same origin, so the analyser can read it).
// Radio, static build: direct, with crossOrigin="anonymous" (lib/beaconamp/source.js says why).
// In both, when the analysed element can't carry a station, a second plain <audio> plays it
// direct: audible, but no real visualizer and no EQ. Local files play from blob: URLs.
//
// YouTube and Spotify links play in an embed the player hosts. The player attaches an embed
// controller (attachEmbed) and reports its player's events back (embedEvent). With no controller
// attached there is nothing to play them. Their visualizer is simulated because neither exposes
// its audio.
//
// attachSpotify / deviceEvent / spotifyChanged are the seam for a connected Spotify account: a
// second controller with the same interface, not bound to the player UI. Nothing attaches one in
// this release, so 'sp' entries always play through the embed.
//
// Media keys and Now Playing: every emit syncs navigator.mediaSession (metadata, playbackState,
// position, seek handlers only when seekable). Cover art: when a station's song text or a file's
// name reads "Artist - Title", Apple's iTunes Search API is asked for a cover (through
// /api/beaconamp/art in the full app, directly in the static build).
//
// Background play (lib/beaconamp/source.js handoffPlan): on touch devices, when the page hides
// (screen locked, app switched), radio and files move to the plain element, which iOS keeps
// playing; they move back to the analysed element when the page shows again. Lock-screen
// controls come from Media Session.
//
// HLS stations: hls.js, loaded on first use, feeds the main <audio> through a same-origin
// MediaSource, so the analyser and EQ work without the relay. A CDN that refuses CORS falls back to
// the browser's own HLS on the plain element, if it has one.
//
// QA hook: window.__beaconamp = { state, signal: 'live' | 'simulated' | 'none', energy, source, duration, via, spotifyDevice, hls } (read-only).
import { STORAGE_KEY, EQ_BANDS, EQ_MIN, EQ_MAX, AUDIO_EXT } from './constants';
import { emptyPlaylist, playlistReducer, nextIndex, prevIndex, restoreStored, serializeStored, defaultPrefs, rotatedStart, cleanHeights, cleanShaded, cleanSkinId, trackKey, VIS_CYCLES, cleanBright, cleanWake, SLEEP_MINS, sleepFactor, wakeDue } from './playlist';
import { cleanCustomSkin } from './wsz';
import { cleanPlSteps } from './classic-sprites';
import { logBands, simulatedBands, simulatedWave, waveFromBytes, meanLevel } from './spectrum';
import { parseSongTitle, mediaMeta, searchTerm, pickMatch } from './cover-art';
import { isHlsTrack } from './stations';
import { stepVizMode } from './mini-vis';
import { ANIMATED_KINDS } from '../vis/currents';
import { STATIC } from './mode';
import { mediaSrc, fallbackFor, plainNotice, pollsSongTitles, handoffPlan, startsPlain, plainSrc, silentWavUri } from './source';
import { cleanDock } from './dock';
import { hostSettings, onConfigure } from './host';

const NOW_POLL_MS = 4000;
const MAX_RETRIES = 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isBrowser = typeof window !== 'undefined';
const MODE = { isStatic: STATIC };

let uidN = 0;
const uid = () => `t${Date.now().toString(36)}${(uidN++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function buildSnapshot(e) {
  const cur = e.pl.index >= 0 ? e.pl.items[e.pl.index] : null;
  const playing = e.state === 'playing';
  const real = e.isReal();
  return Object.freeze({
    state: e.state,
    items: e.pl.items, index: e.pl.index, sel: e.pl.sel, current: cur,
    shuffle: e.pl.shuffle, repeat: e.pl.repeat,
    volume: e.prefs.volume, balance: e.balance,
    eqOn: e.prefs.eqOn, eq: e.prefs.eq, preamp: e.prefs.preamp,
    vizMode: e.prefs.vizMode, favourites: e.prefs.favourites, bigVis: e.prefs.bigVis, bigVisOpen: e.bigVisOpen,
    showEq: e.prefs.showEq, showPl: e.prefs.showPl, showVis: e.prefs.showVis, plView: e.prefs.plView, heights: e.prefs.heights, shaded: e.prefs.shaded, visDock: e.visDock,
    ampSkin: e.prefs.ampSkin, ampSkinLinked: e.prefs.ampSkinLinked, dock: e.prefs.dock,
    eqPresets: e.prefs.eqPresets, eqAuto: e.prefs.eqAuto, eqAutoSaved: !!(cur && e.prefs.eqByTrack[trackKey(cur)]), doubleSize: e.prefs.doubleSize,
    bcPreset: e.prefs.bcPreset, bcNames: e.bcNames, visCycle: e.prefs.visCycle, visPicker: e.visPicker,
    wallBright: e.prefs.wallBright, wake: e.prefs.wake, sting: e.prefs.sting, sleepAt: e.sleepAt, ampCustom: e.prefs.ampCustom, classic: e.prefs.classic, deck: e.prefs.deck, classicPl: e.prefs.classicPl,
    via: e.via, real,
    signal: playing ? (real ? 'live' : 'simulated') : 'none',
    nowTitle: e.nowTitle, stationName: e.stationName, art: e.art,
    duration: e.duration,
    seekable: !!cur && cur.kind !== 'radio' && Number.isFinite(e.duration) && e.duration > 0 && e.state !== 'stopped',
    // BAL and the EQ work only on what the Web Audio graph carries: files, and radio unless it fell
    // back to playing direct (via 'plain'), which the page can hear but not touch.
    graph: !cur || cur.kind === 'file' || (cur.kind === 'radio' && e.via !== 'plain'),
    // The embed stage shows only when the embed would play it: not for Spotify once connected.
    embedKind: cur && (cur.kind === 'yt' || (cur.kind === 'sp' && (e.via === 'embed' || (!e.spConnected && e.via !== 'spotify')))) ? cur.kind : null,
    spotifyConnected: e.spConnected, spotifyDevice: e.spDevice,
    sampleRate: e.sampleRate,
    // Real stream figures from the relay's headers: { br?, sr?, ch? } or null.
    streamInfo: e.via === 'webaudio' ? e.streamInfo : null,
    notice: e.notice,
  });
}

function createEngine() {
  const prefs0 = defaultPrefs();
  const e = {
    pl: emptyPlaylist(prefs0.playlist),
    prefs: prefs0,
    state: 'stopped', via: null, balance: 0,
    nowTitle: '', stationName: '', streamInfo: null, duration: NaN, sampleRate: null, notice: null,
    art: null, artKey: '', bigVisOpen: false, visDock: null, bcNames: [], visPicker: false,
    sleepAt: 0, sleepK: 1, wakeFired: '',
    token: 0, retry: 0, startedAt: 0,
    spConnected: false, spDevice: 'none',
    isReal: () => false,
  };
  let loaded = false;
  let audio = null, plain = null;
  let ctx = null, analyser = null, freqBuf = null, waveBuf = null, filters = [], preampNode = null, panner = null;
  let nowTimer = 0;
  let noticeN = 0;
  let hls = null; // the live hls.js instance, while an HLS station plays
  let touch = false; // a coarse pointer: background handoff applies
  let handedOff = false; // the plain element is playing for background reasons (not CORS)
  let primed = false;
  let silent = '';
  let embed = null; // { play(track), pause(), resume(), stop(), seek(sec), setVolume(v), times() }
  let spotify = null; // the same, plus connected(), usable(), ensure(), hasNext/hasPrev(), next(), prev()
  const listeners = new Set();
  let serverSnap = buildSnapshot(e);
  let snap = serverSnap;
  // configure() before the first load: start over from the host's first-visit prefs.
  onConfigure(() => {
    if (loaded) return false;
    const { playlist, ...rest } = defaultPrefs();
    e.prefs = rest;
    e.pl = emptyPlaylist(playlist);
    serverSnap = snap = buildSnapshot(e);
    for (const fn of listeners) fn();
    return true;
  });

  e.isReal = () => !!analyser && e.via === 'webaudio' && !!cur() && (cur().kind === 'radio' || cur().kind === 'file');
  const cur = () => (e.pl.index >= 0 ? e.pl.items[e.pl.index] : null);

  const emit = () => { snap = buildSnapshot(e); syncMediaSession(); syncCycle(); for (const fn of listeners) fn(); };
  const save = () => {
    try {
      localStorage.setItem(STORAGE_KEY, serializeStored({ ...e.prefs, playlist: e.pl.items, shuffle: e.pl.shuffle, repeat: e.pl.repeat }));
    } catch {}
  };
  const flash = (text) => { e.notice = { text, id: ++noticeN }; emit(); };
  const dispatchPl = (a) => { e.pl = playlistReducer(e.pl, a); };

  // ─── setup ──────────────────────────────────────────────────────────────────
  function load() {
    if (loaded || !isBrowser) return;
    loaded = true;
    let raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch {}
    const p = restoreStored(raw);
    // A first visit opens on a random starter (unless the host says not to); stored prefs keep
    // the visitor's own order.
    if (raw == null && hostSettings().rotateStart) p.playlist = rotatedStart(p.playlist);
    // Every stored pref except the playlist itself (which lives in e.pl). Copying fields one by one
    // here once dropped new prefs on reload.
    const { playlist: _pl, shuffle: _sh, repeat: _rp, ...rest } = p;
    e.prefs = rest;
    e.pl = { ...emptyPlaylist(p.playlist), shuffle: p.shuffle, repeat: p.repeat };
    if (raw == null) save(); // keep this order on the next visit

    audio = new Audio(); audio.preload = 'none';
    if (STATIC) audio.crossOrigin = 'anonymous'; // a station without CORS then fails to load instead of playing silent
    plain = new Audio(); plain.preload = 'none';
    audio.volume = plain.volume = vol();
    audio.addEventListener('ended', () => {
      const t = cur();
      if (t?.kind === 'file') next();
      else if (t?.kind === 'radio' && e.state === 'playing') reconnect();
    });
    plain.addEventListener('ended', () => {
      const t = cur();
      if (e.via !== 'plain') return;
      if (t?.kind === 'file') next();
      else if (t?.kind === 'radio' && e.state === 'playing') reconnect();
    });
    plain.addEventListener('error', () => {
      if (!handedOff || e.via !== 'plain' || e.state !== 'playing' || cur()?.kind !== 'radio') return;
      reconnect();
    });
    touch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    // Safari 16.4+: this is media playback (plays with the ringer switch off, keeps its session).
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    document.addEventListener('visibilitychange', onVisibility);
    audio.addEventListener('error', () => {
      if (hls) return; // hls.js reports its own errors
      if (!audio.getAttribute('src') || e.state !== 'playing' || cur()?.kind !== 'radio') return;
      reconnect();
    });
    const onDur = () => { const d = audio.duration; if (d !== e.duration && !(Number.isNaN(d) && Number.isNaN(e.duration))) { e.duration = d; emit(); } };
    audio.addEventListener('durationchange', onDur);
    audio.addEventListener('loadedmetadata', onDur);

    const ms = navigator.mediaSession;
    if (ms) {
      // M2: pause only pauses and play only plays (engine.pause toggles, for Space).
      const actions = {
        play: () => { if (e.state !== 'playing') play(); },
        pause: () => { if (e.state === 'playing') pause(); },
        stop: () => stop(),
        previoustrack: () => prev(),
        nexttrack: () => next(),
      };
      for (const [a, fn] of Object.entries(actions)) { try { ms.setActionHandler(a, fn); } catch {} }
    }

    Object.defineProperty(window, '__beaconamp', {
      configurable: true,
      enumerable: false,
      value: Object.freeze({
        get state() { return e.state; },
        get signal() { return snap.signal; },
        get energy() { return energy(); },
        get source() { return cur()?.kind || null; },
        get duration() { return times().dur; },
        get via() { return e.via; },
        get spotifyDevice() { return e.spDevice; },
        get hls() { return !!hls; },
      }),
    });
    snap = buildSnapshot(e);
    syncTicker();
  }

  // Must run inside a user gesture the first time (autoplay policy).
  function ensureCtx() {
    if (ctx) { if (ctx.state !== 'running') ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const src = ctx.createMediaElementSource(audio);
    preampNode = ctx.createGain();
    filters = EQ_BANDS.map((f, i) => {
      const b = ctx.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f; b.Q.value = 1.1;
      return b;
    });
    panner = ctx.createStereoPanner();
    analyser = ctx.createAnalyser(); analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.7;
    let node = src.connect(preampNode);
    for (const f of filters) node = node.connect(f);
    node.connect(panner).connect(analyser).connect(ctx.destination);
    freqBuf = new Uint8Array(analyser.frequencyBinCount);
    waveBuf = new Uint8Array(analyser.fftSize);
    e.sampleRate = ctx.sampleRate;
    applyEq(); applyBalance();
  }
  // Butterchurn reads audio from a node. With a live FFT that is the analyser, after
  // the EQ and balance. Otherwise (YouTube, Spotify, a direct stream) a quiet synthesized pulse
  // stands in: a thumping 55 Hz sine and swelling filtered noise, never connected to the speakers,
  // silent unless something is playing. Butterchurn only reads it, as the visualizers read the
  // simulated bands.
  let simOut = null;
  function buildSim() {
    const out = ctx.createGain();
    const bass = ctx.createOscillator(); bass.frequency.value = 55;
    const bassAmp = ctx.createGain(); bassAmp.gain.value = 0.45;
    const beat = ctx.createOscillator(); beat.frequency.value = 2.05; // ~123 bpm
    const beatDepth = ctx.createGain(); beatDepth.gain.value = 0.45;
    beat.connect(beatDepth).connect(bassAmp.gain);
    bass.connect(bassAmp).connect(out);
    const noise = ctx.createBufferSource();
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    noise.buffer = buf; noise.loop = true;
    const band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 2400; band.Q.value = 0.8;
    const swell = ctx.createOscillator(); swell.frequency.value = 0.23;
    const swellDepth = ctx.createGain(); swellDepth.gain.value = 0.12;
    const noiseAmp = ctx.createGain(); noiseAmp.gain.value = 0.16;
    swell.connect(swellDepth).connect(noiseAmp.gain);
    noise.connect(band).connect(noiseAmp).connect(out);
    for (const o of [bass, beat, noise, swell]) o.start();
    return out;
  }
  function syncSim() { if (simOut) simOut.gain.value = e.state === 'playing' && !e.isReal() ? 1 : 0; }
  function visTap() {
    ensureCtx();
    if (!ctx) return null;
    if (e.isReal()) return { ctx, node: analyser, live: true };
    if (!simOut) simOut = buildSim();
    syncSim();
    return { ctx, node: simOut, live: false };
  }
  // The preset list lives in the shell once Butterchurn loads; the panel shows it from here.
  function setBcNames(names) { e.bcNames = Array.isArray(names) ? names : []; emit(); }
  function openVisPicker() { load(); if (!e.visPicker) { e.visPicker = true; emit(); } }
  function closeVisPicker() { if (e.visPicker) { e.visPicker = false; emit(); } }
  // Auto-cycle for every kind but Butterchurn, which cycles its own presets.
  let cycleTimer = 0;
  function syncCycle() {
    const want = e.prefs.visCycle > 0 && e.state === 'playing' && e.prefs.bigVis !== 'butterchurn' && (e.prefs.showVis || e.bigVisOpen);
    if (want && !cycleTimer) {
      cycleTimer = setInterval(() => {
        const n = ANIMATED_KINDS.length;
        let i = ANIMATED_KINDS.indexOf(e.prefs.bigVis);
        do i = (i + 1) % n; while (['butterchurn', 'shuffle'].includes(ANIMATED_KINDS[i]));
        setBigVis(ANIMATED_KINDS[i]);
      }, e.prefs.visCycle * 1000);
    } else if (!want && cycleTimer) { clearInterval(cycleTimer); cycleTimer = 0; }
  }
  function applyEq() {
    if (!ctx) return;
    filters.forEach((f, i) => { f.gain.value = e.prefs.eqOn ? e.prefs.eq[i] : 0; });
    preampNode.gain.value = e.prefs.eqOn ? Math.pow(10, e.prefs.preamp / 20) : 1;
  }
  function applyBalance() { if (panner) panner.pan.value = e.balance; }

  // ─── transport ──────────────────────────────────────────────────────────────
  function setState(s) { e.state = s; syncNowPoll(); syncSim(); emit(); }

  function destroyHls() { if (hls) { try { hls.destroy(); } catch {} hls = null; } }

  function silence() {
    destroyHls();
    if (e.via === 'spotify') { try { spotify?.stop(); } catch {} }
    try { embed?.stop(); } catch {}
    for (const el of [audio, plain]) {
      if (!el) continue;
      el.pause(); el.removeAttribute('src'); el.load();
    }
  }

  function playTrack(i) {
    load();
    if (i < 0 || i >= e.pl.items.length) return;
    silence();
    dispatchPl({ type: 'play', index: i });
    handedOff = false;
    e.retry = 0; e.nowTitle = ''; e.stationName = ''; e.streamInfo = null; e.duration = NaN;
    e.art = null; e.artKey = '';
    const t = cur();
    // Auto EQ: a track with a remembered EQ brings it back.
    const saved = e.prefs.eqAuto ? e.prefs.eqByTrack[trackKey(t)] : null;
    if (saved) { e.prefs = { ...e.prefs, eq: saved.eq.slice(), preamp: saved.preamp }; applyEq(); save(); }
    if (t.kind === 'file') lookupArt(t, t.title);
    if (t.kind === 'sp' && spotify?.connected()) playSpotify(t);
    else if (t.kind === 'yt' || t.kind === 'sp') playEmbed(t);
    else playMedia(t);
  }

  // Connected Spotify: wait for its device (up to the SDK's start-up), else fall back to the embed.
  async function playSpotify(t) {
    const token = ++e.token;
    e.via = 'spotify';
    setState('loading');
    let ok = false;
    try { ok = await spotify.ensure(); } catch {}
    if (token !== e.token) return;
    if (!ok) { playEmbed(t); return; }
    try {
      await spotify.play(t);
    } catch (err) {
      if (token !== e.token) return;
      setState('stopped'); flash(`Could not play: ${err?.message || err}`);
    }
  }

  function playEmbed(t) {
    e.token++;
    e.via = 'embed';
    if (!embed) { setState('stopped'); flash('Open the player to play YouTube or Spotify'); return; }
    setState('loading');
    try { embed.play(t); } catch (err) { setState('stopped'); flash(`Could not play: ${err?.message || err}`); }
  }

  // The player's embed reports here. Ignored unless that embed's track is current.
  function embedEvent(kind, ev, data) {
    const t = cur();
    if (!t || t.kind !== kind || e.via !== 'embed') return;
    ctrlEvent(t, ev, data);
  }
  // The Spotify device reports here: 'now' carries "Artist — Title · Album" for the marquee.
  function deviceEvent(ev, data) {
    const t = cur();
    if (!t || t.kind !== 'sp' || e.via !== 'spotify') return;
    if (ev === 'now') { const s = String(data || ''); if (s !== e.nowTitle) { e.nowTitle = s; emit(); } return; }
    if (ev === 'art') { const a = typeof data === 'string' && /^https:\/\//i.test(data) ? data : ''; if (a !== (e.art?.art || '')) { e.art = a ? { art: a } : null; emit(); } return; }
    if (ev === 'loading' && e.state === 'paused') return;
    if (ev === 'paused' && e.state === 'loading') return; // the old track's state, before the new one starts
    ctrlEvent(t, ev, data);
  }
  function ctrlEvent(t, ev, data) {
    if (ev === 'playing') { if (e.state !== 'playing') setState('playing'); }
    else if (ev === 'paused') { if (e.state === 'playing' || e.state === 'loading') setState('paused'); }
    else if (ev === 'loading') { if (e.state !== 'playing') setState('loading'); }
    else if (ev === 'ended') next();
    else if (ev === 'error') { setState('stopped'); flash(String(data || 'Embed error')); }
    else if (ev === 'duration') { const d = Number(data); if (d !== e.duration && !(Number.isNaN(d) && Number.isNaN(e.duration))) { e.duration = d; emit(); } }
    else if (ev === 'title' && typeof data === 'string' && data) {
      if (t.list) { if (data !== e.nowTitle) { e.nowTitle = data; emit(); } }
      else if (data !== t.title) { dispatchPl({ type: 'set-title', id: t.id, title: data }); save(); emit(); }
    }
  }

  function attachSpotify(ctrl) {
    spotify = ctrl;
    return () => {
      if (spotify !== ctrl) return;
      if (e.via === 'spotify' && e.state !== 'stopped') stop();
      spotify = null;
    };
  }
  function spotifyChanged({ connected, device }) {
    if (connected === e.spConnected && device === e.spDevice) return;
    e.spConnected = !!connected; e.spDevice = device || 'none';
    emit();
  }

  function attachEmbed(ctrl) {
    embed = ctrl;
    try { ctrl.setVolume?.(vol()); } catch {}
    return () => {
      if (embed !== ctrl) return;
      embed = null;
      if (e.via === 'embed' && e.state !== 'stopped') { e.token++; setState('stopped'); }
    };
  }

  async function playMedia(t) {
    if (startsPlain({ touch, hidden: document.hidden })) return playPlain(t, 0);
    primePlain();
    if (t.kind === 'radio' && isHlsTrack(t)) return playHls(t);
    ensureCtx();
    const token = ++e.token;
    e.via = 'webaudio';
    audio.src = mediaSrc(t, MODE);
    setState('loading');
    try {
      await audio.play();
      if (token !== e.token) return;
      e.startedAt = performance.now(); setState('playing');
    } catch (err) {
      if (token !== e.token || err?.name === 'AbortError') return;
      if (fallbackFor(t) !== 'plain') { setState('stopped'); flash(`Could not play: ${err?.message || err?.name || 'error'}`); return; }
      // The analysed element couldn't carry it (no CORS, odd server, not audio…): play direct.
      // Audible, but unreadable.
      audio.removeAttribute('src'); audio.load();
      e.via = 'plain'; handedOff = false; plain.src = t.url; plain.volume = vol();
      try {
        await plain.play();
        if (token !== e.token) return;
        e.startedAt = performance.now(); setState('playing');
        flash(plainNotice(MODE));
      } catch {
        if (token !== e.token) return;
        setState('stopped'); flash('Station would not play. Try another.');
      }
    }
  }

  async function playHls(t) {
    ensureCtx();
    const token = ++e.token;
    e.via = 'webaudio';
    destroyHls();
    setState('loading');
    let Hls = null;
    try { Hls = (await import('hls.js')).default; } catch {}
    if (token !== e.token) return;
    let failed = false;
    const fail = () => {
      if (failed || token !== e.token) return;
      failed = true;
      destroyHls(); audio.removeAttribute('src'); audio.load();
      playNativeHls(t, token);
    };
    if (!Hls || !Hls.isSupported()) { fail(); return; }
    const h = new Hls({ maxBufferLength: 20 });
    hls = h;
    let recovered = false;
    h.on(Hls.Events.ERROR, (_ev, d) => {
      if (!d?.fatal || hls !== h || token !== e.token) return;
      if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) { recovered = true; h.recoverMediaError(); return; }
      if (e.state === 'playing') { destroyHls(); reconnect(); return; } // dropped mid-play
      fail();
    });
    h.loadSource(t.url);
    h.attachMedia(audio);
    try {
      await audio.play();
      if (token !== e.token || failed) return;
      e.startedAt = performance.now(); setState('playing');
    } catch (err) {
      if (token !== e.token || err?.name === 'AbortError') return;
      fail();
    }
  }
  // The CDN refused hls.js (CORS, usually): the browser's own HLS, if it has one. Audible, unreadable.
  async function playNativeHls(t, token) {
    if (!plain.canPlayType('application/vnd.apple.mpegurl')) { setState('stopped'); flash('Station would not play. Try another.'); return; }
    e.via = 'plain'; plain.src = t.url; plain.volume = vol();
    try {
      await plain.play();
      if (token !== e.token) return;
      e.startedAt = performance.now(); setState('playing');
      flash(plainNotice(MODE));
    } catch {
      if (token !== e.token) return;
      setState('stopped'); flash('Station would not play. Try another.');
    }
  }

  // ─── background play ────────────────────────────────────────────────────────
  // Play once inside the first tap so iOS lets the plain element start later without one.
  function primePlain() {
    if (primed || !touch) return;
    primed = true;
    silent ||= silentWavUri();
    try {
      plain.src = silent;
      plain.play().then(() => { if (plain.getAttribute('src') === silent) { plain.pause(); plain.removeAttribute('src'); plain.load(); } }).catch(() => {});
    } catch {}
  }

  // Play t on the plain element (background), from pos seconds for a file.
  async function playPlain(t, pos = 0, { keepClock = false } = {}) {
    destroyHls();
    const token = ++e.token;
    if (audio.getAttribute('src')) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
    e.via = 'plain'; handedOff = true;
    plain.src = plainSrc(t); plain.volume = vol();
    if (t.kind === 'file' && pos > 0) plain.currentTime = pos;
    if (!keepClock) setState('loading');
    try {
      await plain.play();
      if (token !== e.token) return;
      if (t.kind === 'file' && pos > 0 && Math.abs(plain.currentTime - pos) > 1) plain.currentTime = pos;
      if (!keepClock) e.startedAt = performance.now();
      setState('playing');
    } catch {
      if (token !== e.token) return;
      setState('stopped'); flash('Could not keep playing in the background');
    }
  }

  // Back to the analysed element (real visualizer, EQ), from pos seconds for a file. Only once the
  // AudioContext runs again: a suspended context would make the analysed element silent.
  async function backToGraph(t, pos, wasPlaying) {
    const token = ++e.token;
    if (wasPlaying && ctx && ctx.state !== 'running') {
      try { await ctx.resume(); } catch {}
      if (token !== e.token) return;
      if (ctx.state !== 'running') { e.token++; return; } // stay on the plain element
    }
    plain.pause(); plain.removeAttribute('src'); plain.load();
    handedOff = false; e.via = 'webaudio';
    if (t.kind === 'radio') {
      if (wasPlaying) { e.retry = 0; playMedia(t); } else emit();
      return;
    }
    ensureCtx();
    audio.src = t.url;
    audio.currentTime = pos;
    if (!wasPlaying) { emit(); return; }
    try {
      await audio.play();
      if (token === e.token) setState('playing');
    } catch {
      if (token === e.token) playPlain(t, pos);
    }
  }

  function onVisibility() {
    const t = cur();
    const plan = handoffPlan({ touch, hidden: document.hidden, state: e.state, via: e.via, kind: t?.kind, handedOff });
    if (plan === 'to-plain') playPlain(t, t.kind === 'file' ? audio.currentTime : 0, { keepClock: true });
    else if (plan === 'to-graph') backToGraph(t, t.kind === 'file' ? plain.currentTime : 0, e.state === 'playing');
  }

  function reconnect() {
    if (e.retry++ >= MAX_RETRIES) { setState('stopped'); flash('Stream dropped.'); return; }
    flash('Stream dropped, reconnecting…');
    playMedia(cur());
  }

  function play() {
    load();
    if (e.state === 'paused') return resume();
    const t = cur();
    if (e.state === 'playing' && t && t.kind !== 'radio') return playTrack(e.pl.index); // Winamp: Play restarts
    if (e.state === 'playing' || e.state === 'loading') return undefined;
    if (e.pl.index >= 0) return playTrack(e.pl.index);
    if (e.pl.sel >= 0) return playTrack(e.pl.sel);
    if (e.pl.items.length) return playTrack(0);
    return undefined;
  }
  function pause() {
    const t = cur();
    if (!t) return;
    if (e.state === 'paused') { resume(); return; }
    if (e.state !== 'playing') return;
    if (e.via === 'spotify') { try { spotify?.pause(); } catch {} }
    else if (e.via === 'embed') { try { embed?.pause(); } catch {} }
    else (e.via === 'plain' ? plain : audio).pause();
    setState('paused');
  }
  function resume() {
    const t = cur();
    if (!t) return;
    if (t.kind === 'radio') { e.retry = 0; playMedia(t); return; } // rejoin live, don't resume a stale buffer
    if (e.via === 'spotify') {
      if (!spotify?.usable()) { playTrack(e.pl.index); return; }
      try { spotify.resume(); } catch {}
      setState('playing');
      return;
    }
    if (e.via === 'embed') {
      if (!embed) { playEmbed(t); return; }
      try { embed.resume(); } catch {}
      setState('playing');
      return;
    }
    if (e.via === 'plain' && t.kind === 'file') { plain.play().then(() => setState('playing')).catch(() => {}); return; }
    if (startsPlain({ touch, hidden: document.hidden })) { playPlain(t, audio.currentTime); return; }
    ensureCtx();
    audio.play().then(() => setState('playing')).catch(() => {});
  }
  function stop() {
    e.token++;
    silence();
    if (e.state !== 'stopped') setState('stopped');
  }
  function next() {
    // Inside a Spotify album or playlist, Next moves through it; at its end, through the playlist.
    if (e.via === 'spotify' && e.state !== 'stopped' && spotify?.hasNext()) { try { spotify.next(); } catch {} return; }
    const i = nextIndex(e.pl);
    if (i < 0) { stop(); return; }
    playTrack(i);
  }
  function prev() {
    const t = cur();
    if (t && t.kind !== 'radio' && times().pos > 3) { seek(0); return; }
    if (e.via === 'spotify' && e.state !== 'stopped' && spotify?.hasPrev()) { try { spotify.prev(); } catch {} return; }
    const i = prevIndex(e.pl);
    if (i >= 0) playTrack(i);
  }
  function times() {
    const t = cur();
    if (e.state === 'stopped' || !t || !audio) return { pos: 0, dur: NaN };
    if (t.kind === 'file') { const el = e.via === 'plain' ? plain : audio; return { pos: el.currentTime, dur: el.duration }; }
    if (e.via === 'spotify') { try { return spotify ? spotify.times() : { pos: 0, dur: NaN }; } catch { return { pos: 0, dur: NaN }; } }
    if (e.via === 'embed') { try { return embed ? embed.times() : { pos: 0, dur: NaN }; } catch { return { pos: 0, dur: NaN }; } }
    return { pos: e.state === 'playing' ? (performance.now() - e.startedAt) / 1000 : 0, dur: NaN };
  }
  function seek(sec) {
    const t = cur();
    if (t && e.via === 'spotify') {
      const d = times().dur;
      if (Number.isFinite(d)) { try { spotify?.seek(clamp(sec, 0, d)); } catch {} }
      return;
    }
    if (t && e.via === 'embed') {
      const d = times().dur;
      if (Number.isFinite(d)) { try { embed?.seek(clamp(sec, 0, d)); } catch {} }
      return;
    }
    if (t?.kind !== 'file' || !audio) return;
    const el = e.via === 'plain' ? plain : audio;
    const d = el.duration;
    if (!Number.isFinite(d)) return;
    el.currentTime = clamp(sec, 0, d);
    msPos = ''; syncMediaSession();
  }
  function seekBy(delta) { seek(times().pos + delta); }

  // ─── song titles from the relay ─────────────────────────────────────────────
  function syncNowPoll() {
    const want = pollsSongTitles(MODE) && e.state === 'playing' && e.via === 'webaudio' && cur()?.kind === 'radio' && !isHlsTrack(cur());
    if (want && !nowTimer) {
      pollNow();
      nowTimer = setInterval(pollNow, NOW_POLL_MS);
    } else if (!want && nowTimer) {
      clearInterval(nowTimer); nowTimer = 0;
    }
  }
  async function pollNow() {
    const t = cur();
    if (!t || t.kind !== 'radio') return;
    try {
      const r = await (await fetch(`/api/beaconamp/now?url=${encodeURIComponent(t.url)}`, { cache: 'no-store' })).json();
      if (cur() !== t) return;
      const title = typeof r.title === 'string' ? r.title : '';
      const name = typeof r.name === 'string' ? r.name : '';
      const info = r.info && typeof r.info === 'object' ? r.info : null;
      const infoKey = JSON.stringify(info);
      if (infoKey !== JSON.stringify(e.streamInfo)) { e.streamInfo = info; emit(); }
      if (title !== e.nowTitle || name !== e.stationName) { e.nowTitle = title; e.stationName = name; emit(); lookupArt(t, title); }
    } catch {}
  }

  // ─── cover art and Now Playing ──────────────────────────────────────────────
  // A cover for t's song text, kept only while t is current and the text hasn't changed since.
  async function lookupArt(t, text) {
    const key = parseSongTitle(text) ? text : '';
    if (key === e.artKey) return;
    e.artKey = key;
    if (e.art) { e.art = null; emit(); }
    if (!key) return;
    try {
      const r = await fetchArt(key);
      // By id: the playlist swaps an entry's object when its duration or title arrives.
      if (cur()?.id !== t.id || e.artKey !== key || !r?.art) return;
      e.art = { artist: r.artist, title: r.title, album: r.album, art: r.art };
      emit();
    } catch {}
  }

  // Full app: the server route (cache, rate limit). Static: iTunes answers CORS, so ask it directly.
  async function fetchArt(key) {
    if (!STATIC) return (await fetch(`/api/beaconamp/art?q=${encodeURIComponent(key)}`)).json();
    const song = parseSongTitle(key);
    const p = new URLSearchParams({ term: searchTerm(song), media: 'music', entity: 'song', limit: '10' });
    const r = await fetch(`https://itunes.apple.com/search?${p}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) return null;
    return pickMatch((await r.json())?.results, song) || null;
  }

  let msMetaKey = null, msSeekable = null, msPos = '';
  function syncMediaSession() {
    const ms = isBrowser && loaded ? navigator.mediaSession : null;
    if (!ms) return;
    const t = cur();
    const meta = mediaMeta({ current: t, nowTitle: e.nowTitle, art: e.art });
    const metaKey = JSON.stringify(meta);
    if (metaKey !== msMetaKey) {
      msMetaKey = metaKey;
      try { ms.metadata = meta && typeof MediaMetadata === 'function' ? new MediaMetadata(meta) : null; } catch {}
    }
    try { ms.playbackState = e.state === 'playing' ? 'playing' : e.state === 'paused' ? 'paused' : 'none'; } catch {}
    const seekable = snap.seekable;
    if (seekable !== msSeekable) {
      msSeekable = seekable;
      const h = seekable ? {
        seekto: (d) => { if (Number.isFinite(d?.seekTime)) seek(d.seekTime); },
        seekbackward: (d) => seekBy(-(d?.seekOffset || 10)),
        seekforward: (d) => seekBy(d?.seekOffset || 10),
      } : { seekto: null, seekbackward: null, seekforward: null };
      for (const [a, fn] of Object.entries(h)) { try { ms.setActionHandler(a, fn); } catch {} }
    }
    // Position: only for seekable tracks; Chrome extrapolates while playing, so set it on change.
    const { pos, dur } = times();
    const posKey = seekable && Number.isFinite(dur) && dur > 0 ? `${Math.round(dur)}|${e.state}|${Math.round(pos)}` : '';
    if (posKey !== msPos) {
      msPos = posKey;
      try {
        if (posKey) ms.setPositionState({ duration: dur, position: Math.min(Math.max(0, pos), dur), playbackRate: 1 });
        else ms.setPositionState();
      } catch {}
    }
  }

  // ─── visualizer reads ───────────────────────────────────────────────────────
  function bands(n, out = new Float32Array(n)) {
    const playing = e.state === 'playing';
    if (playing && e.isReal()) { analyser.getByteFrequencyData(freqBuf); return logBands(freqBuf, ctx.sampleRate, n, out); }
    return simulatedBands(n, performance.now() / 1000, playing, out);
  }
  function wave(n, out = new Float32Array(n)) {
    const playing = e.state === 'playing';
    if (playing && e.isReal()) { analyser.getByteTimeDomainData(waveBuf); return waveFromBytes(waveBuf, n, out); }
    return simulatedWave(n, performance.now() / 1000, playing, out);
  }
  const energyBuf = isBrowser ? new Float32Array(32) : null;
  function energy() { return e.state === 'playing' ? meanLevel(bands(32, energyBuf)) : 0; }

  // ─── settings ───────────────────────────────────────────────────────────────
  function setVolume(v) {
    load();
    e.prefs = { ...e.prefs, volume: clamp(Number(v) || 0, 0, 1) };
    applyVolume();
    save(); emit();
  }
  // What every player is set to: the VOL slider times the sleep timer's fade.
  function vol() { return e.prefs.volume * e.sleepK; }
  function applyVolume() {
    const v = vol();
    if (audio) audio.volume = plain.volume = v;
    try { embed?.setVolume?.(v); } catch {}
    if (e.via === 'spotify') { try { spotify?.setVolume(v); } catch {} }
  }

  // ─── sleep timer and wake-to-radio ─────────────────────────────────────
  // One 1 s ticker runs while either is set. Sleep fades the volume over the last 30 s, then stops.
  // Wake plays its station at the set minute; that needs this tab open and, under the browser's
  // autoplay rule, a click on the page since it loaded. Without one it shows a notification instead.
  let tickTimer = 0;
  function syncTicker() {
    const want = e.sleepAt > 0 || e.prefs.wake.on;
    if (want && !tickTimer) tickTimer = setInterval(tick, 1000);
    else if (!want && tickTimer) { clearInterval(tickTimer); tickTimer = 0; }
  }
  function tick() {
    if (e.sleepAt > 0) {
      const left = e.sleepAt - Date.now();
      const k = sleepFactor(left);
      if (left <= 0) {
        e.sleepAt = 0;
        stop();
        e.sleepK = 1; applyVolume();
        flash('Sleep timer: stopped. Goodnight.');
      } else if (k !== e.sleepK) { e.sleepK = k; applyVolume(); }
    }
    const due = wakeDue(e.prefs.wake, new Date(), e.wakeFired);
    if (due) { e.wakeFired = due; wakeUp(); }
    syncTicker();
  }
  function setSleep(min) {
    load();
    const m = SLEEP_MINS.includes(min) ? min : 0;
    e.sleepAt = m ? Date.now() + m * 60000 : 0;
    if (e.sleepK !== 1) { e.sleepK = 1; applyVolume(); }
    syncTicker(); emit();
    if (m) flash(`Sleep timer: stops in ${m} min`);
  }
  function setWake(patch) {
    load();
    e.prefs = { ...e.prefs, wake: cleanWake({ ...e.prefs.wake, ...patch }) };
    save(); syncTicker(); emit();
  }
  function wakeUp() {
    const w = e.prefs.wake;
    let i = e.pl.items.findIndex((t) => t.id === w.id);
    if (i < 0) i = e.pl.items.findIndex((t) => t.kind === 'radio');
    const t = e.pl.items[i];
    const notify = (body) => {
      try { if (window.Notification?.permission === 'granted') new window.Notification('BeaconAmp: wake up', { body }); } catch {}
      flash(body);
    };
    if (!t) { notify(`It’s ${w.time}. No station to play: add one to the playlist.`); return; }
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) {
      notify(`It’s ${w.time}. The browser blocked autoplay (no click on the page since it loaded). Press play for ${t.title}.`);
      return;
    }
    e.sleepAt = 0; e.sleepK = 1;
    setVolume(e.prefs.volume);
    playTrack(i);
    setTimeout(() => { if (e.state !== 'playing') notify(`It’s ${w.time}. ${t.title} didn’t start: press play.`); }, 8000);
  }

  // The startup sound: an original three-note chime, synthesized, never a sample.
  let stung = false;
  function playSting(force = false) {
    load();
    if (!force && (stung || !e.prefs.sting)) return;
    stung = true;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const c = new AC();
      const out = c.createGain(); out.gain.value = 0.5 * Math.max(0.15, e.prefs.volume); out.connect(c.destination);
      [[523.25, 0], [783.99, 0.11], [1046.5, 0.22], [1567.98, 0.22]].forEach(([f, at], n) => {
        const o = c.createOscillator(); o.type = n === 3 ? 'sine' : 'triangle'; o.frequency.value = f;
        const g = c.createGain(); const t0 = c.currentTime + at;
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(n === 3 ? 0.08 : 0.22, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + (n >= 2 ? 0.9 : 0.35));
        o.connect(g).connect(out); o.start(t0); o.stop(t0 + 1);
      });
      setTimeout(() => { try { c.close(); } catch {} }, 1400);
    } catch {}
  }
  function setBalance(v) {
    const b = clamp(Number(v) || 0, -1, 1);
    e.balance = Math.abs(b) < 0.08 ? 0 : b;
    applyBalance(); emit();
  }
  function setEqOn(on) { e.prefs = { ...e.prefs, eqOn: !!on }; applyEq(); save(); emit(); }
  // With Auto on, every EQ change is remembered for the current track; newest last, so the
  // stored map's cap drops the longest-unchanged tracks first.
  function eqChanged() {
    const t = cur();
    if (e.prefs.eqAuto && t) {
      const key = trackKey(t);
      const { [key]: _old, ...rest } = e.prefs.eqByTrack;
      e.prefs = { ...e.prefs, eqByTrack: { ...rest, [key]: { eq: e.prefs.eq.slice(), preamp: e.prefs.preamp } } };
    }
    applyEq(); save(); emit();
  }
  function setEqBand(i, db) {
    if (i < 0 || i >= EQ_BANDS.length) return;
    const eq = e.prefs.eq.slice(); eq[i] = clamp(Number(db) || 0, EQ_MIN, EQ_MAX);
    e.prefs = { ...e.prefs, eq }; eqChanged();
  }
  function setEq(values, preamp) {
    if (!Array.isArray(values) || values.length !== EQ_BANDS.length) return;
    e.prefs = { ...e.prefs, eq: values.map((x) => clamp(Number(x) || 0, EQ_MIN, EQ_MAX)) };
    if (typeof preamp === 'number') e.prefs.preamp = clamp(preamp, EQ_MIN, EQ_MAX);
    eqChanged();
  }
  function setPreamp(db) { e.prefs = { ...e.prefs, preamp: clamp(Number(db) || 0, EQ_MIN, EQ_MAX) }; eqChanged(); }
  function resetEq() { e.prefs = { ...e.prefs, eq: EQ_BANDS.map(() => 0), preamp: 0 }; eqChanged(); }
  function saveEqPreset(name) {
    const n = String(name || '').trim().slice(0, 24);
    if (!n) return;
    const { [n]: _old, ...rest } = e.prefs.eqPresets;
    e.prefs = { ...e.prefs, eqPresets: { ...rest, [n]: { eq: e.prefs.eq.slice(), preamp: e.prefs.preamp } } };
    save(); emit();
  }
  function deleteEqPreset(name) {
    if (!(name in e.prefs.eqPresets)) return;
    const { [name]: _gone, ...rest } = e.prefs.eqPresets;
    e.prefs = { ...e.prefs, eqPresets: rest }; save(); emit();
  }
  function setEqAuto(on) { e.prefs = { ...e.prefs, eqAuto: !!on }; if (on) eqChanged(); else { save(); emit(); } }
  // The full-size visualizer's open state: not stored. The page mounts the overlay
  // (components/vis/AmpBigVis.js); the player only asks for it here.
  function openBigVis() { load(); if (!e.bigVisOpen) { e.bigVisOpen = true; emit(); } }
  function closeBigVis() { if (e.bigVisOpen) { e.bigVisOpen = false; emit(); } }
  // Step the shared visualizer kind (docked and full size) through every animated renderer.
  function stepBigVis(by = 1) {
    load();
    const i = ANIMATED_KINDS.indexOf(e.prefs.bigVis);
    const n = ANIMATED_KINDS.length;
    setBigVis(ANIMATED_KINDS[(((Math.max(0, i) + by) % n) + n) % n]);
  }
  // The docked visualizer's host: the player hands over the element, AmpBigVis portals a renderer
  // into it. Not stored.
  function setVisDock(el) { const next = el || null; if (next !== e.visDock) { e.visDock = next; emit(); } }
  function setBigVis(kind) { load(); if (typeof kind !== 'string' || kind === e.prefs.bigVis) return; e.prefs = { ...e.prefs, bigVis: kind }; save(); emit(); }
  // Winamp's EQ and PL toggles, and the playlist editor's source.
  function setLayout(patch) {
    load();
    const next = { ...e.prefs };
    if (typeof patch?.showEq === 'boolean') next.showEq = patch.showEq;
    if (typeof patch?.showPl === 'boolean') next.showPl = patch.showPl;
    if (typeof patch?.showVis === 'boolean') next.showVis = patch.showVis;
    if (typeof patch?.plView === 'string') next.plView = patch.plView;
    // A null height puts that section back to its automatic size.
    if (patch?.heights) next.heights = cleanHeights({ ...next.heights, ...patch.heights });
    if (patch?.shaded) next.shaded = cleanShaded({ ...next.shaded, ...patch.shaded });
    if (patch && 'ampSkin' in patch) next.ampSkin = cleanSkinId(patch.ampSkin);
    if (typeof patch?.ampSkinLinked === 'boolean') next.ampSkinLinked = patch.ampSkinLinked;
    if (typeof patch?.doubleSize === 'boolean') next.doubleSize = patch.doubleSize;
    if (typeof patch?.bcPreset === 'string') next.bcPreset = patch.bcPreset.slice(0, 200);
    if (VIS_CYCLES.includes(patch?.visCycle)) next.visCycle = patch.visCycle;
    if (patch && 'wallBright' in patch) next.wallBright = cleanBright(patch.wallBright);
    if (typeof patch?.sting === 'boolean') next.sting = patch.sting;
    if (typeof patch?.classic === 'boolean') next.classic = patch.classic;
    if (typeof patch?.deck === 'boolean') next.deck = patch.deck;
    if (patch?.classicPl) next.classicPl = cleanPlSteps(patch.classicPl);
    // An imported .wsz: { name, base, tokens }; null forgets it.
    if (patch && 'ampCustom' in patch) next.ampCustom = cleanCustomSkin(patch.ampCustom, (id) => id !== 'wsz');
    if (next.ampSkin === 'wsz' && !next.ampCustom) next.ampSkin = null;
    // dock: a whole new map (a drop settles every float at once), or { id: null } to re-dock one.
    if (patch?.dock) next.dock = cleanDock(patch.dockReplace ? patch.dock : Object.fromEntries(Object.entries({ ...next.dock, ...patch.dock }).filter(([, v]) => v)));
    e.prefs = next; save(); emit();
  }
  // Every section back to its default size, unshaded, and EQ, PL and VIS showing.
  function resetLayout() {
    load();
    e.prefs = { ...e.prefs, heights: {}, shaded: {}, dock: {}, showEq: true, showPl: true, showVis: true };
    save(); emit();
  }
  function cycleViz(by = 1) { load(); e.prefs = { ...e.prefs, vizMode: stepVizMode(e.prefs.vizMode, typeof by === 'number' ? by : 1) }; save(); emit(); }
  function toggle(key) { load(); dispatchPl({ type: 'toggle', key }); save(); emit(); }

  // ─── playlist ───────────────────────────────────────────────────────────────
  function add(tracks, playNow = false) {
    load();
    const list = (Array.isArray(tracks) ? tracks : [tracks]).filter(Boolean).map((t) => ({ ...t, id: uid() }));
    if (!list.length) return;
    const first = e.pl.items.length;
    dispatchPl({ type: 'add', items: list });
    save();
    if (playNow) playTrack(first);
    else { emit(); flash(`Queued: ${list.length === 1 ? list[0].title : `${list.length} items`}`); }
  }
  const stationTrack = (s) => {
    const t = { kind: 'radio', title: String(s.title || s.name || s.url).trim(), url: s.url };
    if (Number(s.bitrate) > 0) t.bitrate = Number(s.bitrate);
    if (s.tags) t.tags = String(s.tags);
    if (typeof s.favicon === 'string' && /^https:\/\//i.test(s.favicon)) t.favicon = s.favicon;
    if (s.hls === true) t.hls = true;
    return t;
  };
  // Playing a station that is already in the playlist plays that entry instead of adding a copy.
  function addStation(s, playNow = false) {
    if (!s?.url) return;
    load();
    const at = e.pl.items.findIndex((t) => t.kind === 'radio' && t.url === s.url);
    if (playNow && at >= 0) { playTrack(at); return; }
    add(stationTrack(s), playNow);
  }
  function remove(i) {
    const t = e.pl.items[i];
    if (!t) return;
    const wasCurrent = i === e.pl.index;
    if (wasCurrent) stop();
    if (t.kind === 'file') URL.revokeObjectURL(t.url);
    dispatchPl({ type: 'remove', index: i });
    if (wasCurrent) { e.nowTitle = ''; e.stationName = ''; e.via = null; }
    save(); emit();
  }
  function clear() {
    stop();
    for (const t of e.pl.items) if (t.kind === 'file') URL.revokeObjectURL(t.url);
    dispatchPl({ type: 'clear' });
    e.nowTitle = ''; e.stationName = ''; e.via = null;
    save(); emit();
  }
  function shift(i, by) { load(); dispatchPl({ type: 'shift', index: i, by }); save(); emit(); }
  // multi-select delete, drag-reorder, sort. Removing the playing track stops it.
  function removeIds(ids) {
    load();
    const drop = new Set(ids);
    const wasCurrent = !!cur() && drop.has(cur().id);
    if (wasCurrent) stop();
    for (const t of e.pl.items) if (drop.has(t.id) && t.kind === 'file') URL.revokeObjectURL(t.url);
    dispatchPl({ type: 'remove-ids', ids });
    if (wasCurrent) { e.nowTitle = ''; e.stationName = ''; e.via = null; }
    save(); emit();
  }
  function moveTo(from, to) { load(); dispatchPl({ type: 'move', from, to }); save(); emit(); }
  function sortBy(by) { load(); dispatchPl({ type: 'sort', by }); save(); emit(); }
  function select(i) { dispatchPl({ type: 'select', index: i }); emit(); }
  function moveSel(by) { dispatchPl({ type: 'move-sel', by }); emit(); }

  function addFiles(files, playFirst = true) {
    load();
    const list = [...(files || [])].filter((f) => f && ((f.type || '').startsWith('audio/') || AUDIO_EXT.test(f.name || '')))
      .sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, undefined, { numeric: true }));
    if (!list.length) { flash('No audio files in that drop.'); return; }
    const tracks = list.map((f) => ({ id: uid(), kind: 'file', title: f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' '), url: URL.createObjectURL(f) }));
    const first = e.pl.items.length;
    dispatchPl({ type: 'add', items: tracks });
    for (const t of tracks) {
      const probe = new Audio(); probe.preload = 'metadata';
      probe.onloadedmetadata = () => { dispatchPl({ type: 'set-dur', id: t.id, dur: probe.duration }); probe.removeAttribute('src'); emit(); };
      probe.src = t.url;
    }
    if (playFirst) playTrack(first);
    else { emit(); flash(`Queued ${tracks.length} file${tracks.length > 1 ? 's' : ''}`); }
  }

  function toggleFavourite(s) {
    load();
    if (!s?.url) return;
    const has = e.prefs.favourites.some((f) => f.url === s.url);
    const favourites = has ? e.prefs.favourites.filter((f) => f.url !== s.url) : [...e.prefs.favourites, { ...stationTrack(s), id: `fav-${s.url}` }];
    e.prefs = { ...e.prefs, favourites };
    save(); emit();
  }

  return {
    getSnapshot: () => { load(); return snap; },
    getServerSnapshot: () => serverSnap,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    playTrack, play, pause, stop, next, prev, seek, seekBy, times,
    setVolume, setBalance, setEqOn, setEqBand, setEq, setPreamp, resetEq, saveEqPreset, deleteEqPreset, setEqAuto, cycleViz, setBigVis, stepBigVis, setVisDock, openBigVis, closeBigVis, setLayout, resetLayout, toggle, visTap, setBcNames, openVisPicker, closeVisPicker,
    setSleep, setWake, playSting,
    add, addStation, addFiles, remove, removeIds, moveTo, sortBy, shift, clear, select, moveSel, toggleFavourite, flash,
    attachEmbed, embedEvent, attachSpotify, deviceEvent, spotifyChanged,
    bands, wave, isReal: () => e.isReal(),
  };
}

// One engine per page, even across Fast Refresh re-evaluating this module.
const KEY = Symbol.for('beaconamp.engine');
export const engine = isBrowser ? (window[KEY] ||= createEngine()) : createEngine();
export default engine;
