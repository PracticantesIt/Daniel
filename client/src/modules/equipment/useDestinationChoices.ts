import { useState } from 'react';
import { api, ApiError } from '../../shared/api';
import { errorMessage, parseOptionCreated } from '../../shared/types';
import type { CatalogOption, Session } from '../../shared/types';
import type { EquipmentOptions, EquipmentRecord } from '../../shared/records';
import { choiceLabel, resolveChoice } from '../../shared/catalogChoices';

export type DestinationKind = 'areas' | 'locations';

/**
 * Área y lugar del formulario de equipos: texto escrito, opción elegida y
 * alta de opciones nuevas en el catálogo sin perder el borrador.
 */
export function useDestinationChoices({ options, record, session, busy, onExpired, onOptionAdded, setError }: {
  options: EquipmentOptions;
  record: EquipmentRecord | null;
  session: Session;
  busy: boolean;
  onExpired: () => void;
  onOptionAdded?: (kind: DestinationKind, option: CatalogOption) => void;
  setError: (message: string) => void;
}) {
  const [areaId, setAreaId] = useState(record?.areaId ?? null);
  const [locationId, setLocationId] = useState(record?.locationId ?? null);
  const [areaText, setAreaText] = useState(record?.area ?? '');
  const [locationText, setLocationText] = useState(record?.location ?? '');
  const [addedAreas, setAddedAreas] = useState<CatalogOption[]>([]);
  const [addedLocations, setAddedLocations] = useState<CatalogOption[]>([]);
  const [creatingOption, setCreatingOption] = useState<DestinationKind | null>(null);
  const locked = busy || creatingOption !== null;
  const areas = [
    ...options.catalogs.areas.filter((o) => !addedAreas.some((a) => a.id === o.id)),
    ...addedAreas,
  ].filter((o) => o.active || o.id === record?.areaId);
  const locations = [
    ...options.catalogs.locations.filter((o) => !addedLocations.some((a) => a.id === o.id)),
    ...addedLocations,
  ].filter((o) => o.active || o.id === record?.locationId);

  function changeDestination(kind: DestinationKind, value: string) {
    if (kind === 'areas') setAreaText(value);
    else setLocationText(value);
    try {
      const selected = resolveChoice(
        value,
        kind === 'areas' ? areas : locations,
        kind === 'areas' ? areaId : locationId,
      );
      if (selected) {
        if (kind === 'areas') setAreaId(selected.id);
        else setLocationId(selected.id);
      }
    } catch {
      /* Explain ambiguous choices when the user saves. */
    }
  }
  async function createOption(kind: DestinationKind) {
    if (locked) return;
    setCreatingOption(kind);
    setError('');
    try {
      const value = kind === 'areas' ? areaText : locationText;
      const choices = kind === 'areas' ? areas : locations;
      const match = resolveChoice(value, choices, (kind === 'areas' ? areaId : locationId) || null);
      const name = value.normalize('NFC').trim().replace(/\s+/gu, ' ');
      if (!match && (!name || Array.from(name).length > (kind === 'areas' ? 120 : 160)))
        throw new Error(
          kind === 'areas'
            ? 'Escribe un área de hasta 120 caracteres.'
            : 'Escribe una ubicación de hasta 160 caracteres.',
        );
      const option =
        match ??
        parseOptionCreated(
          await api('/catalogs/' + kind, { method: 'POST', body: { name }, csrf: session.csrfToken }),
        ).option;
      if (option.active === false)
        throw new Error(
          'Ese registro está inactivo. Puedes reactivarlo en Configuraciones o escribir otro nombre.',
        );
      // Keep newly created choices in the draft even if the equipment save fails later.
      const saved = option;
      if (kind === 'areas') {
        setAddedAreas((items) => [...items.filter((o) => o.id !== saved.id), saved]);
        setAreaId(saved.id);
        setAreaText(choiceLabel(saved));
      } else {
        setAddedLocations((items) => [...items.filter((o) => o.id !== saved.id), saved]);
        setLocationId(saved.id);
        setLocationText(choiceLabel(saved));
      }
      onOptionAdded?.(kind, saved);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally {
      setCreatingOption(null);
    }
  }
  return {
    areaId, locationId, areaText, locationText, areas, locations,
    creatingOption, locked, changeDestination, createOption,
  };
}
