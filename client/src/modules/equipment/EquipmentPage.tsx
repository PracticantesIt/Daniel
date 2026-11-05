import { useEffect, useState } from 'react';
import {
  Download,
  Eye,
  History,
  Plus,
  Printer,
  FileText,
  RefreshCw,
  Search,
  Pencil,
  Archive,
} from 'lucide-react';
import { api } from '../../shared/api';
import { Confirmation, PageFooter, RecordDialog, useResource } from '../../shared/RecordsUI';
import {
  canEdit,
  downloadCsv,
  formatDate,
  parseEquipmentOptions,
  parseEquipmentPage,
  typeLabels,
} from '../../shared/records';
import type { EquipmentRecord } from '../../shared/records';
import type { CatalogModel, DeviceType, Session } from '../../shared/types';
import { EquipmentEditor } from './EquipmentEditor';

import { EquipmentGrid, equipmentColumns } from './EquipmentGrid';
import { CustodyDialog } from './CustodyDialog';
export function EquipmentPage({
  type,
  session,
  onExpired,
}: {
  type: DeviceType;
  session: Session;
  onExpired: () => void;
}) {
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [stateId, setStateId] = useState('all');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<{ record: EquipmentRecord | null } | null>(null);
  const [view, setView] = useState<EquipmentRecord | null>(null);
  const [retiring, setRetiring] = useState<EquipmentRecord | null>(null);
  const [custody, setCustody] = useState<EquipmentRecord | null>(null);
  const [notice, setNotice] = useState('');
  const list = useResource(
    '/equipment?' + new URLSearchParams({ type, q: query, stateId, page: String(page) }),
    parseEquipmentPage,
    onExpired,
  );
  const options = useResource('/equipment/options', parseEquipmentOptions, onExpired);
  const writer = canEdit(session.user.roles);
  useEffect(() => {
    if (list.data && !list.loading && page > Math.max(1, Math.ceil(list.data.total / list.data.pageSize)))
      setPage(Math.max(1, Math.ceil(list.data.total / list.data.pageSize)));
  }, [list.data, list.loading, page]);
  function modelAdded(model: CatalogModel) {
    options.setData((current) =>
      current
        ? {
            ...current,
            catalogs: {
              ...current.catalogs,
              models: [...current.catalogs.models.filter((item) => item.id !== model.id), model],
            },
          }
        : current,
    );
  }
  function exportPage() {
    if (!list.data) return;
    const columns = equipmentColumns(type);
    downloadCsv(
      columns.map((c) => c.label),
      list.data.items.map((record) => columns.map((c) => c.value(record))),
      type.toLowerCase() + '-pagina-' + page + '.csv',
    );
  }
  return (
    <section className="module-page">
      <header className="module-heading">
        <div>
          <p className="eyebrow">INVENTARIO DE EQUIPOS</p>
          <h1>{typeLabels[type]}</h1>
          <p>Consulta, asigna y administra cada unidad de tu inventario.</p>
        </div>
        {writer && (
          <button
            className="primary-button action-button"
            disabled={!options.data || options.loading}
            onClick={() => {
              setNotice('');
              setEditor({ record: null });
            }}
          >
            <Plus size={17} />
            Agregar equipo
          </button>
        )}
      </header>
      {notice && (
        <div className="message success" role="status">
          {notice}
        </div>
      )}
      {options.error && (
        <div className="message error" role="alert">
          {options.error}{' '}
          <button className="text-button" onClick={options.reload}>
            Reintentar
          </button>
        </div>
      )}
      <div className="data-panel">
        <div className="list-toolbar">
          <form
            className="search-form"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(draft.trim());
              setPage(1);
            }}
          >
            <label className="search-input">
              <Search size={18} />
              <input
                aria-label="Buscar equipos"
                placeholder="Código, serial, IMEI o responsable"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={120}
              />
            </label>
            <button className="icon-button" aria-label="Buscar">
              <Search size={17} />
            </button>
          </form>
          <label className="state-filter">
            Estado
            <select
              value={stateId}
              onChange={(e) => {
                setStateId(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">Todos</option>
              {options.data?.states.map((state) => (
                <option key={state.id} value={state.id}>
                  {state.name}
                </option>
              ))}
            </select>
          </label>
          <button
            className="icon-button"
            aria-label="Exportar página CSV"
            title="Exportar página CSV"
            onClick={exportPage}
            disabled={list.loading || !list.data?.items.length}
          >
            <Download size={17} />
          </button>
          <button
            className="icon-button"
            aria-label="Recargar equipos"
            onClick={() => {
              list.reload();
              options.reload();
            }}
            disabled={list.loading}
          >
            <RefreshCw size={17} />
          </button>
        </div>
        {list.error && (
          <div className="message error table-error" role="alert">
            {list.error}
          </div>
        )}
        <EquipmentGrid
          type={type}
          records={list.data?.items ?? []}
          loading={list.loading}
          hint={query ? 'Prueba otra búsqueda.' : 'Agrega el primer equipo de esta sección.'}
          actions={(record) => (
            <div className="row-actions">
              <button
                className="icon-button"
                aria-label={'Ver ' + record.code}
                title="Ver ficha"
                onClick={() => setView(record)}
              >
                <Eye size={15} />
              </button>
              {writer && (
                <>
                  {type === 'TELEFONO' && (
                    <button
                      className="icon-button"
                      aria-label={'Generar resguardo de ' + record.code}
                      title="Hoja de resguardo"
                      onClick={() => setCustody(record)}
                    >
                      <FileText size={15} />
                    </button>
                  )}
                  <button
                    className="icon-button"
                    aria-label={'Editar ' + record.code}
                    title="Editar equipo"
                    disabled={!options.data}
                    onClick={() => {
                      setNotice('');
                      setEditor({ record });
                    }}
                  >
                    <Pencil size={15} />
                  </button>
                  {record.stateCode !== 'BAJA' && (
                    <button
                      className="icon-button"
                      aria-label={'Dar de baja ' + record.code}
                      title="Dar de baja"
                      onClick={() => setRetiring(record)}
                    >
                      <Archive size={15} />
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        />
        <PageFooter
          total={list.data?.total ?? 0}
          page={page}
          pageSize={20}
          loading={list.loading}
          onPage={setPage}
        />
      </div>
      <p className="module-note">
        Seriales e IMEI únicos. Las reasignaciones y bajas quedan registradas en el histórico.
      </p>
      {editor && options.data && (
        <EquipmentEditor
          record={editor.record}
          type={type}
          options={options.data}
          session={session}
          onExpired={onExpired}
          onClose={() => setEditor(null)}
          onModelAdded={modelAdded}
          onSaved={(result) => {
            setEditor(null);
            setNotice(
              result.created
                ? 'Equipo registrado correctamente.'
                : 'Equipo actualizado.' + (result.reassigned ? ' Se guardó la nueva asignación.' : ''),
            );
            setPage(1);
            list.reload();
            options.reload();
          }}
        />
      )}
      {view && (
        <RecordDialog
          title={view.code}
          subtitle={view.brand + ' · ' + view.model}
          onClose={() => setView(null)}
          wide
        >
          <div className="record-body">
            <dl className="detail-grid">
              {[
                ['Serial', view.serial],
                ['Estado', view.stateName],
                ['Nombre del equipo', view.hostname],
                ['Responsable', view.responsible],
                ['Área', view.area],
                ['Ubicación', view.location],
                ['IMEI', view.imeis.map((i) => i.value).join(' / ') || null],
                ['Línea', view.line],
                ['Equipo principal', view.parentCode],
                ['Registro', formatDate(view.createdAt)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value ?? '—'}</dd>
                </div>
              ))}
            </dl>
            {view.description && (
              <section className="detail-section">
                <h3>Descripción</h3>
                <p>{view.description}</p>
              </section>
            )}
            {view.notes && (
              <section className="detail-section">
                <h3>Observaciones</h3>
                <p className="preserve-lines">{view.notes}</p>
              </section>
            )}
            {view.components.length > 0 && (
              <section className="detail-section">
                <h3>Accesorios vinculados</h3>
                <ul>
                  {view.components.map((c) => (
                    <li key={c.id}>
                      {c.code} · {c.model}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <div className="detail-actions">
              <a className="secondary-button" href={'#historico?equipo=' + view.id}>
                <History size={16} />
                Ver histórico
              </a>
              <button className="secondary-button" onClick={() => window.print()}>
                <Printer size={16} />
                Imprimir ficha
              </button>
              {writer && type === 'TELEFONO' && (
                <button
                  className="secondary-button"
                  onClick={() => {
                    setCustody(view);
                    setView(null);
                  }}
                >
                  <FileText size={16} />
                  Hoja de resguardo
                </button>
              )}
              {writer && (
                <button
                  className="primary-button compact-button"
                  disabled={!options.data}
                  onClick={() => {
                    setEditor({ record: view });
                    setView(null);
                  }}
                >
                  Editar equipo
                </button>
              )}
            </div>
          </div>
        </RecordDialog>
      )}
      {custody && options.data && (
        <CustodyDialog
          record={custody}
          models={options.data.catalogs.models}
          session={session}
          onExpired={onExpired}
          onClose={() => setCustody(null)}
        />
      )}
      {retiring && (
        <Confirmation
          title="Dar de baja equipo"
          description={
            'Se conservará ' +
            retiring.code +
            ' con su serial e IMEI, y se cerrarán sus asignaciones y vínculos vigentes.'
          }
          action="Dar de baja"
          reason
          onClose={() => setRetiring(null)}
          onExpired={onExpired}
          onConfirm={async (reason) => {
            await api('/equipment/' + retiring.id + '/retire', {
              method: 'POST',
              body: { version: retiring.version, reason },
              csrf: session.csrfToken,
            });
            setNotice('Equipo dado de baja. Su histórico se conserva.');
            list.reload();
            options.reload();
          }}
        />
      )}
    </section>
  );
}
