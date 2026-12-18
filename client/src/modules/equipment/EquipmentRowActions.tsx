import { Archive, Eye, FileDown, FileText, Pencil, Tag } from 'lucide-react';
import { assetRetired } from '../assets/assetModel';
import type { EquipmentRecord } from '../../shared/records';
import { equipmentAccessibleName } from './EquipmentGrid';

/** Botones de cada fila de la tabla de equipos. */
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
  return (
    <div className="row-actions">
      <button
        className="icon-button"
        aria-label={'Ver equipo ' + equipmentAccessibleName(record)}
        title="Ver equipo"
        onClick={onView}
      >
        <Eye size={15} />
      </button>
      {writer && (
        <>
          <button
            className="edit-button"
            aria-label={'Precio y resguardo del equipo ' + equipmentAccessibleName(record)}
            title="Elegir precio y generar la hoja de resguardo"
            onClick={onCustody}
          >
            <FileDown size={15} />
            <span className="inventory-action-label">Resguardo</span>
          </button>
          {!!record.responsibles?.length && !assetRetired({ status:record.stateCode,type:record.type }) && (
            <button type="button" className="icon-button"
              aria-label={'Generar acta de devolución de ' + equipmentAccessibleName(record)}
              title="Generar acta de devolución" onClick={onReturnAct}>
              <FileText size={15} />
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            aria-label={'Etiqueta de entrega del equipo ' + equipmentAccessibleName(record)}
            title="Etiqueta de entrega"
            onClick={onDeliveryLabel}
          >
            <Tag size={15} />
          </button>
          <button
            className="icon-button"
            aria-label={'Editar equipo ' + equipmentAccessibleName(record)}
            title="Editar equipo"
            disabled={!editable}
            onClick={onEdit}
          >
            <Pencil size={15} />
          </button>
          {record.stateCode !== 'BAJA' && (
            <button
              className="icon-button"
              aria-label={'Dar de baja equipo ' + equipmentAccessibleName(record)}
              title="Baja segura"
              onClick={onRetire}
            >
              <Archive size={15} />
            </button>
          )}
        </>
      )}
    </div>
  );
}
