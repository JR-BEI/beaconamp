#!/usr/bin/env node
// The static build: `next build` with NEXT_PUBLIC_BEACONAMP_STATIC=1 (see next.config.mjs), then
// out/.nojekyll so GitHub Pages serves the _next/ folder.
import { spawnSync } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';

const env = { ...process.env, NEXT_PUBLIC_BEACONAMP_STATIC: '1' };
const r = spawnSync('npx', ['next', 'build'], { stdio: 'inherit', env });
if (r.status !== 0) process.exit(r.status ?? 1);
if (!existsSync('out/index.html')) { console.error('build:static: out/index.html is missing'); process.exit(1); }
writeFileSync('out/.nojekyll', '');
console.log('build:static: out/ is ready (serve it under /beaconamp)');
