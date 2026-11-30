import { useState } from 'react';
import { X } from 'lucide-react';
import { EmptyState, RecordDialog, useResource } from '../../shared/RecordsUI';
import { canEdit } from '../../shared/records';
import type { EntityId, Session } from '../../shared/types';
import { EventViewer, HistoryAudit } from '../history/HistoryPage';
import { AssetTraceView } from './AssetAuditViews';
import { MovementList } from './AssetDetailDialog';
import { AssetEvidenceForm } from './AssetEvidence';
import { AssetReturnDialog } from './AssetReturnDialog';
import { parseMovement } from './assetModel';
import type { AssetMovement, AssetRef } from './assetModel';
import type { FollowupPeriod, TraceEntryRef } from './operationalModel';

export function AssetHistory({ equipment, period, missingEvidence, revision, session, onExpired, onOpen, onClearEquipment, onChanged }: {
  equipment: EntityId | null; period: FollowupPeriod; missingEvidence: boolean; revision: number;
  session: Session; onExpired: () => void; onOpen: (ref: AssetRef) => void; onClearEquipment: () => void; onChanged: () => void;
}) {
  const [audit, setAudit] = useState(false);
  const [entry, setEntry] = useState<TraceEntryRef | null>(null);
  return (
    <>
      <div className="registry-tabs" aria-label="Vistas del histórico">
        <button aria-pressed={!audit} onClick={() => setAudit(false)}>Movimientos y cambios</button>
        <button aria-pressed={audit} onClick={() => setAudit(true)}>Auditoría del sistema</button>
      </div>
      {equipment && <div className="filter-chip">
        Histórico del equipo seleccionado
        <button className="text-button" aria-label="Quitar filtro de equipo" onClick={onClearEquipment}><X size={15} /></button>
      </div>}
      {audit
        ? <HistoryAudit key={equipment ?? 'all'} equipment={equipment} session={session} onExpired={onExpired} />
        : <AssetTraceView equipment={equipment} initialPeriod={period} missingEvidence={missingEvidence} revision={revision}
            onExpired={onExpired} onOpen={onOpen} onDetails={setEntry} />}
      {entry?.source === 'auditoria' && <EventViewer id={entry.id} onExpired={onExpired} onClose={() => setEntry(null)} />}
      {entry?.source === 'movimiento' && <MovementViewer key={entry.id} id={entry.id} session={session}
        onExpired={onExpired} onClose={() => setEntry(null)}
        onOpen={(asset) => { setEntry(null); onOpen(asset); }} onChanged={onChanged} />}
    </>
  );
}

function MovementViewer({ id, session, onExpired, onClose, onOpen, onChanged }: {
  id: EntityId; session: Session; onExpired: () => void; onClose: () => void;
  onOpen: (ref: AssetRef) => void; onChanged: () => void;
}) {
  const result = useResource('/assets/movements/' + id, parseMovement, onExpired);
  const [evidence, setEvidence] = useState<AssetMovement | null>(null);
  const [receipt, setReceipt] = useState<EntityId | null>(null);
  const writer = canEdit(session.user.roles);
  return (
    <>
      <RecordDialog title="Detalle del movimiento" subtitle={result.data?.name} onClose={onClose} wide>
        <div className="record-body">
          {result.error && <p className="message error" role="alert">{result.error}</p>}
          {result.loading && <EmptyState loading />}
          {!result.loading && result.data && <MovementList items={[result.data]} onOpen={onOpen}
            onEvidence={writer ? setEvidence : undefined} onReturn={writer ? setReceipt : undefined} />}
        </div>
      </RecordDialog>
      {evidence && <AssetEvidenceForm item={evidence} session={session} onExpired={onExpired}
        onClose={() => setEvidence(null)} onSaved={() => { setEvidence(null); result.reload(); onChanged(); }} />}
      {receipt && <AssetReturnDialog assignment={receipt} session={session} onExpired={onExpired}
        onClose={() => setReceipt(null)} onSaved={() => { result.reload(); onChanged(); }} />}
    </>
  );
}
