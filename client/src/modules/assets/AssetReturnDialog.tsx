import { useState } from 'react';
import type { FormEvent } from 'react';
import { CircleAlert, CircleCheck, Clock, Download, Link2, Printer, Tag, Upload } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { mexicoToday } from '../../shared/custody';
import { ChecklistSkeleton } from '../../shared/ChecklistSkeleton';
import { openPdfWindow, showOrDownloadPdf } from '../../shared/pdf';
import { PersonChoiceField } from '../../shared/PersonChoiceField';
import { parseEquipmentOptions } from '../../shared/records';
import { responsiblePickerChoices } from '../../shared/responsibles';
import type { Choice } from '../../shared/catalogChoices';
import { RecordDialog, useResource } from '../../shared/RecordsUI';
import { errorMessage } from '../../shared/types';
import type { EntityId, Session } from '../../shared/types';
import { DeliveryLabelDialog } from '../equipment/DeliveryLabelDialog';
import { EvidenceReference, MovementEvidencePdf } from './AssetEvidence';
import { ReturnSignaturePanel } from './ReturnSignaturePanel';
import { issueReturnSignature } from './returnSignature';
import type { IssuedReturnSignature } from './returnSignature';
import { checklistInput, handoverResults, parseReturnDetail, physicalConditions } from './returnModel';
import type { ReturnDetail, ReturnDraft } from './returnModel';
import './checklists.css';

