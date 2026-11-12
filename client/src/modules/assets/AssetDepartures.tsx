import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowUpRight, Plus, RefreshCw, Search } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { CatalogChoiceField } from '../../shared/CatalogChoiceField';
import { resolveChoice } from '../../shared/catalogChoices';
import { Confirmation, EmptyState, PageFooter, RecordDialog, useResource } from '../../shared/RecordsUI';
import { formatDate, parseEquipmentOptions, parsePage } from '../../shared/records';
import { entityId, errorMessage, integer, invalid, nullableText, object, text } from '../../shared/types';
import type { EntityId, Session } from '../../shared/types';
import { EvidenceReference } from './AssetEvidence';
import { today } from './AssetForms';
import { calendarDate } from './assetModel';

const departuresPath = '/assets/departures';
const departureOutcomes = {
  PENDIENTE: 'Pendiente',
  COMPLETADO: 'Completado',
  EXCEPCION: 'Excepción documentada',
} as const;
type DepartureOutcome = keyof typeof departureOutcomes;
type Resolution = Exclude<DepartureOutcome, 'PENDIENTE'>;

interface Departure {
  id: EntityId;
  responsibleId: EntityId;
  responsible: string;
  folio: string;
  createdAt: string;
  createdBy: string;
  closedAt: string | null;
  closedBy: string | null;
  pending: number;
}

interface DepartureItem {
  id: EntityId;
  type: 'EQUIPO' | 'ACCESOS' | 'OTRO';
  concept: string;
  equipmentId: EntityId | null;
  assignmentId: EntityId | null;
  assignmentActive: boolean;
  outcome: DepartureOutcome;
  date: string | null;
  evidence: string | null;
  movementId: EntityId | null;
  checkedBy: string | null;
}

interface DepartureDetail { departure: Departure; items: DepartureItem[] }
interface DepartureProps { session: Session; onExpired: () => void }

function parseDeparture(value: unknown): Departure {
  const row = object(value);
  return {
    id: entityId(row.id), responsibleId: entityId(row.responsibleId), responsible: text(row.responsible),
    folio: text(row.folio), createdAt: text(row.createdAt), createdBy: text(row.createdBy),
    closedAt: nullableText(row.closedAt), closedBy: nullableText(row.closedBy), pending: integer(row.pending),
  };
}
function parseDepartureItem(value: unknown): DepartureItem {
  const row = object(value);
  const { type, outcome, assignmentActive } = row;
  if (type !== 'EQUIPO' && type !== 'ACCESOS' && type !== 'OTRO') return invalid();
  if (outcome !== 'PENDIENTE' && outcome !== 'COMPLETADO' && outcome !== 'EXCEPCION') return invalid();
  if (typeof assignmentActive !== 'boolean') return invalid();
  const idOrNull = (value: unknown) => value === null ? null : entityId(value);
  return {
    id: entityId(row.id), type, concept: text(row.concept), equipmentId: idOrNull(row.equipmentId),
    assignmentId: idOrNull(row.assignmentId), assignmentActive, outcome, date: nullableText(row.date),
    evidence: nullableText(row.evidence), movementId: idOrNull(row.movementId), checkedBy: nullableText(row.checkedBy),
  };
}
function parseDepartureDetail(value: unknown): DepartureDetail {
  const row = object(value);
  if (!Array.isArray(row.items)) return invalid();
  return { departure: parseDeparture(row.departure), items: row.items.map(parseDepartureItem) };
}
const parseDepartures = (value: unknown) => parsePage(value, parseDeparture);
const departurePath = (id: EntityId) => departuresPath + '/' + id;

