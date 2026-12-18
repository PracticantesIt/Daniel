import { useState } from 'react';
import { Plus, Printer } from 'lucide-react';
import { api } from '../../shared/api';
import { Confirmation, PageFooter, useResource } from '../../shared/RecordsUI';
import { canEdit, downloadCsv } from '../../shared/records';
import { parseCatalogs } from '../../shared/types';
import type { CatalogModel, CatalogOption, DeviceType, Session } from '../../shared/types';
import { ModelEditor } from './ModelEditor';
import { OptionEditor } from './OptionEditor';
import { PricesPanel } from './PricesPanel';
import { LabelSettingsDialog } from '../equipment/LabelSettingsDialog';
import type { OptionKind } from './OptionEditor';
import { CatalogTable } from './CatalogTable';
import { CatalogToolbar } from './CatalogToolbar';
import { labels, normalize, singular, typeLabels } from './catalogLabels';
import type { CatalogKey } from './catalogLabels';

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
            <CatalogToolbar
              tab={tab}
              query={query}
              type={type}
              loading={catalogs.loading}
              total={total}
              onQuery={(value) => {
                setQuery(value);
                setPage(1);
              }}
              onType={(value) => {
                setType(value);
                setPage(1);
              }}
              onExport={exportPage}
              onReload={catalogs.reload}
            />
            {catalogs.error && (
              <div className="message error table-error" role="alert">
                {catalogs.error}
              </div>
            )}
            <CatalogTable
              tab={tab}
              writer={writer}
              loading={catalogs.loading}
              total={total}
              models={models.slice(offset, offset + 20)}
              options={options.slice(offset, offset + 20)}
              canRemove={(option) =>
                tab === 'brands' &&
                session.user.roles.includes('ADMIN') &&
                !catalogs.data?.models.some((m) => m.brandId === option.id)
              }
              onEditModel={(model) => setModelEditor({ model })}
              onEditOption={(option) => {
                if (tab !== 'models') setOptionEditor({ kind: tab, option });
              }}
              onRemove={setRemoving}
            />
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
