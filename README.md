# BeaconAmp

A Winamp-style player for internet radio and your own files, with 20+ live visualizers and 12 skins.

![BeaconAmp playing a file: the visualizer picker, VU meters, a skin switch, then MilkDrop presets at full size](docs/beaconamp.gif)

**Try it:** https://jr-bei.github.io/beaconamp/ (the static demo; no install)

- Internet radio: ~50,000 stations searchable through radio-browser.info, favourites, HLS.
- Your own files: drop MP3, AAC, FLAC, WAV, OGG or Opus files, or whole folders. Nothing is uploaded.
- A real FFT drives the visualizers: Spectrum, Oscilloscope, MilkDrop-style, Warp, Plasma, Fire,
  Tunnel, a retro raycaster, a spectrogram, VU meters and more, docked or full screen. Real
  MilkDrop presets run through [Butterchurn](https://github.com/jberg/butterchurn) (WebGL). A
  picker shows every kind as a thumbnail, and the visualizer can auto-cycle.
- A 10-band EQ with presets (and your own), an optional per-track EQ memory, balance, shuffle
  and repeat, media keys, and cover art.
- Bring your own classic `.wsz` skin: drop it on the player. Its colours recolour the player, and
  if it has the bitmaps, Classic mode draws the main, EQ and playlist windows from them, shaped
  by its `region.txt`. No skins are bundled.
- Windowshade, resizable sections, double size (Ctrl+D), jump to a track (J), `.m3u`/`.pls`
  import and `.m3u` export, a sleep timer, wake to radio, and a pop-out mini player that stays on
  top (Chromium).
- Deck mode (the DECK button): a hardware-style front panel with an amber display, transport
  keys, a volume dial, a seek shuttle, level meters and 11 EQ faders, built on the
  [Script Wizards kit](https://scriptwizards.org/kit/) (CC BY-NC 4.0, see License).
- YouTube and Spotify links play in their own embeds.
- 12 skins, switchable live (Ctrl+Alt+S).
- Works on phones, and keeps playing with the screen locked (see below).

## Run the full app

```sh
git clone https://github.com/JR-BEI/beaconamp.git
cd beaconamp
npm i
npm run build
npm start          # http://127.0.0.1:3077
```

`npm run dev` runs the dev server on the same address. Needs Node 22 or later.

## What the static demo can't do

The demo on GitHub Pages has no server, so:

- **No song titles** for radio. They come from the stream's ICY metadata, which only the server can read.
- **Some stations play without a visualizer.** A browser lets a page read a stream's audio only if
  the station sends CORS headers. The starter stations all do (tested in Chrome's and Safari's
  engines). Stations that don't still play, but the visualizer drifts on its own and the EQ is
  off.
- **Some stations won't play at all.** A few networks (SomaFM, for one) refuse streams to a
  page on another website. The full app plays them through its relay.
- **HTTPS stations only** in search results (a page on https can't play http streams).

Local files get the full experience in both builds.

## On a phone

Both builds lay out in one column on a narrow screen, with full-size touch targets. On a phone,
radio and files keep playing when you lock the screen or switch apps, and the lock screen shows
the station or track with play, pause, next and previous.

To do that, the player hands the audio to a plain `<audio>` element when the page goes into the
background. Phones suspend Web Audio there, and a plain element keeps playing. When you come back
it hands the audio back, and the visualizer and EQ resume. While the page is in the background
the EQ is off, which you can't see anyway. YouTube and Spotify embeds follow their own rules and
usually stop when the screen locks.

Lock-screen play has been checked on emulated phones (WebKit and Chromium). If it misbehaves on a
real device, please open an issue with the phone and browser.

## Security

The full app is meant for your own machine:

- It listens on `127.0.0.1` only.
- Its API answers only requests whose `Host` is `127.0.0.1`, `localhost` or `[::1]`, and refuses
  any request a browser marks as cross-site. Another website can't use your copy, and neither
  can a DNS-rebinding page.
- It sends `nosniff`, `no-referrer`, `frame-ancestors 'none'` and a restrictive
  `Permissions-Policy` on every page.
- It keeps no accounts, cookies or secrets. Preferences live in your browser's `localStorage`.

The static demo has no server at all. Your files never leave the browser in either build.

## The radio relay

The full app re-streams radio from its own origin, which lets Web Audio read every station. The
server binds to 127.0.0.1 only, and the relay refuses any address that isn't public (loopback,
LAN, link-local, CGNAT and the rest), checked at connect time and again on every redirect. The
rules are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#the-relays-safety-rules-full-app).

## Development

```sh
npm test               # unit tests + the skin contrast check
npm run build:static   # the GitHub Pages build, into out/ (served under /beaconamp)
npm run qa             # both builds in headless Chromium, screenshots into qa-out/
npm run qa:mobile      # an emulated iPhone (WebKit) and Pixel, including lock-screen play
npm run check:stations # do the demo stations still send CORS headers?
```

How it fits together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Contributing:
[CONTRIBUTING.md](CONTRIBUTING.md).

## License

Copyright (C) 2026 BeaconEdge.

BeaconAmp is free software under the [GNU Affero General Public License v3.0](LICENSE) or any
later version. You may use, study, change and share it. If you distribute it, or run a changed
version as a service others use over a network, you must publish your source under the same
license.

BeaconAmp is an independent project and is not affiliated with Winamp. It ships no code, skins,
bitmaps, fonts or sounds from that player; "Winamp-style" describes the look. Classic mode draws
only a skin file you load yourself.

Third-party code: [Butterchurn](https://github.com/jberg/butterchurn) and its presets (MIT), loaded
only when you pick MilkDrop Presets. The classic skin sprite map and the `region.txt` rules follow
[Webamp](https://github.com/captbaritone/webamp) (MIT); its notice is in
`lib/beaconamp/classic-sprites.js`.

**Not AGPL:** the Deck layout's controls are the [Script Wizards kit](https://scriptwizards.org/kit/)
by Script Wizards, under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)
(non-commercial), with GNU Unifont under the OFL. They live in `vendor/scriptwizards-kit/`, whose
`LICENSE.md` lists the files and the one change made to them. A commercial fork must drop that
folder and `components/BeaconAmpDeck.js`, or ask Script Wizards first.