export function AssetDepartures({ session, onExpired, onChanged }: DepartureProps & { onChanged: () => void }) {
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('open');
  const [page, setPage] = useState(1);
  const [opening, setOpening] = useState(false);
  const [selected, setSelected] = useState<EntityId | null>(null);
  const result = useResource(departuresPath + '?' + new URLSearchParams({ q: search, status, page: String(page) }), parseDepartures, onExpired);
  function changed() { result.reload(); onChanged(); }
  return (
    <section className="data-panel" aria-label="Bajas de personal" aria-busy={result.loading}>
      <form className="list-toolbar" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(draft.trim()); }}>
        <label className="registry-search">
          <Search size={17} aria-hidden="true" />
          <input className="form-input" type="search" aria-label="Buscar expediente" placeholder="Persona, folio o Id"
            value={draft} maxLength={100} onChange={(event) => setDraft(event.target.value)} />
        </label>
        <button className="secondary-button">Buscar</button>
        <select className="form-input" aria-label="Estado del expediente" value={status} onChange={(event) => {
          setStatus(event.target.value); setPage(1);
        }}>
          <option value="open">Abiertos</option><option value="closed">Cerrados</option><option value="all">Todos</option>
        </select>
        <button className="primary-button" type="button" onClick={() => setOpening(true)} disabled={!!result.error}>
          <Plus size={16} /> Abrir expediente
        </button>
      </form>
      {result.error && <div className="message error" role="alert">{result.error}<button className="text-button" onClick={result.reload}>Reintentar</button></div>}
      {!result.error && (result.loading || !result.data?.items.length) && (
        <EmptyState loading={result.loading} hint="Abre un expediente con el folio de RH para revisar los equipos y accesos de la persona." />
      )}
      {!result.loading && !!result.data?.items.length && (
        <div className="table-scroll">
          <table className="records-table registry-table">
            <thead><tr>
              <th scope="col">Folio de RH</th><th scope="col">Responsable</th>
              <th scope="col">Apertura</th><th scope="col">Pendientes</th><th scope="col">Estado</th>
            </tr></thead>
            <tbody>
              {result.data.items.map((entry) => (
                <tr key={entry.id}>
                  <td><button className="text-button registry-item-link" onClick={() => setSelected(entry.id)}>
                    {entry.folio}<ArrowUpRight size={16} aria-hidden="true" />
                  </button></td>
                  <td>{entry.responsible} · Id {entry.responsibleId}</td>
                  <td>{formatDate(entry.createdAt)}</td><td>{entry.pending}</td><td>{entry.closedAt ? 'Cerrado' : 'Abierto'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result.data && <PageFooter {...result.data} loading={result.loading} onPage={setPage} />}
      {opening && <OpenDepartureForm session={session} onExpired={onExpired} onClose={() => setOpening(false)}
        onSaved={(id) => { setOpening(false); setSelected(id); changed(); }} />}
      {selected && <DepartureDialog key={selected} id={selected} session={session} onExpired={onExpired}
        onClose={() => setSelected(null)} onChanged={changed} />}
    </section>
  );
}

function OpenDepartureForm({ session, onExpired, onClose, onSaved }: DepartureProps & {
  onClose: () => void;
  onSaved: (id: EntityId) => void;
}) {
  const [name, setName] = useState('');
  const [folio, setFolio] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const options = useResource('/equipment/options', parseEquipmentOptions, onExpired);
  const people = options.data?.responsibles.map(({ id, name, area }) => ({ id, name, detail: area ?? undefined })) ?? [];
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || options.loading) return;
    setBusy(true);
    setError('');
    try {
      const person = resolveChoice(name, people);
      if (!person) throw new Error('Selecciona a una persona del catálogo de responsables.');
      const detail = parseDepartureDetail(await api(departuresPath, {
        method: 'POST', csrf: session.csrfToken, body: { responsibleId: person.id, folio: folio.trim() },
      }));
      onSaved(detail.departure.id);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  return (
    <RecordDialog title="Abrir expediente de baja" onClose={onClose} busy={busy}>
      <form className="admin-form" onSubmit={save}>
        <fieldset className="form-grid" disabled={busy || options.loading}>
          <div className="form-span">
            <CatalogChoiceField id="departure-person" label="Responsable" value={name} onChange={setName} choices={people}
              nameLimit={180} required hint="Confirma el Id y el área si aparecen nombres iguales." />
          </div>
          <div className="field form-span">
            <label htmlFor="departure-folio">Folio de RH</label>
            <input className="form-input" id="departure-folio" value={folio} maxLength={100} required onChange={(event) => setFolio(event.target.value)} />
          </div>
        </fieldset>
        {(error || options.error) && <div className="message error" role="alert">{error || options.error}</div>}
        <div className="dialog-actions">
          <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="primary-button" disabled={busy || options.loading || !!options.error || !name.trim() || !folio.trim()}>
            {busy ? 'Abriendo…' : 'Abrir expediente'}
          </button>
        </div>
      </form>
    </RecordDialog>
  );
}

function DepartureDialog({ id, session, onExpired, onClose, onChanged }: DepartureProps & {
  id: EntityId;
  onClose: () => void;
  onChanged: () => void;
}) {
  const path = departurePath(id);
  const detail = useResource(path, parseDepartureDetail, onExpired);
  const [concept, setConcept] = useState('');
  const [review, setReview] = useState<DepartureItem | null>(null);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const entry = detail.data?.departure;

  async function save(suffix: string, body: object = {}, method: 'POST' | 'PATCH' = 'POST') {
    const saved = parseDepartureDetail(await api(path + suffix, { method, csrf: session.csrfToken, body }));
    detail.setData(saved);
    onChanged();
    return saved;
  }

  async function update(action: 'sync' | 'add') {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      if (action === 'sync') {
        await save('/sync');
        setNotice('Lista de equipos actualizada.');
      } else {
        await save('/items', { concept: concept.trim() });
        setConcept('');
      }
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  return (
    <>
      <RecordDialog title={entry ? 'Baja · ' + entry.responsible : 'Expediente de baja'}
        subtitle={entry && 'Folio ' + entry.folio + ' · Responsable Id ' + entry.responsibleId} onClose={onClose} busy={busy} wide>
        {detail.error && <div className="message error" role="alert">{detail.error}</div>}
        {detail.loading && <EmptyState loading />}
        {entry && detail.data && (
          <div className="record-body departure-content">
            <dl className="registry-facts">
              <div><dt>Apertura</dt><dd>{formatDate(entry.createdAt)} · {entry.createdBy}</dd></div>
              <div><dt>Pendientes</dt><dd>{entry.pending}</dd></div>
              <div><dt>Estado</dt><dd>{entry.closedAt ? 'Cerrado' : 'Abierto'}</dd></div>
              {entry.closedAt && <div><dt>Cierre</dt><dd>{formatDate(entry.closedAt)} · {entry.closedBy}</dd></div>}
            </dl>
            {!entry.closedAt && (
              <div className="registry-actions">
                <button className="secondary-button" disabled={busy} onClick={() => void update('sync')}>
                  <RefreshCw size={16} /> Actualizar equipos
                </button>
                <button className="primary-button" disabled={busy || entry.pending > 0} onClick={() => setClosing(true)}>Cerrar expediente</button>
              </div>
            )}
            {error && <div className="message error" role="alert">{error}</div>}
            {notice && <p className="field-hint" role="status">{notice}</p>}
            <ul className="registry-events">
              {detail.data.items.map((item) => (
                <li key={item.id}>
                  <div className="registry-event-heading">
                    <strong>{item.concept}</strong><span>{departureOutcomes[item.outcome]}</span>
                  </div>
                  {item.equipmentId && <p>Equipo Id {item.equipmentId} · Asignación {item.assignmentId}</p>}
                  {item.date && <p>{calendarDate(item.date)} · {item.checkedBy}</p>}
                  {item.evidence && <p><strong>Evidencia</strong> <EvidenceReference value={item.evidence} /></p>}
                  {item.movementId && <p>Devolución registrada · Movimiento {item.movementId}</p>}
                  {!entry.closedAt && item.outcome === 'PENDIENTE' &&
                    <button className="text-button" disabled={busy} onClick={() => setReview(item)}>Registrar revisión</button>}
                </li>
              ))}
            </ul>
            {!entry.closedAt && (
              <form className="registry-search-form departure-add" onSubmit={(event) => { event.preventDefault(); void update('add'); }}>
                <div className="field">
                  <label htmlFor="departure-concept">Otro punto de la baja</label>
                  <input className="form-input" id="departure-concept" value={concept} maxLength={180} disabled={busy} required
                    placeholder="Gafete, llave o accesorio" onChange={(event) => setConcept(event.target.value)} />
                </div>
                <button className="secondary-button" disabled={busy || !concept.trim()}>Agregar punto</button>
              </form>
            )}
          </div>
        )}
      </RecordDialog>
      {review && <DepartureReview item={review} onExpired={onExpired} onClose={() => setReview(null)}
        onSave={async (body) => { await save('/items/' + review.id, body, 'PATCH'); setReview(null); }} />}
      {closing && <Confirmation title="Cerrar expediente" description="Confirma que las devoluciones y las excepciones están documentadas."
        action="Cerrar expediente" onClose={() => setClosing(false)} onExpired={onExpired} onConfirm={async () => { await save('/close'); }} />}
    </>
  );
}

function DepartureReview({ item, onExpired, onClose, onSave }: {
  item: DepartureItem;
  onExpired: () => void;
  onClose: () => void;
  onSave: (body: { outcome: Resolution; date: string; evidence: string }) => Promise<void>;
}) {
  const [outcome, setOutcome] = useState<Resolution>('COMPLETADO');
  const [date, setDate] = useState(today);
  const [evidence, setEvidence] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !evidence.trim()) return;
    setBusy(true); setError('');
    try { await onSave({ outcome, date, evidence: evidence.trim() }); }
    catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  return (
    <RecordDialog title="Registrar revisión" subtitle={item.concept} onClose={onClose} busy={busy}>
      <form className="admin-form" onSubmit={submit}>
        <fieldset disabled={busy} className="form-grid">
          <div className="field">
            <label htmlFor="departure-outcome">Resultado</label>
            <select className="form-input" id="departure-outcome" value={outcome}
              onChange={(event) => setOutcome(event.target.value === 'EXCEPCION' ? 'EXCEPCION' : 'COMPLETADO')}>
              <option value="COMPLETADO">{item.type === 'EQUIPO' ? 'Equipo recibido' : 'Completado'}</option>
              <option value="EXCEPCION">Excepción</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="departure-date">Fecha de revisión</label>
            <input className="form-input" id="departure-date" type="date" min="1900-01-01" max={today()} required
              value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
          <div className="field form-span">
            <label htmlFor="departure-evidence">{outcome === 'EXCEPCION' ? 'Motivo y referencia de la excepción' : 'Folio o enlace a la evidencia'}</label>
            <input className="form-input" id="departure-evidence" value={evidence} onChange={(event) => setEvidence(event.target.value)}
              maxLength={500} required />
            {item.type === 'EQUIPO' && outcome === 'COMPLETADO' && (
              <p className="field-hint">{item.assignmentActive
                ? 'Al guardar se registra la devolución y se cierra esta asignación.'
                : 'Al guardar se vincula la devolución registrada para esta asignación.'}</p>
            )}
            {item.type === 'ACCESOS' && <p className="field-hint">Registra el ticket después de que el responsable de accesos confirme el retiro.</p>}
          </div>
        </fieldset>
        {error && <div className="message error" role="alert">{error}</div>}
        <div className="dialog-actions">
          <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="primary-button" disabled={busy || !evidence.trim()}>{busy ? 'Guardando…' : 'Guardar revisión'}</button>
        </div>
      </form>
    </RecordDialog>
  );
}