export function AssetReturnDialog({ assignment, session, onExpired, onClose, onSaved }: {
  assignment: EntityId; session: Session; onExpired: () => void; onClose: () => void; onSaved: () => void;
}) {
  const path = '/assets/assignments/' + assignment + '/return';
  const result = useResource(path, parseReturnDetail, onExpired);
  const options = useResource('/equipment/options', parseEquipmentOptions, onExpired);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [signedFile, setSignedFile] = useState<File | null>(null);
  const [issued, setIssued] = useState<IssuedReturnSignature | null>(null);
  const [showLabel, setShowLabel] = useState(false);
  const data = result.data;
  const people = responsiblePickerChoices(options.data?.responsibles ?? []);
  if (data && !people.some(({ id }) => id === data.responsibleId)) {
    people.unshift({ id: data.responsibleId, name: data.responsible });
  }

  async function save(suffix: string, body: object) {
    const next = parseReturnDetail(await api(path + suffix, { method: 'POST', body, csrf: session.csrfToken }));
    result.setData(next);
    return next;
  }
  function failed(failure: unknown) {
    if (failure instanceof ApiError && failure.status === 401) onExpired();
    else if (failure instanceof ApiError && failure.status === 409) {
      // El registro cambió en otra sesión: vuelve a leer la versión vigente para no reintentar con datos viejos.
      result.reload();
      setError(errorMessage(failure) + ' Se actualizaron los datos; revisa y vuelve a intentarlo.');
    } else setError(errorMessage(failure));
  }
  function reservePdfTab() {
    try { return openPdfWindow(); }
    catch { return null; }
  }
  async function issueAct(draft: ReturnDraft, tab: Window | null, forSignature: boolean) {
    const { renderReturnPdf } = await import('./returnPdf');
    const bytes = await renderReturnPdf(assignment,draft,forSignature);
    const printable = await save('/print',{ version:draft.version });
    if (forSignature) setIssued(await issueReturnSignature([printable],bytes,session.csrfToken));
    else showOrDownloadPdf(bytes,'acta-devolucion.pdf',tab);
  }
  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || busy) return;
    const form = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const action = submitter instanceof HTMLButtonElement ? submitter.value : '';
    setBusy(true); setError('');
    try {
      const selected = form.get('responsibleSelection');
      if (selected && selected !== data.responsibleId) {
        throw new Error('Selecciona en la lista a la persona asignada al equipo.');
      }
      const input = checklistInput(data,form);
      const saved = await save('',input);
      setIssued(null);
      setEditing(false);
      setSignedFile(null);
      onSaved();
      if ((action==='generate' || action==='signature') && saved.draft) await issueAct(saved.draft,null,action==='signature');
    } catch (failure: unknown) { failed(failure); }
    finally { setBusy(false); }
  }
  async function generateAct(action: 'download'|'preview'|'signature') {
    if (!data?.draft || busy) return;
    const tab = action==='preview' ? reservePdfTab() : null;
    setBusy(true); setError('');
    try {
      await issueAct(data.draft,tab,action==='signature');
    } catch (failure: unknown) { tab?.close(); failed(failure); }
    finally { setBusy(false); }
  }
  async function complete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data?.draft || busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      const { version } = data.draft;
      const deliveredBy = String(form.get('deliveredBy') ?? '');
      const receivedBy = String(form.get('receivedBy') ?? '');
      if (signedFile) {
        if (signedFile.size > 8 * 1024 * 1024) throw new Error('El PDF supera 8 MB.');
        const closure = new FormData();
        closure.set('version',version);
        closure.set('printed',form.has('printed') ? '1' : '0');
        closure.set('deliveredBy',deliveredBy);
        closure.set('receivedBy',receivedBy);
        closure.set('pdf',signedFile);
        await save('/complete',closure);
        setSignedFile(null);
      } else {
        await save('/complete',{ version, printed: form.has('printed'), deliveredBy, receivedBy, evidence: form.get('evidence') });
      }
      onSaved();
    } catch (failure: unknown) { failed(failure); }
    finally { setBusy(false); }
  }
  const draft = data?.draft;
  const closed = !!draft?.movementId;
  const current = !!draft?.checklist.handover && draft.checklist.equipmentVersion === data?.equipmentVersion;
  const issue = draft?.checklist.condition === 'DANADO' || draft?.checklist.completeness === 'INCOMPLETO';
  return <>
    <RecordDialog title={closed ? 'Devolución registrada' : 'Devolver equipo'}
      subtitle={data ? data.model + ' · ' + data.responsible : undefined}
      onClose={onClose} busy={busy} wide>
      <div className="record-body">
        {(error || result.error) && <p className="message error" role="alert">{error || result.error}</p>}
        {result.loading && !data && <ChecklistSkeleton progress />}
        {data && !closed && !data.active && <p className="inline-note">La asignación se cerró. Consulta el historial del equipo.</p>}
        {data && data.otherResponsibles > 0 && (
          <p className="inline-note">Esta devolución cierra solo la asignación de {data.responsible}.
            El equipo continúa asignado a las demás personas responsables.</p>
        )}
        {data && (data.active || closed) && (
          <ol className="return-progress" aria-label="Progreso de la devolución">
            <li><span>Checklist</span><CheckStatus status={closed || current ? (issue ? 'issue' : 'done') : 'pending'} /></li>
            <li><span>Acta de devolución</span><CheckStatus status={draft?.printed && (current || closed) ? 'done' : 'pending'} /></li>
            <li><span>Recepción y firmas</span><CheckStatus status={closed ? 'done' : 'pending'} /></li>
          </ol>
        )}
        {data?.active && !closed && (
          !draft || !current || editing
            ? <ReturnChecklist key={draft?.version ?? 'new'} data={data} people={people} busy={busy} onSubmit={prepare}
                onCancel={current ? () => setEditing(false) : undefined} />
            : <div className="registry-section-heading">
                <h3>Checklist guardado</h3>
                <button type="button" className="text-button" disabled={busy} onClick={() => setEditing(true)}>Editar checklist</button>
              </div>
        )}
        {draft && (closed || (current && data?.active && !editing)) && (
          <section className="return-receipt">
            <div className="registry-section-heading">
              <h3>Documentos de cierre</h3>
              <div className="registry-actions">
                <button className="primary-button" type="button" onClick={() => void generateAct('download')} disabled={busy}>
                  <Download size={16} aria-hidden="true" /> Descargar acta {closed ? 'PDF' : 'PDF editable'}
                </button>
                <button className="secondary-button" type="button" onClick={() => void generateAct('preview')} disabled={busy}>
                  <Printer size={16} aria-hidden="true" /> Abrir para imprimir
                </button>
              </div>
            </div>
            <ReturnSignaturePanel assignment={assignment} issued={closed ? null : issued} busy={busy} csrf={session.csrfToken} onExpired={onExpired}
              onGenerate={closed ? undefined : () => void generateAct('signature')} />
            {draft.receipt ? (
              <><dl className="registry-facts">
                <div><dt>Entregó</dt><dd>{draft.receipt.deliveredBy}</dd></div>
                <div><dt>Recibió</dt><dd>{draft.receipt.receivedBy}</dd></div>
                <div><dt>Documento de cierre</dt><dd><EvidenceReference value={draft.receipt.evidence} /></dd></div>
              </dl>
              {draft.movementId && <MovementEvidencePdf movement={draft.movementId} session={session} onExpired={onExpired}
                downloadLabel="Descargar acta firmada" />}
              {closed && <button className="secondary-button" type="button" onClick={() => setShowLabel(true)}>
                <Tag size={16} aria-hidden="true" /> Etiqueta de entrega
              </button>}
              </>
            ) : draft.printed ? (
              <form className="return-form" onSubmit={complete}>
                <fieldset className="form-grid" disabled={busy}>
                  <label className="checkbox-field form-span">
                    <input type="checkbox" name="printed" required /> Confirmo la entrega de los documentos indicados y que el acta tiene las dos firmas.
                  </label>
                  <PersonChoiceField name="receivedBy" label="Recibido por" choices={people}
                    initial={draft.checklist.receivedBy ? { name:draft.checklist.receivedBy } : undefined} />
                  <PersonChoiceField name="deliveredBy" label="Entregado por" choices={people}
                    initial={data ? { name: data.responsible, id: data.responsibleId } : undefined} />
                  <label className="field form-span"><span><Upload size={15} aria-hidden="true" /> Acta firmada en PDF (hasta 8 MB)</span>
                    <input className="form-input" type="file" accept=".pdf,application/pdf"
                      onChange={(event) => setSignedFile(event.target.files?.[0] ?? null)} />
                    <small>Guarda o escanea el acta con las firmas y adjúntala aquí.</small>
                  </label>
                  {!signedFile && <label className="field form-span"><span>Folio o enlace al acta firmada, si se archivó por separado</span>
                    <input name="evidence" className="form-input" required maxLength={500} />
                  </label>}
                </fieldset>
                <div className="dialog-actions"><button className="primary-button" disabled={busy}>
                  {signedFile ? 'Guardar acta y cerrar devolución' : 'Registrar recepción'}
                </button></div>
              </form>
            ) : <p className="field-hint">Puedes completar los accesorios, daños y documentos en el PDF antes de firmarlo.
              Para cambiar el resultado o la valuación, edita el checklist y vuelve a generar el acta.</p>}
          </section>
        )}
      </div>
    </RecordDialog>
    {showLabel && data && <DeliveryLabelDialog equipmentId={data.equipmentId} assignmentId={assignment}
      onExpired={onExpired} onClose={() => setShowLabel(false)} />}
  </>;
}

