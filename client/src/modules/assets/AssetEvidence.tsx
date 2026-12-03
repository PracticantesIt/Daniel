import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError, apiPath } from '../../shared/api';
import { RecordDialog, useResource } from '../../shared/RecordsUI';
import { LinkButton } from '../../shared/LinkButton';
import { errorMessage, invalid, object } from '../../shared/types';
import type { EntityId, Session } from '../../shared/types';
import type { AssetMovement } from './assetModel';

export function EvidenceReference({ value }: { value: string }) {
  let link: URL | null = null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) link = url;
  } catch { /* A folio can be plain text. */ }
  return link ? <LinkButton href={link.href} target="_blank">Abrir evidencia</LinkButton> : <span>{value}</span>;
}

function parseAttachment(value: unknown): boolean {
  const attached = object(value).attached;
  return typeof attached === 'boolean' ? attached : invalid();
}

export function MovementEvidencePdf({ movement, session, onExpired, downloadLabel = 'Descargar PDF de evidencia' }: {
  movement: EntityId; session: Session; onExpired: () => void; downloadLabel?: string;
}) {
  const endpoint = '/assets/movements/' + movement + '/attachment';
  const attachment = useResource(endpoint, parseAttachment, onExpired);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    if (file.size > 8 * 1024 * 1024) { setError('El PDF supera 8 MB.'); return; }
    setBusy(true); setError('');
    try {
      attachment.setData(parseAttachment(await api(endpoint, { method: 'POST', csrf: session.csrfToken, body: file })));
      setFile(null);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  if (attachment.loading) return <p role="status">Buscando PDF de evidencia…</p>;
  if (attachment.error) return <p className="field-hint">{attachment.error}</p>;
  if (attachment.data === true) return <LinkButton href={apiPath(endpoint + '?download=1')} download>{downloadLabel}</LinkButton>;
  return (
    <form className="admin-form" onSubmit={upload}>
      <label className="field">
        <span>Anexar evidencia en PDF (hasta 8 MB)</span>
        <input type="file" accept="application/pdf,.pdf" onChange={(event) => setFile(event.target.files?.[0] ?? null)} disabled={busy} />
      </label>
      {error && <p className="message error" role="alert">{error}</p>}
      <button type="submit" className="secondary-button" disabled={!file || busy}>{busy ? 'Cargando…' : 'Anexar PDF'}</button>
    </form>
  );
}

export function AssetEvidenceForm({ item, session, onExpired, onClose, onSaved }: {
  item: AssetMovement;
  session: Session;
  onExpired: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [evidence, setEvidence] = useState(item.evidence ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !evidence.trim()) return;
    setBusy(true);
    setError('');
    try {
      await api('/assets/movements/' + item.id + '/evidence', {
        method: 'PATCH', csrf: session.csrfToken, body: { previousEvidence: item.evidence, evidence: evidence.trim() },
      });
      onSaved();
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  return (
    <RecordDialog title="Evidencia del movimiento" subtitle={item.name} onClose={onClose} busy={busy}>
      <MovementEvidencePdf movement={item.id} session={session} onExpired={onExpired} />
      <form className="admin-form" onSubmit={save}>
        <div className="field">
          <label htmlFor="movement-evidence-edit">Folio o enlace a la evidencia</label>
          <input className="form-input" id="movement-evidence-edit" value={evidence}
            onChange={(event) => setEvidence(event.target.value)} maxLength={500} disabled={busy} required />
          <p className="field-hint">Usa el folio del ticket o la ubicación del archivo con acceso controlado.</p>
        </div>
        {error && <p className="message error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="primary-button" disabled={busy || !evidence.trim()}>{busy ? 'Guardando…' : 'Guardar referencia'}</button>
        </div>
      </form>
    </RecordDialog>
  );
}
