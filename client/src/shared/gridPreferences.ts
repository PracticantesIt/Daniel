/** Preferencias de la tabla de equipos: columnas visibles y ajuste de texto, por tipo de equipo. */
export interface GridPreferences {
  /** Claves de las columnas ocultas por la persona. */
  readonly hidden: readonly string[];
  /** Si es verdadero, los textos largos se parten en varias líneas en lugar de recortarse. */
  readonly wrap: boolean;
}
export const defaultGridPreferences: GridPreferences = { hidden: [], wrap: true };
const prefix = 'grammer.inventory.grid.';

export function readGridPreferences(type: string, storage?: Pick<Storage, 'getItem'>): GridPreferences {
  try {
    const target = storage ?? (typeof window === 'undefined' ? null : window.localStorage);
    const raw: unknown = JSON.parse(target?.getItem(prefix + type) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return defaultGridPreferences;
    const { hidden, wrap } = raw as { hidden?: unknown; wrap?: unknown };
    return {
      hidden: Array.isArray(hidden) ? hidden.filter((key): key is string => typeof key === 'string') : [],
      wrap: typeof wrap === 'boolean' ? wrap : true,
    };
  } catch {
    return defaultGridPreferences;
  }
}

export function saveGridPreferences(type: string, preferences: GridPreferences, storage?: Pick<Storage, 'setItem'>): void {
  try {
    const target = storage ?? (typeof window === 'undefined' ? null : window.localStorage);
    target?.setItem(prefix + type, JSON.stringify(preferences));
  } catch {
    /* La tabla sigue funcionando aunque el navegador no guarde preferencias. */
  }
}

/** Oculta o muestra una columna. Las obligatorias nunca se ocultan. */
export function toggleColumn(preferences: GridPreferences, key: string, required: readonly string[]): GridPreferences {
  if (required.includes(key)) return preferences;
  const hidden = preferences.hidden.includes(key)
    ? preferences.hidden.filter((item) => item !== key)
    : [...preferences.hidden, key];
  return { ...preferences, hidden };
}

/** Claves que realmente se muestran, en el orden original de las columnas. */
export function visibleKeys(all: readonly string[], preferences: GridPreferences): string[] {
  return all.filter((key) => !preferences.hidden.includes(key));
}
