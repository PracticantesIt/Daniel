import { FileDown, Tag } from 'lucide-react';
import { equipmentAvailable } from '../../shared/records';
import type { EquipmentRecord } from '../../shared/records';
import type { DeviceType } from '../../shared/types';

/** Aviso tras guardar, con el siguiente paso sugerido para el equipo guardado. */
export function SavedNotice({ notice, lastSaved, type, assignable, onAssign, onCustody, onDeliveryLabel }: {
  notice: string;
  lastSaved: EquipmentRecord | null;
  type: DeviceType;
  /** Las opciones del formulario ya cargaron. */
  assignable: boolean;
  onAssign: (record: EquipmentRecord) => void;
  onCustody: (record: EquipmentRecord) => void;
  onDeliveryLabel: (record: EquipmentRecord) => void;
}) {
  return (
    <div className="message success" role="status">
      {notice}
      {lastSaved?.type === type && (
        <div className="equipment-next-actions">
          {equipmentAvailable(lastSaved) ? (
            <button type="button" className="primary-button" disabled={!assignable}
              onClick={() => onAssign(lastSaved)}>Asignar este equipo</button>
          ) : lastSaved.responsible && (
            <button type="button" className="primary-button" onClick={() => onCustody(lastSaved)}>
              <FileDown size={17} aria-hidden="true" /> Hoja de resguardo
            </button>
          )}
          <button type="button" className="secondary-button" onClick={() => onDeliveryLabel(lastSaved)}>
            <Tag size={16} aria-hidden="true" /> Etiqueta de entrega
          </button>
        </div>
      )}
    </div>
  );
}
