import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Download, FileText, Link2, Upload } from 'lucide-react';
import { api, ApiError, apiPath } from '../../shared/api';
import { EmptyState, PageFooter, useResource } from '../../shared/RecordsUI';
import { LinkButton } from '../../shared/LinkButton';
import { formatDate } from '../../shared/records';
import { errorMessage } from '../../shared/types';
import type { EntityId, Session } from '../../shared/types';
import { assetHref } from './assetModel';
import { parseCustodyLibrary, parseSignedCustodies } from './operationalModel';
import { equipmentFolio, normalizeEquipmentFolio } from '../../shared/inventoryDatabase';
import { CustodyLinksDialog } from './CustodyLinksDialog';
import { CustodyEditForm } from './CustodyEditForm';
import { parseCustodyConfirmations } from '../../shared/custodyConfirmation';

function AuditSearch({ query, onSearch, children }: { query: string; onSearch: (q: string) => void; children?: ReactNode }) {
  return <form className="list-toolbar" onSubmit={(event) => {
    event.preventDefault();
    onSearch(String(new FormData(event.currentTarget).get('search')).trim());
  }}>
    <input className="form-input" type="search" name="search" defaultValue={query} maxLength={100}
      aria-label="Buscar por modelo, responsable o nómina" placeholder="Modelo, responsable o nómina" />
    <button className="secondary-button">Buscar</button>
    {children}
  </form>;
}

