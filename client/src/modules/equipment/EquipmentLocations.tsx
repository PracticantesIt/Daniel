import { useEffect, useState } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { equipmentFolio, equipmentSearch } from '../../shared/inventoryDatabase';
import { EmptyState, PageFooter, useResource } from '../../shared/RecordsUI';
import { parseEquipmentPage, typeLabels } from '../../shared/records';

const locations = {
  ALMACEN: { label: 'Almacén', hash: '#home?tab=disponibles', title: 'Dispositivos disponibles',
    state: 'Disponible', filter: 'available', detail: 'Equipos operativos o en almacén sin custodio vigente.' },
  MANTENIMIENTO: { label: 'Mantenimiento', hash: '#home?tab=mantenimiento', title: 'Dispositivos en mantenimiento',
    state: 'Por revisar', filter: 'review', detail: 'Equipos registrados para mantenimiento o revisión.' },
} as const;
export const warehouseHash = locations.ALMACEN.hash;
export const maintenanceHash = locations.MANTENIMIENTO.hash;

export function EquipmentLocations({ destination, onExpired }: {
  destination: keyof typeof locations; onExpired: () => void;
}) {
  const location = locations[destination];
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
    type, [location.filter]: '1', ...equipmentSearch(search), page: String(page),
  }), parseEquipmentPage, onExpired);
  const loading = waiting || result.loading;
  const records = result.data?.items ?? [];

  return (
    <section className="module-page equipment-location-page">
      <header className="module-heading">
        <div>
          <h1>{location.title}</h1>
          <p>Solo consulta · {location.detail}</p>
        </div>
        <a className="link-button" href="#home"><ArrowLeft size={16} aria-hidden="true" /> Volver al inicio</a>
      </header>
      <nav className="equipment-location-links" aria-label="Ubicación operativa">
        {Object.values(locations).map(({ hash, label }) => (
          <a key={hash} className="link-button" href={hash} aria-current={hash === location.hash ? 'page' : undefined}>
            {label}
          </a>
        ))}
      </nav>
      <section className="data-panel" aria-label={location.title} aria-busy={loading}>
        <div className="list-toolbar">
          <label className="search-input">
            <Search size={17} aria-hidden="true" />
            <span className="sr-only">Buscar dispositivos</span>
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
          <EmptyState loading={false} title={destination === 'ALMACEN' ? 'No hay dispositivos disponibles' : 'No hay dispositivos en mantenimiento'}
            hint={search || type !== 'all' ? 'Prueba otra búsqueda o tipo de equipo.' : 'Aquí aparecerán los equipos que lleguen a esta ubicación.'} />
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Tabla de dispositivos">
            <table className="data-table equipment-location-table">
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
                    <td>{location.label}</td>
                    <td>{location.state}</td>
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
