export type TableDensity = 'comfortable' | 'compact';
const densityKey = 'grammer.inventory.table-density';
export function readTableDensity(storage?: Pick<Storage, 'getItem'>): TableDensity {
  try {
    const target = storage ?? (typeof window === 'undefined' ? null : window.localStorage);
    return target?.getItem(densityKey) === 'compact' ? 'compact' : 'comfortable';
  } catch {
    return 'comfortable';
  }
}
export function saveTableDensity(value: TableDensity, storage?: Pick<Storage, 'setItem'>): void {
  try {
    const target = storage ?? (typeof window === 'undefined' ? null : window.localStorage);
    target?.setItem(densityKey, value);
  } catch {
    /* The current view still works when local preferences are unavailable. */
  }
}
export function createPagePreloader<T>(loader: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    if (pending === null)
      pending = loader().catch((failure: unknown) => {
        pending = null;
        throw failure;
      });
    return pending;
  };
}
