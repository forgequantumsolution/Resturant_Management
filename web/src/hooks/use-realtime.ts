'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useAuth } from '@/lib/auth-store';
import { getSocket } from '@/lib/socket';

/** Subscribes to Socket.IO events for the active branch and invalidates matching queries. */
export function useRealtime(events: string[], invalidatePrefixes: string[], onEvent?: (event: string, payload: unknown) => void) {
  const token = useAuth((s) => s.token);
  const qc = useQueryClient();
  useEffect(() => {
    const s = getSocket(token);
    if (!s) return;
    const handlers = events.map((e) => {
      const h = (payload: unknown) => {
        for (const k of invalidatePrefixes) qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(k) });
        onEvent?.(e, payload);
      };
      s.on(e, h);
      return [e, h] as const;
    });
    return () => { handlers.forEach(([e, h]) => s.off(e, h)); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, events.join(','), invalidatePrefixes.join(',')]);
}
