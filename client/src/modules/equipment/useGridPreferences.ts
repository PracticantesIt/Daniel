import { useCallback, useState } from 'react';
import type { DeviceType } from '../../shared/types';
import { defaultGridPreferences, readGridPreferences, saveGridPreferences, toggleColumn } from '../../shared/gridPreferences';
import type { GridPreferences } from '../../shared/gridPreferences';

/** Estado de las preferencias de la tabla; se guarda en el navegador al cambiar. */
export function useGridPreferences(type: DeviceType, required: readonly string[]) {
  const [preferences, setPreferences] = useState<GridPreferences>(() => readGridPreferences(type));
  const update = useCallback((next: GridPreferences) => {
    setPreferences(next);
    saveGridPreferences(type, next);
  }, [type]);
  return {
    preferences,
    toggle: (key: string) => update(toggleColumn(preferences, key, required)),
    setWrap: (wrap: boolean) => update({ ...preferences, wrap }),
    reset: () => update(defaultGridPreferences),
  };
}
