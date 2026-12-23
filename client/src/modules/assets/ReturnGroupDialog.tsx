import { useState } from 'react';
import type { FormEvent } from 'react';
import { Archive, Download, Link2, Printer, Tag } from 'lucide-react';
import { api, ApiError, apiPath } from '../../shared/api';
import { ChecklistSkeleton } from '../../shared/ChecklistSkeleton';
import { LinkButton } from '../../shared/LinkButton';
import { mexicoToday } from '../../shared/custody';
import { openPdfWindow, showOrDownloadPdf } from '../../shared/pdf';
import { RecordDialog, useResource } from '../../shared/RecordsUI';
import { errorMessage } from '../../shared/types';
import type { EntityId, Session } from '../../shared/types';
import { DeliveryLabelDialog } from '../equipment/DeliveryLabelDialog';
import { SecureDisposalDialog } from '../equipment/SecureDisposalDialog';
import { ReturnChecklistFields } from './AssetReturnDialog';
import { ReturnSignaturePanel } from './ReturnSignaturePanel';
import { issueReturnSignature } from './returnSignature';
import type { IssuedReturnSignature } from './returnSignature';
import { checklistInput, parseReturnGroup, parseReturnGroupItems } from './returnModel';
import type { ReturnDetail } from './returnModel';
import './returnGroup.css';

interface ReturnGroupProps {
  person: EntityId;
  initialAssignment?: EntityId;
  session: Session;
  onExpired: () => void;
  onClose: () => void;
  onSaved: () => void;
}

export function ReturnActDialog({ name, people, onClose, ...props }: Omit<ReturnGroupProps,'person'|'initialAssignment'> & {
  name: string;
  people: readonly { id: EntityId; assignmentId: EntityId; name: string }[];
}) {
  const [person, choose] = useState(() => people.length === 1 ? people[0] : undefined);
  if (person) return <ReturnGroupDialog person={person.id} initialAssignment={person.assignmentId} onClose={onClose} {...props} />;
  return (
    <RecordDialog title="Generar acta de devolución" subtitle={name} onClose={onClose}>
      <div className="record-body">
        <p>Selecciona a la persona que entrega el equipo.</p>
        <div className="registry-actions">
          {people.map((item) => <button key={item.assignmentId} type="button" className="secondary-button"
            onClick={() => choose(item)}>{item.name}</button>)}
        </div>
      </div>
    </RecordDialog>
  );
}

export function ReturnGroupDialog(props: ReturnGroupProps) {
  const path = '/assets/responsibles/' + props.person + '/returns';
  const group = useResource(path,parseReturnGroup,props.onExpired);
  if (group.data) return <ReturnGroupForm {...props} path={path} name={group.data.name} equipment={group.data.items}
    onRefresh={group.reload} />;
  return (
    <RecordDialog title="Devolución de equipos" onClose={props.onClose} wide>
      <div className="record-body">
        {group.loading ? <ChecklistSkeleton /> : <p className="message error" role="alert">{group.error}</p>}
      </div>
    </RecordDialog>
  );
}

