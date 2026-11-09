import { useState } from 'react';
import {
  Boxes,
  Download,
  Laptop,
  Monitor,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { api } from '../../shared/api';
import { Confirmation, EmptyState, PageFooter, useResource } from '../../shared/RecordsUI';
import { canEdit, downloadCsv } from '../../shared/records';
import { parseCatalogs } from '../../shared/types';
import type { CatalogModel, CatalogOption, DeviceType, Session } from '../../shared/types';
import { ModelEditor } from './ModelEditor';
import { OptionEditor } from './OptionEditor';
import { PricesPanel } from './PricesPanel';
import { LabelSettingsDialog } from '../equipment/LabelSettingsDialog';
import type { OptionKind } from './OptionEditor';
type CatalogKey = 'models' | OptionKind;
const labels: Record<CatalogKey, string> = {
  models: 'Modelos',
  brands: 'Marcas',
  areas: 'Áreas',
  locations: 'Ubicaciones',
};
const singular: Record<CatalogKey, string> = {
  models: 'modelo',
  brands: 'marca',
  areas: 'área',
  locations: 'ubicación',
};
const typeLabels: Record<DeviceType, string> = {
  LAPTOP: 'Laptop',
  PC: 'PC',
  TELEFONO: 'Teléfono',
  OTRO: 'Otros dispositivos',
};
const normalize = (value: string): string =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');
const icons = { LAPTOP: Laptop, PC: Monitor, TELEFONO: Smartphone, OTRO: Boxes };
export function CatalogsPage({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const catalogs = useResource('/catalogs', parseCatalogs, onExpired);
  const writer = canEdit(session.user.roles);
  const [priceTab, setPriceTab] = useState(false);
  const [labelSettings, setLabelSettings] = useState(false);
  const [tab, setTab] = useState<CatalogKey>('models');
  const [type, setType] = useState<DeviceType | 'all'>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState('');
  const [modelEditor, setModelEditor] = useState<{ model?: CatalogModel } | null>(null);
  const [optionEditor, setOptionEditor] = useState<{ kind: OptionKind; option: CatalogOption | null } | null>(
    null,
  );
  const [removing, setRemoving] = useState<CatalogOption | null>(null);
  const search = normalize(query.trim());
  const models =
    catalogs.data?.models.filter(
      (m) => (type === 'all' || m.type === type) && normalize(m.name + ' ' + m.brand).includes(search),
    ) ?? [];
  const options =
    tab === 'models' ? [] : (catalogs.data?.[tab].filter((o) => normalize(o.name).includes(search)) ?? []);
  const total = tab === 'models' ? models.length : options.length;
  const visiblePage = Math.min(page, Math.max(1, Math.ceil(total / 20)));
  const offset = (visiblePage - 1) * 20;
  function selectTab(key: CatalogKey) {
    setPriceTab(false);
    setTab(key);
    setType('all');
    setQuery('');
    setPage(1);
  }
  function add() {
    setNotice('');
    if (tab === 'models') setModelEditor({});
    else setOptionEditor({ kind: tab, option: null });
  }
  function exportPage() {
    downloadCsv(
      tab === 'models' ? ['Modelo', 'Marca', 'Tipo', 'Estado'] : ['Nombre', 'Estado'],
      tab === 'models'
        ? models
            .slice(offset, offset + 20)
            .map((m) => [m.name, m.brand, typeLabels[m.type], m.active ? 'Activo' : 'Inactivo'])
        : options.slice(offset, offset + 20).map((o) => [o.name, o.active ? 'Activo' : 'Inactivo']),
      'catalogo-' + tab + '-pagina-' + visiblePage + '.csv',
    );
  }
  return (
    <section className="module-page">
      <header className="module-heading">
        <div>
          <p className="eyebrow">CONFIGURACIONES</p>
          <h1>Catálogos del inventario</h1>
          <p>Agrega modelos, marcas, áreas, ubicaciones y precios para tu inventario.</p>
        </div>
        {writer && (
          <div className="zebra-heading-actions">
            <button type="button" className="secondary-button" onClick={() => setLabelSettings(true)}>
              <Printer size={17} />
              Impresión Zebra
            </button>
            {!priceTab && (
              <button
                className="primary-button action-button"
                disabled={catalogs.loading || !catalogs.data}
                onClick={add}
              >
                <Plus size={17} />
                Agregar {singular[tab]}
              </button>
            )}
          </div>
        )}
      </header>
      {labelSettings && <LabelSettingsDialog onClose={() => setLabelSettings(false)} />}
      {notice && (
        <div className="message success" role="status">
          {notice}
        </div>
      )}
      <div className="catalog-summary">
        {(Object.keys(labels) as CatalogKey[]).map((key) => (
          <button
            key={key}
            className={!priceTab && tab === key ? 'selected' : ''}
            aria-pressed={!priceTab && tab === key}
            onClick={() => selectTab(key)}
          >
            <span>{labels[key]}</span>
            <strong>{catalogs.data ? catalogs.data[key].length : '—'}</strong>
          </button>
        ))}
        <button
          className={priceTab ? 'selected' : ''}
          aria-pressed={priceTab}
          onClick={() => setPriceTab(true)}
        >
          <span>Precios</span>
          <strong>MXN / USD</strong>
        </button>
      </div>
      {priceTab ? (
        <PricesPanel
          models={catalogs.data?.models ?? []}
          brands={catalogs.data?.brands ?? []}
          session={session}
          onExpired={onExpired}
          onModelAdded={(model) =>
            catalogs.setData((current) =>
              current
                ? {
                    ...current,
                    models: [...current.models.filter((item) => item.id !== model.id), model],
                  }
                : current,
            )
          }
        />
      ) : (
        <>
          <div className="data-panel">
            <div className="list-toolbar">
              <label className="search-input">
                <Search size={18} />
                <input
                  aria-label={'Buscar ' + labels[tab].toLowerCase()}
                  placeholder={'Buscar ' + labels[tab].toLowerCase()}
                  value={query}
                  maxLength={120}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                />
              </label>
              {tab === 'models' && (
                <label className="state-filter">
                  Tipo
                  <select
                    value={type}
                    onChange={(e) => {
                      const value = e.target.value;
                      if (
                        value === 'all' ||
                        value === 'LAPTOP' ||
                        value === 'PC' ||
                        value === 'TELEFONO' ||
                        value === 'OTRO'
                      ) {
                        setType(value);
                        setPage(1);
                      }
                    }}
                  >
                    <option value="all">Todos</option>
                    {(Object.keys(typeLabels) as DeviceType[]).map((key) => (
                      <option key={key} value={key}>
                        {typeLabels[key]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                className="icon-button"
                aria-label="Exportar página CSV"
                onClick={exportPage}
                disabled={catalogs.loading || total === 0}
              >
                <Download size={17} />
              </button>
              <button
                className="icon-button"
                aria-label="Recargar catálogos"
                onClick={catalogs.reload}
                disabled={catalogs.loading}
              >
                <RefreshCw size={17} />
              </button>
            </div>
            {catalogs.error && (
              <div className="message error table-error" role="alert">
                {catalogs.error}
              </div>
            )}
            <div className="table-scroll" aria-busy={catalogs.loading}>
              <table className="data-table">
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
                  {catalogs.loading || total === 0 ? (
                    <tr>
                      <td colSpan={(tab === 'models' ? 4 : 2) + (writer ? 1 : 0)}>
                        <EmptyState
                          loading={catalogs.loading}
                          hint="Agrega un registro o cambia la búsqueda."
                        />
                      </td>
                    </tr>
                  ) : tab === 'models' ? (
                    models.slice(offset, offset + 20).map((model) => {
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
                          <td>{model.brand}</td>
                          <td>{typeLabels[model.type]}</td>
                          <td>
                            <span className={'status-pill ' + (model.active ? 'active' : 'inactive')}>
                              {model.active ? 'Activo' : 'Inactivo'}
                            </span>
                          </td>
                          {writer && (
                            <td>
                              <button
                                className="edit-button"
                                aria-label={'Editar ' + model.name}
                                onClick={() => setModelEditor({ model })}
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
                    options.slice(offset, offset + 20).map((option) => (
                      <tr key={option.id}>
                        <td>
                          <strong>{option.name}</strong>
                        </td>
                        <td>
                          <span className={'status-pill ' + (option.active ? 'active' : 'inactive')}>
                            {option.active ? 'Activo' : 'Inactivo'}
                          </span>
                        </td>
                        {writer && (
                          <td>
                            <div className="row-actions">
                              <button
                                className="edit-button"
                                aria-label={'Editar ' + option.name}
                                onClick={() => setOptionEditor({ kind: tab, option })}
                              >
                                <Pencil size={15} />
                                Editar
                              </button>
                              {tab === 'brands' &&
                                session.user.roles.includes('ADMIN') &&
                                !catalogs.data?.models.some((m) => m.brandId === option.id) && (
                                  <button
                                    className="icon-button"
                                    aria-label={'Eliminar ' + option.name}
                                    onClick={() => setRemoving(option)}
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
            <PageFooter
              total={total}
              page={visiblePage}
              pageSize={20}
              loading={catalogs.loading}
              onPage={setPage}
            />
          </div>
          <p className="module-note">
            Las marcas y los modelos admiten texto libre. Puedes desactivar modelos, áreas y ubicaciones
            conservando los equipos ya registrados.
          </p>
          {modelEditor && catalogs.data && (
            <ModelEditor
              brands={catalogs.data.brands}
              session={session}
              initialType={type === 'all' ? 'LAPTOP' : type}
              model={modelEditor.model}
              onClose={() => setModelEditor(null)}
              onExpired={onExpired}
              onSaved={(created) => {
                setNotice(
                  modelEditor.model
                    ? 'Modelo actualizado.'
                    : created
                      ? 'Modelo agregado.'
                      : 'El modelo ya existe en el catálogo.',
                );
                setModelEditor(null);
                catalogs.reload();
              }}
            />
          )}
          {optionEditor && (
            <OptionEditor
              kind={optionEditor.kind}
              option={optionEditor.option}
              session={session}
              onClose={() => setOptionEditor(null)}
              onExpired={onExpired}
              onSaved={() => {
                setOptionEditor(null);
                setNotice('Catálogo guardado.');
                catalogs.reload();
              }}
            />
          )}
          {removing && (
            <Confirmation
              title="Eliminar marca sin modelos"
              description={'Se eliminará “' + removing.name + '”, que no tiene modelos asociados.'}
              action="Eliminar marca"
              onClose={() => setRemoving(null)}
              onExpired={onExpired}
              onConfirm={async () => {
                await api('/catalogs/brands/' + removing.id + '/remove', {
                  method: 'POST',
                  body: { version: removing.version },
                  csrf: session.csrfToken,
                });
                setNotice('Marca eliminada.');
                catalogs.reload();
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