function ReturnChecklist({ data, people, busy, onSubmit, onCancel }: {
  data: ReturnDetail; people: readonly Choice[]; busy: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel?: () => void;
}) {
  return (
    <form className="return-form" onSubmit={onSubmit}>
      <ReturnChecklistFields data={data} people={people} busy={busy} />
      <div className="dialog-actions">
        {onCancel && <button className="secondary-button" type="button" disabled={busy} onClick={onCancel}>Cancelar edición</button>}
        <button className="secondary-button" type="submit" disabled={busy}>Guardar checklist</button>
        <button className="primary-button" type="submit" value="generate" disabled={busy}>
          <Download size={16} aria-hidden="true" /> Guardar y descargar acta PDF
        </button>
        <button className="secondary-button return-signature-button" type="submit" value="signature" disabled={busy}>
          <Link2 size={16} aria-hidden="true" /> Generar enlace para firma
        </button>
      </div>
    </form>
  );
}

export function ReturnChecklistFields({ data, people, busy, prefix = '' }: {
  data: ReturnDetail; people?: readonly Choice[]; busy: boolean; prefix?: string;
}) {
  const saved = data.draft?.checklist;
  const modelOnly = data.identifierLabel === 'Id del equipo';
  const [identifier, setIdentifier] = useState(saved?.identifierLabel === data.identifierLabel ? saved.identifier : '');
  const [completeness, setCompleteness] = useState<string>(saved?.completeness ?? '');
  return (
      <fieldset className="form-grid" disabled={busy}>
        {people && <>
          <label className="checkbox-field form-span">
            <input type="checkbox" name="identity" required /> Verifiqué la identidad de {data.responsible} y {modelOnly ? 'el modelo' : 'el identificador'} del equipo físico.
          </label>
          <PersonChoiceField label="Responsable verificado" name="responsibleName" selectionName="responsibleSelection"
            choices={people} initial={{ name: data.responsible, id: data.responsibleId }} />
          <label className="field"><span>Recibido por (opcional antes de firmar)</span>
            <input className="form-input" name="receivedBy" defaultValue={saved?.receivedBy ?? ''} maxLength={180} />
          </label>
        </>}
        <div className="field">
          <label><span>{modelOnly ? 'Modelo registrado' : data.identifierLabel + ' del equipo recibido'}</span>
            <input className="form-input" name={prefix+'identifier'} value={modelOnly ? data.model : identifier}
              onChange={(event) => setIdentifier(event.target.value)} readOnly={modelOnly} maxLength={100} required={!modelOnly} />
          </label>
          {modelOnly ? <small>Sin serie o IMEI registrado. Confirma que el modelo coincide con el equipo que recibiste.</small> :
            <div className="return-identifiers"><small>Registrado</small>{data.identifiers.map((value) => (
              <button key={value} type="button" className="text-button" onClick={() => setIdentifier(value)}
                aria-label={'Usar identificador registrado ' + value}>{value}</button>
            ))}</div>}
        </div>
        {people && <label className="field"><span>Fecha de devolución</span>
          <input className="form-input" name="date" type="date" min="1900-01-01" max={mexicoToday()} defaultValue={saved?.date ?? mexicoToday()} required />
        </label>}
        <ReturnResultField title="Estado físico" name={prefix+'condition'} options={physicalConditions}
          initial={saved?.condition} flagged="DANADO" />
        <ReturnResultField title="Entrega completa" name={prefix+'completeness'}
          options={{ COMPLETO: 'Equipo y accesorios completos', INCOMPLETO: 'Con faltantes' }}
          initial={saved?.completeness ?? undefined} flagged="INCOMPLETO" onChange={setCompleteness} />
        <label className="field"><span>Accesorios verificados</span>
          <textarea className="form-input form-textarea" name={prefix+'accessories'} defaultValue={saved?.accessories} maxLength={750} required
            placeholder="Enumera lo que recibiste o indica que el equipo no tenía accesorios." />
        </label>
        {completeness === 'INCOMPLETO' && <>
          <label className="field"><span>Importe valuado de los faltantes (opcional)</span>
            <input className="form-input" name={prefix+'missingAmount'} inputMode="decimal" placeholder="Ej. 1250.00"
              pattern="(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,2})?" maxLength={13} defaultValue={saved?.valuation?.amount ?? ''} />
            <small>Si aún no hay una valuación, el acta indicará que está pendiente.</small>
          </label>
          <label className="field"><span>Moneda de la valuación</span>
            <select className="form-input" name={prefix+'missingCurrency'} defaultValue={saved?.valuation?.currency ?? 'MXN'}>
              <option value="MXN">MXN</option><option value="USD">USD</option>
            </select>
          </label>
        </>}
        <label className="field"><span>Daños o componentes faltantes</span>
          <textarea className="form-input form-textarea" name={prefix+'damage'} defaultValue={saved?.damage} maxLength={750} required
            placeholder="Anota el resultado. Si todo está completo, indícalo aquí." />
        </label>
        <label className="field form-span"><span>Respaldo de información (opcional)</span>
          <input className="form-input" name={prefix+'backup'} defaultValue={saved?.backup ?? ''} maxLength={500} />
        </label>
        {data.otherResponsibles === 0 && <>
          {([
            ['review', 'Revisión del equipo'],
            ['reset', 'Restablecimiento del equipo'],
            ['credentialChange', 'Cambio de contraseña del equipo'],
          ] as const).map(([key, title]) => (
            <ReturnResultField key={key} title={title} name={prefix+key} options={handoverResults}
              initial={saved?.handover?.[key]} />
          ))}
          <label className="field"><span>Destino después de firmar</span>
            <select name={prefix+'destination'} className="form-input" defaultValue={saved?.handover?.destination ?? ''} required>
              <option value="">Selecciona el destino</option>
              <option value="ALMACEN">Almacén · disponible</option>
              <option value="MANTENIMIENTO">Mantenimiento · por revisar</option>
            </select>
          </label>
        </>}
        <label className="field form-span"><span>Otros documentos de cierre (opcional)</span>
          <textarea className="form-input form-textarea" name={prefix+'documents'} maxLength={500}
            defaultValue={saved?.handover?.documents ?? ''}
            placeholder="Anota los documentos que acompañan al acta." />
        </label>
      </fieldset>
  );
}

