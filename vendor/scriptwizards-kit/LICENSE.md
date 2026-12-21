# Script Wizards kit — not AGPL

The files in this folder are **not** covered by BeaconAmp's AGPL-3.0 license.

They are the hardware-style control kit by **Script Wizards** (https://scriptwizards.org/kit/),
used here with credit under the author's terms:

> Take this, change it and share it. Credit Script Wizards.
> Don't sell it, or put it in something you sell, without asking me first. The legal version is
> CC BY-NC 4.0.

- `kit.css`, `kit.js`, `sound.js`: © Script Wizards, licensed
  [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Non-commercial use only.
- `fonts/unifont.woff2`: GNU Unifont, under the [SIL Open Font License](https://openfontlicense.org/).
- The Script Wizards name and wordmark are not included and not licensed.

BeaconAmp is a free, non-commercial project. If you fork BeaconAmp for commercial use, remove
this folder and the Deck layout (`components/BeaconAmpDeck.js`), or ask Script Wizards first.

## Changes

The three source files are copied unchanged from https://scriptwizards.org/kit/ (fetched
2026-12-21). SHA-256:

```
f6dff70bcbfaaa31be068ebb65b156a16a4c10bb9468cc34ab914698343f01d4  kit.css
ff3a509213c5db665fd4adda8ef28568258994c2af25adce03d705f844a6ccb7  kit.js
a7674c9e6ac75b538e9e9bbeb4de46382498ff35e3a5e2c1cc40d51d29956677  sound.js
f1de9ff092c95cbe59ad27042c35fe21eb2e143287358503fbb5836accb4f984  fonts/unifont.woff2
```

`kit.scoped.css` is generated from `kit.css` by `scripts/scope-kit-css.mjs` and is the file the
player loads. It changes `kit.css` in three ways and nothing else:

1. `:root` becomes `.sw-kit`, and every other rule is prefixed with `.sw-kit `, so the kit styles
   only the Deck and nothing else on the page.
2. The keyframes `sweep` and `blink` are renamed `sw-sweep` and `sw-blink`.
3. Two rules are dropped: the demo page's `show-grid` alignment overlay, and `.wm`, which draws the
   Script Wizards wordmark (not included and not licensed).
