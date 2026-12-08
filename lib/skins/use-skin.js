'use client';
// React binding for the skin registry. State is seeded from <html data-skin>
// (stamped by the pre-paint bootstrap) after mount, so SSR and the first client
// render agree on the default and nothing flashes. Ctrl+Alt+S cycles. A second instance (BeaconAmp's
// skin picker) passes { hotkey: false } so the key cycles once.
import { useState, useEffect, useCallback } from 'react';
import {
  SKINS, DEFAULT_SKIN_ID, SKIN_EVENT,
  applySkin, cycleSkinId, readCurrentSkinId,
} from './index';

export function useSkin({ hotkey = true } = {}) {
  const [skinId, setSkinId] = useState(DEFAULT_SKIN_ID);

  useEffect(() => {
    setSkinId(readCurrentSkinId());
    const onChange = (e) => setSkinId(e.detail.id);
    const onKey = (e) => {
      if (e.ctrlKey && e.altKey && !e.metaKey && e.code === 'KeyS') {
        e.preventDefault();
        applySkin(cycleSkinId(readCurrentSkinId(), e.shiftKey ? -1 : 1));
      }
    };
    window.addEventListener(SKIN_EVENT, onChange);
    if (hotkey) window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(SKIN_EVENT, onChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [hotkey]);

  const setSkin = useCallback((id) => applySkin(id), []);
  const cycle = useCallback((dir = 1) => applySkin(cycleSkinId(readCurrentSkinId(), dir)), []);

  return { skinId, skin: SKINS.find(s => s.id === skinId) || SKINS[0], skins: SKINS, setSkin, cycle };
}
