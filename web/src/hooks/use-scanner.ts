'use client';
import { useEffect, useRef } from 'react';

/**
 * Listens for USB / Bluetooth barcode scanners in keyboard ("wedge") mode anywhere on the page:
 * a burst of characters typed faster than a person can (≤ 35 ms apart) and ended by Enter.
 * Bursts that land in a text field are left alone unless that field opted in with data-scan-target.
 */
export function useScanner(onScan: (code: string) => void, enabled = true) {
  const cb = useRef(onScan);
  cb.current = onScan;
  useEffect(() => {
    if (!enabled) return;
    let buf = '';
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const inField = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) && !t.closest('[data-scan-target]');
      const now = performance.now();
      if (now - last > 35) buf = '';
      last = now;
      if (e.key === 'Enter') {
        if (buf.length >= 4 && !inField) { e.preventDefault(); cb.current(buf); }
        buf = '';
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) buf += e.key;
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [enabled]);
}
