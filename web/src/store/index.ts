import { configureStore } from '@reduxjs/toolkit';
import { useDispatch, useSelector, type TypedUseSelectorHook } from 'react-redux';
import { listViewReducer, type ListViewState } from './list-view.slice';

const STORAGE_KEY = 'rms.listViews';

/** Column choices are remembered per device; search, filters and page reset with the browser tab. */
function loadHidden(): ListViewState | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, string[]>;
    return Object.fromEntries(Object.entries(saved).map(([k, hidden]) => [k, { search: '', filters: {}, hidden, page: 1, restored: true }])) as ListViewState;
  } catch { return undefined; }
}

export function makeStore() {
  const store = configureStore({ reducer: { listView: listViewReducer }, preloadedState: { listView: loadHidden() ?? {} } });
  let last = '';
  store.subscribe(() => {
    const hidden = Object.fromEntries(Object.entries(store.getState().listView).filter(([, v]) => v.hidden.length).map(([k, v]) => [k, v.hidden]));
    const json = JSON.stringify(hidden);
    if (json !== last) { last = json; localStorage.setItem(STORAGE_KEY, json); }
  });
  return store;
}

export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<AppStore['getState']>;
export type AppDispatch = AppStore['dispatch'];
export const useAppDispatch: () => AppDispatch = useDispatch;
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
