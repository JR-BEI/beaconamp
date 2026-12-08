# BeaconAmp

A Winamp-style player for internet radio and your own files, with 20+ live visualizers and 12 skins.

![BeaconAmp playing a file, switching skins and cycling full-size visualizers](docs/beaconamp.gif)

**Try it:** https://jr-bei.github.io/beaconamp/ (the static demo; no install)

- Internet radio: ~50,000 stations searchable through radio-browser.info, favourites, HLS.
- Your own files: drop MP3, AAC, FLAC, WAV, OGG or Opus files, or whole folders. Nothing is uploaded.
- A real FFT drives the visualizers: Spectrum, Oscilloscope, MilkDrop-style, Warp, Plasma, Fire,
  Tunnel, a retro raycaster and more, docked or full screen.
- A 10-band EQ with presets, balance, shuffle and repeat, media keys, and cover art.
- YouTube and Spotify links play in their own embeds.
- 12 skins, switchable live (Ctrl+Alt+S).

## Run the full app

```sh
git clone https://github.com/JR-BEI/beaconamp.git
cd beaconamp
npm i
npm run build
npm start          # http://127.0.0.1:3077
```

`npm run dev` runs the dev server on the same address. Node 20 or later.

## What the static demo can't do

The demo on GitHub Pages has no server, so:

- **No song titles** for radio. They come from the stream's ICY metadata, which only the server can read.
- **Some stations play without a visualizer.** A browser lets a page read a stream's audio only if
  the station sends CORS headers. The starter stations all do. Stations that don't still play,
  but the visualizer drifts on its own and the EQ is off.
- **HTTPS stations only** in search results (a page on https can't play http streams).

Local files get the full experience in both builds.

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
npm run check:stations # do the demo stations still send CORS headers?
```

How it fits together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Contributing:
[CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE).

BeaconAmp is an independent project and is not affiliated with Winamp. It ships no code, skins,
bitmaps, fonts or sounds from that player; "Winamp-style" describes the look.
