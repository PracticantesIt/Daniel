import { Pencil, Trash2 } from 'lucide-react';
import { EmptyState } from '../../shared/RecordsUI';
import type { CatalogModel, CatalogOption } from '../../shared/types';
import { icons, labels, typeLabels } from './catalogLabels';
import type { CatalogKey } from './catalogLabels';

/** Tabla de la página visible de un catálogo. */
export function CatalogTable({ tab, writer, loading, total, models, options, canRemove, onEditModel, onEditOption, onRemove }: {
  tab: CatalogKey;
  writer: boolean;
  loading: boolean;
  total: number;
  /** Modelos de la página visible. */
  models: CatalogModel[];
  /** Opciones de la página visible. */
  options: CatalogOption[];
  canRemove: (option: CatalogOption) => boolean;
  onEditModel: (model: CatalogModel) => void;
  onEditOption: (option: CatalogOption) => void;
  onRemove: (option: CatalogOption) => void;
}) {
  return (
    <div className="table-scroll" aria-busy={loading}>
      <table className="data-table stacked-table">
        <caption className="sr-only">{labels[tab]}</caption>
        <thead>
          <tr>
            <th>{tab === 'models' ? 'Modelo' : 'Nombre'}</th>
            {tab === 'models' && (
              <>
                <th>Marca</th>
                <th>Tipo</th>
              </>
            )}
            <th>Estado</th>
            {writer && <th>Acciones</th>}
          </tr>
        </thead>
        <tbody>
          {loading || total === 0 ? (
            <tr>
              <td colSpan={(tab === 'models' ? 4 : 2) + (writer ? 1 : 0)}>
                <EmptyState
                  loading={loading}
                  hint="Agrega un registro o cambia la búsqueda."
                />
              </td>
            </tr>
          ) : tab === 'models' ? (
            models.map((model) => {
              const Icon = icons[model.type];
              return (
                <tr key={model.id}>
                  <td>
                    <div className="table-user">
                      <span className="user-icon">
                        <Icon size={17} />
                      </span>
                      <strong>{model.name}</strong>
                    </div>
                  </td>
                  <td data-label="Marca">{model.brand}</td>
                  <td data-label="Tipo">{typeLabels[model.type]}</td>
                  <td data-label="Estado">
                    <span className={'status-pill ' + (model.active ? 'active' : 'inactive')}>
                      {model.active ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  {writer && (
                    <td data-column="actions">
                      <button
                        className="edit-button"
                        aria-label={'Editar ' + model.name}
                        onClick={() => onEditModel(model)}
                      >
                        <Pencil size={15} />
                        Editar
                      </button>
                    </td>
                  )}
                </tr>
              );
            })
          ) : (
            options.map((option) => (
              <tr key={option.id}>
                <td>
                  <strong>{option.name}</strong>
                </td>
                <td data-label="Estado">
                  <span className={'status-pill ' + (option.active ? 'active' : 'inactive')}>
                    {option.active ? 'Activo' : 'Inactivo'}
                  </span>
                </td>
                {writer && (
                  <td data-column="actions">
                    <div className="row-actions">
                      <button
                        className="edit-button"
                        aria-label={'Editar ' + option.name}
                        onClick={() => onEditOption(option)}
                      >
                        <Pencil size={15} />
                        Editar
                      </button>
                      {canRemove(option) && (
                          <button
                            className="icon-button"
                            aria-label={'Eliminar ' + option.name}
                            onClick={() => onRemove(option)}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                    </div>
                  </td>
                )}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
