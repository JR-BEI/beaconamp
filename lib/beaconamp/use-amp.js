// React view of the engine singleton. Per-frame values (time, spectrum) are not in the snapshot:
// read engine.times() / engine.bands() inside a rAF loop instead.
import { useSyncExternalStore } from 'react';
import { engine } from './engine';

export function useAmp() {
  return useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getServerSnapshot);
}

export { engine };
