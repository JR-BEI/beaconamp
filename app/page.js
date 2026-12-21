'use client';
// The whole page is the player, plus the host for its visualizers (docked and full size).
import BeaconAmp from '../components/BeaconAmp';
import AmpBigVis from '../components/vis/AmpBigVis';
import { useSkin } from '../lib/skins/use-skin';
import { STATIC } from '../lib/beaconamp/mode';
import pkg from '../package.json';

const SOURCE_URL = String(pkg.repository?.url || '').replace(/^git\+/, '').replace(/\.git$/, '');

export default function Page() {
  useSkin(); // Ctrl+Alt+S cycles the skin
  return (
    <main className="min-h-[100dvh] sm:h-screen flex flex-col items-center gap-2 p-2 sm:p-3 sm:overflow-hidden">
      <BeaconAmp />
      <footer className="shrink-0 font-mono text-[10.5px] text-center" style={{ color: 'var(--text-dim)' }}>
        BeaconAmp · {STATIC ? 'demo build (no song titles) · ' : ''}
        <a href={SOURCE_URL} className="underline">source</a> · not affiliated with Winamp
      </footer>
      <AmpBigVis />
    </main>
  );
}
