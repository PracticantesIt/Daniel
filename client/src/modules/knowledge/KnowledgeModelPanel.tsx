import { useState } from 'react';
import type { FormEvent } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { Confirmation } from '../../shared/RecordsUI';
import { canEdit } from '../../shared/records';
import { errorMessage, parseModelCreated } from '../../shared/types';
import type { CatalogModel, CatalogOption, DeviceType, EntityId, Session } from '../../shared/types';

export const knowledgeModelTypes: Record<DeviceType, string> = {
  LAPTOP: 'Computadora',
  PC: 'PC',
  TELEFONO: 'Teléfono',
  OTRO: 'Otros dispositivos',
};
export function inactiveModelBody(model: CatalogModel) {
  return { name: model.name, brand: model.brand, type: model.type, active: false, version: model.version };
}
export function KnowledgeModelTable({
  models,
  selectedId,
  loading,
  onSelect,
}: {
  models: CatalogModel[];
  selectedId: EntityId | null;
  loading: boolean;
  onSelect: (model: CatalogModel) => void;
}) {
  return (
    <div className="knowledge-catalog-list" aria-busy={loading}>
      <table className="data-table knowledge-catalog-table">
        <caption className="sr-only">Modelos registrados</caption>
        <thead>
          <tr>
            <th scope="col">Nombre modelo</th>
            <th scope="col">Tipo modelo</th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={2} role="status">
                Cargando modelos…
              </td>
            </tr>
          ) : models.length === 0 ? (
            <tr>
              <td colSpan={2}>No hay modelos registrados.</td>
            </tr>
          ) : (
            models.map((model) => (
              <tr
                key={model.id}
                className={selectedId === model.id ? 'selected-row' : ''}
                onClick={() => onSelect(model)}
              >
                <td>
                  <button
                    type="button"
                    className="knowledge-catalog-row-button"
                    title={model.name + ' · ' + model.brand}
                    aria-label={'Seleccionar modelo ' + model.name + ' · ' + model.brand}
                    aria-pressed={selectedId === model.id}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelect(model);
                    }}
                  >
                    {model.name}
                  </button>
                  {!model.active && <span className="status-pill inactive">Inactivo</span>}
                </td>
                <td>{knowledgeModelTypes[model.type]}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
export function KnowledgeModelPanel({
  models,
  brands,
  loading = false,
  disabled = false,
  session,
  onExpired,
  onSaved,
}: {
  models: CatalogModel[];
  brands: CatalogOption[];
  loading?: boolean;
  disabled?: boolean;
  session: Session;
  onExpired: () => void;
  onSaved: (model: CatalogModel) => void;
}) {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [type, setType] = useState<DeviceType>('LAPTOP');
  const [selected, setSelected] = useState<CatalogModel | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [removing, setRemoving] = useState<CatalogModel | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const writer = canEdit(session.user.roles);
  const locked = busy || loading || disabled || removing !== null;
  const rows = models
    .filter((model) => showInactive || model.active)
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, 'es', { numeric: true }) ||
        a.brand.localeCompare(b.brand, 'es') ||
        a.id.localeCompare(b.id),
    );
  const brandNames = [
    ...new Set([...brands.map((item) => item.name), ...models.map((item) => item.brand)]),
  ].sort((a, b) => a.localeCompare(b, 'es'));
  function select(model: CatalogModel) {
    if (locked) return;
    setSelected(model);
    setName(model.name);
    setBrand(model.brand);
    setType(model.type);
    setError('');
    setNotice('');
  }
  function selectAfterSave(model: CatalogModel) {
    setSelected(model);
    setName(model.name);
    setBrand(model.brand);
    setType(model.type);
    if (!model.active) setShowInactive(true);
  }
  async function save(action: 'add' | 'update') {
    if (!writer || locked || (action === 'update' && !selected)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const body = { name: name.trim(), brand: brand.trim(), type };
      const result =
        action === 'add'
          ? parseModelCreated(
              await api('/catalogs/models', { method: 'POST', csrf: session.csrfToken, body }),
            )
          : parseModelCreated({
              created: false,
              model: await api('/catalogs/models/' + selected!.id, {
                method: 'PATCH',
                csrf: session.csrfToken,
                body: { ...body, active: true, version: selected!.version },
              }),
            });
      onSaved(result.model);
      selectAfterSave(result.model);
      setNotice(
        action === 'update'
          ? 'Modelo actualizado.'
          : result.created
            ? 'Modelo agregado.'
            : result.model.active
              ? 'Se seleccionó el modelo existente.'
              : 'El modelo ya existe y está inactivo. Usa Actualizar para activarlo.',
      );
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const button = (event.nativeEvent as SubmitEvent).submitter;
    void save(button instanceof HTMLButtonElement && button.value === 'update' ? 'update' : 'add');
  }
  return (
    <section className="knowledge-catalog-panel" aria-labelledby="knowledge-model-title">
      <header>
        <h2 id="knowledge-model-title">Modelos</h2>
        <span>{rows.length} registros</span>
      </header>
      <form onSubmit={submit}>
        <fieldset disabled={!writer || locked} className="knowledge-catalog-fields">
          <div className="field">
            <label htmlFor="knowledge-model-name">Modelo</label>
            <input
              className="form-input"
              id="knowledge-model-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={150}
              autoComplete="off"
              required
            />
          </div>
          <div className="knowledge-model-details">
            <div className="field">
              <label htmlFor="knowledge-model-type">Tipo</label>
              <select
                className="form-input"
                id="knowledge-model-type"
                value={type}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === 'LAPTOP' || value === 'PC' || value === 'TELEFONO' || value === 'OTRO')
                    setType(value);
                }}
              >
                {Object.entries(knowledgeModelTypes).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="knowledge-model-brand">Marca</label>
              <input
                className="form-input"
                id="knowledge-model-brand"
                list="knowledge-model-brands"
                value={brand}
                onChange={(event) => setBrand(event.target.value)}
                maxLength={100}
                autoComplete="off"
                required
              />
              <datalist id="knowledge-model-brands">
                {brandNames.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
            </div>
          </div>
        </fieldset>
        <div className="knowledge-catalog-actions">
          <button
            type="submit"
            className="primary-button compact-button"
            disabled={!writer || locked}
            aria-label="Agregar modelo"
          >
            <Plus size={14} />
            Agregar
          </button>
          <button
            type="submit"
            value="update"
            className="secondary-button compact-button"
            disabled={!writer || locked || !selected}
            aria-label="Actualizar modelo"
          >
            <Pencil size={14} />
            Actualizar
          </button>
          <button
            type="button"
            className="secondary-button compact-button knowledge-catalog-remove"
            disabled={!writer || locked || !selected?.active}
            aria-label="Eliminar modelo"
            onClick={() => {
              setError('');
              setRemoving(selected);
            }}
          >
            <Trash2 size={14} />
            Eliminar
          </button>
        </div>
      </form>
      <p className="knowledge-catalog-selection">
        {selected
          ? 'Seleccionado: ' +
            selected.name +
            ' · ' +
            selected.brand +
            (selected.active ? '' : ' · Inactivo: Actualizar lo vuelve a activar.')
          : 'Selecciona un modelo para actualizarlo o eliminarlo.'}
      </p>
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={showInactive}
          onChange={(event) => setShowInactive(event.target.checked)}
          disabled={locked}
        />
        Mostrar inactivos
      </label>
      <KnowledgeModelTable
        models={rows}
        selectedId={selected?.id ?? null}
        loading={loading}
        onSelect={select}
      />
      {error && (
        <div className="message error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="message success" role="status">
          {notice}
        </div>
      )}
      {removing && (
        <Confirmation
          title="Eliminar modelo"
          description={
            'Se retirará “' +
            removing.name +
            '” de las opciones nuevas. Los equipos y su histórico se conservarán.'
          }
          action="Eliminar"
          onClose={() => setRemoving(null)}
          onExpired={onExpired}
          onConfirm={async () => {
            if (!writer) throw new Error('Tu cuenta solo tiene permiso de consulta.');
            const model = parseModelCreated({
              created: false,
              model: await api('/catalogs/models/' + removing.id, {
                method: 'PATCH',
                csrf: session.csrfToken,
                body: inactiveModelBody(removing),
              }),
            }).model;
            onSaved(model);
            setSelected(null);
            setName('');
            setBrand('');
            setError('');
            setNotice('Modelo eliminado de las opciones nuevas.');
          }}
        />
      )}
    </section>
  );
}
