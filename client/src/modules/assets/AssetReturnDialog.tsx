import { useState } from 'react';
import type { FormEvent } from 'react';
import { Printer } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { mexicoToday } from '../../shared/custody';
import { displayPdf, openPdfWindow } from '../../shared/pdf';
import { EmptyState, RecordDialog, useResource } from '../../shared/RecordsUI';
import { errorMessage } from '../../shared/types';
import type { EntityId, Session } from '../../shared/types';
import { EvidenceReference, MovementEvidencePdf } from './AssetEvidence';
import { handoverResults, parseReturnDetail, physicalConditions, verifyReturnIdentity } from './returnModel';
import type { ReturnDetail } from './returnModel';

export function AssetReturnDialog({ assignment, session, onExpired, onClose, onSaved }: {
  assignment: EntityId; session: Session; onExpired: () => void; onClose: () => void; onSaved: () => void;
}) {
  const path = '/assets/assignments/' + assignment + '/return';
  const result = useResource(path, parseReturnDetail, onExpired);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const data = result.data;

  async function save(suffix: string, body: object) {
    const next = parseReturnDetail(await api(path + suffix, { method: 'POST', body, csrf: session.csrfToken }));
    result.setData(next);
    return next;
  }
  function failed(failure: unknown) {
    if (failure instanceof ApiError && failure.status === 401) onExpired();
    else setError(errorMessage(failure));
  }
  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      const identity = verifyReturnIdentity(data, String(form.get('responsibleName')), String(form.get('identifier')));
      await save('', {
        version: data.draft?.version ?? null, identityConfirmed: form.has('identity'),
        ...identity,
        date: form.get('date'), condition: form.get('condition'), accessories: form.get('accessories'),
        damage: form.get('damage'), backup: form.get('backup') || null, completeness: form.get('completeness'),
        handover: {
          reset: data.otherResponsibles > 0 ? 'NO_APLICA' : form.get('reset'),
          credentialChange: data.otherResponsibles > 0 ? 'NO_APLICA' : form.get('credentialChange'),
          documents: form.get('documents'),
          destination: data.otherResponsibles > 0 ? 'COMPARTIDO' : form.get('destination'),
        },
      });
      setEditing(false);
      onSaved();
    } catch (failure: unknown) { failed(failure); }
    finally { setBusy(false); }
  }
  async function print() {
    if (!data?.draft || busy) return;
    let tab: Window | null = null;
    setBusy(true); setError('');
    try {
      tab = openPdfWindow();
      const { renderReturnPdf } = await import('./returnPdf');
      const bytes = await renderReturnPdf(assignment, data.draft);
      await save('/print', { version: data.draft.version });
      displayPdf(tab, bytes);
    } catch (failure: unknown) { tab?.close(); failed(failure); }
    finally { setBusy(false); }
  }
  async function complete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data?.draft || busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      await save('/complete', {
        version: data.draft.version, printed: form.has('printed'),
        deliveredBy: form.get('deliveredBy'), receivedBy: form.get('receivedBy'), evidence: form.get('evidence'),
      });
      onSaved();
    } catch (failure: unknown) { failed(failure); }
    finally { setBusy(false); }
  }
  const draft = data?.draft;
  const closed = !!draft?.movementId;
  const current = !!draft?.checklist.handover && draft.checklist.equipmentVersion === data?.equipmentVersion;
  return (
    <RecordDialog title={closed ? 'Devolución registrada' : 'Devolver equipo'}
      subtitle={data ? data.model + ' · ' + data.responsible : undefined}
      onClose={onClose} busy={busy} wide>
      <div className="record-body">
        {(error || result.error) && <p className="message error" role="alert">{error || result.error}</p>}
        {result.loading && <EmptyState loading />}
        {data && !closed && !data.active && <p className="inline-note">La asignación se cerró. Consulta el historial del equipo.</p>}
        {data && data.otherResponsibles > 0 && (
          <p className="inline-note">Esta devolución cierra solo la asignación de {data.responsible}.
            El equipo continúa asignado a las demás personas responsables.</p>
        )}
        {data?.active && !closed && (
          !draft || !current || editing
            ? <ReturnChecklist key={draft?.version ?? 'new'} data={data} busy={busy} onSubmit={prepare}
                onCancel={current ? () => setEditing(false) : undefined} />
            : <div className="registry-section-heading">
                <h3>Checklist guardado</h3>
                <button type="button" className="text-button" disabled={busy} onClick={() => setEditing(true)}>Editar checklist</button>
              </div>
        )}
        {draft && (closed || (current && data?.active && !editing)) && (
          <section className="return-receipt">
            <div className="registry-section-heading">
              <h3>Comprobante de devolución</h3>
              <button className="secondary-button" type="button" onClick={() => void print()} disabled={busy}>
                <Printer size={16} /> Abrir para imprimir
              </button>
            </div>
            {draft.receipt ? (
              <><dl className="registry-facts">
                <div><dt>Entregó</dt><dd>{draft.receipt.deliveredBy}</dd></div>
                <div><dt>Recibió</dt><dd>{draft.receipt.receivedBy}</dd></div>
                <div><dt>Evidencia firmada</dt><dd><EvidenceReference value={draft.receipt.evidence} /></dd></div>
              </dl>
              {draft.movementId && <MovementEvidencePdf movement={draft.movementId} session={session} onExpired={onExpired} />}
              </>
            ) : draft.printed ? (
              <form className="return-form" onSubmit={complete}>
                <fieldset className="form-grid" disabled={busy}>
                  <label className="checkbox-field form-span">
                    <input type="checkbox" name="printed" required /> Confirmo que se entregaron los documentos indicados y se recabaron las dos firmas en el comprobante impreso para RH.
                  </label>
                  <label className="field"><span>Nombre de quien entrega</span>
                    <input name="deliveredBy" className="form-input" defaultValue={data?.responsible} required maxLength={180} />
                  </label>
                  <label className="field"><span>Nombre de quien recibe</span>
                    <input name="receivedBy" className="form-input" required maxLength={180} />
                  </label>
                  <label className="field form-span"><span>Folio o enlace al comprobante firmado</span>
                    <input name="evidence" className="form-input" required maxLength={500} />
                  </label>
                </fieldset>
                <div className="dialog-actions"><button className="primary-button" disabled={busy}>Registrar recepción</button></div>
              </form>
            ) : <p className="field-hint">Imprime el comprobante desde el visor y recaba ambas firmas.</p>}
          </section>
        )}
      </div>
    </RecordDialog>
  );
}

