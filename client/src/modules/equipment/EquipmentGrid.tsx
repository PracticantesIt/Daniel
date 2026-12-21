import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { DeviceType } from '../../shared/types';
import type { EquipmentRecord } from '../../shared/records';
import { EmptyState } from '../../shared/RecordsUI';
import { equipmentAvailable, equipmentStatusCode } from '../../shared/records';
import { displayPhoneNumber } from '../../shared/phoneNumber';
import { equipmentFolio } from '../../shared/inventoryDatabase';

interface Column {
  key: string;
  label: string;
  width: number;
  value: (record: EquipmentRecord) => string | null;
}
export function equipmentAccessibleName(record: EquipmentRecord): string {
  const identifier = record.type === 'TELEFONO' ? record.imeis[0]?.value :
    record.type === 'LAPTOP' || record.type === 'PC' ? record.serial : null;
  return record.model + (identifier ? (record.type === 'TELEFONO' ? ', IMEI ' : ', serie ') + identifier : '');
}
function accessories(record: EquipmentRecord): string | null {
  const linked = record.components.map((item) => item.model);
  if (record.reportedAccessories) linked.push(record.reportedAccessories);
  return linked.join(' / ') || null;
}
export function equipmentColumns(type: DeviceType): Column[] {
  const identity: Column[] = [
    { key: 'id', label: 'ID', width: 100, value: (r) => equipmentFolio(r.id) },
    { key: 'responsible', label: 'Usuario', width: 150, value: (r) =>
      equipmentStatusCode(r.type, r.stateCode) === 'ALMACEN' ? (r.warehouseReturner ?? r.responsible)
        : r.responsibles?.map((person) => person.name).join(', ') || r.responsible },
    { key: 'area', label: 'Área', width: 135, value: (r) => r.area },
  ];
  const notes: Column = { key: 'notes', label: 'Observaciones', width: 180, value: (r) => r.notes };
  if (type === 'TELEFONO')
    return [
      ...identity,
      { key: 'line', label: 'Número', width: 135, value: (r) => r.line ? displayPhoneNumber(r.line) : null },
      { key: 'model', label: 'Modelo', width: 240, value: (r) => r.model },
      {
        key: 'imeis',
        label: 'IMEI',
        width: 175,
        value: (r) => r.imeis.map((i) => i.value).join(' / ') || null,
      },
      notes,
    ];
  if (type === 'OTRO')
    return [
      ...identity,
      { key: 'model', label: 'Modelo', width: 240, value: (r) => r.model },
      { key: 'description', label: 'Descripción', width: 230, value: (r) => r.description },
      { key: 'quantity', label: 'Cantidad', width: 100, value: () => '1' },
    ];
  return [
    ...identity,
    { key: 'location', label: 'Lugar', width: 140, value: (r) => r.location },
    { key: 'serial', label: 'No. de serie', width: 140, value: (r) => r.serial },
    { key: 'model', label: 'Modelo', width: 320, value: (r) => r.model },
    { key: 'brand', label: 'Marca', width: 95, value: (r) => r.brand },
    { key: 'components', label: 'Equipos', width: 130, value: accessories },
    notes,
  ];
}
export function EquipmentGrid({
  type,
  records,
  loading,
  hint,
  actions,
  onOpen,
  openLabel,
  selectedId,
}: {
  type: DeviceType;
  records: EquipmentRecord[];
  loading: boolean;
  hint: string;
  actions: (record: EquipmentRecord) => ReactNode;
  onOpen: (record: EquipmentRecord) => void;
  openLabel: 'Editar' | 'Ver';
  selectedId?: EquipmentRecord['id'];
}) {
  const columns = equipmentColumns(type);
  const preferredWidth = columns.reduce((total, column) => total + column.width, 0);
  const minimumWidth = Math.round(preferredWidth * 0.66);
  return (
    <div
      className="table-scroll inventory-grid-scroll"
      aria-busy={loading}
      tabIndex={0}
      aria-label="Tabla de inventario"
    >
      <table
        className="data-table inventory-grid"
        style={{ minWidth: 'calc(' + minimumWidth + 'px + var(--inventory-actions-width))' }}
      >
        <caption
          className={type === 'OTRO' ? 'inventory-grid-hint' : 'sr-only'}
          style={type === 'OTRO' ? { textAlign: 'left' } : undefined}
        >
          {type === 'OTRO'
            ? 'Cada fila representa una unidad de inventario.'
            : 'Inventario con columnas independientes'}
        </caption>
        <colgroup>
          {columns.map((c) => (
            <col key={c.key} style={{ width: (c.width * 100) / preferredWidth + '%' }} />
          ))}
          <col className="inventory-actions-column" />
        </colgroup>
        <thead>
          <tr>
            {columns.map((c) => (
              <th scope="col" key={c.key}>
                {c.label}
              </th>
            ))}
            <th className="inventory-actions-cell" scope="col">Acciones</th>
          </tr>
        </thead>
        <tbody>
          {loading || records.length === 0 ? (
            <tr>
              <td colSpan={columns.length + 1}>
                <EmptyState loading={loading} hint={hint} />
              </td>
            </tr>
          ) : (
            records.map((record) => (
              <tr
                key={record.id}
                className={'inventory-open-row' + (selectedId === record.id ? ' selected-row' : '')}
                onClick={() => onOpen(record)}
              >
                {columns.map((c) => {
                  const value = c.value(record);
                  const available = c.key === 'responsible' && equipmentAvailable(record);
                  return (
                    <td key={c.key} data-label={c.label} data-column={c.key}
                      data-empty={!value && !available ? '' : undefined} title={c.key === 'responsible' && record.warehouseReturner && equipmentStatusCode(record.type, record.stateCode) === 'ALMACEN'
                      ? 'Última persona que entregó a almacén: ' + record.warehouseReturner : value ?? undefined}>
                      {c.key === 'model' ? (
                        <button
                          type="button"
                          className="link-button grid-open-button"
                          aria-label={openLabel + ' equipo ' + equipmentAccessibleName(record)}
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpen(record);
                          }}
                        >
                          <span className="link-button-label">{value}</span>
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </button>
                      ) : available ? (
                        <span className="status-pill active">Disponible</span>
                      ) : (
                        <span className="grid-cell">{value || '—'}</span>
                      )}
                    </td>
                  );
                })}
                <td className="inventory-actions-cell" data-column="actions" onClick={(event) => event.stopPropagation()}>
                  {actions(record)}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
