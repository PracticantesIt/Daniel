import { Archive, FileDown } from 'lucide-react';
import { ModelEditor } from '../catalogs/ModelEditor';
import { CatalogChoiceField } from '../../shared/CatalogChoiceField';
import { RecordDialog } from '../../shared/RecordsUI';
import { EquipmentDetailsFields } from './EquipmentDetailsFields';
import { ResponsibleFields } from './ResponsibleFields';
import { useEquipmentForm } from './useEquipmentForm';
import type { EquipmentFormProps } from './useEquipmentForm';

interface Props extends EquipmentFormProps {
  onClose: () => void;
  onRetire?: () => void;
  onCustody?: () => void;
  onAssignAvailable?: () => void;
}

export function EquipmentEditor(props: Props) {
  const { record, reassign, type, options, session, onClose, onExpired, onRetire, onCustody, onAssignAvailable } = props;
  const form = useEquipmentForm(props);
  const { fieldPrefix, intake, retired, warehouse, locked, destination } = form;
  const content = (
    <form onSubmit={form.save}>
      <fieldset disabled={locked}>
        <div className="form-grid">
          {!intake && !retired && (
            <>
              <ResponsibleFields form={form} record={record} />
              <CatalogChoiceField
                id={fieldPrefix + 'area'}
                label="Área"
                value={destination.areaText}
                onChange={(value) => destination.changeDestination('areas', value)}
                choices={destination.areas}
                nameLimit={120}
                onCreate={() => void destination.createOption('areas')}
                createLabel={destination.creatingOption === 'areas' ? 'Guardando área…' : 'Agregar área'}
              />
              <CatalogChoiceField
                id={fieldPrefix + 'location'}
                label="Lugar"
                value={destination.locationText}
                onChange={(value) => destination.changeDestination('locations', value)}
                choices={destination.locations}
                nameLimit={160}
                onCreate={() => void destination.createOption('locations')}
                createLabel={destination.creatingOption === 'locations' ? 'Guardando ubicación…' : 'Agregar ubicación'}
              />
            </>
          )}
          <EquipmentDetailsFields form={form} record={record} type={type} options={options} />
        </div>
      </fieldset>
      {warehouse && !intake && (
        <p className="inline-note">Registra quién entregó el equipo a almacén, sin asignarlo como custodio actual. El nombre es opcional.</p>
      )}
      {!warehouse && form.responsibleDrafts.length > 1 && (
        <p className="inline-note">Todas las personas registradas comparten la misma responsabilidad por este equipo.</p>
      )}
      {retired && (
        <p className="inline-note">
          La baja cierra las asignaciones y los vínculos vigentes; el equipo y su histórico se conservan.
        </p>
      )}
      {form.error && (
        <div className="message error" role="alert">
          {form.error}
        </div>
      )}
      <div className="dialog-actions">
        {reassign && (
          <button type="button" className="secondary-button" disabled={locked} onClick={onClose}>Cancelar</button>
        )}
        {record && record.stateCode !== 'BAJA' && onRetire && (
          <button
            type="button"
            className="secondary-button equipment-remove-button"
            disabled={locked}
            onClick={onRetire}
          >
            <Archive size={16} />
            Eliminar equipo
          </button>
        )}
        {onCustody && (
          <button type="button" className="secondary-button" disabled={locked} onClick={onCustody}>
            <FileDown size={16} /> Hoja de resguardo
          </button>
        )}
        <button className="primary-button" disabled={locked}>
          {locked ? 'Guardando…' : intake ? 'Registrar compra' : reassign ? 'Guardar asignación' : record ? 'Actualizar equipo' : 'Guardar equipo'}
        </button>
        {!intake && <button type="submit" name="action" value="pdf" className="secondary-button" disabled={locked}>
          <FileDown size={16} />
          {reassign ? 'Asignar y generar PDF' : record ? 'Actualizar y PDF' : 'Guardar y PDF'}
        </button>}
      </div>
    </form>
  );
  return (
    <>
      {reassign ? (
        <RecordDialog title="Asignar equipo disponible" subtitle={form.subtitle} onClose={onClose} busy={locked} wide>
          {content}
        </RecordDialog>
      ) : (
        <section className="data-panel equipment-capture" aria-labelledby="equipment-capture-title" data-equipment-type={type}>
          <div className="equipment-capture-heading">
            <div>
              <h2 id="equipment-capture-title" tabIndex={-1}>{record ? 'Editar equipo' : intake ? 'Ingresar equipo a Almacén' : 'Agregar equipo'}</h2>
              <p>{form.subtitle}</p>
            </div>
            <div className="equipment-capture-actions">
              {onAssignAvailable && (
                <button id="equipment-assign-available" type="button" className="secondary-button" aria-haspopup="dialog"
                  disabled={locked} onClick={onAssignAvailable}>Asignar un equipo disponible</button>
              )}
              <button type="button" className="secondary-button" disabled={locked} onClick={onClose}>
                {record ? 'Nuevo equipo' : 'Limpiar'}
              </button>
            </div>
          </div>
          {content}
        </section>
      )}
      {form.addingModel && (
        <ModelEditor
          brands={options.catalogs.brands}
          session={session}
          initialType={type}
          fixedType={type}
          initialName={form.modelName()}
          onClose={() => form.setAddingModel(false)}
          onExpired={onExpired}
          onSaved={(_created, model) => form.modelCreated(model)}
        />
      )}
    </>
  );
}
