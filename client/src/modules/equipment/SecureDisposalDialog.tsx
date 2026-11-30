import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../../shared/api';
import { ChecklistSkeleton } from '../../shared/ChecklistSkeleton';
import { mexicoToday } from '../../shared/custody';
import { EmptyState, RecordDialog, useResource } from '../../shared/RecordsUI';
import { PersonChoiceField } from '../../shared/PersonChoiceField';
import { equipmentStatusCode, parseEquipment, parseEquipmentOptions } from '../../shared/records';
import { responsiblePickerChoices } from '../../shared/responsibles';
import { errorMessage } from '../../shared/types';
import type { EntityId, Session } from '../../shared/types';
import { outcomes, parseMovements } from '../assets/assetModel';
import { MovementEvidencePdf } from '../assets/AssetEvidence';
import { wipeMethods } from '../assets/operationalModel';

const disposalFields = [
  { name: 'reason', title: 'Motivo de baja', maximum: 255 },
  { name: 'authorizedBy', title: 'Quién autorizó la baja', maximum: 180 },
  { name: 'authorization', title: 'Folio o enlace de autorización', maximum: 500 },
] as const;

export function SecureDisposalDialog({ id, session, onExpired, onClose, onSaved }: {
  id: EntityId; session: Session; onExpired: () => void; onClose: () => void; onSaved: () => void;
}) {
  const record = useResource('/equipment/' + id, parseEquipment, onExpired);
  const options = useResource('/equipment/options', parseEquipmentOptions, onExpired);
  const people = responsiblePickerChoices(options.data?.responsibles ?? []);
  const [method, setMethod] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const disposal = useResource(saved ? '/assets/equipo/' + id + '/movements?type=DISPOSICION' : null, parseMovements, onExpired);
  const disposed = disposal.data?.items.find((item) => item.disposal !== null);
  const retired = record.data ? equipmentStatusCode(record.data.type, record.data.stateCode) === 'BAJA' : false;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !record.data) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      await api('/equipment/' + id + '/retire', {
        method: 'POST', csrf: session.csrfToken,
        body: { ...Object.fromEntries(form), version: record.data.version },
      });
      setSaved(true);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  return (
    <RecordDialog title={saved ? 'Baja segura registrada' : 'Baja segura'} subtitle={record.data?.model}
      onClose={saved ? onSaved : onClose} busy={busy} wide>
      {(error || record.error) && <p className="message error registry-dialog-message" role="alert">{error || record.error}</p>}
      {record.loading && !record.data && <div className="record-body"><ChecklistSkeleton /></div>}
      {saved ? (
        <div className="record-body">
          {disposal.loading && <EmptyState loading />}
          {disposal.error && <p className="message error" role="alert">{disposal.error}</p>}
          {disposed && <MovementEvidencePdf movement={disposed.id} session={session} onExpired={onExpired} />}
          <div className="dialog-actions"><button type="button" className="primary-button" onClick={onSaved}>Cerrar</button></div>
        </div>
      ) : record.data && (
        <form className="admin-form" onSubmit={submit}>
          <p className="inline-note">{retired
            ? 'Documenta la autorización y las acciones realizadas para esta baja.'
            : 'Al registrar la baja se cierra la custodia vigente y se conserva el historial del activo.'}</p>
          <fieldset className="form-grid" disabled={busy}>
            {disposalFields.map(({ name, title, maximum }) => name === 'authorizedBy' ? (
              <PersonChoiceField key={name} name={name} label={title} choices={people} />
            ) : (
              <label className="field" key={name}><span>{title}</span>
                <input className="form-input" name={name} maxLength={maximum} required />
              </label>
            ))}
            <label className="field"><span>Fecha de disposición</span>
              <input className="form-input" name="date" type="date" defaultValue={mexicoToday()}
                min="1900-01-01" max={mexicoToday()} required />
            </label>
            <label className="field"><span>Método de eliminación de información</span>
              <select className="form-input" name="wipeMethod" aria-label="Método de eliminación de información" value={method} onChange={(event) => setMethod(event.target.value)} required>
                <option value="">Selecciona un método</option>
                {Object.entries(wipeMethods).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
              </select>
            </label>
            <label className="field"><span>{method === 'NO_APLICA' ? 'Justificación de ausencia de almacenamiento' : 'Evidencia de eliminación de información'}</span>
              <input className="form-input" name="wipeEvidence" maxLength={500} required />
            </label>
            <label className="field"><span>Disposición final</span>
              <select className="form-input" name="outcome" aria-label="Disposición final" defaultValue="" required>
                <option value="">Selecciona un destino</option>
                {Object.entries(outcomes.DISPOSICION).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
              </select>
            </label>
            <PersonChoiceField name="disposedBy" label="Responsable de la disposición" choices={people} />
            <label className="field form-span"><span>Folio o enlace al acta de disposición</span>
              <input className="form-input" name="evidence" maxLength={500} required />
            </label>
          </fieldset>
          <div className="dialog-actions">
            <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Cancelar</button>
            <button className="primary-button" disabled={busy}>{busy ? 'Guardando…' : 'Registrar baja segura'}</button>
          </div>
        </form>
      )}
    </RecordDialog>
  );
}
