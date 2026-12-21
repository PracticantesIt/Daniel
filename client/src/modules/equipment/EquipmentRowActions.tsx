import { Archive, Eye, FileDown, FileText, Pencil, Tag } from 'lucide-react';
import { assetRetired } from '../assets/assetModel';
import type { EquipmentRecord } from '../../shared/records';
import { equipmentAccessibleName } from './EquipmentGrid';
import { RowMenu } from './RowMenu';
import type { RowMenuItem } from './RowMenu';

/** Acciones de cada fila: ver, resguardo y editar a la vista; el resto en «Más acciones». */
export function EquipmentRowActions({ record, writer, editable, onView, onCustody, onReturnAct, onDeliveryLabel, onEdit, onRetire }: {
  record: EquipmentRecord;
  writer: boolean;
  /** Las opciones del formulario ya cargaron. */
  editable: boolean;
  onView: () => void;
  onCustody: () => void;
  onReturnAct: () => void;
  onDeliveryLabel: () => void;
  onEdit: () => void;
  onRetire: () => void;
}) {
  const name = equipmentAccessibleName(record);
  const more: RowMenuItem[] = [];
  if (writer) {
    if (!!record.responsibles?.length && !assetRetired({ status: record.stateCode, type: record.type }))
      more.push({
        label: 'Acta de devolución',
        ariaLabel: 'Generar acta de devolución de ' + name,
        icon: <FileText size={16} aria-hidden="true" />,
        onSelect: onReturnAct,
      });
    more.push({
      label: 'Etiqueta de entrega',
      ariaLabel: 'Etiqueta de entrega del equipo ' + name,
      icon: <Tag size={16} aria-hidden="true" />,
      onSelect: onDeliveryLabel,
    });
    if (record.stateCode !== 'BAJA')
      more.push({
        label: 'Dar de baja',
        ariaLabel: 'Dar de baja equipo ' + name,
        icon: <Archive size={16} aria-hidden="true" />,
        danger: true,
        onSelect: onRetire,
      });
  }
  return (
    <div className="row-actions">
      <button className="icon-button" aria-label={'Ver equipo ' + name} title="Ver equipo" onClick={onView}>
        <Eye size={15} />
      </button>
      {writer && (
        <>
          <button
            className="edit-button"
            aria-label={'Precio y resguardo del equipo ' + name}
            title="Elegir precio y generar la hoja de resguardo"
            onClick={onCustody}
          >
            <FileDown size={15} />
            <span className="inventory-action-label">Resguardo</span>
          </button>
          <button
            className="icon-button"
            aria-label={'Editar equipo ' + name}
            title="Editar equipo"
            disabled={!editable}
            onClick={onEdit}
          >
            <Pencil size={15} />
          </button>
          <RowMenu label={'Más acciones del equipo ' + name} items={more} />
        </>
      )}
    </div>
  );
}
