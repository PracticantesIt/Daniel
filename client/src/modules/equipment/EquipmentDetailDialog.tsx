import { FileDown, History, Layers, Printer } from 'lucide-react';
import { equipmentHistoryHref } from '../assets/operationalModel';
import { EquipmentLicenses } from '../assets/EquipmentLicenses';
import { assetHref } from '../assets/assetModel';
import { RecordDialog } from '../../shared/RecordsUI';
import { equipmentStatusLabel, formatDate } from '../../shared/records';
import type { EquipmentOptions, EquipmentRecord } from '../../shared/records';
import type { DeviceType } from '../../shared/types';
import { equipmentColumns } from './EquipmentGrid';

function isComputer(type: DeviceType): boolean {
  return type === 'LAPTOP' || type === 'PC';
}

/** Ficha de consulta de un equipo, con accesos a su ciclo, histórico, resguardo y etiqueta. */
export function EquipmentDetailDialog({ view, options, writer, onClose, onExpired, onCustody, onPrintLabel, onEdit }: {
  view: EquipmentRecord;
  options: EquipmentOptions | null;
  writer: boolean;
  onClose: () => void;
  onExpired: () => void;
  onCustody: () => void;
  onPrintLabel: () => void;
  onEdit: () => void;
}) {
  return (
    <RecordDialog
      title={view.model}
      subtitle={view.brand + ' · ' + view.model}
      onClose={onClose}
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
            ...(view.type === 'OTRO' && view.parentId ? [['Equipo principal', options?.parents.find((parent) => parent.id === view.parentId)?.model ?? 'Equipo asociado']] : []),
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
              onClick={onCustody}
            >
              <FileDown size={16} />
              Hoja de resguardo
            </button>
          )}
          {writer && <button type="button" className="secondary-button" onClick={onPrintLabel}>
            <Printer size={16} aria-hidden="true" /> Imprimir etiqueta de inventario
          </button>}
          {writer && (
            <button
              className="primary-button compact-button"
              disabled={!options}
              onClick={onEdit}
            >
              Editar equipo
            </button>
          )}
        </div>
      </div>
    </RecordDialog>
  );
}
