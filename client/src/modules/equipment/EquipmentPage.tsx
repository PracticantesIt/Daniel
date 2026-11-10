import { useEffect, useState } from 'react';
import { Download, Eye, History, FileDown, RefreshCw, Search, Pencil, Archive, Printer, Layers } from 'lucide-react';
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
import type { CatalogModel, CatalogOption, DeviceType, Session } from '../../shared/types';
import { EquipmentEditor } from './EquipmentEditor';

import { EquipmentGrid, equipmentColumns } from './EquipmentGrid';
import { CustodyDialog } from './CustodyDialog';
import { LabelSettingsDialog } from './LabelSettingsDialog';
import { equipmentLabel } from '../../shared/equipmentLabel';
import { readZebraSettings, sendZebraLabel } from '../../shared/zebraPrint';
import { errorMessage } from '../../shared/types';
import { assetHref } from '../assets/assetModel';
import { equipmentTypes, modules } from '../../shared/modules';

const searchPrompts: Record<DeviceType, string> = {
  LAPTOP: 'Id, serie, modelo o usuario',
  PC: 'Id, serie, modelo o usuario',
  TELEFONO: 'Id, IMEI, número, modelo o usuario',
  OTRO: 'Id, modelo o usuario',
};
const identificationNotes: Record<DeviceType, string> = {
  LAPTOP: 'Números de serie únicos. Las reasignaciones y bajas quedan registradas en el histórico.',
  PC: 'Números de serie únicos. Las reasignaciones y bajas quedan registradas en el histórico.',
  TELEFONO: 'IMEI únicos. Las reasignaciones y bajas quedan registradas en el histórico.',
  OTRO: 'Cada dispositivo conserva su Id numérico y su histórico de asignaciones y bajas.',
};
function isComputer(type: DeviceType): boolean {
  return type === 'LAPTOP' || type === 'PC';
}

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
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<{
    record: EquipmentRecord | null;
    revision: number;
  }>({ record: null, revision: 0 });
  const [view, setView] = useState<EquipmentRecord | null>(null);
  const [retiring, setRetiring] = useState<EquipmentRecord | null>(null);
  const [custody, setCustody] = useState<EquipmentRecord | null>(null);
  const [notice, setNotice] = useState('');
  const [lastSaved, setLastSaved] = useState<EquipmentRecord | null>(null);
  const [labelSettings, setLabelSettings] = useState(false);
  const [printing, setPrinting] = useState<{
    record: EquipmentRecord;
    printer: string;
    pending: boolean;
    error?: string;
  } | null>(null);
  const list = useResource(
    '/equipment?' + new URLSearchParams({ type, q: query, stateId: 'all', page: String(page) }),
    parseEquipmentPage,
    onExpired,
  );
  const options = useResource('/equipment/options', parseEquipmentOptions, onExpired);
  const writer = canEdit(session.user.roles);
  function selectEquipment(record: EquipmentRecord | null, reveal = false) {
    setEditor(({ revision }) => ({ record, revision: revision + 1 }));
    if (reveal) window.requestAnimationFrame(() => document.getElementById('equipment-capture-title')?.focus());
  }
  function openRecord(record: EquipmentRecord) {
    setNotice('');
    if (writer) selectEquipment(record, true);
    else setView(record);
  }
  function openPdf(record: EquipmentRecord) {
    if (!writer) return;
    setView(null);
    setCustody(record);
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
  function optionAdded(kind: 'areas' | 'locations', option: CatalogOption) {
    options.setData((current) =>
      current
        ? {
            ...current,
            catalogs: {
              ...current.catalogs,
              [kind]: [...current.catalogs[kind].filter((item) => item.id !== option.id), option],
            },
          }
        : current,
    );
  }
  function printLabel(record: EquipmentRecord) {
    const settings = readZebraSettings();
    if (!settings) {
      setLabelSettings(true);
      return;
    }
    const job = { record, printer: settings.printer.name, pending: true };
    setPrinting(job);
    void sendZebraLabel(settings, equipmentLabel(record)).then(
      () => setPrinting((current) => (current === job ? { ...job, pending: false } : current)),
      (failure: unknown) =>
        setPrinting((current) =>
          current === job ? { ...job, pending: false, error: errorMessage(failure) } : current,
        ),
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
    <section className="module-page equipment-page">
      <header className="module-heading">
        <h1>{typeLabels[type]}</h1>
      </header>
      <nav className="equipment-tabs" aria-label="Tipos de equipo">
        {modules.filter((module) => module.group === 'Equipos').map((module) => (
          <a key={module.key} href={'#' + module.key} aria-current={equipmentTypes[module.key] === type ? 'page' : undefined}>
            <module.icon size={16} aria-hidden="true" /> {module.label}
          </a>
        ))}
      </nav>
      {notice && (
        <div className="message success" role="status">
          {notice}
          {lastSaved?.type === type && (
            <button type="button" className="text-button" onClick={() => void openPdf(lastSaved)}>
              <FileDown size={15} />
              Hoja de resguardo del equipo {lastSaved.id}
            </button>
          )}
          {lastSaved?.type === type && (
            <button
              type="button"
              className="text-button"
              disabled={printing?.pending}
              onClick={() => printLabel(lastSaved)}
            >
              <Printer size={15} />
              Imprimir etiqueta
            </button>
          )}
        </div>
      )}
      {printing && (
        <div
          className={'message' + (printing.error ? ' error' : printing.pending ? '' : ' success')}
          role={printing.error ? 'alert' : 'status'}
        >
          {printing.pending
            ? 'Enviando etiqueta del equipo ' + printing.record.id + '…'
            : printing.error
              ? 'Etiqueta del equipo ' + printing.record.id + '. ' + printing.error
              : 'Etiqueta del equipo ' + printing.record.id + ' enviada a ' + printing.printer + '.'}
          {printing.error && (
            <button type="button" className="text-button" onClick={() => printLabel(printing.record)}>
              Reintentar impresión
            </button>
          )}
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
      {writer && options.data && (
        <EquipmentEditor
          key={editor.revision}
          record={editor.record}
          type={type}
          options={options.data}
          session={session}
          onExpired={onExpired}
          onClose={() => { setNotice(''); selectEquipment(null, true); }}
          onModelAdded={modelAdded}
          onOptionAdded={optionAdded}
          onRetire={editor.record ? () => setRetiring(editor.record) : undefined}
          onCustody={editor.record ? () => { if (editor.record) openPdf(editor.record); } : undefined}
          onSaved={(result, generatePdf) => {
            selectEquipment(result.item);
            setNotice(
              result.created
                ? 'Equipo registrado correctamente.'
                : (editor.record ? 'Equipo actualizado.' : 'Se actualizó el equipo existente con Id ' + result.item.id + '.') +
                  (result.reassigned
                    ? result.item.stateCode === 'ALMACEN'
                      ? ' Se actualizó el destino de almacén.'
                      : ' Se guardó el cambio de asignación.'
                    : ''),
            );
            setLastSaved(result.item);
            if (result.created) setPage(1);
            list.reload();
            options.reload();
            if (generatePdf) void openPdf(result.item);
          }}
        />
      )}
      {writer && options.loading && !options.data && <p role="status">Cargando los campos del equipo…</p>}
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
                placeholder={searchPrompts[type]}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={120}
              />
            </label>
            <button className="icon-button" aria-label="Buscar">
              <Search size={17} />
            </button>
          </form>
          {writer && (
            <button
              type="button"
              className="icon-button"
              aria-label="Configurar impresión Zebra"
              title="Configurar impresión Zebra"
              onClick={() => setLabelSettings(true)}
            >
              <Printer size={17} />
            </button>
          )}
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
            ? 'Selecciona una fila para cargar el equipo en el formulario de arriba.'
            : 'Haz clic en cualquier fila para consultar el equipo.'}
        </p>
        <EquipmentGrid
          type={type}
          records={list.data?.items ?? []}
          loading={list.loading}
          hint={query ? 'Prueba otra búsqueda.' : 'Agrega el primer equipo de esta sección.'}
          onOpen={openRecord}
          openLabel={writer ? 'Editar' : 'Ver'}
          selectedId={editor.record?.id ?? view?.id}
          actions={(record) => (
            <div className="row-actions">
              <button
                className="icon-button"
                aria-label={'Ver equipo ' + record.id}
                title="Ver equipo"
                onClick={() => setView(record)}
              >
                <Eye size={15} />
              </button>
              {writer && (
                <>
                  <button
                    className="edit-button"
                    aria-label={'Precio y resguardo del equipo ' + record.id}
                    title="Elegir precio y generar la hoja de resguardo"
                    onClick={() => void openPdf(record)}
                  >
                    <FileDown size={15} />
                    <span className="inventory-action-label">Resguardo</span>
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={'Imprimir etiqueta del equipo ' + record.id}
                    title="Imprimir etiqueta"
                    disabled={printing?.pending}
                    onClick={() => printLabel(record)}
                  >
                    <Printer size={15} />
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
      <p className="module-note">{identificationNotes[type]}</p>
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
                ...equipmentColumns(view.type)
                  .filter((column) => column.key !== 'notes' && column.key !== 'components')
                  .map((column) => [column.label, column.value(view)]),
                ['Código de inventario', view.code],
                ['Estatus', view.stateCode === 'OPERATIVO'
                  ? (view.responsibleId ? 'Asignado' : 'Sin asignar')
                  : view.stateName],
                ...(view.type === 'OTRO' ? [['Equipo principal', view.parentId]] : []),
                ['Registro', formatDate(view.createdAt)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value ?? '—'}</dd>
                </div>
              ))}
            </dl>
            {isComputer(view.type) && view.description && (
              <section className="detail-section">
                <h3>Especificaciones</h3>
                <p>{view.description}</p>
              </section>
            )}
            {view.notes && (
              <section className="detail-section">
                <h3>Observaciones</h3>
                <p className="preserve-lines">{view.notes}</p>
              </section>
            )}
            {isComputer(view.type) && view.components.length > 0 && (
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
              <a className="secondary-button" href={assetHref({ kind: 'equipo', id: view.id })}>
                <Layers size={16} />
                Ciclo del activo
              </a>
              <a className="secondary-button" href={'#historico?equipo=' + view.id}>
                <History size={16} />
                Ver histórico
              </a>
              {writer && (
                <button
                  className="secondary-button"
                  onClick={() => {
                    void openPdf(view);
                  }}
                >
                  <FileDown size={16} />
                  Hoja de resguardo
                </button>
              )}
              {writer && (
                <button
                  className="primary-button compact-button"
                  disabled={!options.data}
                  onClick={() => {
                    setView(null);
                    selectEquipment(view, true);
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
      {labelSettings && <LabelSettingsDialog onClose={() => setLabelSettings(false)} />}
      {retiring && (
        <Confirmation
          title="Eliminar equipo del inventario activo"
          description={
            'El equipo con Id ' +
            retiring.id +
            (retiring.type === 'TELEFONO'
              ? ' se marcará como baja. Se conservarán sus IMEI e histórico, y se cerrarán sus asignaciones y vínculos vigentes.'
              : isComputer(retiring.type)
                ? ' se marcará como baja. Se conservarán su número de serie e histórico, y se cerrarán sus asignaciones y vínculos vigentes.'
                : ' se marcará como baja. Se conservarán sus datos e histórico, y se cerrarán sus asignaciones y vínculos vigentes.')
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
            if (editor.record?.id === retiring.id) selectEquipment(null);
            setView((current) => (current?.id === retiring.id ? null : current));
            list.reload();
            options.reload();
          }}
        />
      )}
    </section>
  );
}
