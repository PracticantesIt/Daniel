import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { Confirmation, EmptyState } from '../../shared/RecordsUI';
import { canEdit } from '../../shared/records';
import { errorMessage, parseOptionCreated } from '../../shared/types';
import type { CatalogOption, Session } from '../../shared/types';

export interface KnowledgeOptionPanelProps {
  kind: 'areas' | 'locations';
  options: CatalogOption[];
  session: Session;
  onExpired: () => void;
  onSaved: (option: CatalogOption) => void;
  loading?: boolean;
  disabled?: boolean;
}

export function KnowledgeOptionPanel({
  kind,
  options,
  session,
  onExpired,
  onSaved,
  loading = false,
  disabled = false,
}: KnowledgeOptionPanelProps) {
  const writer = canEdit(session.user.roles);
  const label = kind === 'areas' ? 'Área' : 'Lugar';
  const singular = kind === 'areas' ? 'área' : 'lugar';
  const title = kind === 'areas' ? 'Áreas' : 'Lugares';
  const ending = kind === 'areas' ? 'a' : 'o';
  const maximum = kind === 'areas' ? 120 : 160;
  const [name, setName] = useState('');
  // Keep the selected version until the user selects another row. A background
  // catalog refresh must not silently replace the version behind this draft.
  const [selected, setSelected] = useState<CatalogOption | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState<CatalogOption | null>(null);
  const locked = busy || loading || disabled || removing !== null;
  const visible = options
    .filter((option) => option.active || showInactive)
    .sort((left, right) => left.name.localeCompare(right.name, 'es-MX', { sensitivity: 'base' }));
  const inputId = 'knowledge-' + kind + '-name';
  const selectionId = 'knowledge-' + kind + '-selection';

  function select(option: CatalogOption) {
    if (locked) return;
    setSelected(option);
    setName(option.name);
    setError('');
    setNotice('');
  }

  async function save(action: 'add' | 'update') {
    if (locked || !writer || (action === 'update' && !selected)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const value = name.normalize('NFC').trim().replace(/\s+/gu, ' ');
      if (!value || Array.from(value).length > maximum)
        throw new Error('Escribe un nombre de hasta ' + maximum + ' caracteres.');
      const response = await api('/catalogs/' + kind + (action === 'update' ? '/' + selected!.id : ''), {
        method: action === 'update' ? 'PATCH' : 'POST',
        csrf: session.csrfToken,
        body:
          action === 'update' ? { name: value, active: true, version: selected!.version } : { name: value },
      });
      const result =
        action === 'update'
          ? parseOptionCreated({ option: response, created: false })
          : parseOptionCreated(response);
      onSaved(result.option);
      setSelected(result.option);
      setName(result.option.name);
      if (!result.option.active) setShowInactive(true);
      setNotice(
        action === 'update'
          ? label +
              (selected?.active
                ? ' actualizad' + ending + '.'
                : ' reactivad' + ending + ' y actualizad' + ending + '.')
          : result.created
            ? label + ' agregad' + ending + '.'
            : result.option.active
              ? 'El nombre ya existe; se seleccionó el registro disponible.'
              : 'El nombre ya existe y está inactivo. Pulsa Actualizar para reactivarlo.',
      );
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="knowledge-catalog-panel" aria-labelledby={'knowledge-' + kind + '-title'}>
      <header>
        <h2 id={'knowledge-' + kind + '-title'}>{title}</h2>
        <span>{visible.length} registros</span>
      </header>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save('add');
        }}
      >
        <fieldset disabled={locked || !writer}>
          <div className="knowledge-catalog-fields">
            <div className="field">
              <label htmlFor={inputId}>{label}</label>
              <input
                id={inputId}
                className="form-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={maximum}
                required
                autoComplete="off"
                readOnly={!writer}
                aria-describedby={selectionId}
                placeholder="Escribe el nombre"
              />
            </div>
          </div>
          <div className="knowledge-catalog-actions">
            <button
              className="primary-button compact-button"
              type="submit"
              disabled={locked || !writer}
              aria-label={'Agregar ' + singular}
            >
              <Plus size={15} />
              Agregar
            </button>
            <button
              className="secondary-button compact-button"
              type="button"
              disabled={locked || !writer || !selected}
              onClick={() => void save('update')}
              aria-label={'Actualizar ' + singular}
            >
              <Pencil size={15} />
              Actualizar
            </button>
            <button
              className="secondary-button compact-button knowledge-catalog-remove"
              type="button"
              disabled={locked || !writer || !selected?.active}
              onClick={() => setRemoving(selected)}
              aria-label={'Eliminar ' + singular}
            >
              <Trash2 size={15} />
              Eliminar
            </button>
          </div>
        </fieldset>
      </form>
      <p className="knowledge-catalog-selection" id={selectionId}>
        {selected
          ? 'Seleccionado: Id ' +
            selected.id +
            (selected.active
              ? '. Actualizar guarda los cambios de este registro.'
              : '. Actualizar reactiva este registro.')
          : 'Selecciona una fila para actualizarla o eliminarla.'}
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
      <div className="knowledge-catalog-list" aria-busy={loading}>
        <table className="data-table knowledge-catalog-table">
          <caption className="sr-only">Catálogo de {title.toLocaleLowerCase('es-MX')}</caption>
          <thead>
            <tr>
              <th scope="col">{label}</th>
            </tr>
          </thead>
          <tbody>
            {loading || visible.length === 0 ? (
              <tr>
                <td>
                  <EmptyState
                    loading={loading}
                    title="No hay registros"
                    hint="Agrega un nombre o muestra los registros inactivos."
                  />
                </td>
              </tr>
            ) : (
              visible.map((option) => (
                <tr
                  key={option.id}
                  className={selected?.id === option.id ? 'selected-row' : undefined}
                  onClick={() => select(option)}
                >
                  <td>
                    <button
                      type="button"
                      className="text-button knowledge-catalog-row-button"
                      onClick={(event) => {
                        event.stopPropagation();
                        select(option);
                      }}
                      disabled={locked}
                      aria-label={'Seleccionar ' + singular + ' ' + option.name + ', Id ' + option.id}
                      aria-pressed={selected?.id === option.id}
                    >
                      {option.name}
                    </button>
                    {!option.active && <span className="status-pill inactive">Inactivo</span>}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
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
          title={'Eliminar ' + singular}
          description={
            'Se retirará "' +
            removing.name +
            '" de las opciones nuevas. Los equipos que ya lo utilizan conservarán sus datos e histórico.'
          }
          action="Eliminar"
          onClose={() => setRemoving(null)}
          onExpired={onExpired}
          onConfirm={async () => {
            if (!writer) throw new Error('Tu cuenta solo tiene permiso de consulta.');
            const option = parseOptionCreated({
              option: await api('/catalogs/' + kind + '/' + removing.id, {
                method: 'PATCH',
                csrf: session.csrfToken,
                body: { name: removing.name, active: false, version: removing.version },
              }),
              created: false,
            }).option;
            onSaved(option);
            setSelected(null);
            setName('');
            setError('');
            setNotice(label + ' eliminad' + ending + ' de las opciones nuevas.');
          }}
        />
      )}
    </section>
  );
}