export function SignedCustodySection({ equipment, session, onExpired, onUploaded, revision, focused }: {
  equipment?: EntityId; session: Session; onExpired: () => void; onUploaded?: () => void;
  revision?: number; focused?: EntityId | null;
}) {
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [assignment, setAssignment] = useState('');
  const [document, setDocument] = useState<EntityId | null>(null);
  const [links, setLinks] = useState<EntityId | null>(null);
  const [editing, setEditing] = useState<EntityId | null>(null);
  const [legacy, setLegacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const path = equipment ? '/assets/equipo/' + equipment + '/documents' : '/assets/documents';
  const result = useResource(path + '?' + new URLSearchParams({ page: String(page), q:normalizeEquipmentFolio(query) }), parseCustodyLibrary, onExpired);
  const reload = result.reload;
  useEffect(() => { if (revision) reload(); },[reload,revision]);
  const earlier = useResource(equipment && legacy ? '/assets/equipo/' + equipment + '/signed' : null, parseSignedCustodies, onExpired);
  const selected = assignment || earlier.data?.current?.assignmentId || '';
  useEffect(() => { if (focused) { setDocument(focused); setPage(1); } },[focused]);
  const selectedDocument = result.data?.items.find((item) => item.kind === 'resguardo' && item.id === document && !item.signedId && !item.signedByLinkAt);
  useEffect(() => {
    function refresh() { if (globalThis.document.visibilityState==='visible') reload(); }
    window.addEventListener('focus',refresh);
    return () => window.removeEventListener('focus',refresh);
  },[reload]);
  async function openLinks(id:EntityId, prepared:boolean) {
    setError('');
    setBusy(true);
    try {
      if (!prepared) {
        const { archiveCustodyPdf } = await import('../../shared/pdf');
        await archiveCustodyPdf(id,session.csrfToken);
        reload();
      }
      setLinks(id);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status===401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  async function downloadConfirmed(id:EntityId) {
    setError('');
    setBusy(true);
    try {
      const [confirmation,{downloadCustodyConfirmation}] = await Promise.all([
        api('/assets/custody/'+id+'/confirmations').then(parseCustodyConfirmations),import('./custodyConfirmationPdf'),
      ]);
      await downloadCustodyConfirmation(confirmation);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status===401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  async function prepareOriginal(id: EntityId) {
    setBusy(true); setError('');
    try {
      const { downloadCustodyPdf } = await import('../../shared/pdf');
      await downloadCustodyPdf('/custody/'+id+'/pdf-data',session.csrfToken);
      reload();
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if ((!selectedDocument && !selected) || !file || busy || result.loading) return;
    setBusy(true); setError(''); setNotice('');
    const form = event.currentTarget;
    try {
      if (!file.name.toLowerCase().endsWith('.pdf')) throw new Error('Selecciona un PDF.');
      if (file.size > 8 * 1024 * 1024) throw new Error('El PDF supera 8 MB.');
      if (await file.slice(0, 5).text() !== '%PDF-') throw new Error('El archivo no es un PDF válido.');
      await api((selectedDocument ? '/assets/custody/' + selectedDocument.id : '/assets/assignments/' + selected) + '/signed', {
        method: 'POST', body: file, csrf: session.csrfToken,
      });
      setFile(null);
      form.reset();
      setDocument(null);
      setPage(1);
      result.reload();
      setNotice('Resguardo firmado guardado.');
      onUploaded?.();
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  const fileField = <label className="field">
    <span>PDF firmado (máx. 8 MB)</span>
    <input className="form-input" type="file" accept="application/pdf,.pdf" required
      onChange={(event) => setFile(event.target.files?.[0] ?? null)} disabled={busy} />
  </label>;
  const submit = <button className="primary-button" disabled={busy || !file || result.loading || (!selectedDocument && !selected)}>
    <Upload size={16} /> {busy ? 'Subiendo…' : 'Guardar PDF firmado'}
  </button>;
  return (
    <section className={equipment ? 'signed-documents' : 'data-panel signed-documents'} aria-label="Resguardos firmados" aria-busy={result.loading}>
      {equipment ? (
        <>
          <h3>Resguardos firmados</h3>
          <details onToggle={(event) => { setLegacy(event.currentTarget.open); setFile(null); }}>
            <summary>Subir un PDF anterior sin hoja vinculada</summary>
          {earlier.error && <p className="message error" role="alert">{earlier.error}</p>}
          {legacy && !!earlier.data?.assignments.length && !selectedDocument && (
            <form className="signed-upload" onSubmit={upload}>
              <label className="field">
                <span>Asignación del resguardo</span>
                <select className="form-input" value={selected} onChange={(event) => setAssignment(event.target.value)} disabled={busy} required>
                  <option value="">Selecciona una asignación</option>
                  {earlier.data.assignments.map((item) => (
                    <option key={item.id} value={item.id}>{item.responsible} · {formatDate(item.from)} · {item.active ? 'Vigente' : 'Finalizada'}</option>
                  ))}
                </select>
              </label>
              {fileField}{submit}
            </form>
          )}
          </details>
        </>
      ) : <AuditSearch query={query} onSearch={(q) => { setQuery(q); setPage(1); }} />}
      {(error || result.error) && <p className="message error" role="alert">{error || result.error}</p>}
      {notice && <p className="message success" role="status">{notice}</p>}
      {result.loading || !result.data?.items.length ?
        !result.error && <EmptyState loading={result.loading} title="Sin documentos"
          hint="Los resguardos generados y los PDF firmados aparecerán aquí." /> :
        <ul className="registry-events">
          {result.data.items.map((item) => {
            const signedPath = item.kind === 'devolucion'
              ? '/assets/movements/' + item.id + '/attachment?download=1'
              : item.signedId && '/assets/signed/' + item.signedId + '/pdf';
            return <li key={item.kind+'-'+item.id}>
              <div className="registry-event-heading">
                <strong>{item.responsible}</strong>
                <div className="registry-actions">
                  {item.signedId && <span className="registry-badge">Firmado</span>}
                  {item.confirmed>0 && <span className="registry-badge">{item.confirmed===item.people
                    ? 'Firmado por enlace' : item.confirmed+' de '+item.people+' firmas'}</span>}
                  {!item.signedId && !item.confirmed && item.kind === 'resguardo' && (item.closed
                    ? <span className="registry-badge">Asignación finalizada</span>
                    : <span className="registry-badge">Pendiente de firma</span>)}
                </div>
              </div>
              <p>{item.kind === 'devolucion' ? 'Acta de devolución' : 'Resguardo'} ·
                {' '}{formatDate(item.date)} · {item.actor}</p>
              <LinkButton className="custody-equipment-link" href={assetHref({ kind:'equipo', id:equipment ?? item.equipmentId })}>
                {item.model} · ID {equipmentFolio(equipment ?? item.equipmentId)}
              </LinkButton>
              <div className="registry-actions">
                {signedPath && (item.kind === 'devolucion'
                  ? <LinkButton href={apiPath(signedPath)} download>Descargar acta firmada</LinkButton>
                  : <LinkButton href={apiPath(signedPath)} target="_blank">Ver PDF firmado</LinkButton>)}
                {item.kind==='resguardo' && item.signedByLinkAt && <button type="button" className="secondary-button"
                  disabled={busy} onClick={() => void downloadConfirmed(item.id)}>
                  <Download size={16} aria-hidden="true" /> Descargar resguardo firmado
                </button>}
                {item.originalPdf && <LinkButton href={apiPath('/custody/'+item.id+'/pdf')} target="_blank">
                  Abrir PDF {item.signedId || item.signedByLinkAt ? 'original' : 'para firma'}
                </LinkButton>}
                {item.kind === 'resguardo' && <>
                  {!item.originalPdf && <button type="button" className="text-button" disabled={busy}
                    onClick={() => void prepareOriginal(item.id)}><FileText size={15} aria-hidden="true" /> Preparar PDF</button>}
                  <LinkButton href={apiPath('/custody/'+item.id)} download>Descargar Word</LinkButton>
                </>}
                {item.kind === 'resguardo' && !item.signedId && !item.signedByLinkAt && !item.confirmed && !item.closed && <button
                  type="button" className="text-button" disabled={busy} onClick={() => { setEditing(item.id); setDocument(null); setFile(null); }}>
                  Editar datos
                </button>}
                {item.kind === 'resguardo' && !item.signedId && !item.signedByLinkAt && item.linked && !item.closed && <button type="button" className="text-button"
                  disabled={busy} onClick={() => { setDocument(item.id); setFile(null); setError(''); }}>
                  <Upload size={16} /> Subir PDF firmado
                </button>}
                {item.kind==='resguardo' && item.linked && result.data?.linkConfirmations && (!item.signedId || item.confirmed>0) && (!item.closed || item.confirmed>0 || !!item.signedId) && <button
                  type="button" className="secondary-button" disabled={busy} onClick={() => void openLinks(item.id,item.originalPdf)}>
                  <Link2 size={16} aria-hidden="true" /> {item.signedByLinkAt || item.signedId ? 'Ver firmas' : 'Enviar para firma'}
                </button>}
              </div>
              {editing === item.id && <CustodyEditForm id={item.id} session={session} onExpired={onExpired}
                onCancel={() => setEditing(null)}
                onSaved={() => { setEditing(null); setNotice('Resguardo actualizado. Prepara el PDF de nuevo antes de enviarlo a firma.'); reload(); }} />}
              {selectedDocument?.id === item.id && item.kind === 'resguardo' && (
                <form className="signed-upload" onSubmit={upload}>
                  {fileField}
                  {submit}
                  <button type="button" className="text-button" disabled={busy} onClick={() => { setDocument(null); setFile(null); }}>Cancelar</button>
                </form>
              )}
            </li>;
          })}
        </ul>}
      {!!result.data?.items.length && <PageFooter {...result.data} loading={result.loading} onPage={setPage} />}
      {links && <CustodyLinksDialog id={links} session={session} onExpired={onExpired}
        onClose={() => { setLinks(null); reload(); onUploaded?.(); }} />}
    </section>
  );
}
