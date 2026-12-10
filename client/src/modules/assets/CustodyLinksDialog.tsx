import { useRef, useState } from 'react';
import { Copy, Download, Link2, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { parseConfirmationLink, parseCustodyConfirmations } from '../../shared/custodyConfirmation';
import type { CustodyConfirmations } from '../../shared/custodyConfirmation';
import { equipmentFolio } from '../../shared/inventoryDatabase';
import { formatDate } from '../../shared/records';
import { EmptyState, RecordDialog, useResource } from '../../shared/RecordsUI';
import { errorMessage } from '../../shared/types';
import type { EntityId, Session } from '../../shared/types';

const labels: Record<string,string> = {
  SIN_ENLACE:'Sin enlace', PENDIENTE:'Pendiente', CONFIRMADA:'Confirmado',
  REVOCADA:'Revocado', VENCIDA:'Vencido',
};

export function CustodyLinksDialog({ id, session, onClose, onExpired }: {
  id:EntityId; session:Session; onClose:()=>void; onExpired:()=>void;
}) {
  const path = '/assets/custody/'+id+'/confirmations';
  const result = useResource(path,parseCustodyConfirmations,onExpired);
  const [issued,setIssued] = useState<{ assignmentId:EntityId; url:string } | null>(null);
  const [notice,setNotice] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const linkInput = useRef<HTMLInputElement>(null);

  function fail(failure: unknown) {
    if (failure instanceof ApiError && failure.status === 401) onExpired();
    else setError(errorMessage(failure));
  }
  async function send(assignmentId:EntityId, revoke:boolean) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await api(path+(revoke ? '/revoke' : ''),{method:'POST',csrf:session.csrfToken,body:{assignmentId}});
      if (revoke) {
        if (issued?.assignmentId===assignmentId) setIssued(null);
        setNotice('Enlace revocado.');
      } else {
        setIssued({assignmentId,url:parseConfirmationLink(response)});
        setNotice('Enlace disponible para copiar.');
      }
      result.reload();
    } catch (failure: unknown) { fail(failure); }
    finally { setBusy(false); }
  }
  async function copy(url:string) {
    try { await navigator.clipboard.writeText(url); setNotice('Enlace copiado.'); }
    catch { linkInput.current?.select(); setNotice('El enlace está seleccionado para copiarlo.'); }
  }
  async function download(context:CustodyConfirmations) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const { downloadCustodyConfirmation } = await import('./custodyConfirmationPdf');
      await downloadCustodyConfirmation(context);
    } catch (failure: unknown) { fail(failure); }
    finally { setBusy(false); }
  }

  const context = result.data;
  return <RecordDialog title="Confirmación por enlace" subtitle={context ? context.model+' · ID '+equipmentFolio(context.equipmentId) : undefined}
    wide onClose={onClose} busy={busy}>
    <div className="record-body custody-confirmation-details">
      {(error || result.error) && <p className="message error" role="alert">{error || result.error}</p>}
      {notice && <p className="message success" role="status">{notice}</p>}
      {result.loading && !context && <EmptyState loading />}
      {context && <>
        <div className="registry-actions">
          <button type="button" className="secondary-button" disabled={busy || result.loading} onClick={result.reload}>
            <RefreshCw size={16} aria-hidden="true" /> Actualizar
          </button>
          {context.complete && <button type="button" className="primary-button" disabled={busy} onClick={() => void download(context)}>
            <Download size={16} aria-hidden="true" /> Descargar resguardo con constancia
          </button>}
        </div>
        <ul className="registry-events">
          {context.people.map((person) => <li key={person.assignmentId}>
            <div className="registry-event-heading">
              <strong>{person.name}</strong>
              <span className="registry-badge custody-confirmation-status">{labels[person.status] ?? person.status}</span>
            </div>
            {person.area && <p>{person.area}</p>}
            {person.confirmedAt ? <p>{formatDate(person.confirmedAt)}</p> :
              person.status==='PENDIENTE' && person.expiresAt ? <p>Vence el {formatDate(person.expiresAt)}</p> : null}
            {person.status!=='CONFIRMADA' && <div className="registry-actions">
              {person.active && <button type="button" className="secondary-button" disabled={busy || result.loading}
                onClick={() => void send(person.assignmentId,false)}>
                <Link2 size={16} aria-hidden="true" /> {person.status==='PENDIENTE' ? 'Reemplazar enlace' : 'Generar enlace'}
              </button>}
              {person.status==='PENDIENTE' && <button type="button" className="secondary-button" disabled={busy || result.loading}
                onClick={() => void send(person.assignmentId,true)}>Revocar</button>}
            </div>}
            {issued?.assignmentId===person.assignmentId && person.status!=='CONFIRMADA' && <div className="custody-link-copy">
              <label className="field"><span>Enlace personal de {person.name}</span>
                <input className="form-input" type="text" ref={linkInput} value={issued.url} onFocus={(event) => event.target.select()} readOnly />
              </label>
              <button type="button" className="primary-button" onClick={() => void copy(issued.url)}>
                <Copy size={16} aria-hidden="true" /> Copiar enlace
              </button>
              <small className="field-hint">Comparte el enlace solo con {person.name}. {person.requiresPayroll ? 'Se le pedirá su nómina.' : 'El enlace permite abrir su resguardo.'}</small>
            </div>}
          </li>)}
        </ul>
      </>}
    </div>
  </RecordDialog>;
}
