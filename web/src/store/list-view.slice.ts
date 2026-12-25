import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type FilterValue = string | undefined;

/** One list screen's view state: search text, filters, hidden columns and page. Kept per page so it survives navigation. */
export interface ListView { search: string; filters: Record<string, FilterValue>; hidden: string[]; page: number; restored?: boolean }
export type ListViewState = Record<string, ListView>;

export const emptyView = (filters: Record<string, FilterValue> = {}): ListView => ({ search: '', filters, hidden: [], page: 1 });

const slice = createSlice({
  name: 'listView',
  initialState: {} as ListViewState,
  reducers: {
    init(s, a: PayloadAction<{ key: string; filters?: Record<string, FilterValue>; hidden?: string[] }>) {
      const v = s[a.payload.key];
      if (!v) s[a.payload.key] = { ...emptyView(a.payload.filters), hidden: a.payload.hidden ?? [] };
      else if (v.restored) { v.filters = { ...(a.payload.filters ?? {}) }; delete v.restored; } // only the columns were remembered
    },
    remove(s, a: PayloadAction<{ key: string }>) {
      delete s[a.payload.key];
    },
    setSearch(s, a: PayloadAction<{ key: string; value: string }>) {
      const v = (s[a.payload.key] ??= emptyView());
      v.search = a.payload.value; v.page = 1;
    },
    setFilter(s, a: PayloadAction<{ key: string; name: string; value: FilterValue }>) {
      const v = (s[a.payload.key] ??= emptyView());
      v.filters[a.payload.name] = a.payload.value === '' ? undefined : a.payload.value; v.page = 1;
    },
    setFilters(s, a: PayloadAction<{ key: string; filters: Record<string, FilterValue> }>) {
      const v = (s[a.payload.key] ??= emptyView());
      v.filters = { ...v.filters, ...a.payload.filters }; v.page = 1;
    },
    resetFilters(s, a: PayloadAction<{ key: string; defaults?: Record<string, FilterValue> }>) {
      const v = (s[a.payload.key] ??= emptyView());
      v.filters = { ...(a.payload.defaults ?? {}) }; v.search = ''; v.page = 1;
    },
    setHidden(s, a: PayloadAction<{ key: string; hidden: string[] }>) {
      (s[a.payload.key] ??= emptyView()).hidden = a.payload.hidden;
    },
    setPage(s, a: PayloadAction<{ key: string; page: number }>) {
      (s[a.payload.key] ??= emptyView()).page = a.payload.page;
    },
  },
});

export const listViewActions = slice.actions;
export const listViewReducer = slice.reducer;
