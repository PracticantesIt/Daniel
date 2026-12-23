import { useRef, useState } from 'react';
import { Copy, Download, Link2, Mail, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { hostingMailNotice, mailIssueMessage, parseConfirmationLink, parseCustodyConfirmations } from '../../shared/custodyConfirmation';
import type { CustodyConfirmations } from '../../shared/custodyConfirmation';
import { equipmentFolio } from '../../shared/inventoryDatabase';
import { formatDate } from '../../shared/records';
import { EmptyState, RecordDialog, useResource } from '../../shared/RecordsUI';
import { errorMessage, object, text } from '../../shared/types';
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
  const [emailDraft,setEmailDraft] = useState<{ assignmentId:EntityId; address:string } | null>(null);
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
  async function sendEmail(assignmentId:EntityId, email:string|null) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const resultMail = object(await api(path+'/email',{method:'POST',csrf:session.csrfToken,body:{assignmentId,email}}));
      setNotice('Enlace enviado a '+text(resultMail.email)+'.'+(resultMail.via==='hosting' ? hostingMailNotice : ''));
      setEmailDraft(null);
    } catch (failure: unknown) { fail(failure); }
    finally { setBusy(false); result.reload(); }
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
  return <RecordDialog title="Firmas del resguardo" subtitle={context ? context.model+' · ID '+equipmentFolio(context.equipmentId) : undefined}
    wide onClose={onClose} busy={busy}>
    <div className="record-body custody-confirmation-details">
      {(error || result.error) && <p className="message error" role="alert">{error || result.error}</p>}
      {notice && <p className="message success" role="status">{notice}</p>}
      {result.loading && !context && <EmptyState loading />}
      {context && <>
        {!context.complete && context.mailReady && <p className="custody-send-guide">
          Envía un enlace a cada responsable. Cuando todos firmen, el documento se guardará en Resguardos firmados.
        </p>}
        <div className="registry-actions">
          <button type="button" className="secondary-button" disabled={busy || result.loading} onClick={result.reload}>
            <RefreshCw size={16} aria-hidden="true" /> Actualizar estado de firmas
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
            {person.email && <p className="custody-email-address">{person.email}</p>}
            {person.sentAt && <p>Último envío por correo el {formatDate(person.sentAt)}</p>}
            {person.confirmedAt ? <p>{formatDate(person.confirmedAt)}</p> :
              person.status==='PENDIENTE' && person.expiresAt ? <p>Vence el {formatDate(person.expiresAt)}</p> : null}
            {person.status!=='CONFIRMADA' && <div className="registry-actions">
              {person.active && context.mailReady && <button type="button" className="primary-button custody-send-button"
                disabled={busy || result.loading} onClick={() => {
                  if (person.email) void sendEmail(person.assignmentId,null);
                  else setEmailDraft({assignmentId:person.assignmentId,address:''});
                }}>
                <Mail size={16} aria-hidden="true" /> Enviar enlace por correo
              </button>}
              {person.active && context.mailReady && person.email && <button type="button" className="text-button"
                disabled={busy} onClick={() => setEmailDraft({assignmentId:person.assignmentId,address:person.email ?? ''})}>
                Cambiar correo
              </button>}
              {person.active && <button type="button" className="secondary-button" disabled={busy || result.loading}
                onClick={() => void send(person.assignmentId,false)}>
                <Link2 size={16} aria-hidden="true" /> {person.status==='PENDIENTE' ? 'Reemplazar enlace' : 'Generar enlace'}
              </button>}
              {person.status==='PENDIENTE' && <button type="button" className="secondary-button" disabled={busy || result.loading}
                onClick={() => void send(person.assignmentId,true)}>Revocar</button>}
            </div>}
            {emailDraft?.assignmentId===person.assignmentId && person.status!=='CONFIRMADA' && <form className="custody-email-form"
              onSubmit={(event) => { event.preventDefault(); void sendEmail(person.assignmentId,emailDraft.address.trim()); }}>
              <label className="field"><span>Correo de {person.name}</span>
                  <input className="form-input" type="email" autoComplete="email" required maxLength={254} value={emailDraft.address} disabled={busy}
                  onChange={(event) => setEmailDraft({assignmentId:person.assignmentId,address:event.target.value})} />
              </label>
              <div className="registry-actions">
                <button type="submit" className="primary-button custody-send-button" disabled={busy}>Guardar correo y enviar</button>
                <button type="button" className="secondary-button" disabled={busy} onClick={() => setEmailDraft(null)}>Cancelar</button>
              </div>
            </form>}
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
        {!context.mailReady && !context.complete && <p className="field-hint">{mailIssueMessage(context.mailIssue)} Mientras tanto, puedes copiar el enlace y compartirlo con la persona.</p>}
      </>}
    </div>
  </RecordDialog>;
}