function ReturnGroupForm({ name, equipment: loadedEquipment, path, initialAssignment, session, onExpired, onClose, onSaved, onRefresh }: ReturnGroupProps & {
  name: string;
  equipment: ReturnDetail[];
  path: string;
  onRefresh: () => void;
}) {
  const [workingEquipment, setWorkingEquipment] = useState<Record<string, ReturnDetail>>({});
  const equipment = loadedEquipment.map((item) => workingEquipment[item.assignmentId] ?? item);
  const initial = equipment.find((item) => item.assignmentId === initialAssignment);
  const savedSet = initial?.draft?.checklist.group ?? equipment.find((item) => item.draft?.checklist.group)?.draft?.checklist.group;
  const [selected, setSelected] = useState<EntityId[]>(() => savedSet ?? (initial ? [initial.assignmentId] : []));
  const [items, setItems] = useState<ReturnDetail[] | null>(null);
  const [issued, setIssued] = useState<IssuedReturnSignature | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [retiring, setRetiring] = useState<ReturnDetail | null>(null);
  const [label, setLabel] = useState<ReturnDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const activeSelection = equipment.filter(({ assignmentId }) => selected.includes(assignmentId));
  const included = items ?? activeSelection;
  const closed = items?.[0]?.draft?.movementId;
  const savedMembership = activeSelection.find(({draft}) => draft?.checklist.group)?.draft?.checklist.group;
  const membershipMismatch = !!savedMembership && (savedMembership.length !== activeSelection.length
    || !savedMembership.every((id) => activeSelection.some((item) => item.assignmentId===id)));
  const sameGroup = activeSelection.length > 0 && activeSelection.every(({draft,equipmentVersion}) =>
    draft?.checklist.group?.length === activeSelection.length
    && draft.checklist.group.every((id) => selected.includes(id))
    && draft.checklist.equipmentVersion === equipmentVersion);
  function fail(value: unknown) {
    if (value instanceof ApiError && value.status === 401) onExpired();
    else if (value instanceof ApiError && value.status === 409) {
      // Otra persona cambió el equipo o el checklist: descarta las copias locales y vuelve a leer el estado vigente.
      setWorkingEquipment({});
      onRefresh();
      setError(errorMessage(value) + ' Se actualizaron los datos; revisa y vuelve a intentarlo.');
    } else setError(errorMessage(value));
  }
  async function send(suffix: string, body: object) {
    return parseReturnGroupItems(await api(path + suffix,{ method:'POST',csrf:session.csrfToken,body }));
  }
  function remember(records: ReturnDetail[]) {
    setWorkingEquipment((current) => {
      const updated = { ...current };
      for (const item of records) updated[item.assignmentId] = item;
      return updated;
    });
  }
  function versions(records: ReturnDetail[]) {
    return records.map(({assignmentId,draft}) => ({assignmentId,version:draft?.version}));
  }
  async function issue(records: ReturnDetail[], tab: Window | null, forSignature: boolean) {
    const drafts = records.flatMap(({draft}) => draft ? [draft] : []);
    if (!drafts.length || drafts.length !== records.length) throw new Error('Guarda el checklist de todos los equipos.');
    const { renderReturnAct } = await import('./returnPdf');
    const bytes = await renderReturnAct(drafts,forSignature);
    const printable = await send('/print',{ items:versions(records) });
    remember(printable);
    setItems(printable);
    if (forSignature) setIssued(await issueReturnSignature(printable,bytes,session.csrfToken));
    else showOrDownloadPdf(bytes,'acta-conjunta-de-devolucion.pdf',tab);
  }
  async function generate(action: 'download'|'preview'|'signature', event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy || !included.length) return;
    const form = event ? new FormData(event.currentTarget) : null;
    let tab: Window | null = null;
    setBusy(true); setError('');
    try {
      const input = form ? included.map((item) => {
        try { return { assignmentId:item.assignmentId,...checklistInput(item,form,item.assignmentId+'-',String(form.get('date') ?? '')) }; }
        catch (failure: unknown) { throw new Error(item.model+' · '+errorMessage(failure)); }
      }) : null;
      if (action==='preview') {
        try { tab = openPdfWindow(); } catch { /* Descarga el PDF si el navegador bloquea la pestaña. */ }
      }
      const saved = input ? await send('',{ items:input }) : included;
      if (input) setIssued(null);
      remember(saved);
      setItems(saved);
      await issue(saved,tab,action==='signature');
    } catch (failure: unknown) { tab?.close(); fail(failure); }
    finally { setBusy(false); }
  }
  async function complete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !file || !items) return;
    setBusy(true); setError('');
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error('El PDF supera 8 MB.');
      const form = new FormData(event.currentTarget);
      form.set('items',JSON.stringify(versions(items)));
      form.set('deliveredBy',name);
      form.set('pdf',file);
      setItems(await send('/complete',form));
      setFile(null);
      onSaved();
    } catch (failure: unknown) { fail(failure); }
    finally { setBusy(false); }
  }
  async function editSelection() {
    if (!savedMembership || busy) return;
    setBusy(true); setError('');
    try {
      remember(await send('/reset',{items:savedMembership.map((assignmentId) => ({assignmentId}))}));
      setSelected(activeSelection.map(({assignmentId})=>assignmentId));
      onRefresh();
    } catch (failure: unknown) { fail(failure); }
    finally { setBusy(false); }
  }

  return (
    <>
      <RecordDialog title={closed ? 'Devolución conjunta registrada' : 'Devolución de equipos'} subtitle={name} onClose={onClose} busy={busy} wide>
        <div className="record-body">
          {error && <p className="message error" role="alert">{error}</p>}
          {!closed && <>
            {!items && equipment.length > 1 && !equipment.some((item) => item.draft?.checklist.group) && (
              <div className="registry-section-heading">
                <h3>Equipos asignados</h3>
                <button className="text-button" type="button" disabled={busy}
                  onClick={() => setSelected(activeSelection.length === equipment.length ? [] : equipment.map(({assignmentId}) => assignmentId))}>
                  {activeSelection.length === equipment.length ? 'Quitar selección' : 'Seleccionar todos'}
                </button>
              </div>
            )}
            {!items && <div className="table-scroll">
              <table className="records-table return-group-table">
                <thead><tr><th scope="col">Devolver</th><th scope="col">Equipo</th><th scope="col">Área</th><th scope="col">Acciones</th></tr></thead>
                <tbody>{equipment.map((item) => (
                  <tr key={item.assignmentId}>
                    <td><input type="checkbox" checked={selected.includes(item.assignmentId)} disabled={busy}
                      aria-label={'Seleccionar ' + item.model + (item.identifierLabel === 'Id del equipo' ? '' : ' ' + item.identifiers.join(', '))}
                      onChange={(event) => {
                        const ids = item.draft?.checklist.group ?? [item.assignmentId];
                        const group = item.draft?.checklist.group;
                        setSelected(event.target.checked ? (group ?? [...new Set([...selected,...ids])])
                          : selected.filter(id => !ids.includes(id)));
                      }} /></td>
                    <td><strong>{item.model}</strong><small>{item.identifierLabel === 'Id del equipo' ? 'Sin serie o IMEI' : item.identifiers.join(' · ')}</small></td>
                    <td>{item.area}</td>
                    <td><button type="button" className="text-button" disabled={busy || Boolean(item.draft?.checklist.group)}
                      onClick={() => setRetiring(item)}><Archive size={15} /> Baja segura</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>}
            {!items && savedMembership && <div className="registry-actions">
              <button className="text-button" type="button" disabled={busy} onClick={() => void editSelection()}>Cambiar equipos del acta guardada</button>
                  {membershipMismatch && <p className="field-hint">Para continuar con otra selección, cambia los equipos del acta guardada.</p>}
            </div>}
            {!equipment.length && !items && <p>Esta persona ya no tiene equipos asignados.</p>}
            {!items && included.length > 0 && <form className="return-form" onSubmit={(event) => {
              const button = (event.nativeEvent as SubmitEvent).submitter;
              void generate(button instanceof HTMLButtonElement && button.value==='signature' ? 'signature' : 'download',event);
            }}>
              <div className="return-group-controls">
                <label className="field"><span>Fecha de devolución</span>
                  <input className="form-input" name="date" type="date" required min="1900-01-01" max={mexicoToday()}
                    key={included[0]?.assignmentId} defaultValue={included[0]?.draft?.checklist.date ?? mexicoToday()} />
                </label>
                <label className="field"><span>Recibido por (opcional antes de firmar)</span>
                  <input className="form-input" name="receivedBy" key={included[0]?.assignmentId}
                    defaultValue={included[0]?.draft?.checklist.receivedBy ?? ''} maxLength={180} />
                </label>
                <label className="checkbox-field">
                  <input type="checkbox" name="groupIdentity" required /> Verifiqué la identidad y los equipos seleccionados.
                </label>
              </div>
              {included.map((item) => <section className="return-group-checklist" key={item.assignmentId}>
                <h3>{item.model}</h3>
                {item.otherResponsibles > 0 && <p className="field-hint">La custodia de las otras personas continúa vigente.</p>}
                <ReturnChecklistFields data={item} busy={busy} prefix={item.assignmentId+'-'} />
              </section>)}
              <div className="dialog-actions">
                {sameGroup && <button type="button" className="secondary-button" disabled={busy} onClick={() => void generate('download')}>
                  Descargar acta guardada
                </button>}
                <button type="submit" className="primary-button" disabled={busy || membershipMismatch}>
                  <Download size={16} aria-hidden="true" /> Guardar y descargar acta PDF ({included.length})
                </button>
                <button type="submit" value="signature" className="secondary-button return-signature-button" disabled={busy || membershipMismatch}>
                  <Link2 size={16} aria-hidden="true" /> Generar enlace para firma
                </button>
              </div>
            </form>}
            {items && <>
              <div className="registry-section-heading">
                <h3>{items.length} {items.length === 1 ? 'equipo en el acta' : 'equipos en el acta'}</h3>
                <div className="registry-actions">
                  <button type="button" className="primary-button" disabled={busy} onClick={() => void generate('download')}>
                    <Download size={16} aria-hidden="true" /> Descargar acta PDF editable
                  </button>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => void generate('preview')}>
                    <Printer size={16} aria-hidden="true" /> Abrir para imprimir
                  </button>
                </div>
              </div>
              <ul className="return-group-names">{items.map((item) => <li key={item.assignmentId}>{item.model}</li>)}</ul>
              {items[0]?.draft?.printed && <ReturnSignaturePanel key={items[0].assignmentId} assignment={items[0].assignmentId}
                issued={issued} busy={busy} csrf={session.csrfToken} onExpired={onExpired} onGenerate={() => void generate('signature')} />}
              {items.every(({draft}) => draft?.printed) && <form className="return-form" onSubmit={complete}>
                <fieldset className="form-grid" disabled={busy}>
                  <label className="checkbox-field form-span">
                    <input name="printed" type="checkbox" value="1" required /> Confirmo la entrega y las dos firmas del acta.
                  </label>
                  <label className="field"><span>Recibido por</span>
                    <input className="form-input" name="receivedBy" required maxLength={180}
                      defaultValue={items[0]?.draft?.checklist.receivedBy ?? ''} />
                  </label>
                  <label className="field"><span>Entregado por</span><input className="form-input" value={name} readOnly /></label>
                  <label className="field"><span>Acta conjunta firmada en PDF</span>
                    <input className="form-input" type="file" accept="application/pdf,.pdf" required
                      onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                  </label>
                </fieldset>
                <div className="dialog-actions">
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => {
                    setFile(null); setItems(null); setIssued(null);
                  }}>Editar checklist</button>
                  <button type="submit" className="primary-button" disabled={busy || !file}>Guardar acta y cerrar devoluciones</button>
                </div>
              </form>}
            </>}
          </>}
          {!items && sameGroup && activeSelection[0]?.draft?.printed && <ReturnSignaturePanel
            key={activeSelection[0].assignmentId} assignment={activeSelection[0].assignmentId} issued={null} busy={busy}
            csrf={session.csrfToken} onExpired={onExpired} />}
          {closed && items?.[0] && <ReturnSignaturePanel assignment={items[0].assignmentId} issued={null} busy={busy}
            csrf={session.csrfToken} onExpired={onExpired} />}
          {closed && <div className="registry-actions">
            <LinkButton href={apiPath('/assets/movements/'+closed+'/attachment?download=1')} download>Descargar acta firmada</LinkButton>
            {included.map((item) => <button key={item.assignmentId} type="button" className="secondary-button"
              onClick={() => setLabel(item)}><Tag size={16} aria-hidden="true" /> Etiqueta · {item.model}</button>)}
            <button type="button" className="primary-button" onClick={onClose}>Cerrar</button>
          </div>}
        </div>
      </RecordDialog>
      {label && <DeliveryLabelDialog equipmentId={label.equipmentId} assignmentId={label.assignmentId}
        onExpired={onExpired} onClose={() => setLabel(null)} />}
      {retiring && <SecureDisposalDialog id={retiring.equipmentId} session={session} onExpired={onExpired}
        onClose={() => setRetiring(null)} onSaved={() => {
          setSelected(selected.filter(id => id!==retiring.assignmentId));
          setRetiring(null); onRefresh(); onSaved();
        }} />}
    </>
  );
}
