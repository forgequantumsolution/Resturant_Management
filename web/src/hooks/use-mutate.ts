'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { errorMessage } from '@/lib/api';

/** Mutation with toast feedback and cache invalidation of the given key prefixes. */
export function useMutate<TVars, TRes = unknown>(fn: (v: TVars) => Promise<TRes>, opts: { success?: string | ((r: TRes) => string); invalidate?: string[]; onSuccess?: (r: TRes, v: TVars) => void; silent?: boolean } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r, v) => {
      if (opts.success) toast.success(typeof opts.success === 'function' ? opts.success(r) : opts.success);
      for (const k of opts.invalidate ?? []) qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(k) });
      opts.onSuccess?.(r, v);
    },
    onError: (e) => { if (!opts.silent) toast.error(errorMessage(e)); },
  });
}
