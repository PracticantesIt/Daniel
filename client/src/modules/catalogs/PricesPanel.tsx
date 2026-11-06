import { useState } from 'react';
import type { FormEvent } from 'react';
import { Pencil, Plus, RefreshCw, Search } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { EmptyState, PageFooter, RecordDialog, useResource } from '../../shared/RecordsUI';
import { canEdit, typeLabels } from '../../shared/records';
import { parsePrices, peso } from '../../shared/custody';
import type { Currency, ModelPrice } from '../../shared/custody';
import { errorMessage } from '../../shared/types';
import type { CatalogModel, CatalogOption, EntityId, Session } from '../../shared/types';
import { CatalogChoiceField } from '../../shared/CatalogChoiceField';
import { choiceLabel, resolveChoice } from '../../shared/catalogChoices';
import { ModelEditor } from './ModelEditor';

export function PricesPanel({
  models,
  brands = [],
  session,
  onExpired,
  onModelAdded,
}: {
  models: CatalogModel[];
  brands?: CatalogOption[];
  session: Session;
  onExpired: () => void;
  onModelAdded?: (model: CatalogModel) => void;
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
            <button className="primary-button compact-button" onClick={() => setEditor({ price: null })}>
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
          brands={brands}
          session={session}
          onModelAdded={onModelAdded}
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
export function PriceEditor({
  price,
  models,
  brands = [],
  session,
  onExpired,
  onClose,
  onSaved,
  onModelAdded,
}: {
  price: ModelPrice | null;
  models: CatalogModel[];
  brands?: CatalogOption[];
  session: Session;
  onExpired: () => void;
  onClose: () => void;
  onSaved: () => void;
  onModelAdded?: (model: CatalogModel) => void;
}) {
  const [modelId, setModelId] = useState<EntityId | null>(price?.modelId ?? null);
  const [modelText, setModelText] = useState(price ? price.model + ' · ' + price.brand : '');
  const [addedModels, setAddedModels] = useState<CatalogModel[]>([]);
  const [addingModel, setAddingModel] = useState(false);
  const [label, setLabel] = useState(price?.label ?? '');
  const [amount, setAmount] = useState(price?.amount ?? '');
  const [currency, setCurrency] = useState<Currency>(price?.currency ?? 'MXN');
  const [active, setActive] = useState(price?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const availableModels = [
    ...models.filter((model) => !addedModels.some((added) => added.id === model.id)),
    ...addedModels,
  ];
  const choices = availableModels
    .filter((model) => model.active || model.id === price?.modelId)
    .map((model) => ({ ...model, detail: model.brand + ' · ' + typeLabels[model.type] }));
  function changeModel(value: string) {
    setModelText(value);
    try {
      const selected = resolveChoice(value, choices, modelId);
      if (selected && selected.id !== modelId) {
        setModelId(selected.id);
        setCurrency(selected.type === 'TELEFONO' ? 'MXN' : 'USD');
      }
    } catch {
      // Keep typing available; ambiguous names are explained when saving.
    }
  }
  function initialModelName(): string {
    try {
      return resolveChoice(modelText, choices, modelId)?.name ?? modelText.trim();
    } catch {
      return modelText.trim();
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const selected = price ? null : resolveChoice(modelText, choices, modelId);
      if (!price && !selected) throw new Error('Selecciona un modelo sugerido o agrégalo con Nuevo modelo.');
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
          : { modelId: selected!.id, label: label.trim(), amount, currency },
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
    <>
      <RecordDialog
        title={price ? 'Editar precio' : 'Agregar precio'}
        subtitle="Precios por modelo y moneda"
        busy={busy}
        onClose={onClose}
      >
        <form onSubmit={save}>
          <fieldset disabled={busy}>
            <CatalogChoiceField
              id="price-model"
              label="Modelo"
              value={modelText}
              choices={choices}
              onChange={changeModel}
              required
              nameLimit={150}
              disabled={price !== null}
              onCreate={
                price
                  ? undefined
                  : () => {
                      setError('');
                      setAddingModel(true);
                    }
              }
              createLabel="Nuevo modelo"
              hint={
                price
                  ? 'El precio conserva el modelo con el que se registró.'
                  : 'Escribe para buscar o crea el modelo aquí con su marca sin perder el precio que estás capturando.'
              }
            />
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
      {addingModel && (
        <ModelEditor
          brands={brands}
          session={session}
          initialType={availableModels.find((model) => model.id === modelId)?.type ?? 'LAPTOP'}
          initialName={initialModelName()}
          onClose={() => setAddingModel(false)}
          onExpired={onExpired}
          onSaved={(_created, model) => {
            if (!model.active)
              throw new Error(
                'Ese modelo está inactivo. Reactívalo en Configuraciones o utiliza otro modelo.',
              );
            setAddedModels((items) => [...items.filter((item) => item.id !== model.id), model]);
            setModelText(choiceLabel({ ...model, detail: model.brand + ' · ' + typeLabels[model.type] }));
            if (model.id !== modelId) setCurrency(model.type === 'TELEFONO' ? 'MXN' : 'USD');
            setModelId(model.id);
            setError('');
            onModelAdded?.(model);
            setAddingModel(false);
          }}
        />
      )}
    </>
  );
}
