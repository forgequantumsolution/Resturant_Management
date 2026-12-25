'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useAppDispatch, useAppSelector } from '@/store';
import { emptyView, listViewActions as A, type FilterValue } from '@/store/list-view.slice';

/**
 * A list screen's search, filters, hidden columns and page, kept in the Redux store under `key`.
 * The page header (search box, Filters, column settings) and the list underneath share it by using the same key.
 */
export function useListView(key: string, defaults: Record<string, FilterValue> = {}) {
  const dispatch = useAppDispatch();
  const stored = useAppSelector((s) => s.listView[key]);
  const defaultsRef = useRef(defaults);
  useEffect(() => { dispatch(A.init({ key, filters: defaultsRef.current })); }, [dispatch, key]);
  const view = stored && !stored.restored ? stored : { ...emptyView(defaultsRef.current), hidden: stored?.hidden ?? [] };
  return useMemo(() => ({
    key, ...view, defaults: defaultsRef.current,
    setSearch: (value: string) => dispatch(A.setSearch({ key, value })),
    setFilter: (name: string, value: FilterValue) => dispatch(A.setFilter({ key, name, value })),
    setFilters: (filters: Record<string, FilterValue>) => dispatch(A.setFilters({ key, filters })),
    reset: () => dispatch(A.resetFilters({ key, defaults: defaultsRef.current })),
    setHidden: (hidden: string[]) => dispatch(A.setHidden({ key, hidden })),
    setPage: (page: number) => dispatch(A.setPage({ key, page })),
    remove: () => dispatch(A.remove({ key })),
  }), [dispatch, key, view]);
}
export type ListViewApi = ReturnType<typeof useListView>;
