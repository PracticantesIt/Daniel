import { useState } from 'react';
import { Download, Eye, RefreshCw, Search, X } from 'lucide-react';
import { EmptyState, PageFooter, RecordDialog, useResource } from '../../shared/RecordsUI';
import {
  downloadCsv,
  formatDate,
  historyDate,
  parseHistoryEvent,
  parseHistoryPage,
} from '../../shared/records';
import type { HistoryRecord, JsonValue } from '../../shared/records';
import type { EntityId, Session } from '../../shared/types';

const labels: Record<string, string> = {
  code: 'Código',
  serial: 'Serial',
  model: 'Modelo',
  brand: 'Marca',
  type: 'Tipo',
  stateName: 'Estado',
  hostname: 'Nombre del equipo',
  responsible: 'Responsable',
  area: 'Área',
  location: 'Ubicación',
  imeis: 'IMEI',
  line: 'Línea',
  notes: 'Observaciones',
  reportedAccessories: 'Equipos adicionales',
  description: 'Descripción',
  name: 'Nombre',
  active: 'Activo',
  title: 'Título',
  content: 'Contenido',
  category: 'Categoría',
  state: 'Estado',
  textOriginal: 'Texto original',
  textoOriginal: 'Texto original',
  fechaOriginal: 'Fecha original',
  cuentaOriginal: 'Cuenta original',
  tipoOriginal: 'Cambio original',
  parentCode: 'Equipo principal',
  value: 'Valor',
  slot: 'Ranura',
  username: 'Usuario',
  email: 'Correo',
  evidence: 'Evidencia',
  folio: 'Folio de RH',
  outcome: 'Resultado',
  concept: 'Concepto',
};
const internal = new Set([
  'version',
  'createdAt',
  'modelId',
  'stateId',
  'responsibleId',
  'areaId',
  'locationId',
  'brandId',
  'parentId',
  'id',
  'slug',
  'archivoSha256',
  'solicitud_id',
]);
const equipmentCodes = new Set(['code', 'codigo', 'codigo_inventario', 'parentCode', 'equipmentCode']);

