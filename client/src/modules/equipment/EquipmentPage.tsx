import { useRef, useState } from 'react';
import { ChevronDown, ListChecks } from 'lucide-react';
import { ReturnActDialog } from '../assets/ReturnGroupDialog';
import { canEdit, equipmentAvailable, typeLabels } from '../../shared/records';
import type { EquipmentRecord, parseEquipmentSaved } from '../../shared/records';
import type { DeviceType, Session } from '../../shared/types';
import { PageFooter } from '../../shared/RecordsUI';
import { EquipmentEditor } from './EquipmentEditor';
import { EquipmentGrid, equipmentColumns, requiredColumns } from './EquipmentGrid';
import { GridColumnMenu } from './GridColumnMenu';
import { useGridPreferences } from './useGridPreferences';
import { SecureDisposalDialog } from './SecureDisposalDialog';
import { CustodyDialog } from './CustodyDialog';
import { LabelPrintDialog } from './LabelPrintDialog';
import { DeliveryLabelDialog } from './DeliveryLabelDialog';
import { LabelSettingsDialog } from './LabelSettingsDialog';
import { AvailableEquipmentDialog } from './AvailableEquipmentDialog';
import { EquipmentDetailDialog } from './EquipmentDetailDialog';
import { EquipmentListToolbar } from './EquipmentListToolbar';
import { EquipmentRowActions } from './EquipmentRowActions';
import { SavedNotice } from './SavedNotice';
import { useEquipmentList, useEquipmentOptions } from './useEquipmentList';
import { readZebraSettings } from '../../shared/zebraPrint';
import type { ZebraSettings } from '../../shared/zebraPrint';
import { equipmentTypes, modules } from '../../shared/modules';
import { api } from '../../shared/api';
import { equipmentGuides } from '../../shared/sectionGuides';

const identificationNotes: Record<DeviceType, string> = {
  LAPTOP: 'Números de serie únicos. Las reasignaciones y bajas quedan registradas en el histórico.',
  PC: 'Números de serie únicos. Las reasignaciones y bajas quedan registradas en el histórico.',
  TELEFONO: 'IMEI únicos. Las reasignaciones y bajas quedan registradas en el histórico.',
  OTRO: 'Cada dispositivo conserva su histórico de asignaciones y bajas.',
};

export function EquipmentPage({
  type,
  session,
  onExpired,
}: {
  type: DeviceType;
  session: Session;
  onExpired: () => void;
}) {
  const { list, query, draft, setDraft, page, setPage, availableOnly, changeAvailableOnly, search, exportPage } =
    useEquipmentList(type, onExpired);
  const { options, modelAdded, optionAdded } = useEquipmentOptions(type, onExpired);
  const grid = useGridPreferences(type, requiredColumns);
  const [assignment, setAssignment] = useState<EquipmentRecord | 'choose' | null>(null);
  const assignmentInvoker = useRef<HTMLElement | null>(null);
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
        <SavedNotice notice={notice} lastSaved={lastSaved} type={type} assignable={!!options.data}
          onAssign={startAssignment} onCustody={openPdf} onDeliveryLabel={setDeliveryLabel} />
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
        <EquipmentListToolbar
          type={type}
          writer={writer}
          availableOnly={availableOnly}
          draft={draft}
          loading={list.loading}
          exportable={!!list.data?.items.length}
          onAvailableOnly={changeAvailableOnly}
          onDraft={setDraft}
          onSearch={search}
          onLabelSettings={() => setLabelSettings(true)}
          onExport={exportPage}
          onReload={() => {
            list.reload();
            options.reload();
          }}
          viewMenu={
            <GridColumnMenu
              columns={equipmentColumns(type).map((column) => ({ key: column.key, label: column.label, required: requiredColumns.includes(column.key) }))}
              preferences={grid.preferences}
              onToggle={grid.toggle}
              onWrap={grid.setWrap}
              onReset={grid.reset}
            />
          }
        />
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
          hiddenColumns={grid.preferences.hidden}
          wrapText={grid.preferences.wrap}
          actions={(record) => (
            <EquipmentRowActions
              record={record}
              writer={writer}
              editable={!!options.data}
              onView={() => setView(record)}
              onCustody={() => void openPdf(record)}
              onReturnAct={() => setReturnAct(record)}
              onDeliveryLabel={() => setDeliveryLabel(record)}
              onEdit={() => openRecord(record)}
              onRetire={() => setRetiring(record)}
            />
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
        <EquipmentDetailDialog
          view={view}
          options={options.data ?? null}
          writer={writer}
          onClose={() => setView(null)}
          onExpired={onExpired}
          onCustody={() => void openPdf(view)}
          onPrintLabel={() => {
            setView(null);
            printLabel(view);
          }}
          onEdit={() => {
            setView(null);
            selectEquipment(view, true);
          }}
        />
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
