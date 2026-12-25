'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { api, type Meta } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { useListView } from './use-list-view';

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/**
 * Paginated, searchable, filterable list bound to a REST collection. Query keys include the branch.
 * With `view`, search / filters / page live in the Redux list-view store under that key, shared with the page header.
 */
export function useList<T>(path: string, initial: Record<string, string | number | undefined> = {}, opts: { limit?: number; enabled?: boolean; refetchInterval?: number; view?: string } = {}) {
  const branchId = useAuth((s) => s.branchId);
  const localKey = `local:${path}:${useId()}`;
  const key = opts.view ?? localKey;
  const v = useListView(key, Object.fromEntries(Object.entries(initial).map(([k, x]) => [k, x === undefined ? undefined : String(x)])));
  // Lists without a page-level view own their state: drop it when the list goes away.
  const removeRef = useRef(v.remove);
  removeRef.current = v.remove;
  const owned = !opts.view;
  useEffect(() => (owned ? () => { removeRef.current(); } : undefined), [owned]);
  const q = useDebounced(v.search);
  const filters = v.filters;
  const prevBranch = useRef(branchId);
  const setPage = v.setPage;
  useEffect(() => { if (prevBranch.current !== branchId) { prevBranch.current = branchId; setPage(1); } }, [branchId, setPage]);
  const page = v.page;
  const query = useQuery({
    queryKey: [path, branchId, page, q, filters],
    queryFn: ({ signal }) => api.get<T[]>(path, { page, limit: opts.limit ?? 20, search: q, ...filters }, signal),
    placeholderData: keepPreviousData,
    enabled: opts.enabled ?? true,
    refetchInterval: opts.refetchInterval,
  });
  return {
    ...query, items: query.data?.data ?? [], meta: query.data?.meta as Meta | undefined,
    page, setPage: v.setPage, search: v.search, setSearch: v.setSearch, filters, view: v,
    setFilter: (k: string, x: string | number | undefined) => v.setFilter(k, x === undefined ? undefined : String(x)),
  };
}

export function useApi<T>(key: unknown[], path: string, query?: Record<string, string | number | boolean | undefined>, opts: { enabled?: boolean; refetchInterval?: number } = {}) {
  const branchId = useAuth((s) => s.branchId);
  return useQuery({
    queryKey: [...key, branchId, query],
    queryFn: async ({ signal }) => (await api.get<T>(path, query, signal)).data,
    enabled: opts.enabled ?? true,
    refetchInterval: opts.refetchInterval,
  });
}