function AuditValue({ value, hideEquipmentCode }: { value: JsonValue; hideEquipmentCode: boolean }) {
  if (value === null) return <span className="muted-value">Sin datos</span>;
  if (typeof value === 'boolean') return <span>{value ? 'Sí' : 'No'}</span>;
  if (typeof value !== 'object') return <span className="preserve-lines">{String(value)}</span>;
  if (Array.isArray(value))
    return (
      <ul className="audit-list">
        {value.map((item, index) => (
          <li key={index}>
            <AuditValue value={item} hideEquipmentCode={hideEquipmentCode} />
          </li>
        ))}
      </ul>
    );
  return (
    <dl className="audit-values">
      {Object.entries(value)
        .filter(([key]) => !internal.has(key) && !/(?:^id$|_id$|Id$)/.test(key) && (!hideEquipmentCode || !equipmentCodes.has(key)))
        .map(([key, item]) =>
          key === 'sources' || key === 'fields' || key === 'components' ? (
            <div key={key}>
              <details>
                <summary>{key === 'components' ? 'Accesorios' : 'Datos de origen'}</summary>
                <AuditValue value={item} hideEquipmentCode={hideEquipmentCode} />
              </details>
            </div>
          ) : (
            <div key={key}>
              <dt>{labels[key] ?? key.replace(/([a-z])([A-Z])/g, '$1 $2')}</dt>
              <dd>
                <AuditValue value={item} hideEquipmentCode={hideEquipmentCode} />
              </dd>
            </div>
          ),
        )}
    </dl>
  );
}
function EventViewer({
  id,
  onClose,
  onExpired,
}: {
  id: EntityId;
  onClose: () => void;
  onExpired: () => void;
}) {
  const event = useResource('/history/' + id, parseHistoryEvent, onExpired);
  return (
    <RecordDialog title="Detalle del cambio" subtitle={event.data?.action} onClose={onClose} wide>
      <div className="record-body">
        {event.error && (
          <div className="message error" role="alert">
            {event.error}
          </div>
        )}
        {event.loading ? (
          <EmptyState loading />
        ) : (
          event.data && (
            <>
              <div className="event-meta">
                <span>{event.data.actor ?? 'Sistema'}</span>
                <span>{historyDate(event.data)}</span>
                {event.data.equipmentModel && <strong>{event.data.equipmentModel}</strong>}
              </div>
              {event.data.reason && <p className="inline-note">{event.data.reason}</p>}
              {event.data.originalDate && (
                <p className="module-note">
                  Fecha original del programa anterior; su zona horaria no está indicada. Incorporado el{' '}
                  {formatDate(event.data.occurredAt)}.
                </p>
              )}
              <div className="audit-comparison">
                <section>
                  <h3>Antes</h3>
                  <AuditValue value={event.data.before} hideEquipmentCode={event.data.equipmentId !== null} />
                </section>
                <section>
                  <h3>Después</h3>
                  <AuditValue value={event.data.after} hideEquipmentCode={event.data.equipmentId !== null} />
                </section>
              </div>
            </>
          )
        )}
      </div>
    </RecordDialog>
  );
}
export function HistoryPage({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [entity, setEntity] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [equipment, setEquipment] = useState(
    () => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('equipo') ?? '',
  );
  const [selected, setSelected] = useState<EntityId | null>(null);
  const list = useResource(
    '/history?' +
      new URLSearchParams({
        q: query,
        entity,
        from,
        to,
        page: String(page),
        ...(equipment ? { equipmentId: equipment } : {}),
      }),
    parseHistoryPage,
    onExpired,
  );
  function exportPage() {
    if (!list.data) return;
    downloadCsv(
      ['Fecha', 'Cuenta', 'Cambio', 'Equipo', 'Módulo', 'Motivo'],
      list.data.items.map((r: HistoryRecord) => [
        historyDate(r),
        r.actor,
        r.action,
        r.equipmentModel ?? '',
        r.entity,
        r.reason,
      ]),
      'historico-pagina-' + page + '.csv',
    );
  }
  function clearEquipment() {
    setEquipment('');
    setPage(1);
    window.history.replaceState(null, '', '#historico');
  }
  return (
    <section className="module-page">
      <header className="module-heading">
        <div>
          <p className="eyebrow">TRAZABILIDAD</p>
          <h1>Histórico de cambios</h1>
          <p>Consulta quién realizó cada cambio y compara la información anterior y posterior.</p>
        </div>
        <span className="availability-label">Auditoría</span>
      </header>
      {equipment && (
        <div className="filter-chip">
          Histórico del equipo seleccionado
          <button className="text-button" aria-label="Quitar filtro de equipo" onClick={clearEquipment}>
            <X size={15} />
          </button>
        </div>
      )}
      <div className="data-panel">
        <div className="list-toolbar">
          <form
            className="search-form"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(draft.trim());
              setPage(1);
            }}
          >
            <label className="search-input">
              <Search size={18} />
              <input
                aria-label="Buscar cambios"
                placeholder="Equipo, cuenta o texto del cambio"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={120}
              />
            </label>
            <button className="icon-button" aria-label="Buscar">
              <Search size={17} />
            </button>
          </form>
          <label className="state-filter">
            Módulo
            <select
              value={entity}
              onChange={(e) => {
                setEntity(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">Todos</option>
              <option value="equipos">Equipos</option>
              <option value="activos">Ciclo de activos</option>
              <option value="catalogos">Catálogos</option>
              <option value="conocimiento">Conocimiento</option>
              <option value="legacy">Programa anterior</option>
              {session.user.roles.includes('ADMIN') && <option value="usuarios">Cuentas y acceso</option>}
            </select>
          </label>
          <button
            className="icon-button"
            aria-label="Exportar página CSV"
            title="Exportar página CSV"
            disabled={list.loading || !list.data?.items.length}
            onClick={exportPage}
          >
            <Download size={17} />
          </button>
          <button
            className="icon-button"
            aria-label="Recargar histórico"
            onClick={list.reload}
            disabled={list.loading}
          >
            <RefreshCw size={17} />
          </button>
        </div>
        <div className="date-toolbar">
          <label>
            Desde
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label>
            Hasta
            <input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
            />
          </label>
          {(from || to || query || entity !== 'all') && (
            <button
              className="text-button"
              onClick={() => {
                setFrom('');
                setTo('');
                setQuery('');
                setDraft('');
                setEntity('all');
                setPage(1);
              }}
            >
              Limpiar filtros
            </button>
          )}
        </div>
        {list.error && (
          <div className="message error table-error" role="alert">
            {list.error}
          </div>
        )}
        <div className="table-scroll" aria-busy={list.loading}>
          <table className="data-table">
            <caption className="sr-only">Histórico de cambios</caption>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Cuenta</th>
                <th>Cambio</th>
                <th>Equipo</th>
                <th>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {list.loading || !list.data?.items.length ? (
                <tr>
                  <td colSpan={5}>
                    <EmptyState loading={list.loading} hint="Prueba otro periodo o filtro de búsqueda." />
                  </td>
                </tr>
              ) : (
                list.data.items.map((item) => (
                  <tr key={item.id}>
                    <td className="date-cell">
                      {historyDate(item)}
                      {item.originalDate && <span className="cell-secondary">Fecha original</span>}
                    </td>
                    <td>{item.actor ?? 'Sistema'}</td>
                    <td>
                      <span className="event-action">{item.action.replaceAll('_', ' ')}</span>
                      {item.reason && (
                        <span className="cell-secondary cell-ellipsis" title={item.reason}>
                          {item.reason}
                        </span>
                      )}
                    </td>
                    <td>{item.equipmentModel ?? '—'}</td>
                    <td>
                      <button
                        className="edit-button"
                        aria-label={'Ver cambio de ' + (item.equipmentModel ?? item.action)}
                        onClick={() => setSelected(item.id)}
                      >
                        <Eye size={15} />
                        Ver cambio
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PageFooter
          total={list.data?.total ?? 0}
          page={page}
          pageSize={20}
          loading={list.loading}
          onPage={setPage}
        />
      </div>
      <p className="module-note">
        Los eventos de auditoría se conservan y solo permiten consulta. El CSV exporta la página visible.
      </p>
      {selected && <EventViewer id={selected} onClose={() => setSelected(null)} onExpired={onExpired} />}
    </section>
  );
}
