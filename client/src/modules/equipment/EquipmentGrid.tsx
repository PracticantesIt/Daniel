import type { ReactNode } from 'react';
import type { DeviceType } from '../../shared/types';
import type { EquipmentRecord } from '../../shared/records';
import { EmptyState } from '../../shared/RecordsUI';

interface Column {
  key: string;
  label: string;
  width: number;
  value: (record: EquipmentRecord) => string | null;
}
function accessories(record: EquipmentRecord): string | null {
  const linked = record.components.map((item) => item.model + ' · ' + item.code);
  const original = record.notes?.match(/^Equipo adicional informado:\s*(.+)$/im)?.[1];
  return [...linked, ...(original ? [original] : [])].join(' / ') || null;
}
export function equipmentColumns(type: DeviceType): Column[] {
  return [
    { key: 'code', label: 'Id', width: 132, value: (r) => r.code },
    { key: 'responsible', label: 'Usuario', width: 150, value: (r) => r.responsible },
    { key: 'area', label: 'Área', width: 135, value: (r) => r.area },
    { key: 'location', label: 'Lugar', width: 150, value: (r) => r.location },
    { key: 'hostname', label: 'Nombre del equipo', width: 155, value: (r) => r.hostname ?? r.description },
    { key: 'serial', label: 'No. de serie', width: 150, value: (r) => r.serial },
    { key: 'model', label: 'Modelo', width: 180, value: (r) => r.model },
    { key: 'brand', label: 'Marca', width: 95, value: (r) => r.brand },
    ...(type === 'TELEFONO'
      ? [
          {
            key: 'imeis',
            label: 'IMEI',
            width: 175,
            value: (r: EquipmentRecord) => r.imeis.map((i) => i.value).join(' / ') || null,
          },
          { key: 'line', label: 'Número', width: 135, value: (r: EquipmentRecord) => r.line },
        ]
      : []),
    { key: 'components', label: 'Equipos', width: 150, value: accessories },
    { key: 'notes', label: 'Observaciones', width: 230, value: (r) => r.notes },
    { key: 'state', label: 'Estado', width: 145, value: (r) => r.stateName },
  ];
}
export function EquipmentGrid({
  type,
  records,
  loading,
  hint,
  actions,
}: {
  type: DeviceType;
  records: EquipmentRecord[];
  loading: boolean;
  hint: string;
  actions: (record: EquipmentRecord) => ReactNode;
}) {
  const columns = equipmentColumns(type);
  return (
    <div
      className="table-scroll inventory-grid-scroll"
      aria-busy={loading}
      tabIndex={0}
      aria-label="Tabla de inventario; desplázate horizontalmente para ver todas las columnas"
    >
      <table
        className="data-table inventory-grid"
        style={{ minWidth: columns.reduce((total, c) => total + c.width, 116) }}
      >
        <caption className="sr-only">Inventario con columnas independientes</caption>
        <colgroup>
          {columns.map((c) => (
            <col key={c.key} style={{ width: c.width }} />
          ))}
          <col style={{ width: 116 }} />
        </colgroup>
        <thead>
          <tr>
            {columns.map((c) => (
              <th scope="col" key={c.key}>
                {c.label}
              </th>
            ))}
            <th scope="col">Acciones</th>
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
              <tr key={record.id}>
                {columns.map((c) => {
                  const value = c.value(record);
                  return (
                    <td key={c.key} title={value ?? undefined}>
                      <span className="grid-cell">{value || '—'}</span>
                    </td>
                  );
                })}
                <td>{actions(record)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
