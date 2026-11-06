import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Boxes, X } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { errorMessage, parseModelCreated } from '../../shared/types';
import type { CatalogModel, CatalogOption, DeviceType, Session } from '../../shared/types';

interface Props {
  brands: CatalogOption[];
  session: Session;
  initialType: DeviceType;
  model?: CatalogModel;
  fixedType?: DeviceType;
  initialName?: string;
  onClose: () => void;
  onSaved: (created: boolean, model: CatalogModel) => void;
  onExpired: () => void;
}
export function ModelEditor({
  brands,
  session,
  initialType,
  model,
  fixedType,
  initialName = '',
  onClose,
  onSaved,
  onExpired,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(model?.name ?? initialName);
  const [brand, setBrand] = useState(model?.brand ?? '');
  const [type, setType] = useState<DeviceType>(model?.type ?? fixedType ?? initialType);
  const [active, setActive] = useState(model?.active ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      if (model) {
        const result = await api('/catalogs/models/' + model.id, {
          method: 'PATCH',
          csrf: session.csrfToken,
          body: { name: name.trim(), brand: brand.trim(), type, active, version: model.version },
        });
        onSaved(false, parseModelCreated({ model: result, created: false }).model);
      } else {
        const result = parseModelCreated(
          await api('/catalogs/models', {
            method: 'POST',
            csrf: session.csrfToken,
            body: { name: name.trim(), brand: brand.trim(), type },
          }),
        );
        onSaved(result.created, result.model);
      }
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="admin-dialog"
      aria-labelledby="model-editor-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      <div className="dialog-heading">
        <div className="dialog-icon">
          <Boxes size={23} />
        </div>
        <div>
          <h2 id="model-editor-title">{model ? 'Editar modelo' : 'Agregar modelo'}</h2>
          <p>Amplía el catálogo de equipos.</p>
        </div>
        <button
          type="button"
          className="icon-button"
          disabled={saving}
          onClick={onClose}
          aria-label="Cerrar formulario"
        >
          <X size={20} />
        </button>
      </div>
      <form onSubmit={save}>
        <fieldset disabled={saving}>
          <div className="field">
            <label htmlFor="model-type">Tipo de equipo</label>
            <select
              className="form-input"
              id="model-type"
              value={type}
              disabled={fixedType !== undefined}
              onChange={(event) => {
                const value = event.target.value;
                if (value === 'LAPTOP' || value === 'PC' || value === 'TELEFONO' || value === 'OTRO')
                  setType(value);
              }}
            >
              <option value="LAPTOP">Laptop</option>
              <option value="PC">PC</option>
              <option value="TELEFONO">Teléfono</option>
              <option value="OTRO">Otros dispositivos</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="model-brand">Marca</label>
            <input
              className="form-input"
              id="model-brand"
              list="catalog-brand-options"
              value={brand}
              onChange={(event) => setBrand(event.target.value)}
              required
              maxLength={100}
              autoComplete="off"
              placeholder="Selecciona o escribe una nueva marca"
            />
            <datalist id="catalog-brand-options">
              {brands.map((item) => (
                <option key={item.id} value={item.name} />
              ))}
            </datalist>
            <p className="field-hint">Puedes escribir una marca nueva; se guardará con el modelo.</p>
          </div>
          <div className="field">
            <label htmlFor="model-name">Nombre del modelo</label>
            <input
              className="form-input"
              id="model-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={150}
              autoComplete="off"
              placeholder="Ej. EliteBook 840 G11"
            />
          </div>
          {model && (
            <label className="checkbox-field">
              <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
              Modelo activo
            </label>
          )}
        </fieldset>
        {error && (
          <div className="message error" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-actions">
          <button type="button" className="secondary-button" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button className="primary-button" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar modelo'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
