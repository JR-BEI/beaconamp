'use client';

// BeaconAmp's Deck layout: a hardware-style front panel built from the Script Wizards kit
// (vendor/scriptwizards-kit, CC BY-NC 4.0 — not AGPL; see its LICENSE.md).
//
// The kit is plain DOM: kit.js builds and owns the controls' insides (transport keys, meter
// segments, knob ticks). So React owns only the host <div>; the panel's markup goes in once, kit.init
// wires it, and from then on engine state reaches the controls through their .kit.set() calls,
// never through React's render. Anything from outside (titles, station names, notices) goes in as
// textContent, never as HTML.
import { useEffect, useRef } from 'react';
import '../vendor/scriptwizards-kit/kit.scoped.css';
import './BeaconAmpDeck.css';
import { engine } from '../lib/beaconamp/use-amp';
import { EQ_BANDS, EQ_MIN, EQ_MAX } from '../lib/beaconamp/constants';

// sound.js before kit.js: the kit's mute key looks for window.kitSound when it is wired.
let kitLoad = null;
const loadKit = () => (kitLoad ||= import('../vendor/scriptwizards-kit/sound.js')
  .then(() => import('../vendor/scriptwizards-kit/kit.js'))
  .then(() => window.kit));

const EQ_SPAN = EQ_MAX - EQ_MIN;
const dbToLevel = (db) => (db - EQ_MIN) / EQ_SPAN;
const levelToDb = (v) => Math.round((EQ_MIN + v * EQ_SPAN) * 10) / 10;
const hz = (f) => (f >= 1000 ? `${f / 1000}k` : String(f));
const clock = (sec) => {
  if (!Number.isFinite(sec) || sec < 0) return '--:--';
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
const STATE_WORD = { playing: 'play', paused: 'pause', stopped: 'stop', loading: 'tune' };

// The kit's own transport glyphs, for the keys that sit outside its transport bank.
const GLYPH = {
  prev: '<path d="M1 8 11 1v14z M12 8 22 1v14z"/>',
  next: '<path d="M23 8 13 1v14z M12 8 2 1v14z"/>',
  eject: '<path d="M12 1 22 10H2z M2 13h20"/>',
};
const glyphKey = (name, label) =>
  `<button type="button" class="key mini" data-deck="${name}" aria-label="${label}" data-hint="${label}"><svg viewBox="0 0 24 16" aria-hidden="true">${GLYPH[name]}</svg></button>`;

const fader = (name, label, legend) => `
  <div class="labeled">
    <div class="fader" data-fader data-deck="${name}" aria-label="${label}" style="--v:.5"><span class="ticks"></span><span class="cap"></span></div>
    <span class="legend">${legend}</span>
  </div>`;

// Fixed markup only: nothing here comes from a track or a station.
const MARKUP = `
<div class="chassis deck-chassis">
  <div class="face satin deck-face">
    <div class="deck-head">
      <span class="deck-model">beaconamp</span>
      <span class="deck-lamps">
        <span class="labeled"><span class="led" data-deck="lamp-live"></span><span class="legend">live</span></span>
        <span class="labeled"><span class="led" data-deck="lamp-sim"></span><span class="legend">sim</span></span>
        <span class="labeled"><span class="led" data-deck="lamp-eq"></span><span class="legend">eq</span></span>
      </span>
    </div>

    <div class="deck-main">
      <div class="deck-left">
        <div class="vfd deck-screen" aria-live="polite">
          <div class="deck-line"><i class="glass" data-deck="num">--</i><span class="deck-title" data-deck="title">no track loaded</span></div>
          <div class="deck-line deck-big"><output data-deck="time">--:--</output><i class="glass" data-deck="dur"></i><i class="glass deck-state" data-deck="state">stop</i></div>
          <div class="deck-line"><span class="glass deck-msg" data-deck="msg">z x c v b · space</span></div>
        </div>

        <div class="deck-row">
          ${glyphKey('prev', 'previous')}
          <div data-transport="stop play pause" data-selected="stop" data-deck="transport" aria-label="transport"></div>
          ${glyphKey('next', 'next')}
          ${glyphKey('eject', 'add files')}
        </div>

        <div class="deck-row deck-controls">
          <div class="labeled">
            <div class="dial arc" style="--r:30px"><div class="knob" data-knob="101" data-value="80" data-nowrap data-deck="volume" aria-label="volume"><i></i></div></div>
            <span class="legend">volume</span>
          </div>
          <div class="labeled">
            <div class="dial" style="--r:26px"><div class="knob small" data-knob="21" data-value="10" data-nowrap data-deck="balance" aria-label="balance"><i></i></div></div>
            <span class="legend">balance</span>
          </div>
          <div class="labeled">
            <div class="key-row">
              <span class="meter" data-meter data-segs="14" data-deck="meter-lo" aria-label="low bands"></span>
              <span class="meter" data-meter data-segs="14" data-deck="meter-hi" aria-label="high bands"></span>
            </div>
            <span class="legend">lo hi</span>
          </div>
          <div class="labeled">
            <div class="shuttle" data-shuttle data-deck="shuttle" aria-label="seek"></div>
            <span class="legend">seek</span>
          </div>
        </div>
      </div>

      <div class="vfd deck-list">
        <ol class="glist" data-glist data-deck="list" aria-label="playlist"></ol>
      </div>
    </div>

    <div class="well deck-eq">
      <div class="deck-eq-keys">
        <button type="button" class="key wide lamp" data-toggle data-deck="eq-on" aria-pressed="false">eq</button>
        <button type="button" class="key wide" data-deck="eq-flat">flat</button>
      </div>
      ${fader('preamp', 'preamp', 'pre')}
      <span class="deck-eq-gap" aria-hidden="true"></span>
      ${EQ_BANDS.map((f, i) => fader(`band-${i}`, `${hz(f)} hertz`, hz(f))).join('')}
    </div>

    <div class="deck-foot">
      <div class="key-row">
        <button type="button" class="key wide lamp" data-mute>clicks</button>
        <button type="button" class="key wide" data-deck="exit">modern</button>
      </div>
      <a class="deck-credit" href="https://scriptwizards.org/kit/" target="_blank" rel="noreferrer">controls: Script Wizards kit · CC BY-NC 4.0</a>
    </div>
  </div>
</div>`;

export default function BeaconAmpDeck({ s, onEject, onExit }) {
  const hostRef = useRef(null);
  const partsRef = useRef(null); // the wired controls once the kit has loaded
  const syncing = useRef(false); // true while engine state is being pushed into the controls
  const latest = useRef(s);
  latest.current = s;

  // Mount: markup in, kit wired, handlers on.
  useEffect(() => {
    const host = hostRef.current;
    let cancelled = false;
    host.innerHTML = MARKUP;
    const q = (name) => host.querySelector(`[data-deck="${name}"]`);

    // Arrow, Home and End belong to the focused kit control; the panel around it would otherwise
    // also take them as volume and seek keys.
    const NAV = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
    const onKey = (e) => {
      if (NAV.has(e.key) && e.target !== host) e.stopPropagation();
      if (e.key === 'Enter' && e.target.closest?.('[data-deck="list"] li')) {
        e.preventDefault(); e.stopPropagation();
        engine.playTrack(Number(e.target.closest('li').dataset.i));
      }
    };
    host.addEventListener('keydown', onKey);

    loadKit().then((kit) => {
      if (cancelled || !host.isConnected) return;
      kit.init(host);
      const user = (fn) => (e) => { if (!syncing.current) fn(e); };
      const p = {
        title: q('title'), num: q('num'), time: q('time'), dur: q('dur'), state: q('state'), msg: q('msg'),
        lampLive: q('lamp-live'), lampSim: q('lamp-sim'), lampEq: q('lamp-eq'),
        transport: q('transport'), volume: q('volume'), balance: q('balance'),
        meterLo: q('meter-lo'), meterHi: q('meter-hi'), shuttle: q('shuttle'), list: q('list'),
        eqOn: q('eq-on'), preamp: q('preamp'), bands: EQ_BANDS.map((_, i) => q(`band-${i}`)),
        listKey: '',
      };
      partsRef.current = p;

      // Transport: the bank shows the engine's state, so a press asks the engine and the next sync
      // puts the lamp where the engine actually is (a station that won't load goes back to stop).
      p.transport.addEventListener('pick', user((e) => {
        const v = e.detail?.value;
        if (v === 'play') engine.play(); else if (v === 'pause') engine.pause(); else if (v === 'stop') engine.stop();
        queueMicrotask(() => sync(latest.current));
      }));
      q('prev').addEventListener('click', () => engine.prev());
      q('next').addEventListener('click', () => engine.next());
      q('eject').addEventListener('click', () => onEject?.());
      q('exit').addEventListener('click', () => onExit?.());

      p.volume.addEventListener('turn', user((e) => engine.setVolume(e.detail / 100)));
      p.balance.addEventListener('turn', user((e) => engine.setBalance((e.detail - 10) / 10)));
      p.eqOn.addEventListener('click', () => engine.setEqOn(p.eqOn.kit.value));
      q('eq-flat').addEventListener('click', () => engine.resetEq());
      p.preamp.addEventListener('level', user((e) => engine.setPreamp(levelToDb(e.detail))));
      p.bands.forEach((el, i) => el.addEventListener('level', user((e) => engine.setEqBand(i, levelToDb(e.detail)))));

      // Shuttle: each scan step seeks 1 s (the kit steps every 250, 100 or 40 ms, so 4, 10 or 25 s
      // a second). A station, or nothing playing, has nothing to seek: said once per hold.
      let told = 0;
      p.shuttle.addEventListener('scan', (e) => {
        const snap = latest.current;
        if (snap.seekable) { engine.seekBy(e.detail); return; }
        if (performance.now() - told < 2500) return;
        told = performance.now();
        kit.message(p.msg, snap.current?.kind === 'radio' && snap.state !== 'stopped' ? 'live: nothing to seek' : 'nothing playing to seek');
      });

      // Playlist: picking a row selects it; Enter or a double click plays it.
      p.list.addEventListener('pick', (e) => engine.select(Number(e.detail?.dataset.i)));
      p.list.addEventListener('dblclick', (e) => {
        const li = e.target.closest('li');
        if (li) engine.playTrack(Number(li.dataset.i));
      });

      sync(latest.current);
    });

    return () => {
      cancelled = true;
      partsRef.current = null;
      host.removeEventListener('keydown', onKey);
      host.replaceChildren();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Engine state → controls, without the controls' own events echoing back to the engine.
  function sync(snap) {
    const p = partsRef.current;
    if (!p) return;
    syncing.current = true;
    try {
      const cur = snap.current;
      const curNo = snap.index >= 0 ? String(snap.index + 1).padStart(2, '0') : '--';
      const title = cur ? [snap.stationName || cur.title, snap.nowTitle].filter(Boolean).join(' · ') : 'no track loaded';
      if (p.num.textContent !== curNo) p.num.textContent = curNo;
      if (p.title.textContent !== title) { p.title.textContent = title; p.title.title = title; }
      p.state.textContent = STATE_WORD[snap.state] || snap.state;

      const pressed = snap.state === 'playing' || snap.state === 'loading' ? 'play' : snap.state === 'paused' ? 'pause' : 'stop';
      for (const key of p.transport.querySelectorAll('button')) {
        const on = key.value === pressed;
        key.setAttribute('aria-checked', String(on));
        key.tabIndex = on ? 0 : -1;
      }

      p.lampLive.className = `led${snap.signal === 'live' ? ' green' : ''}`;
      p.lampSim.className = `led${snap.signal === 'simulated' ? ' amber' : ''}`;
      p.lampEq.className = `led${snap.eqOn ? ' green' : ''}`;

      const vol = Math.round(snap.volume * 100);
      if (p.volume.kit.value !== vol) p.volume.kit.set(vol, true);
      const bal = Math.round(snap.balance * 10) + 10;
      if (p.balance.kit.value !== bal) p.balance.kit.set(bal, true);
      if (p.eqOn.kit.value !== !!snap.eqOn) p.eqOn.kit.set(!!snap.eqOn);
      const near = (el, v) => Math.abs((el.kit.value ?? -1) - v) < 0.004;
      if (!near(p.preamp, dbToLevel(snap.preamp))) p.preamp.kit.set(dbToLevel(snap.preamp));
      p.bands.forEach((el, i) => { const v = dbToLevel(snap.eq[i] ?? 0); if (!near(el, v)) el.kit.set(v); });

      syncList(p, snap);
    } finally {
      syncing.current = false;
    }
  }

  // Rebuild the rows only when the list itself changes; selection and the playing row are classes.
  function syncList(p, snap) {
    const key = snap.items.map((t) => `${t.id}\u0001${t.title}\u0001${t.dur ?? ''}`).join('\u0002');
    if (key !== p.listKey) {
      p.listKey = key;
      const rows = snap.items.map((t, i) => {
        const li = document.createElement('li');
        li.dataset.i = String(i);
        const led = document.createElement('i');
        const name = document.createElement('span');
        name.textContent = `${String(i + 1).padStart(2, '0')} ${t.title || t.url || ''}`;
        const len = document.createElement('span');
        len.textContent = t.kind === 'radio' ? 'live' : Number.isFinite(t.dur) ? clock(t.dur) : '';
        li.append(led, name, len);
        return li;
      });
      if (!rows.length) {
        const li = document.createElement('li');
        li.dataset.i = '-1';
        li.append(document.createElement('i'), Object.assign(document.createElement('span'), { textContent: 'empty: eject adds files' }), document.createElement('span'));
        rows.push(li);
      }
      p.list.replaceChildren(...rows);
    }
    const focusInList = p.list.contains(document.activeElement);
    let selLi = null;
    for (const li of p.list.children) {
      const i = Number(li.dataset.i);
      const sel = i === snap.sel || (snap.sel < 0 && i === snap.index);
      li.classList.toggle('cur', sel);
      li.firstElementChild.className = `led${i === snap.index ? (snap.state === 'playing' ? ' amber' : ' green') : ''}`;
      if (sel) selLi = li;
    }
    if (selLi) {
      // Scroll the list only: scrollIntoView would also scroll the panel and the page around it.
      const top = selLi.offsetTop - p.list.offsetTop, bottom = top + selLi.offsetHeight;
      if (top < p.list.scrollTop) p.list.scrollTop = top;
      else if (bottom > p.list.scrollTop + p.list.clientHeight) p.list.scrollTop = bottom - p.list.clientHeight;
      if (focusInList && document.activeElement !== selLi) selLi.focus({ preventScroll: true });
    }
  }

  // Every snapshot: push it into the controls.
  useEffect(() => { sync(s); });

  // Notices from the engine ("Could not play: …") flash on the message line.
  const noticeId = s.notice?.id;
  useEffect(() => {
    const p = partsRef.current;
    if (!p || !s.notice?.text || !window.kit) return;
    window.kit.message(p.msg, s.notice.text, /could not|would not|error/i.test(s.notice.text));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeId]);

  // Per frame: the clock and the two meters (low and high halves of the analyser's bands).
  useEffect(() => {
    let raf = 0, lastPos = '', lastDur = '';
    const buf = new Float32Array(16);
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const p = partsRef.current;
      if (!p) return;
      const snap = latest.current;
      const { pos, dur } = engine.times();
      const posText = snap.state === 'stopped' ? '--:--' : clock(pos);
      const durText = snap.current?.kind === 'radio' ? 'live' : Number.isFinite(dur) && dur > 0 ? `/ ${clock(dur)}` : '';
      if (posText !== lastPos) { p.time.value = posText; lastPos = posText; }
      if (durText !== lastDur) { p.dur.textContent = durText; lastDur = durText; }
      if (snap.state === 'playing') {
        engine.bands(16, buf);
        let lo = 0, hi = 0;
        for (let i = 0; i < 6; i++) lo = Math.max(lo, buf[i]);
        for (let i = 6; i < 16; i++) hi = Math.max(hi, buf[i]);
        p.meterLo.kit.set(lo);
        p.meterHi.kit.set(hi);
      } else {
        p.meterLo.kit.set(0);
        p.meterHi.kit.set(0);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <div ref={hostRef} className="sw-kit beaconamp-deck shrink-0" data-amp="deck" />;
}
