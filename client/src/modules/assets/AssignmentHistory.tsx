import { useState } from 'react';
import { EmptyState, PageFooter, useResource } from '../../shared/RecordsUI';
import { formatDate } from '../../shared/records';
import type { EntityId } from '../../shared/types';
import { parseAssignments } from './assetModel';

export function AssignmentHistory({ equipmentId, onExpired }: { equipmentId: EntityId; onExpired: () => void }) {
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ mode: 'reassignments', key: equipmentId, page: String(page) });
  const result = useResource('/tracking/detail?' + query, parseAssignments, onExpired);
  if (result.error) return <div className="message error" role="alert">{result.error}</div>;
  if (result.loading || !result.data?.items.length)
    return <EmptyState loading={result.loading} hint="No hay asignaciones para esta consulta." />;

  return (
    <>
      <ul className="registry-events">
        {result.data.items.map((item) => (
          <li key={item.id}>
            <div className="registry-event-heading">
              <strong>{item.responsible || item.model}</strong>
              <span className="registry-badge">{item.until ? 'Cerrada' : 'Vigente'}</span>
            </div>
            <p>{item.model}</p>
            <dl className="registry-facts">
              <div><dt>Desde</dt><dd>{formatDate(item.from)}</dd></div>
              <div><dt>Hasta</dt><dd>{item.until ? formatDate(item.until) : 'Vigente'}</dd></div>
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