function ReturnChecklist({ data, busy, onSubmit, onCancel }: {
  data: ReturnDetail; busy: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel?: () => void;
}) {
  const saved = data.draft?.checklist;
  return (
    <form className="return-form" onSubmit={onSubmit}>
      <fieldset className="form-grid" disabled={busy}>
        <label className="checkbox-field form-span">
          <input type="checkbox" name="identity" required /> Verifiqué la identidad de {data.responsible} y la asignación del equipo.
        </label>
        <label className="field"><span>Nombre del responsable verificado</span>
          <input className="form-input" name="responsibleName" defaultValue={saved?.responsible} maxLength={180} required />
        </label>
        <label className="field"><span>{data.identifierLabel === 'Id del equipo' ? 'Modelo' : data.identifierLabel} del equipo recibido</span>
          <input className="form-input" name="identifier" defaultValue={data.identifierLabel === 'Id del equipo' ? (saved ? data.model : '') : saved?.identifier} maxLength={180} required />
          {data.identifierLabel === 'Id del equipo' && <small>Sin serie o IMEI registrado; verifica el modelo y la asignación física.</small>}
        </label>
        <label className="field"><span>Fecha de devolución</span>
          <input className="form-input" name="date" type="date" min="1900-01-01" max={mexicoToday()} defaultValue={saved?.date ?? mexicoToday()} required />
        </label>
        <label className="field"><span>Estado físico</span>
          <select className="form-input" name="condition" aria-label="Estado físico" defaultValue={saved?.condition ?? ''} required>
            <option value="">Selecciona el resultado</option>
            {Object.entries(physicalConditions).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
          </select>
        </label>
        <label className="field"><span>Entrega completa</span>
          <select className="form-input" name="completeness" defaultValue={saved?.completeness ?? ''} required>
            <option value="">Selecciona el resultado</option>
            <option value="COMPLETO">Equipo y accesorios completos</option>
            <option value="INCOMPLETO">Con faltantes</option>
          </select>
        </label>
        <label className="field"><span>Accesorios verificados</span>
          <textarea className="form-input form-textarea" name="accessories" defaultValue={saved?.accessories} maxLength={750} required
            placeholder="Enumera lo que recibiste o indica que el equipo no tenía accesorios." />
        </label>
        <label className="field"><span>Daños o componentes faltantes</span>
          <textarea className="form-input form-textarea" name="damage" defaultValue={saved?.damage} maxLength={750} required
            placeholder="Anota el resultado. Si todo está completo, indícalo aquí." />
        </label>
        <label className="field form-span"><span>Respaldo de información (opcional)</span>
          <input className="form-input" name="backup" defaultValue={saved?.backup ?? ''} maxLength={500} />
        </label>
        {data.otherResponsibles === 0 && <>
          {([
            ['reset', 'Restablecimiento del equipo'],
            ['credentialChange', 'Cambio de contraseña del equipo'],
          ] as const).map(([key, title]) => (
            <label className="field" key={key}><span>{title}</span>
              <select name={key} className="form-input" defaultValue={saved?.handover?.[key] ?? ''} required>
                <option value="">Selecciona el resultado</option>
                {Object.entries(handoverResults).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </select>
            </label>
          ))}
          <label className="field"><span>Destino después de firmar</span>
            <select name="destination" className="form-input" defaultValue={saved?.handover?.destination ?? ''} required>
              <option value="">Selecciona el destino</option>
              <option value="ALMACEN">Almacén · disponible</option>
              <option value="MANTENIMIENTO">Mantenimiento · por revisar</option>
            </select>
          </label>
        </>}
        <label className="field form-span"><span>Documentos entregados para el cierre</span>
          <textarea className="form-input form-textarea" name="documents" maxLength={500} required
            defaultValue={saved?.handover?.documents ?? ''}
            placeholder="Anota qué documentos entregó la persona. Si no aplica, indícalo." />
        </label>
      </fieldset>
      <div className="dialog-actions">
        {onCancel && <button className="secondary-button" type="button" disabled={busy} onClick={onCancel}>Cancelar edición</button>}
        <button className="primary-button" disabled={busy}>Guardar checklist</button>
      </div>
    </form>
  );
}
