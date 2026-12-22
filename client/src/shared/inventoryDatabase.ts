/** Solo existe la base nueva: la base vieja se retiró de la aplicación y no se puede seleccionar. */
export const inventoryBase = 'nueva' as const;

export function equipmentFolio(id: string): string {
  return '2-' + id;
}

export function normalizeEquipmentFolio(query: string): string {
  const match = /^(?:ID\s+)?([12])-([1-9][0-9]{0,19})$/i.exec(query);
  if (!match) return query;
  return match[1] === '2' ? match[2]! : query;
}

export function equipmentSearch(query: string): { id: string } | { q: string } {
  const id = normalizeEquipmentFolio(query);
  return id === query ? { q:query } : { id };
}
