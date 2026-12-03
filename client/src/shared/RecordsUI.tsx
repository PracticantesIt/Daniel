import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Database, X } from 'lucide-react';
import { api, ApiError } from './api';
import { errorMessage } from './types';

export function useResource<T>(endpoint: string | null, parse: (value: unknown) => T, onExpired: () => void) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    if (endpoint === null) {
      setData(null);
      setError('');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api(endpoint, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setData(parse(result));
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 401) onExpired();
        else {
          setError(errorMessage(failure));
          setData(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [endpoint, parse, onExpired, revision]);
  return { data, setData, error, loading: endpoint !== null && loading, reload };
}

export function useOptionSearch<T>(path: string, search: string | null, parse: (value: unknown) => T, onExpired: () => void) {
  const [settled, setSettled] = useState('');
  const term = search?.trim() ?? '';
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(term), term ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [term]);
  const waiting = search !== null && term !== settled;
  const endpoint = search === null || waiting ? null
    : path + (path.includes('?') ? '&' : '?') + new URLSearchParams({ q: term });
  const result = useResource(endpoint, parse, onExpired);
  const loading = waiting || result.loading;
  return { data: endpoint === null || loading ? null : result.data, loading, error: endpoint === null ? '' : result.error };
}
export function RecordDialog({
  title,
  subtitle,
  children,
  onClose,
  busy = false,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  wide?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={'admin-dialog record-dialog' + (wide ? ' wide-dialog' : '')}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="dialog-heading">
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button
          className="icon-button"
          type="button"
          aria-label="Cerrar formulario"
          onClick={onClose}
          disabled={busy}
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function PageFooter({
  total,
  page,
  pageSize,
  loading,
  onPage,
}: {
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="list-footer">
      <span>
        {total} registro{total === 1 ? '' : 's'}
      </span>
      <div className="pagination">
        <button
          className="icon-button"
          disabled={loading || page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label="Página anterior"
        >
          <ChevronLeft size={17} />
        </button>
        <span>
          Página {page} de {pages}
        </span>
        <button
          className="icon-button"
          disabled={loading || page >= pages}
          onClick={() => onPage(page + 1)}
          aria-label="Página siguiente"
        >
          <ChevronRight size={17} />
        </button>
      </div>
    </div>
  );
}
export function EmptyState({
  loading,
  title = 'No se encontraron registros',
  hint = 'Prueba otros filtros o agrega un registro.',
}: {
  loading: boolean;
  title?: string;
  hint?: string;
}) {
  return (
    <div className="table-empty" role={loading ? 'status' : undefined}>
      {loading ? (
        'Cargando registros…'
      ) : (
        <>
          <Database size={28} />
          <strong>{title}</strong>
          <span>{hint}</span>
        </>
      )}
    </div>
  );
}
export function Confirmation({
  title,
  description,
  action,
  onClose,
  onConfirm,
  reason = false,
  onExpired,
}: {
  title: string;
  description: string;
  action: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
  reason?: boolean;
  onExpired: () => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm(note.trim());
      onClose();
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 401) onExpired();
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <RecordDialog title={title} onClose={onClose} busy={busy}>
      <form onSubmit={submit}>
        <p className="confirm-description">{description}</p>
        {reason && (
          <div className="field">
            <label htmlFor="change-reason">Motivo</label>
            <textarea
              id="change-reason"
              className="form-input form-textarea"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              required
              maxLength={255}
              rows={3}
            />
          </div>
        )}
        {error && (
          <div className="message error" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-actions">
          <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button className="danger-button" disabled={busy}>
            {busy ? 'Guardando…' : action}
          </button>
        </div>
      </form>
    </RecordDialog>
  );
}
