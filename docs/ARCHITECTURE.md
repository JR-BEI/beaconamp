# BeaconAmp architecture

BeaconAmp is a Next.js 16 app (React 19) in plain JavaScript. The same tree builds two ways:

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
components/BeaconAmpClassic*.js   Classic mode: windows drawn from a loaded .wsz's bitmaps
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

### Playing in the background (phones)

Phones suspend an `AudioContext` when the page goes to the background or the screen locks, and
everything routed through it goes quiet. So on a touch device (`pointer: coarse`) the engine
hands off. The rules are the pure function `handoffPlan` in `lib/beaconamp/source.js`:

- **Page hidden while radio or a file plays on the graph:** the same source starts on the plain
  element (at the same position, for a file), and the analysed element pauses.
- **Page shown again after a handoff:** the engine resumes the `AudioContext`. Only once it is
  running does the track move back onto the graph, so a context the browser refuses to resume
  leaves the music playing plain rather than stopping it.
- **A track that starts while the page is hidden** (the next song, or Play on the lock screen)
  starts plain (`startsPlain`).

Two details make this work on iOS. The engine sets `navigator.audioSession.type = 'playback'`
where it exists, so the page's audio counts as media rather than as sound effects. During the
first tap it also plays a short silent WAV on the plain element. iOS lets an element start
without a tap only after a tap has started it once, and the handoff happens with no tap.

Media Session (`syncMediaSession`) puts the title, cover and play, pause, next, previous and
seek controls on the lock screen, whichever element is playing. Desktop browsers keep Web Audio
running in a background tab, so they never hand off.

YouTube and Spotify links play in the services' own embeds. The player attaches an embed
controller (`engine.attachEmbed`), and the embed reports its state back
(`engine.embedEvent`). Neither service exposes its audio, so their visualizer is simulated.

Preferences live in `localStorage` under `beacon.amp.v1`: the playlist (radio and links only,
because file handles don't survive a reload), volume, EQ, visualizer kind, favourites and
layout. The skin is stored under `beacon.skin`.

## Who may call the API (full app)

The server binds to `127.0.0.1`, but binding alone doesn't stop a web page in your browser from
calling it. Every route starts with `refuse(request)` from `lib/beaconamp/request-guard.js`:

- **The `Host` must be loopback** (`127.0.0.1`, `localhost` or `[::1]`, any port). A
  DNS-rebinding page reaches the server under its own host name, so it gets 403.
- **`Sec-Fetch-Site` may not be `cross-site` or `same-site`.** Browsers set this header
  themselves, and a page can't forge it, so another site can't drive the relay from your browser.
  A request without the header (curl, a script on your own machine) is allowed: it already
  runs on the machine.

`next.config.mjs` adds headers to every response of the full build: `nosniff`,
`Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, a CSP that forbids framing, plugins and
a foreign `<base>`, a `Permissions-Policy` that turns off camera, microphone, geolocation,
payment and USB, and `Cross-Origin-Opener-Policy: same-origin`. A static host sets its own
headers, so the static build doesn't carry these.

## The relay's safety rules (full app)

The relay fetches any URL a page asks for, so it must not become a way into the machine it runs
on. `lib/beaconamp/url-guard.js` and `lib/beaconamp/upstream.js` enforce these rules:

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

There are 22 canvas renderers in four files:

- `wallpaper-renderers.js`: Currents, Spectrum, Oscilloscope, MilkDrop, Warp, Plasma, Fire,
  Lissajous and Radial.
- `wallpaper-scenes.js`: Tunnel, Lava Lamp, Horizon, Ridges, Fireworks and Life.
- `wallpaper-worlds.js`: Corridor, Flyover, Skyline, Ripples and Vectors.
- `wallpaper-meters.js`: Spectrogram (a waterfall timed by the wall clock) and VU meters (LOW/HIGH,
  since the analyser hears a mono mix).

Shuffle rotates through them. One more kind, MilkDrop Presets, is not a canvas renderer:
`ButterchurnVis.js` runs Butterchurn on WebGL, loaded with a dynamic `import()` the first time it
is picked. It reads the analyser's output node; for YouTube and Spotify, whose audio the page
can't read, it hears the engine's synthesized pulse instead. `VisPicker.js` draws each canvas
kind's still frame as a thumbnail. Their maths lives in `lib/vis/` as pure functions with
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
- **LINK:** on by default, the player's picker sets the whole page's skin. Off, the player wears
  its own skin as inline tokens on its root, and the page keeps its own.

## Classic `.wsz` skins

A dropped or loaded `.wsz` is read by `lib/beaconamp/wsz.js`, a small zip reader with hard caps on
the number of entries, each inflated file's size and the total. Nothing is fetched and no skin is bundled.

- **Colours:** `viscolor.txt` and `pledit.txt` become token overrides on top of the skin worn at
  the time. They are stored in the prefs.
- **Classic mode:** if the file has the main window's bitmaps, its bytes are kept in IndexedDB
  (`lib/beaconamp/skin-store.js`) and `components/BeaconAmpClassic.js` draws the main window from
  them on pixelated canvases. Real buttons and `role="slider"` elements sit on top of the bitmaps,
  so the controls stay reachable by keyboard. `BeaconAmpClassicWindows.js` does the same for
  the EQ and playlist windows when the skin has `eqmain`/`pledit` bitmaps.
- **Shape:** `region.txt` (`lib/beaconamp/region.js`) becomes an SVG `clipPath` on the main and
  EQ windows, which also stops clicks outside the shape.
- The sprite coordinates are in `lib/beaconamp/classic-sprites.js`, after Webamp's map (MIT).

## Docking

`lib/beaconamp/dock.js` lets the EQ, playlist and visualizer float and snap beside the main
section, but only when the player sits in a window frame on a desktop host
(`[data-shell-desktop]` around `section[data-window-key]`). This app's own page has no such host,
so every section stays docked; the code is there for an embedding page that provides one.