function CheckStatus({ status }: { status: 'done' | 'pending' | 'issue' | 'skipped' }) {
  const figure = {
    done: { Icon: CircleCheck, label: 'Realizado' },
    pending: { Icon: Clock, label: 'Pendiente' },
    issue: { Icon: CircleAlert, label: 'Con incidencia' },
    skipped: { Icon: CircleCheck, label: 'No aplica' },
  }[status];
  return <span className="check-status" data-status={status}><figure.Icon size={14} aria-hidden="true" />{figure.label}</span>;
}

function ReturnResultField({ title, name, options, initial = '', flagged, onChange }: {
  title: string;
  name: string;
  options: Readonly<Record<string, string>>;
  initial?: string;
  flagged?: string;
  onChange?: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const status = value && value === flagged ? 'issue'
    : !value || value === 'PENDIENTE' ? 'pending'
    : value === 'NO_APLICA' ? 'skipped' : 'done';
  return (
    <label className="field">
      <span className="return-field-caption"><span>{title}</span><CheckStatus status={status} /></span>
      <select className="form-input" name={name} aria-label={title} value={value} required
        onChange={(event) => { setValue(event.target.value); onChange?.(event.target.value); }}>
        <option value="">Selecciona el resultado</option>
        {Object.entries(options).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
  );
}
