import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../../shared/api';
import { RecordDialog } from '../../shared/RecordsUI';
import { errorMessage } from '../../shared/types';
import type { Session } from '../../shared/types';
import type { AssetMovement } from './assetModel';

export function EvidenceReference({ value }: { value: string }) {
  let link: URL | null = null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) link = url;
  } catch { /* A folio can be plain text. */ }
  return link ? <a href={link.href} target="_blank" rel="noreferrer">Abrir evidencia</a> : <span>{value}</span>;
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
    <RecordDialog title="Referencia de evidencia" subtitle={item.name} onClose={onClose} busy={busy}>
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
