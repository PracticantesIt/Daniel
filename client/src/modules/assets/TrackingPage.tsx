import { useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import { EmptyState, PageFooter, RecordDialog, useResource } from '../../shared/RecordsUI';
import { formatDate } from '../../shared/records';
import { displayPhoneNumber } from '../../shared/phoneNumber';
import {
  assetHref, choices, parseAssignments, parseTrackingGroups, trackingModes,
} from './assetModel';
import type { TrackingGroup, TrackingMode } from './assetModel';

function groupTitle(mode: TrackingMode, group: TrackingGroup): string {
  if (mode === 'matches' && group.key.startsWith('C:')) return 'Coincidencia de código';
  return mode === 'lines' ? displayPhoneNumber(group.title) : group.title;
}

export function TrackingPage({ onExpired }: { onExpired: () => void }) {
  const [mode, setMode] = useState<TrackingMode>('reassignments');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [includeAvailable, setIncludeAvailable] = useState(false);
  const [selected, setSelected] = useState<TrackingGroup | null>(null);
  const result = useResource('/tracking?' + new URLSearchParams({ mode, q: search, page: String(page),
    ...(mode === 'reassignments' ? { includeAvailable: includeAvailable ? '1' : '0' } : {}),
  }), parseTrackingGroups, onExpired);
  return (
    <section className="module-page registry-page">
      <header className="module-heading">
        <div>
          <p className="eyebrow">TRAZABILIDAD</p>
          <h1>Reasignaciones y duplicados</h1>
          <p>Consulta qué equipos ha tenido cada persona y cuándo cambió la asignación.</p>
        </div>
      </header>
      <div className="registry-tabs" aria-label="Consulta de trazabilidad">
        {choices(trackingModes).map((key) => (
          <button key={key} aria-pressed={mode === key} onClick={() => { setMode(key); setPage(1); }}>
            {trackingModes[key].label}
          </button>
        ))}
      </div>
      <p className="registry-caption">{trackingModes[mode].caption}</p>
      <section className="data-panel" aria-busy={result.loading}>
        <form className="list-toolbar" onSubmit={(event) => {
          event.preventDefault(); setPage(1); setSearch(query.trim());
        }}>
          <label className="registry-search">
            <Search size={17} aria-hidden="true" />
            <input className="form-input" type="search" aria-label="Buscar en trazabilidad" placeholder="Buscar por persona, modelo o serie"
              value={query} maxLength={100} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <button className="secondary-button">Buscar</button>
          {mode === 'reassignments' && <label className="checkbox-field">
            <input type="checkbox" checked={includeAvailable} onChange={(event) => {
              setIncludeAvailable(event.target.checked); setPage(1);
            }} /> Incluir equipos disponibles en el historial
          </label>}
        </form>
        {result.error && <div className="message error" role="alert">{result.error}</div>}
        {result.data?.items.length && !result.loading ? (
          <div className="table-scroll">
            <table className="records-table registry-table">
              <thead><tr><th scope="col">Registro</th><th scope="col">Detalle</th><th scope="col">{trackingModes[mode].count}</th><th scope="col">Primer registro</th><th scope="col">Último registro</th></tr></thead>
              <tbody>
                {result.data.items.map((group) => (
                  <tr key={group.key}>
                    <td><button className="text-button" onClick={() => setSelected(group)}>{groupTitle(mode, group)}<ArrowUpRight size={15} /></button></td>
                    <td>{group.detail}</td><td>{group.count}</td>
                    <td>{formatDate(group.from)}</td><td>{formatDate(group.latest)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : !result.error && <EmptyState loading={result.loading} hint="Cambia de filtro o busca otro registro." />}
        {result.data && <PageFooter {...result.data} loading={result.loading} onPage={setPage} />}
      </section>
      {selected && (
        <RecordDialog title={groupTitle(mode, selected)} subtitle={selected.detail} onClose={() => setSelected(null)} wide>
          <AssignmentHistory mode={mode} groupKey={selected.key} onExpired={onExpired} linkAssets />
        </RecordDialog>
      )}
    </section>
  );
}

export function AssignmentHistory({ mode, groupKey, onExpired, linkAssets = false }: {
  mode: TrackingMode;
  groupKey: string;
  onExpired: () => void;
  linkAssets?: boolean;
}) {
  const [page, setPage] = useState(1);
  const result = useResource('/tracking/detail?' + new URLSearchParams({ mode, key: groupKey, page: String(page) }), parseAssignments, onExpired);
  const withCustodian = mode !== 'lines';
  const isMatch = mode === 'matches';
  if (result.error) return <div className="message error" role="alert">{result.error}</div>;
  if (result.loading || !result.data?.items.length)
    return <EmptyState loading={result.loading} hint="No hay asignaciones para esta consulta." />;
  return (
    <>
      <ul className="registry-events">
        {result.data.items.map((item) => (
          <li key={item.id}>
            <div className="registry-event-heading">
              <strong>{withCustodian && item.responsible ? item.responsible : item.model}</strong>
              {!isMatch && <span className="registry-badge">{item.until ? 'Cerrada' : 'Vigente'}</span>}
            </div>
            {linkAssets ? <a className="text-button" href={assetHref({ kind: 'equipo', id: item.equipmentId })}>{item.model}<ArrowUpRight size={15} /></a> :
              <p>{item.model}</p>}
            <dl className="registry-facts">
              <div><dt>{isMatch ? 'Registro' : 'Desde'}</dt><dd>{formatDate(item.from)}</dd></div>
              {!isMatch && <div><dt>Hasta</dt><dd>{item.until ? formatDate(item.until) : 'Vigente'}</dd></div>}
              {item.area && <div><dt>Área</dt><dd>{item.area}</dd></div>}
              {item.location && <div><dt>Ubicación</dt><dd>{item.location}</dd></div>}
              {item.deliveredBy && <div><dt>Entregó</dt><dd>{item.deliveredBy}</dd></div>}
              {item.closedBy && <div><dt>Cerró</dt><dd>{item.closedBy}</dd></div>}
            </dl>
          </li>
        ))}
      </ul>
      <PageFooter {...result.data} loading={result.loading} onPage={setPage} />
    </>
  );
}
