// 0.14.0 Library filters kept under a name, on this device, one list for each library.
import { emptyFilters, isLibrarySort, type Filters } from './model';

export interface SavedFilter { name: string; f: Filters }
const key = (lib: string) => `vl-filters-${lib}`;
export const MAX_SAVED = 12;

export function readFilters(lib: string, store: Pick<Storage, 'getItem'> = localStorage): SavedFilter[] {
  try {
    const raw = JSON.parse(store.getItem(key(lib)) ?? '[]');
    return (Array.isArray(raw) ? raw : []).filter((x) => typeof x?.name === 'string' && x.f && typeof x.f === 'object').slice(0, MAX_SAVED)
      .map((x) => ({ name: x.name, f: { ...emptyFilters, ...x.f, sort: isLibrarySort(x.f.sort) ? x.f.sort : 'newest' } }));
  } catch { return []; }
}
/** Keeps one (the same name replaces it) and answers the new list. */
export function keepFilter(lib: string, name: string, f: Filters, store: Pick<Storage, 'getItem' | 'setItem'> = localStorage): SavedFilter[] {
  const list = [...readFilters(lib, store).filter((x) => x.name.toLowerCase() !== name.toLowerCase()), { name, f }].slice(-MAX_SAVED);
  try { store.setItem(key(lib), JSON.stringify(list)); } catch { /* storage full or off: kept until the page closes */ }
  return list;
}
export function dropFilter(lib: string, name: string, store: Pick<Storage, 'getItem' | 'setItem'> = localStorage): SavedFilter[] {
  const list = readFilters(lib, store).filter((x) => x.name !== name);
  try { store.setItem(key(lib), JSON.stringify(list)); } catch { /* as above */ }
  return list;
}
export const sameFilters = (a: Filters, b: Filters) => (Object.keys({ ...a, ...b }) as (keyof Filters)[]).every((k) => (a[k] || '') === (b[k] || ''));
