import { useEffect, useRef, useState } from 'react';
import { EmptyState, PageFooter, RecordDialog, useResource } from '../../shared/RecordsUI';
import { parseEquipmentPage, typeLabels } from '../../shared/records';
import type { EquipmentRecord } from '../../shared/records';
import type { DeviceType } from '../../shared/types';
import { equipmentFolio, equipmentSearch } from '../../shared/inventoryDatabase';

/** Busca equipos disponibles del mismo tipo para asignarlos. */
export function AvailableEquipmentDialog({ type, onSelect, onClose, onExpired }: {
  type: DeviceType;
  onSelect: (record: EquipmentRecord) => void;
  onClose: () => void;
  onExpired: () => void;
}) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const input = useRef<HTMLInputElement>(null);
  const result = useResource(
    '/equipment?' + new URLSearchParams({ type, available: '1', ...equipmentSearch(search), page: String(page) }),
    parseEquipmentPage,
    onExpired,
  );
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    const term = query.trim();
    if (term === search) return;
    const timer = window.setTimeout(() => {
      setSearch(term);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, search]);
  const loading = result.loading || query.trim() !== search;
  const filterPlaceholder = type === 'TELEFONO' ? 'ID, modelo o IMEI' : 'ID, modelo o número de serie';
  return (
    <RecordDialog title="Asignar un equipo disponible" subtitle={typeLabels[type]} onClose={onClose}>
      <div className="record-body" aria-busy={loading}>
        <label className="field">
          <span>Buscar equipo disponible</span>
          <input ref={input} type="search" className="form-input" placeholder={filterPlaceholder} maxLength={100}
            value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        {result.error && !loading ? (
          <div className="message error" role="alert">
            {result.error}<button type="button" className="text-button" onClick={result.reload}>Reintentar</button>
          </div>
        ) : loading || !result.data?.items.length ? (
          <EmptyState loading={loading} title="No hay equipos disponibles"
            hint={search ? 'Prueba con otra búsqueda.' : 'Los equipos disponibles de esta sección aparecerán aquí.'} />
        ) : (
          <ul className="registry-events equipment-available-results">
            {result.data.items.map((record) => {
              const identifier = record.type === 'TELEFONO' ? record.imeis[0]?.value : record.serial;
              return (
                <li key={record.id}>
                  <button type="button" className="text-button" onClick={() => onSelect(record)}>
                    {record.model}{identifier && ' · ' + identifier}
                  </button>
                  <p>ID {equipmentFolio(record.id)}{record.location && ' · ' + record.location}</p>
                </li>
              );
            })}
          </ul>
        )}
        {result.data && !loading && result.data.total > result.data.pageSize && (
          <PageFooter {...result.data} loading={false} onPage={setPage} />
        )}
      </div>
    </RecordDialog>
  );
}
