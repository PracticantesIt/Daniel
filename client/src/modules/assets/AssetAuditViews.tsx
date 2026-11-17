import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ArrowUpRight, FileText, Upload } from 'lucide-react';
import { api, ApiError, base } from '../../shared/api';
import { EmptyState, PageFooter, useResource } from '../../shared/RecordsUI';
import { formatDate } from '../../shared/records';
import { errorMessage } from '../../shared/types';
import type { EntityId, Session } from '../../shared/types';
import { EvidenceReference } from './AssetEvidence';
import { assetHref, calendarDate, outcomeLabel, movementTypes } from './assetModel';
import type { AssetRef, MovementType } from './assetModel';
import { parseSignedCustodies, parseTrace, traceTypes } from './operationalModel';
import type { SignedCustody } from './operationalModel';

function AuditSearch({ query, onSearch, children }: { query: string; onSearch: (q: string) => void; children?: ReactNode }) {
  return <form className="list-toolbar" onSubmit={(event) => {
    event.preventDefault();
    onSearch(String(new FormData(event.currentTarget).get('search')).trim());
  }}>
    <input className="form-input" type="search" name="search" defaultValue={query} maxLength={100}
      aria-label="Buscar por Id, modelo o responsable" placeholder="Id, modelo o responsable" />
    <button className="secondary-button">Buscar</button>
    {children}
  </form>;
}

export function AssetTraceView({ onExpired, onOpen }: { onExpired: () => void; onOpen: (ref: AssetRef) => void }) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState('all');
  const [page, setPage] = useState(1);
  const result = useResource('/assets/trace?' + new URLSearchParams({ q: query, type, page: String(page) }), parseTrace, onExpired);
  const items = result.data?.items ?? [];
  return (
    <section className="data-panel" aria-label="Trazabilidad" aria-busy={result.loading}>
      <AuditSearch query={query} onSearch={(q) => { setQuery(q); setPage(1); }}>
        <select className="form-input" aria-label="Tipo de cambio" value={type}
          onChange={(event) => { setType(event.target.value); setPage(1); }}>
          <option value="all">Todos los movimientos</option>
          {Object.entries(traceTypes).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select>
      </AuditSearch>
      {result.error ? <div className="message error" role="alert">{result.error}</div> :
        result.loading || !items.length ? <EmptyState loading={result.loading} hint="Prueba otro tipo de movimiento o busca por ID." /> :
        <ul className="registry-events">
          {items.map((item) => (
            <li key={item.source + '-' + item.id}>
              <div className="registry-event-heading"><strong>{item.label}</strong><span>{calendarDate(item.date)}</span></div>
              <button className="text-button" onClick={() => onOpen({ kind: item.kind, id: item.assetId })}>
                Id {item.assetId} · {item.name}
              </button>
              {item.actor && <p>Registró {item.actor}</p>}
              {item.outcome && <p>{Object.hasOwn(movementTypes,item.type)
                ? outcomeLabel(item.type as MovementType,item.outcome) : item.outcome}</p>}
              {item.source === 'auditoria' && (item.from || item.to) && (
                <p>Custodia · {item.from ?? 'Sin responsable'} → {item.to ?? 'Sin responsable'}</p>
              )}
              {item.source === 'movimiento' && item.from && <p>Custodio · {item.from}</p>}
              {(item.oldLocation || item.newLocation) && <p>Ubicación · {item.oldLocation ?? '—'} → {item.newLocation ?? '—'}</p>}
              {item.detail && <p>{item.detail}</p>}
              {item.evidence && <p><strong>Evidencia</strong> <EvidenceReference value={item.evidence} /></p>}
            </li>
          ))}
        </ul>}
      {result.data && <PageFooter {...result.data} loading={result.loading} onPage={setPage} />}
    </section>
  );
}

