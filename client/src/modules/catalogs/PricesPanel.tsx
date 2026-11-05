import { useState } from 'react';
import type { FormEvent } from 'react';
import { Pencil, Plus, RefreshCw, Search } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { EmptyState, PageFooter, RecordDialog, useResource } from '../../shared/RecordsUI';
import { canEdit } from '../../shared/records';
import { parsePrices, peso } from '../../shared/custody';
import type { Currency, ModelPrice } from '../../shared/custody';
import { errorMessage } from '../../shared/types';
import type { CatalogModel, Session } from '../../shared/types';

export function PricesPanel({
  models,
  session,
  onExpired,
}: {
  models: CatalogModel[];
  session: Session;
  onExpired: () => void;
}) {
  const prices = useResource('/prices?inactive=1', parsePrices, onExpired);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<{ price: ModelPrice | null } | null>(null);
  const [notice, setNotice] = useState('');
  const writer = canEdit(session.user.roles);
  const search = query.trim().toLocaleLowerCase('es');
  const rows =
    prices.data?.filter((p) =>
      (p.model + ' ' + p.brand + ' ' + p.label + ' ' + p.amount + ' ' + p.currency)
        .toLocaleLowerCase('es')
        .includes(search),
    ) ?? [];
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / 20)));
  return (
    <>
      {notice && (
        <div className="message success" role="status">
          {notice}
        </div>
      )}
      <div className="data-panel">
        <div className="list-toolbar">
          <label className="search-input">
            <Search size={18} />
            <input
              aria-label="Buscar precios"
              placeholder="Modelo, etiqueta o importe"
              maxLength={120}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </label>
          {writer && (
            <button
              className="primary-button compact-button"
              onClick={() => setEditor({ price: null })}
              disabled={!models.some((m) => m.active)}
            >
              <Plus size={16} />
              Agregar precio
            </button>
          )}
          <button
            className="icon-button"
            aria-label="Recargar precios"
            disabled={prices.loading}
            onClick={prices.reload}
          >
            <RefreshCw size={17} />
          </button>
        </div>
        {prices.error && (
          <div className="message error table-error" role="alert">
            {prices.error}
          </div>
        )}
        <div className="table-scroll" aria-busy={prices.loading}>
          <table className="data-table">
            <caption className="sr-only">Precios de modelos</caption>
            <thead>
              <tr>
                <th>Modelo</th>
                <th>Marca</th>
                <th>Etiqueta</th>
                <th>Precio</th>
                <th>Estado</th>
                {writer && <th>Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {prices.loading || rows.length === 0 ? (
                <tr>
                  <td colSpan={writer ? 6 : 5}>
                    <EmptyState
                      loading={prices.loading}
                      hint="Agrega precios para seleccionarlos en las hojas de resguardo."
                    />
                  </td>
                </tr>
              ) : (
                rows.slice((current - 1) * 20, current * 20).map((p) => (
                  <tr key={p.id}>
                    <td>{p.model}</td>
                    <td>{p.brand}</td>
                    <td>{p.label}</td>
                    <td>{peso(p.amount, p.currency)}</td>
                    <td>
                      <span className={'status-pill ' + (p.active ? 'active' : 'inactive')}>
                        {p.active ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    {writer && (
                      <td>
                        <button
                          className="edit-button"
                          aria-label={'Editar precio ' + p.label}
                          onClick={() => setEditor({ price: p })}
                        >
                          <Pencil size={15} />
                          Editar
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PageFooter
          total={rows.length}
          page={current}
          pageSize={20}
          loading={prices.loading}
          onPage={setPage}
        />
      </div>
      <p className="module-note">
        Cada modelo admite varios precios. Desactivar o editar un precio conserva los resguardos ya generados.
      </p>
      {editor && (
        <PriceEditor
          price={editor.price}
          models={models}
          session={session}
          onExpired={onExpired}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            setNotice('Precio guardado correctamente.');
            prices.reload();
          }}
        />
      )}
    </>
  );
}
function PriceEditor({
  price,
  models,
  session,
  onExpired,
  onClose,
  onSaved,
}: {
  price: ModelPrice | null;
  models: CatalogModel[];
  session: Session;
  onExpired: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [modelId, setModelId] = useState<string>(price?.modelId ?? '');
  const [label, setLabel] = useState(price?.label ?? '');
  const [amount, setAmount] = useState(price?.amount ?? '');
  const [currency, setCurrency] = useState<Currency>(price?.currency ?? 'MXN');
  const [active, setActive] = useState(price?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/prices' + (price ? '/' + price.id : ''), {
        method: price ? 'PATCH' : 'POST',
        csrf: session.csrfToken,
        body: price
          ? {
              label: label.trim(),
              amount,
              currency,
              active,
              version: price.version,
            }
          : { modelId, label: label.trim(), amount, currency },
      });
      onSaved();
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <RecordDialog
      title={price ? 'Editar precio' : 'Agregar precio'}
      subtitle="Precios por modelo y moneda"
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          <div className="field">
            <label htmlFor="price-model">Modelo</label>
            <select
              className="form-input"
              id="price-model"
              value={modelId}
              onChange={(e) => {
                setModelId(e.target.value);
                setCurrency(models.find((m) => m.id === e.target.value)?.type === 'TELEFONO' ? 'MXN' : 'USD');
              }}
              required
              disabled={price !== null}
            >
              <option value="">Selecciona un modelo</option>
              {models
                .filter((m) => m.active || m.id === price?.modelId)
                .map((m) => (
                  <option value={m.id} key={m.id}>
                    {m.brand + ' · ' + m.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="price-label">Etiqueta</label>
            <input
              className="form-input"
              id="price-label"
              maxLength={100}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ej. Precio de reposición"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="price-currency">Moneda</label>
            <select
              id="price-currency"
              className="form-input"
              value={currency}
              onChange={(e) => setCurrency(e.target.value === 'USD' ? 'USD' : 'MXN')}
            >
              <option value="MXN">MXN · Pesos mexicanos</option>
              <option value="USD">USD · Dólares estadounidenses</option>
            </select>
            <p className="field-hint">
              Teléfonos usan MXN y el formato de cómputo usa USD. No se convierten importes.
            </p>
          </div>
          <div className="field">
            <label htmlFor="price-amount">{'Precio (' + currency + ')'}</label>
            <input
              className="form-input"
              id="price-amount"
              type="number"
              min="0"
              max="9999999999.99"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </div>
          {price && (
            <label className="checkbox-field">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
              Disponible en nuevos resguardos
            </label>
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
            {busy ? 'Guardando…' : 'Guardar precio'}
          </button>
        </div>
      </form>
    </RecordDialog>
  );
}
