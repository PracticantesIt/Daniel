import { useEffect, useState } from 'react';
import { useResource } from '../../shared/RecordsUI';
import { downloadCsv, parseEquipmentOptions, parseEquipmentPage } from '../../shared/records';
import type { CatalogModel, CatalogOption, DeviceType } from '../../shared/types';
import { entityId } from '../../shared/types';
import { equipmentFolio, equipmentSearch } from '../../shared/inventoryDatabase';
import { equipmentColumns } from './EquipmentGrid';

function equipmentQueryFromHash(): string {
  const id = new URLSearchParams(window.location.hash.split('?')[1]).get('equipo');
  if (!id) return '';
  try { return equipmentFolio(entityId(id)); }
  catch { return ''; }
}

/**
 * Listado paginado de equipos de un tipo: búsqueda con espera de 300 ms,
 * filtro de disponibles, ajuste de página y exportación de la página a CSV.
 */
export function useEquipmentList(type: DeviceType, onExpired: () => void) {
  const [query, setQuery] = useState(equipmentQueryFromHash);
  const [draft, setDraft] = useState(equipmentQueryFromHash);
  const [page, setPage] = useState(1);
  const [availableOnly, setAvailableOnly] = useState(false);
  useEffect(() => {
    const search = draft.trim();
    if (search === query) return;
    const timer = window.setTimeout(() => {
      setPage(1);
      setQuery(search);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft, query]);
  const list = useResource(
    '/equipment?' + new URLSearchParams({ type, ...equipmentSearch(query), stateId: 'all', page: String(page), ...(availableOnly ? {available:'1'} : {}) }),
    parseEquipmentPage,
    onExpired,
  );
  useEffect(() => {
    if (list.data && !list.loading && page > Math.max(1, Math.ceil(list.data.total / list.data.pageSize)))
      setPage(Math.max(1, Math.ceil(list.data.total / list.data.pageSize)));
  }, [list.data, list.loading, page]);
  function search() {
    setQuery(draft.trim());
    setPage(1);
  }
  function changeAvailableOnly(value: boolean) {
    setAvailableOnly(value);
    setPage(1);
  }
  function exportPage() {
    if (!list.data) return;
    const columns = equipmentColumns(type);
    downloadCsv(
      columns.map((c) => c.label),
      list.data.items.map((record) => columns.map((c) => c.value(record))),
      type.toLowerCase() + '-pagina-' + page + '.csv',
    );
  }
  return { list, query, draft, setDraft, page, setPage, availableOnly, changeAvailableOnly, search, exportPage };
}

/** Catálogos y opciones del formulario de equipos, con altas locales sin recargar. */
export function useEquipmentOptions(type: DeviceType, onExpired: () => void) {
  const options = useResource('/equipment/options?type=' + type, parseEquipmentOptions, onExpired);
  function modelAdded(model: CatalogModel) {
    options.setData((current) =>
      current
        ? {
            ...current,
            catalogs: {
              ...current.catalogs,
              models: [...current.catalogs.models.filter((item) => item.id !== model.id), model],
            },
          }
        : current,
    );
  }
  function optionAdded(kind: 'areas' | 'locations', option: CatalogOption) {
    options.setData((current) =>
      current
        ? {
            ...current,
            catalogs: {
              ...current.catalogs,
              [kind]: [...current.catalogs[kind].filter((item) => item.id !== option.id), option],
            },
          }
        : current,
    );
  }
  return { options, modelAdded, optionAdded };
}
