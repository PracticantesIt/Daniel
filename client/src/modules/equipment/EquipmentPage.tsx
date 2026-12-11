import { useEffect, useRef, useState } from 'react';
import { Download, Eye, History, FileDown, FileText, RefreshCw, Search, Pencil, Archive, Printer, Tag, Layers, ChevronDown, ListChecks } from 'lucide-react';
import { equipmentHistoryHref } from '../assets/operationalModel';
import { ReturnActDialog } from '../assets/ReturnGroupDialog';
import { EquipmentLicenses } from '../assets/EquipmentLicenses';
import { EmptyState, PageFooter, RecordDialog, useResource } from '../../shared/RecordsUI';
import {
  canEdit,
  downloadCsv,
  equipmentAvailable,
  equipmentStatusLabel,
  formatDate,
  parseEquipmentOptions,
  parseEquipmentPage,
  typeLabels,
} from '../../shared/records';
import type { EquipmentRecord, parseEquipmentSaved } from '../../shared/records';
import type { CatalogModel, CatalogOption, DeviceType, Session } from '../../shared/types';
import { EquipmentEditor } from './EquipmentEditor';

import { EquipmentGrid, equipmentAccessibleName, equipmentColumns } from './EquipmentGrid';
import { SecureDisposalDialog } from './SecureDisposalDialog';
import { CustodyDialog } from './CustodyDialog';
import { LabelPrintDialog } from './LabelPrintDialog';
import { DeliveryLabelDialog } from './DeliveryLabelDialog';
import { LabelSettingsDialog } from './LabelSettingsDialog';
import { readZebraSettings } from '../../shared/zebraPrint';
import type { ZebraSettings } from '../../shared/zebraPrint';
import { entityId } from '../../shared/types';
import { assetHref, assetRetired } from '../assets/assetModel';
import { equipmentTypes, modules } from '../../shared/modules';
import { equipmentFolio, equipmentSearch } from '../../shared/inventoryDatabase';
import { api } from '../../shared/api';
import { equipmentGuides } from '../../shared/sectionGuides';

const searchPrompts: Record<DeviceType, string> = {
  LAPTOP: 'ID, serie, modelo, usuario o nómina',
  PC: 'ID, serie, modelo, usuario o nómina',
  TELEFONO: 'ID, IMEI, número, modelo, usuario o nómina',
  OTRO: 'ID, modelo, usuario o nómina',
};
const identificationNotes: Record<DeviceType, string> = {
  LAPTOP: 'Números de serie únicos. Las reasignaciones y bajas quedan registradas en el histórico.',
  PC: 'Números de serie únicos. Las reasignaciones y bajas quedan registradas en el histórico.',
  TELEFONO: 'IMEI únicos. Las reasignaciones y bajas quedan registradas en el histórico.',
  OTRO: 'Cada dispositivo conserva su histórico de asignaciones y bajas.',
};
function equipmentQueryFromHash(): string {
  const id = new URLSearchParams(window.location.hash.split('?')[1]).get('equipo');
  if (!id) return '';
  try { return equipmentFolio(entityId(id)); }
  catch { return ''; }
}

function isComputer(type: DeviceType): boolean {
  return type === 'LAPTOP' || type === 'PC';
}

