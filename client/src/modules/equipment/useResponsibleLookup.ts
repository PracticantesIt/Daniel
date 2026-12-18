import { useEffect, useMemo, useRef, useState } from 'react';
import type { EntityId } from '../../shared/types';
import type { EquipmentOptions, EquipmentRecord, ResponsibleOption } from '../../shared/records';
import { parseResponsibleOptions } from '../../shared/records';
import { responsibleDestination, responsiblePickerChoices } from '../../shared/responsibles';
import { useOptionSearch, useResource } from '../../shared/RecordsUI';

export const personQuery = (value: string) => value.trim().replace(/\s+/gu, ' ');

/**
 * Búsqueda de responsables del formulario de equipos: sugerencias del servidor,
 * caché por término, personas ya elegidas y la última persona que entregó a almacén.
 */
export function useResponsibleLookup({ options, record, onExpired, warehouseReturnerId }: {
  options: EquipmentOptions;
  record: EquipmentRecord | null;
  onExpired: () => void;
  /** Identidad de quien entregó a almacén, solo cuando el estatus es Almacén. */
  warehouseReturnerId: EntityId | null;
}) {
  const [responsibleSearch, setResponsibleSearch] = useState<string | null>(null);
  const [selectedPeople, setSelectedPeople] = useState<ResponsibleOption[]>([]);
  const matchesBySearch = useRef(new Map<string, ResponsibleOption[]>());
  const lookup = useOptionSearch('/equipment/responsibles', responsibleSearch, parseResponsibleOptions, onExpired);
  const suggestions = lookup.data ?? options.responsibles;
  const responsibleChoices = useMemo(() => responsiblePickerChoices(suggestions), [suggestions]);
  const responsibleMessage = lookup.loading ? 'Buscando responsables…'
    : lookup.error ? 'No se pudo cargar la lista. Puedes escribir un nombre y su nómina.'
    : 'No hay responsables coincidentes.';
  useEffect(() => {
    if (!responsibleSearch || !lookup.data) return;
    const matches = matchesBySearch.current;
    matches.set(responsibleSearch, lookup.data);
    const oldest = matches.keys().next().value;
    if (matches.size > 50 && oldest !== undefined) matches.delete(oldest);
  }, [responsibleSearch, lookup.data]);
  const knownPeople = [...selectedPeople, ...options.responsibles,
    ...(record?.responsibles ?? []).map((person) => ({ ...person, area: record?.area ?? null }))];
  const returnerId = warehouseReturnerId && !knownPeople.some(({ id }) => id === warehouseReturnerId)
    ? warehouseReturnerId : null;
  const priorReturner = useResource(returnerId ? '/equipment/responsibles?id=' + returnerId : null, parseResponsibleOptions, onExpired);

  function matchingPeople(value: string) {
    const term = personQuery(value);
    return (term === responsibleSearch ? lookup.data : null) ?? matchesBySearch.current.get(term) ?? options.responsibles;
  }
  function rememberResponsible(id: EntityId) {
    const selected = suggestions.find((person) => person.id === id);
    if (selected) setSelectedPeople((items) => [...items.filter((item) => item.id !== id), selected]);
  }
  function selectedResponsible(value: string, id: EntityId | null) {
    if (id) return knownPeople.find((person) => person.id === id) ?? priorReturner.data?.find((person) => person.id === id);
    try {
      const matches = matchingPeople(value);
      const destination = responsibleDestination(value, matches);
      return matches.find((person) => person.id === destination.responsibleId);
    } catch {
      return undefined;
    }
  }
  return {
    responsibleChoices,
    responsibleMessage,
    setResponsibleSearch,
    matchingPeople,
    rememberResponsible,
    selectedResponsible,
  };
}
