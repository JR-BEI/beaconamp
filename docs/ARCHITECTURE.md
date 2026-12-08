# BeaconAmp architecture

BeaconAmp is a Next.js 14 app in plain JavaScript. The same tree builds two ways:

| | Full app (`npm run build && npm start`) | Static demo (`npm run build:static`) |
|---|---|---|
| Runs on | `next start` on `127.0.0.1:3077` | any static host, under `/beaconamp` |
| Radio | through the same-origin relay | direct, `crossOrigin="anonymous"` |
| Song titles (ICY) | yes | no |
| Station search, cover art, link titles | server routes | the same public APIs, from the browser |

`NEXT_PUBLIC_BEACONAMP_STATIC=1` selects the static build. Next inlines it at build time, and
`lib/beaconamp/mode.js` exports it as `STATIC`. The API routes are named `route.server.js`, and
`next.config.mjs` lists `server.js` as a page extension only for the full build. The static
build therefore has no routes at all.

```
app/page.js                 the page: <BeaconAmp /> + <AmpBigVis />
components/BeaconAmp.js     the player UI (controls only)
components/vis/             the visualizer canvas and its renderers
lib/beaconamp/              engine, playlist, signal, relay helpers, URL guard
lib/vis/                    visualizer maths (pure)
lib/skins/                  skin registry and the 12 skins
app/api/beaconamp/*/route.server.js   relay, now, stations, art, oembed (full app only)
```

## The engine

`lib/beaconamp/engine.js` is a client-side module singleton, created once per page and kept
on `window` so that Fast Refresh doesn't create a second one. It owns the `<audio>` elements,
the `AudioContext`, the EQ and the analyser. React components subscribe through
`useSyncExternalStore` (`lib/beaconamp/use-amp.js`) and call its methods. They never hold
audio state, so the music doesn't depend on any component staying mounted.

```
<audio> → preamp → 10 biquad EQ bands → StereoPanner → AnalyserNode → speakers
```

There are two audio elements:

- **The analysed element** goes through the graph above. Its readings drive the visualizers and
  the EQ shapes its sound.
- **The plain element** stays outside the graph. It plays what the analysed element can't
  carry. You can hear it, but the visualizer runs on the idle signal and the EQ is off.

`createMediaElementSource` routes an element permanently. A cross-origin stream played through
it without CORS headers comes out **silent**. It doesn't just lose its analysis. So
`lib/beaconamp/source.js` decides where each track's audio comes from:

- **Full app:** radio goes through `/api/beaconamp/relay`. That is same-origin, so it is always
  readable.
- **Static build:** radio is played direct, and the analysed element carries
  `crossOrigin="anonymous"`. A station that sends `Access-Control-Allow-Origin` loads with a
  real FFT. A station that doesn't send it fails to load rather than playing silent, and the
  engine retries it on the plain element.
- **Files** play from `blob:` URLs in both builds. They are always readable.

HLS stations load hls.js on first use. It feeds the analysed element through a same-origin
`MediaSource`. If the CDN refuses CORS, the browser's own HLS takes over on the plain element.

YouTube and Spotify links play in the services' own embeds. The player attaches an embed
controller (`engine.attachEmbed`), and the embed reports its state back
(`engine.embedEvent`). Neither service exposes its audio, so their visualizer is simulated.

Preferences live in `localStorage` under `beacon.amp.v1`: the playlist (radio and links only,
because file handles don't survive a reload), volume, EQ, visualizer kind, favourites and
layout. The skin is stored under `beacon.skin`.

## The relay's safety rules (full app)

The relay fetches any URL a page asks for, so it must not become a way into the machine it runs
on. The server binds to `127.0.0.1`. `lib/beaconamp/url-guard.js` and
`lib/beaconamp/upstream.js` enforce the rest:

- Only `http:` and `https:` URLs are accepted.
- The relay refuses any host that resolves to a non-public address. That covers loopback,
  private (10/8, 172.16/12, 192.168/16), link-local, CGNAT (100.64/10), ULA, 0.0.0.0/8,
  multicast, reserved ranges, and the IPv4-mapped forms of all of these.
- The check runs **inside the socket's own `lookup`**, so the address it checks is the address
  it connects to. That defeats DNS rebinding.
- The relay follows redirects by hand, at most 3, and re-checks every hop. A station that
  doesn't answer within 12 s is dropped.
- It relays only `audio/*`, `application/ogg` and `application/octet-stream`. Any other content
  type gets 415.
- At most 4 relays run at once; the fifth gets 429. When the listener goes away, the relay
  closes the upstream connection.

`/api/beaconamp/now` serves the ICY song title that the relay demuxed from the stream.
`/api/beaconamp/art` asks Apple's iTunes Search API, a fixed host, for a cover. It keeps a
cover only when both the artist and the title match. `/api/beaconamp/oembed` asks only the
YouTube and Spotify oEmbed endpoints. `/api/beaconamp/stations` searches radio-browser.info,
trying several mirrors and caching each answer for 10 minutes.

## The signal

Every visualizer reads one signal object per frame.

- **Audio:** while something plays through the analysed element, `lib/beaconamp/signal.js`
  turns the analyser's bands and waveform into `{ energy, kick, bands, wave }`. Energy is the
  eased bass level. A kick is a hit of bass spectral flux above a running threshold. Spectrum,
  Ridges and Oscilloscope draw the real bands and the real waveform.
- **Idle:** otherwise, `idleSignal` in `lib/vis/vis.js` supplies a slow noise drift. A fixed
  100 BPM beat clock (`stepBeat` in `lib/vis/vis-modes.js`) runs alongside it, so the
  visualizer keeps breathing between songs.

The canvas's `data-wallpaper-signal` attribute says which signal it is using: `audio` or
`idle`.

## The renderers

`components/vis/LiveWallpaper.js` owns one `<canvas>`, the animation loop, pausing (a hidden
tab, or the docked view while the full-size view is open) and the reduced-motion still frame.
Each renderer only draws. A renderer has this shape: `{ res, init(env), frame(env, dt),
still(env), recolor(env) }`.

There are 20 renderers in three files:

- `wallpaper-renderers.js`: Currents, Spectrum, Oscilloscope, MilkDrop, Warp, Plasma, Fire,
  Lissajous and Radial.
- `wallpaper-scenes.js`: Tunnel, Lava Lamp, Horizon, Ridges, Fireworks and Life.
- `wallpaper-worlds.js`: Corridor, Flyover, Skyline, Ripples and Vectors.

Shuffle rotates through all of them. Their maths lives in `lib/vis/` as pure functions with
tests.

`components/vis/AmpBigVis.js` hosts both views. The docked view is portalled into an element
that the player hands to the engine (`engine.setVisDock`). The full-size view is a fixed
overlay with its own keys: ← and → change the kind, F toggles full screen, Esc closes it.

## Skins

A skin is a plain object, `{ id, label, note, tokens }`, in `lib/skins/<id>.js`.
`scripts/gen-skins-manifest.mjs` regenerates the import list before every dev, build and test
run, so adding a skin takes one new file. `beacon` is the baseline: its tokens equal `:root`
in `app/globals.css`, and every other skin lists only what differs from it.

- **Validation:** the registry rejects a skin that sets an unknown token key or that carries
  motion in a token value.
- **Contrast:** `scripts/skin-contrast.mjs` checks every skin's text and background pairs
  against WCAG floors and runs as part of `npm test`.
- **Startup:** a pre-paint bootstrap script in `app/layout.js` writes the stored skin's tokens
  onto `<html>` before hydration, so a reload never flashes the default skin.