function AvailableEquipmentDialog({ type, onSelect, onClose, onExpired }: {
  type: DeviceType;
  onSelect: (record: EquipmentRecord) => void;
  onClose: () => void;
  onExpired: () => void;
}) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const input = useRef<HTMLInputElement>(null);
  const result = useResource(
    '/equipment?' + new URLSearchParams({ type, available: '1', ...equipmentSearch(search), page: String(page) }),
    parseEquipmentPage,
    onExpired,
  );
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    const term = query.trim();
    if (term === search) return;
    const timer = window.setTimeout(() => {
      setSearch(term);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, search]);
  const loading = result.loading || query.trim() !== search;
  const filterPlaceholder = type === 'TELEFONO' ? 'ID, modelo o IMEI' : 'ID, modelo o número de serie';
  return (
    <RecordDialog title="Asignar un equipo disponible" subtitle={typeLabels[type]} onClose={onClose}>
      <div className="record-body" aria-busy={loading}>
        <label className="field">
          <span>Buscar equipo disponible</span>
          <input ref={input} type="search" className="form-input" placeholder={filterPlaceholder} maxLength={100}
            value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        {result.error && !loading ? (
          <div className="message error" role="alert">
            {result.error}<button type="button" className="text-button" onClick={result.reload}>Reintentar</button>
          </div>
        ) : loading || !result.data?.items.length ? (
          <EmptyState loading={loading} title="No hay equipos disponibles"
            hint={search ? 'Prueba con otra búsqueda.' : 'Los equipos disponibles de esta sección aparecerán aquí.'} />
        ) : (
          <ul className="registry-events equipment-available-results">
            {result.data.items.map((record) => {
              const identifier = record.type === 'TELEFONO' ? record.imeis[0]?.value : record.serial;
              return (
                <li key={record.id}>
                  <button type="button" className="text-button" onClick={() => onSelect(record)}>
                    {record.model}{identifier && ' · ' + identifier}
                  </button>
                  <p>ID {equipmentFolio(record.id)}{record.location && ' · ' + record.location}</p>
                </li>
              );
            })}
          </ul>
        )}
        {result.data && !loading && result.data.total > result.data.pageSize && (
          <PageFooter {...result.data} loading={false} onPage={setPage} />
        )}
      </div>
    </RecordDialog>
  );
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
  const [query, setQuery] = useState(equipmentQueryFromHash);
  const [draft, setDraft] = useState(equipmentQueryFromHash);
  const [page, setPage] = useState(1);
  const [availableOnly, setAvailableOnly] = useState(false);
  const [assignment, setAssignment] = useState<EquipmentRecord | 'choose' | null>(null);
  const assignmentInvoker = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const search = draft.trim();
    if (search === query) return;
    const timer = window.setTimeout(() => {
      setPage(1);
      setQuery(search);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft, query]);
  const [editor, setEditor] = useState<{
    record: EquipmentRecord | null;
    revision: number;
  }>({ record: null, revision: 0 });
  const [view, setView] = useState<EquipmentRecord | null>(null);
  const [retiring, setRetiring] = useState<EquipmentRecord | null>(null);
  const [custody, setCustody] = useState<EquipmentRecord | null>(null);
  const [returnAct, setReturnAct] = useState<EquipmentRecord | null>(null);
  const [deliveryLabel, setDeliveryLabel] = useState<EquipmentRecord | null>(null);
  const [notice, setNotice] = useState('');
  const [lastSaved, setLastSaved] = useState<EquipmentRecord | null>(null);
  const [labelSettings, setLabelSettings] = useState(false);
  const [labelPrint, setLabelPrint] = useState<{
    record: EquipmentRecord;
    settings: ZebraSettings;
  } | null>(null);
  const [printNotice, setPrintNotice] = useState('');
  const list = useResource(
    '/equipment?' + new URLSearchParams({ type, ...equipmentSearch(query), stateId: 'all', page: String(page), ...(availableOnly ? {available:'1'} : {}) }),
    parseEquipmentPage,
    onExpired,
  );
  const options = useResource('/equipment/options?type=' + type, parseEquipmentOptions, onExpired);
  const writer = canEdit(session.user.roles);
  function selectEquipment(record: EquipmentRecord | null, reveal = false) {
    setEditor(({ revision }) => ({ record, revision: revision + 1 }));
    if (reveal) window.requestAnimationFrame(() => document.getElementById('equipment-capture-title')?.focus());
  }
  function openRecord(record: EquipmentRecord) {
    if (!writer) {
      setView(record);
      return;
    }
    if (availableOnly && equipmentAvailable(record) && options.data) {
      startAssignment(record);
      return;
    }
    setNotice('');
    selectEquipment(record, true);
  }
  function startAssignment(record: EquipmentRecord | 'choose') {
    const active = document.activeElement;
    assignmentInvoker.current = active instanceof HTMLElement && active !== document.body ? active : null;
    setAssignment(record);
  }
  function closeAssignment() {
    setAssignment(null);
    const invoker = assignmentInvoker.current;
    assignmentInvoker.current = null;
    window.requestAnimationFrame(() => {
      if (invoker?.isConnected) invoker.focus({ preventScroll: true });
      else document.getElementById('equipment-assign-available')?.focus({ preventScroll: true });
    });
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
  function saveEquipment(result: ReturnType<typeof parseEquipmentSaved>, generatePdf?: boolean, fromAssignment = false) {
    if (fromAssignment) closeAssignment();
    else selectEquipment(result.item);
    setNotice(
      fromAssignment
        ? 'Asignación guardada. El siguiente paso es generar el resguardo.'
        : result.created
        ? result.item.purchaseDate ? 'Compra registrada. El equipo está disponible en Almacén.' : 'Equipo registrado correctamente.'
        : (editor.record || fromAssignment ? 'Equipo actualizado.' : 'Se actualizó el equipo existente ' + result.item.model + '.') +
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
    if (generatePdf) openPdf(result.item);
  }
  function printLabel(record: EquipmentRecord) {
    if (!writer) return;
    setPrintNotice('');
    const settings = readZebraSettings();
    if (!settings) {
      setLabelSettings(true);
      return;
    }
    setLabelPrint({ record, settings });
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
        {type === 'TELEFONO' && <a className="link-button" href="#activos?tab=reports&report=phones">Directorio de celulares</a>}
        {type === 'LAPTOP' && <a className="link-button" href="#activos?tab=reports">Reporte de compras</a>}
      </header>
      <nav className="equipment-tabs" aria-label="Tipos de equipo">
        {modules.filter((module) => module.group === 'Equipos').map((module) => (
          <a key={module.key} href={'#' + module.key} aria-current={equipmentTypes[module.key] === type ? 'page' : undefined}>
            <module.icon size={16} aria-hidden="true" /> {module.label}
          </a>
        ))}
      </nav>
      {writer && options.data?.purchaseIntake && <details className="data-panel equipment-procedure" open>
        <summary>
          <ListChecks size={20} aria-hidden="true" />
          <strong>Guía de registro y entrega</strong>
          <ChevronDown size={18} aria-hidden="true" />
        </summary>
        <ol>
          {equipmentGuides[type].steps.map(({title,description}, index) => <li key={title}>
            <span className="equipment-procedure-step" aria-hidden="true">{index + 1}</span>
            <div><strong>{title}</strong><p>{description}</p></div>
          </li>)}
        </ol>
      </details>}
      {notice && (
        <div className="message success" role="status">
          {notice}
          {lastSaved?.type === type && (
            <div className="equipment-next-actions">
              {equipmentAvailable(lastSaved) ? (
                <button type="button" className="primary-button" disabled={!options.data}
                  onClick={() => startAssignment(lastSaved)}>Asignar este equipo</button>
              ) : lastSaved.responsible && (
                <button type="button" className="primary-button" onClick={() => openPdf(lastSaved)}>
                  <FileDown size={17} aria-hidden="true" /> Hoja de resguardo
                </button>
              )}
              <button type="button" className="secondary-button" onClick={() => setDeliveryLabel(lastSaved)}>
                <Tag size={16} aria-hidden="true" /> Etiqueta de entrega
              </button>
            </div>
          )}
        </div>
      )}
      {printNotice && <div className="message success" role="status">{printNotice}</div>}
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
          onAssignAvailable={() => startAssignment('choose')}
          onSaved={saveEquipment}
        />
      )}
      {writer && options.loading && !options.data && <p role="status">Cargando los campos del equipo…</p>}
      <div className="data-panel">
        <div className="list-toolbar">
          <label className="checkbox-field"><input type="checkbox" checked={availableOnly} onChange={(event) => {
            setAvailableOnly(event.target.checked); setPage(1);
          }} /> Solo disponibles</label>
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
                type="search"
                aria-label="Buscar equipos"
                placeholder={searchPrompts[type]}
                title="Los resultados se actualizan mientras escribes"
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
                aria-label={'Ver equipo ' + equipmentAccessibleName(record)}
                title="Ver equipo"
                onClick={() => setView(record)}
              >
                <Eye size={15} />
              </button>
              {writer && (
                <>
                  <button
                    className="edit-button"
                    aria-label={'Precio y resguardo del equipo ' + equipmentAccessibleName(record)}
                    title="Elegir precio y generar la hoja de resguardo"
                    onClick={() => void openPdf(record)}
                  >
                    <FileDown size={15} />
                    <span className="inventory-action-label">Resguardo</span>
                  </button>
                  {!!record.responsibles?.length && !assetRetired({ status:record.stateCode,type:record.type }) && (
                    <button type="button" className="icon-button"
                      aria-label={'Generar acta de devolución de ' + equipmentAccessibleName(record)}
                      title="Generar acta de devolución" onClick={() => setReturnAct(record)}>
                      <FileText size={15} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={'Etiqueta de entrega del equipo ' + equipmentAccessibleName(record)}
                    title="Etiqueta de entrega"
                    onClick={() => setDeliveryLabel(record)}
                  >
                    <Tag size={15} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={'Editar equipo ' + equipmentAccessibleName(record)}
                    title="Editar equipo"
                    disabled={!options.data}
                    onClick={() => openRecord(record)}
                  >
                    <Pencil size={15} />
                  </button>
                  {record.stateCode !== 'BAJA' && (
                    <button
                      className="icon-button"
                      aria-label={'Dar de baja equipo ' + equipmentAccessibleName(record)}
                      title="Baja segura"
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
      {assignment === 'choose' && (
        <AvailableEquipmentDialog type={type} onSelect={setAssignment} onClose={closeAssignment} onExpired={onExpired} />
      )}
      {assignment && assignment !== 'choose' && options.data && (
        <EquipmentEditor
          key={'assignment-' + assignment.id}
          record={assignment}
          reassign
          type={type}
          options={options.data}
          session={session}
          onExpired={onExpired}
          onClose={closeAssignment}
          onModelAdded={modelAdded}
          onOptionAdded={optionAdded}
          onSaved={(result, generatePdf) => saveEquipment(result, generatePdf, true)}
        />
      )}
      {view && (
        <RecordDialog
          title={view.model}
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
                ['Estatus', equipmentStatusLabel(view)],
                ...(view.responsibles ?? []).filter((person) => person.payroll)
                  .map((person) => ['Nómina · ' + person.name, person.payroll]),
                ...(view.type === 'OTRO' && view.parentId ? [['Equipo principal', options.data?.parents.find((parent) => parent.id === view.parentId)?.model ?? 'Equipo asociado']] : []),
                ['Registro', formatDate(view.createdAt)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value ?? '—'}</dd>
                </div>
              ))}
            </dl>
            <EquipmentLicenses key={view.id} equipment={view.id} onExpired={onExpired} />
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
            {isComputer(view.type) && (view.components.length > 0 || view.reportedAccessories) && (
              <section className="detail-section">
                <h3>Equipos adicionales</h3>
                <ul>
                  {view.components.map((c) => (
                    <li key={c.id}>
                      {c.model}
                    </li>
                  ))}
                  {view.reportedAccessories && <li>{view.reportedAccessories}</li>}
                </ul>
              </section>
            )}
            <div className="detail-actions">
              <a className="secondary-button" href={assetHref({ kind: 'equipo', id: view.id })}>
                <Layers size={16} />
                Ciclo del activo
              </a>
              <a className="secondary-button" href={equipmentHistoryHref(view.id)}>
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
              {writer && <button type="button" className="secondary-button" onClick={() => {
                setView(null);
                printLabel(view);
              }}>
                <Printer size={16} aria-hidden="true" /> Imprimir etiqueta de inventario
              </button>}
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
      {deliveryLabel && <DeliveryLabelDialog
        equipmentId={deliveryLabel.id} onClose={() => setDeliveryLabel(null)} onExpired={onExpired} />}
      {returnAct && <ReturnActDialog name={returnAct.model} people={returnAct.responsibles ?? []}
        session={session} onExpired={onExpired} onClose={() => setReturnAct(null)} onSaved={() => {
          list.reload();
          options.reload();
        }} />}
      {labelPrint && (
        <LabelPrintDialog
          record={labelPrint.record}
          settings={labelPrint.settings}
          onRegister={(body) => api('/equipment/' + labelPrint.record.id + '/label',{method:'POST',body,csrf:session.csrfToken})}
          onClose={() => setLabelPrint(null)}
          onPrinted={() => {
            setPrintNotice('Etiqueta de ' + labelPrint.record.model + ' enviada a ' + labelPrint.settings.printer.name + '.');
            setLabelPrint(null);
          }}
        />
      )}
      {retiring && (
        <SecureDisposalDialog
          id={retiring.id}
          session={session}
          onExpired={onExpired}
          onClose={() => setRetiring(null)}
          onSaved={() => {
            setNotice('Baja segura registrada.');
            setLastSaved(null);
            if (editor.record?.id === retiring.id) selectEquipment(null);
            setView((current) => (current?.id === retiring.id ? null : current));
            setRetiring(null);
            list.reload();
            options.reload();
          }}
        />
      )}
    </section>
  );
}
