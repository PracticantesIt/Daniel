import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../../shared/api';
import { RecordDialog } from '../../shared/RecordsUI';
import { errorMessage } from '../../shared/types';
import type { CatalogOption, Session } from '../../shared/types';
export type OptionKind = 'brands' | 'areas' | 'locations';
const names: Record<OptionKind, string> = { brands: 'marca', areas: 'área', locations: 'ubicación' };
export function OptionEditor({
  kind,
  option,
  session,
  onClose,
  onExpired,
  onSaved,
}: {
  kind: OptionKind;
  option: CatalogOption | null;
  session: Session;
  onClose: () => void;
  onExpired: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(option?.name ?? '');
  const [active, setActive] = useState(option?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/catalogs/' + kind + (option ? '/' + option.id : ''), {
        method: option ? 'PATCH' : 'POST',
        csrf: session.csrfToken,
        body: option ? { name: name.trim(), active, version: option.version } : { name: name.trim() },
      });
      onSaved();
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 401) onExpired();
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <RecordDialog title={(option ? 'Editar ' : 'Agregar ') + names[kind]} onClose={onClose} busy={busy}>
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          <div className="field">
            <label htmlFor="catalog-option-name">Nombre</label>
            <input
              className="form-input"
              id="catalog-option-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={kind === 'brands' ? 100 : kind === 'areas' ? 120 : 160}
            />
          </div>
          {option && kind !== 'brands' && (
            <>
              <label className="checkbox-field">
                <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
                Disponible para nuevas asignaciones
              </label>
              <p className="field-hint">
                Los equipos existentes conservan sus referencias aunque desactives este registro.
              </p>
            </>
          )}
        </fieldset>
        {error && (
          <div className="message error" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button className="primary-button" disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </form>
    </RecordDialog>
  );
}
