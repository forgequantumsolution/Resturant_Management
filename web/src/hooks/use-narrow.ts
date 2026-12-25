'use client';
import { useSyncExternalStore } from 'react';

/** True when the screen is at most `maxWidth` px wide (default 640: phones). */
export function useNarrow(maxWidth = 640) {
  const q = `(max-width: ${maxWidth}px)`;
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia(q); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); },
    () => window.matchMedia(q).matches,
    () => false,
  );
}
