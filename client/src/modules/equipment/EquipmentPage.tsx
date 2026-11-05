import { useEffect, useState } from 'react';
import {
  Download,
  Eye,
  History,
  Plus,
  Printer,
  FileDown,
  RefreshCw,
  Search,
  Pencil,
  Archive,
} from 'lucide-react';
import { api, ApiError } from '../../shared/api';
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
import { errorMessage } from '../../shared/types';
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
  const [lastSaved, setLastSaved] = useState<EquipmentRecord | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const list = useResource(
    '/equipment?' + new URLSearchParams({ type, q: query, stateId, page: String(page) }),
    parseEquipmentPage,
    onExpired,
  );
  const options = useResource('/equipment/options', parseEquipmentOptions, onExpired);
  const writer = canEdit(session.user.roles);
  function openRecord(record: EquipmentRecord) {
    setNotice('');
    if (writer) setEditor({ record });
    else setView(record);
  }
  async function openPdf(record: EquipmentRecord) {
    if (pdfBusy) return;
    setPdfError('');
    if (record.type === 'TELEFONO' && writer) {
      setView(null);
      setCustody(record);
      return;
    }
    setPdfBusy(true);
    try {
      const { downloadEquipmentPdf } = await import('../../shared/pdf');
      await downloadEquipmentPdf(record);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setPdfError(errorMessage(failure));
    } finally {
      setPdfBusy(false);
    }
  }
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
          {lastSaved?.type === type && (
            <button
              type="button"
              className="text-button"
              disabled={pdfBusy}
              onClick={() => void openPdf(lastSaved)}
            >
              <FileDown size={15} />
              Generar PDF del equipo {lastSaved.id}
            </button>
          )}
        </div>
      )}
      {pdfError && (
        <div className="message error" role="alert">
          {pdfError}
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
                placeholder="Id, serial, IMEI o usuario"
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
        <p className="inventory-grid-hint">
          {writer
            ? 'Haz clic en cualquier fila para editar y actualizar el equipo.'
            : 'Haz clic en cualquier fila para consultar el equipo.'}
        </p>
        <EquipmentGrid
          type={type}
          records={list.data?.items ?? []}
          loading={list.loading}
          hint={query ? 'Prueba otra búsqueda.' : 'Agrega el primer equipo de esta sección.'}
          onOpen={openRecord}
          openLabel={writer ? 'Editar' : 'Ver'}
          selectedId={editor?.record?.id ?? view?.id}
          actions={(record) => (
            <div className="row-actions">
              <button
                className="icon-button"
                aria-label={'Ver equipo ' + record.id}
                title="Ver ficha"
                onClick={() => setView(record)}
              >
                <Eye size={15} />
              </button>
              {writer && (
                <>
                  <button
                    className="icon-button"
                    aria-label={'Generar PDF del equipo ' + record.id}
                    title="Generar PDF"
                    disabled={pdfBusy}
                    onClick={() => void openPdf(record)}
                  >
                    <FileDown size={15} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={'Editar equipo ' + record.id}
                    title="Editar equipo"
                    disabled={!options.data}
                    onClick={() => openRecord(record)}
                  >
                    <Pencil size={15} />
                  </button>
                  {record.stateCode !== 'BAJA' && (
                    <button
                      className="icon-button"
                      aria-label={'Dar de baja equipo ' + record.id}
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
          key={editor.record?.id ?? 'new'}
          record={editor.record}
          type={type}
          options={options.data}
          session={session}
          onExpired={onExpired}
          onClose={() => setEditor(null)}
          onModelAdded={modelAdded}
          onRetire={editor.record ? () => setRetiring(editor.record) : undefined}
          onSaved={(result, generatePdf) => {
            setEditor(null);
            setNotice(
              result.created
                ? 'Equipo registrado correctamente.'
                : 'Equipo actualizado.' + (result.reassigned ? ' Se guardó la nueva asignación.' : ''),
            );
            setLastSaved(result.item);
            if (result.created) setPage(1);
            list.reload();
            options.reload();
            if (generatePdf) void openPdf(result.item);
          }}
        />
      )}
      {editor && !options.data && (
        <RecordDialog
          title={editor.record ? 'Editar equipo ' + editor.record.id : 'Agregar equipo'}
          onClose={() => setEditor(null)}
        >
          <div className="record-body">
            {options.error ? (
              <div className="message error" role="alert">
                {options.error}
                <button type="button" className="text-button" onClick={options.reload}>
                  Reintentar
                </button>
              </div>
            ) : (
              <p role="status">Cargando los campos del equipo…</p>
            )}
          </div>
        </RecordDialog>
      )}
      {view && (
        <RecordDialog
          title={'Equipo ' + view.id}
          subtitle={view.brand + ' · ' + view.model}
          onClose={() => setView(null)}
          wide
        >
          <div className="record-body">
            <dl className="detail-grid">
              {[
                ['Id numérico', view.id],
                ['Código de inventario', view.code],
                ['Serial', view.serial],
                ['Estado', view.stateName],
                ['Nombre del equipo', view.hostname],
                ['Responsable', view.responsible],
                ['Área', view.area],
                ['Ubicación', view.location],
                ['IMEI', view.imeis.map((i) => i.value).join(' / ') || null],
                ['Línea', view.line],
                ['Equipo principal', view.parentId],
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
                      Id {c.id} · {c.model}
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
              {writer && (
                <button
                  className="secondary-button"
                  onClick={() => {
                    void openPdf(view);
                  }}
                >
                  <FileDown size={16} />
                  Generar PDF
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
          title="Eliminar equipo del inventario activo"
          description={
            'El equipo con Id ' +
            retiring.id +
            ' se marcará como baja. Se conservarán su serial, IMEI e histórico, y se cerrarán sus asignaciones y vínculos vigentes.'
          }
          action="Eliminar equipo"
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
            setLastSaved(null);
            setEditor((current) => (current?.record?.id === retiring.id ? null : current));
            setView((current) => (current?.id === retiring.id ? null : current));
            list.reload();
            options.reload();
          }}
        />
      )}
    </section>
  );
}
