type InventoryBase = 'vieja' | 'nueva';
const storageKey = 'grammer-inventario-base';

function readDatabase(): InventoryBase {
  if (typeof window === 'undefined') return 'vieja';
  const url = new URL(window.location.href);
  const explicit = url.searchParams.get('base');
  if (explicit === 'vieja' || explicit === 'nueva') {
    try { window.sessionStorage.setItem(storageKey, explicit); } catch { /* The URL still records the selection. */ }
    return explicit;
  }
  if (url.hash.startsWith('#etiqueta/')) return 'vieja';
  try { return window.sessionStorage.getItem(storageKey) === 'nueva' ? 'nueva' : 'vieja'; }
  catch { return 'vieja'; }
}

export const inventoryBase = readDatabase();
export const inventoryBaseLabel = inventoryBase === 'nueva' ? 'Base nueva' : 'Base vieja';

export function selectInventoryBase(next: string) {
  if (next !== 'vieja' && next !== 'nueva' || next === inventoryBase) return;
  const url = new URL(window.location.href);
  url.searchParams.set('base', next);
  url.hash = '#home';
  window.location.assign(url);
}

export function equipmentFolio(id: string): string {
  return (inventoryBase === 'nueva' ? '2-' : '1-') + id;
}

export function normalizeEquipmentFolio(query: string): string {
  const match = /^(?:ID\s+)?([12])-([1-9][0-9]{0,19})$/i.exec(query);
  if (!match) return query;
  return match[1] === (inventoryBase === 'nueva' ? '2' : '1') ? match[2]! : query;
}

export function equipmentSearch(query: string): { id: string } | { q: string } {
  const id = normalizeEquipmentFolio(query);
  return id === query ? { q:query } : { id };
}
