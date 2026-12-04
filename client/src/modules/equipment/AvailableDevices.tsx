import { useEffect, useState } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { equipmentFolio, equipmentSearch } from '../../shared/inventoryDatabase';
import { EmptyState, PageFooter, useResource } from '../../shared/RecordsUI';
import { parseEquipmentPage, typeLabels } from '../../shared/records';

export function AvailableDevices({ onExpired }: { onExpired: () => void }) {
  const [query, setQuery] = useState('');
  const [{ type, search, page }, setFilters] = useState({ type: 'all', search: '', page: 1 });
  const term = query.trim();
  useEffect(() => {
    if (term === search) return;
    const timer = window.setTimeout(() => setFilters((current) => ({ ...current, search: term, page: 1 })), 250);
    return () => window.clearTimeout(timer);
  }, [term, search]);
  const waiting = term !== search;
  const result = useResource(waiting ? null : '/equipment?' + new URLSearchParams({
    type, available: '1', ...equipmentSearch(search), page: String(page),
  }), parseEquipmentPage, onExpired);
  const loading = waiting || result.loading;
  const records = result.data?.items ?? [];

  return (
    <section className="module-page available-devices-page">
      <header className="module-heading">
        <div>
          <h1>Dispositivos disponibles</h1>
          <p>Solo consulta · Equipos operativos o en almacén sin custodio vigente.</p>
        </div>
        <a className="link-button" href="#home"><ArrowLeft size={16} aria-hidden="true" /> Volver al inicio</a>
      </header>
      <section className="data-panel" aria-label="Consulta de disponibilidad" aria-busy={loading}>
        <div className="list-toolbar">
          <label className="search-input">
            <Search size={17} aria-hidden="true" />
            <span className="sr-only">Buscar dispositivos disponibles</span>
            <input type="search" value={query} maxLength={100} placeholder="Modelo, ID, serie o IMEI"
              onChange={(event) => setQuery(event.target.value)} />
          </label>
          <label className="state-filter">
            <span>Tipo de equipo</span>
            <select value={type} onChange={(event) => {
              const next = event.target.value;
              setFilters((current) => ({ ...current, type: next, page: 1 }));
            }}>
              <option value="all">Todos los tipos</option>
              {Object.entries(typeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        </div>
        {loading ? <EmptyState loading /> : result.error ? (
          <div className="message error table-error" role="alert">
            {result.error} <button type="button" className="text-button" onClick={result.reload}>Reintentar</button>
          </div>
        ) : records.length === 0 ? (
          <EmptyState loading={false} title="No hay dispositivos disponibles"
            hint={search || type !== 'all' ? 'Prueba otra búsqueda o tipo de equipo.' : 'Aquí aparecerán los equipos que queden disponibles.'} />
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Tabla de dispositivos disponibles">
            <table className="data-table available-devices-table">
              <thead><tr>
                <th scope="col">Dispositivo</th>
                <th scope="col">ID</th>
                <th scope="col">Serie o IMEI</th>
                <th scope="col">Ubicación</th>
                <th scope="col">Estado</th>
              </tr></thead>
              <tbody>
                {records.map((record) => {
                  const identifier = record.type === 'TELEFONO' ? record.imeis.map(({ value }) => value).join(' · ') : record.serial;
                  return <tr key={record.id}>
                    <td><strong>{record.model}</strong><small>{typeLabels[record.type]}</small></td>
                    <td>{equipmentFolio(record.id)}</td>
                    <td>{identifier || '—'}</td>
                    <td>{record.location || '—'}</td>
                    <td>{record.stateCode === 'ALMACEN' ? 'En almacén' : 'Operativo'}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        )}
        {result.data && !loading && result.data.total > 0 && (
          <PageFooter {...result.data} loading={false}
            onPage={(next) => setFilters((current) => ({ ...current, page: next }))} />
        )}
      </section>
    </section>
  );
}