export function SignedCustodySection({ equipment, session, onExpired, onUploaded }: {
  equipment?: EntityId; session: Session; onExpired: () => void; onUploaded?: () => void;
}) {
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [assignment, setAssignment] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const path = equipment ? '/assets/equipo/' + equipment + '/signed' : '/assets/signed';
  const result = useResource(path + '?' + new URLSearchParams({ page: String(page), q: query }), parseSignedCustodies, onExpired);
  const selected = assignment || result.data?.current?.assignmentId || '';
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !file || busy || result.loading) return;
    setBusy(true); setError(''); setNotice('');
    const form = event.currentTarget;
    try {
      if (!file.name.toLowerCase().endsWith('.pdf')) throw new Error('Selecciona un PDF.');
      if (file.size > 8 * 1024 * 1024) throw new Error('El PDF supera 8 MB.');
      await api('/assets/assignments/' + selected + '/signed', {
        method: 'POST', body: file, csrf: session.csrfToken,
      });
      setFile(null);
      form.reset();
      setPage(1);
      result.reload();
      setNotice('Resguardo firmado guardado.');
      onUploaded?.();
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  return (
    <section className={equipment ? 'signed-documents' : 'data-panel signed-documents'} aria-label="Resguardos firmados" aria-busy={result.loading}>
      {equipment ? (
        <>
          <h3>Resguardos firmados</h3>
          {!!result.data?.assignments.length && (
            <form className="signed-upload" onSubmit={upload}>
              <label className="field">
                <span>Asignación del resguardo</span>
                <select className="form-input" value={selected} onChange={(event) => setAssignment(event.target.value)} disabled={busy} required>
                  <option value="">Selecciona una asignación</option>
                  {result.data.assignments.map((item) => (
                    <option key={item.id} value={item.id}>{item.responsible} · {calendarDate(item.from.slice(0, 10))} · Id {item.id}{item.active ? ' (vigente)' : ''}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>PDF firmado (máx. 8 MB)</span>
                <input className="form-input" type="file" accept="application/pdf,.pdf" required
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)} disabled={busy} />
              </label>
              <button className="primary-button" disabled={busy || !file || !selected || result.loading}>
                <Upload size={16} /> {busy ? 'Subiendo…' : 'Subir resguardo firmado'}
              </button>
            </form>
          )}
        </>
      ) : <AuditSearch query={query} onSearch={(q) => { setQuery(q); setPage(1); }} />}
      {(error || result.error) && <p className="message error" role="alert">{error || result.error}</p>}
      {notice && <p className="message success" role="status">{notice}</p>}
      {result.loading || !result.data?.items.length ?
        !result.error && <EmptyState loading={result.loading} title="Sin resguardos firmados"
          hint={equipment ? 'Adjunta el PDF a la asignación de la persona que firmó.' : 'Los PDF cargados desde la ficha de cada equipo aparecerán aquí.'} /> :
        <ul className="registry-events">
          {result.data.items.map((item) => <SignedDocument key={item.id} item={item} linkAsset={!equipment} />)}
        </ul>}
      {!!result.data?.items.length && <PageFooter {...result.data} loading={result.loading} onPage={setPage} />}
    </section>
  );
}

function SignedDocument({ item, linkAsset }: { item: SignedCustody; linkAsset: boolean }) {
  return (
    <li>
      <div className="registry-event-heading"><strong>{item.responsible}</strong><span>{formatDate(item.uploadedAt)}</span></div>
      {linkAsset && <a className="text-button" href={assetHref({ kind: 'equipo', id: item.equipmentId })}>
        Id {item.equipmentId} · {item.model} <ArrowUpRight size={14} aria-hidden="true" />
      </a>}
      <p>Asignación {item.assignmentId} · Cargó {item.uploadedBy}</p>
      <a className="text-button" href={base + 'api/assets/signed/' + item.id + '/pdf'} target="_blank" rel="noreferrer">
        <FileText size={16} aria-hidden="true" /> Ver e imprimir PDF firmado
      </a>
    </li>
  );
}
