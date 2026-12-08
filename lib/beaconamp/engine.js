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
import { emptyPlaylist, playlistReducer, nextIndex, prevIndex, restoreStored, serializeStored, defaultPrefs, rotatedStart } from './playlist';
import { logBands, simulatedBands, simulatedWave, waveFromBytes, meanLevel } from './spectrum';
import { parseSongTitle, mediaMeta, searchTerm, pickMatch } from './cover-art';
import { isHlsTrack } from './stations';
import { stepVizMode } from './mini-vis';
import { ANIMATED_KINDS } from '@/lib/vis/currents';
import { STATIC } from './mode';
import { mediaSrc, fallbackFor, plainNotice, pollsSongTitles, handoffPlan, startsPlain, plainSrc, silentWavUri } from './source';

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
    showEq: e.prefs.showEq, showPl: e.prefs.showPl, showVis: e.prefs.showVis, plView: e.prefs.plView, visDock: e.visDock,
    via: e.via, real,
    signal: playing ? (real ? 'live' : 'simulated') : 'none',
    nowTitle: e.nowTitle, stationName: e.stationName, art: e.art,
    duration: e.duration,
    seekable: !!cur && cur.kind !== 'radio' && Number.isFinite(e.duration) && e.duration > 0 && e.state !== 'stopped',
    // BAL and the EQ work only on what the Web Audio graph carries.
    graph: !cur || cur.kind === 'radio' || cur.kind === 'file',
    // The embed stage shows only when the embed would play it: not for Spotify once connected.
    embedKind: cur && (cur.kind === 'yt' || (cur.kind === 'sp' && (e.via === 'embed' || (!e.spConnected && e.via !== 'spotify')))) ? cur.kind : null,
    spotifyConnected: e.spConnected, spotifyDevice: e.spDevice,
    sampleRate: e.sampleRate,
    notice: e.notice,
  });
}

function createEngine() {
  const prefs0 = defaultPrefs();
  const e = {
    pl: emptyPlaylist(prefs0.playlist),
    prefs: prefs0,
    state: 'stopped', via: null, balance: 0,
    nowTitle: '', stationName: '', duration: NaN, sampleRate: null, notice: null,
    art: null, artKey: '', bigVisOpen: false, visDock: null,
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
  const serverSnap = buildSnapshot(e);
  let snap = serverSnap;

  e.isReal = () => !!analyser && e.via === 'webaudio' && !!cur() && (cur().kind === 'radio' || cur().kind === 'file');
  const cur = () => (e.pl.index >= 0 ? e.pl.items[e.pl.index] : null);

  const emit = () => { snap = buildSnapshot(e); syncMediaSession(); for (const fn of listeners) fn(); };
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
    // A first visit opens on a random starter; stored prefs keep the visitor's own order.
    if (raw == null) p.playlist = rotatedStart(p.playlist);
    e.prefs = { volume: p.volume, eqOn: p.eqOn, eq: p.eq, preamp: p.preamp, vizMode: p.vizMode, favourites: p.favourites, bigVis: p.bigVis, showEq: p.showEq, showPl: p.showPl, showVis: p.showVis, plView: p.plView };
    e.pl = { ...emptyPlaylist(p.playlist), shuffle: p.shuffle, repeat: p.repeat };
    if (raw == null) save(); // keep this order on the next visit

    audio = new Audio(); audio.preload = 'none';
    if (STATIC) audio.crossOrigin = 'anonymous'; // a station without CORS then fails to load instead of playing silent
    plain = new Audio(); plain.preload = 'none';
    audio.volume = plain.volume = e.prefs.volume;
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
  function applyEq() {
    if (!ctx) return;
    filters.forEach((f, i) => { f.gain.value = e.prefs.eqOn ? e.prefs.eq[i] : 0; });
    preampNode.gain.value = e.prefs.eqOn ? Math.pow(10, e.prefs.preamp / 20) : 1;
  }
  function applyBalance() { if (panner) panner.pan.value = e.balance; }

  // ─── transport ──────────────────────────────────────────────────────────────
  function setState(s) { e.state = s; syncNowPoll(); emit(); }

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
    e.retry = 0; e.nowTitle = ''; e.stationName = ''; e.duration = NaN;
    e.art = null; e.artKey = '';
    const t = cur();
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
    try { ctrl.setVolume?.(e.prefs.volume); } catch {}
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
      e.via = 'plain'; handedOff = false; plain.src = t.url; plain.volume = e.prefs.volume;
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
    e.via = 'plain'; plain.src = t.url; plain.volume = e.prefs.volume;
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
    plain.src = plainSrc(t); plain.volume = e.prefs.volume;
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
    if (audio) audio.volume = plain.volume = e.prefs.volume;
    try { embed?.setVolume?.(e.prefs.volume); } catch {}
    if (e.via === 'spotify') { try { spotify?.setVolume(e.prefs.volume); } catch {} }
    save(); emit();
  }
  function setBalance(v) {
    const b = clamp(Number(v) || 0, -1, 1);
    e.balance = Math.abs(b) < 0.08 ? 0 : b;
    applyBalance(); emit();
  }
  function setEqOn(on) { e.prefs = { ...e.prefs, eqOn: !!on }; applyEq(); save(); emit(); }
  function setEqBand(i, db) {
    if (i < 0 || i >= EQ_BANDS.length) return;
    const eq = e.prefs.eq.slice(); eq[i] = clamp(Number(db) || 0, EQ_MIN, EQ_MAX);
    e.prefs = { ...e.prefs, eq }; applyEq(); save(); emit();
  }
  function setEq(values) {
    if (!Array.isArray(values) || values.length !== EQ_BANDS.length) return;
    e.prefs = { ...e.prefs, eq: values.map((x) => clamp(Number(x) || 0, EQ_MIN, EQ_MAX)) };
    applyEq(); save(); emit();
  }
  function setPreamp(db) { e.prefs = { ...e.prefs, preamp: clamp(Number(db) || 0, EQ_MIN, EQ_MAX) }; applyEq(); save(); emit(); }
  function resetEq() { e.prefs = { ...e.prefs, eq: EQ_BANDS.map(() => 0), preamp: 0 }; applyEq(); save(); emit(); }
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
    e.prefs = next; save(); emit();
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
    setVolume, setBalance, setEqOn, setEqBand, setEq, setPreamp, resetEq, cycleViz, setBigVis, stepBigVis, setVisDock, openBigVis, closeBigVis, setLayout, toggle,
    add, addStation, addFiles, remove, clear, select, moveSel, toggleFavourite, flash,
    attachEmbed, embedEvent, attachSpotify, deviceEvent, spotifyChanged,
    bands, wave, isReal: () => e.isReal(),
  };
}

// One engine per page, even across Fast Refresh re-evaluating this module.
const KEY = Symbol.for('beaconamp.engine');
export const engine = isBrowser ? (window[KEY] ||= createEngine()) : createEngine();
export default engine;
