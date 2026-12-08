# Contributing

Thanks for taking a look. A few things keep this repo healthy.

## Before you open a pull request

```sh
npm test                # unit tests and the skin contrast check must pass
npm run build           # the full app builds
npm run build:static    # the static demo builds
npm run qa              # optional: both builds in headless Chromium
npm run qa:mobile       # optional: an emulated iPhone and Pixel
```

Every pull request runs the first three of these on GitHub (the `Test` check).

By opening a pull request you agree that your change is licensed under the project's license,
the [GNU AGPL v3.0 or later](LICENSE).

- Plain JavaScript, no TypeScript.
- Pure logic goes in `lib/` with a test next to it (`*.test.js`).
- A new skin is one file in `lib/skins/`; `npm test` checks its contrast.
- Don't add trademarked assets: no Winamp-style bitmaps, logos, fonts or sounds copied from any
  other player.

## The personal-details scan (maintainers)

`npm run scan` looks for things that must never be committed: personal names, emails, host
names, private IP addresses and home-directory paths. It reads its patterns from
`~/.beaconamp-scan-patterns` (one regex per line), a local file that is never committed, so the
scan doesn't publish what it hunts for. It scans every file git would commit and the whole
history.

To run it before every commit, install the hook once:

```sh
printf '#!/bin/sh\nexec npm run -s scan\n' > .git/hooks/pre-commit
chmod +x .git/hooks/pre-commit
```
