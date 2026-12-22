import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../../shared/api';
import { useResource } from '../../shared/RecordsUI';
import { errorMessage } from '../../shared/types';
import type { EntityId, Session } from '../../shared/types';

function parseSnapshot(value: unknown) {
  const row = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const text = (key: string) => typeof row[key] === 'string' ? row[key] as string : '';
  return { date: text('date').slice(0, 10), amount: text('amount'), model: text('model') };
}

/** Corrige fecha, importe y modelo de un resguardo que todavía no se envía ni se firma. */
export function CustodyEditForm({ id, session, onExpired, onSaved, onCancel }: {
  id: EntityId; session: Session; onExpired: () => void; onSaved: () => void; onCancel: () => void;
}) {
  const current = useResource('/custody/' + id + '/pdf-data', parseSnapshot, onExpired);
  const [values, setValues] = useState<{ date: string; amount: string; model: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const form = values ?? current.data;
  if (current.error) return <p className="message error" role="alert">{current.error}</p>;
  if (!form) return <p className="message" role="status">Cargando resguardo…</p>;
  const change = (key: 'date' | 'amount' | 'model', value: string) => setValues({ ...form, [key]: value });
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !form) return;
    setBusy(true); setError('');
    try {
      await api('/custody/' + id, { method: 'PATCH', body: { date: form.date, amount: form.amount, model: form.model.trim() }, csrf: session.csrfToken });
      onSaved();
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  return <form className="signed-upload" onSubmit={save}>
    <label className="field"><span>Fecha</span>
      <input className="form-input" type="date" value={form.date} onChange={(e) => change('date', e.target.value)} required disabled={busy} /></label>
    <label className="field"><span>Importe</span>
      <input className="form-input" type="number" min="0" max="9999999999.99" step="0.01" value={form.amount}
        onChange={(e) => change('amount', e.target.value)} required disabled={busy} /></label>
    <label className="field"><span>Modelo</span>
      <input className="form-input" maxLength={150} value={form.model} onChange={(e) => change('model', e.target.value)} required disabled={busy} /></label>
    <p className="field-hint">Al guardar se regenera el documento y el PDF se prepara de nuevo. Solo se puede editar antes de enviarlo a firma.</p>
    {error && <p className="message error" role="alert">{error}</p>}
    <button className="primary-button" disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</button>
    <button type="button" className="text-button" disabled={busy} onClick={onCancel}>Cancelar</button>
  </form>;
}
