import type { DeviceType } from '../../shared/types';
import type { EquipmentOptions, EquipmentRecord } from '../../shared/records';
import { equipmentStatusLabel } from '../../shared/records';
import { CatalogChoiceField } from '../../shared/CatalogChoiceField';
import { displayPhoneNumber } from '../../shared/phoneNumber';
import { mexicoToday } from '../../shared/custody';
import type { EquipmentForm } from './useEquipmentForm';

/** Compra, estatus, identificación, modelo y datos propios de cada tipo de equipo. */
export function EquipmentDetailsFields({ form, record, type, options }: {
  form: EquipmentForm;
  record: EquipmentRecord | null;
  type: DeviceType;
  options: EquipmentOptions;
}) {
  const { fieldPrefix, intake, purchaseLocked, computer, retired, statusOptions, displayStateId } = form;
  return (
    <>
      {(intake || purchaseLocked) && <label className="field">
        <span>Fecha de compra</span>
        <input className="form-input" type="date" min="1900-01-01" max={mexicoToday()} required={intake}
          readOnly={purchaseLocked} value={record?.purchaseDate ?? form.purchaseDate}
          onChange={(event) => form.setPurchaseDate(event.target.value)} />
      </label>}
      {!intake && <div className="field">
        <label htmlFor={fieldPrefix + 'status'}>Estatus</label>
        <select
          className="form-input"
          id={fieldPrefix + 'status'}
          value={displayStateId ?? ''}
          onChange={(event) => form.changeStatus(event.target.value)}
          disabled={retired}
          required
        >
          {!statusOptions.some((option) => option.id === displayStateId) && (
            <option value={displayStateId ?? ''} disabled>
              {record ? equipmentStatusLabel(record) : 'Selecciona un estatus'}
            </option>
          )}
          {statusOptions.map((option) => (
            <option key={option.id} value={option.id}>{option.label}</option>
          ))}
        </select>
      </div>}
      {(computer || intake || purchaseLocked || (type === 'TELEFONO' && options.purchaseIntake)) && (
        <div className="field">
          <label htmlFor={fieldPrefix + 'serial'}>Número de serie</label>
          <input
            className="form-input"
            id={fieldPrefix + 'serial'}
            value={form.serial}
            onChange={(e) => form.setSerial(e.target.value)}
            maxLength={100}
            autoComplete="off"
            readOnly={purchaseLocked}
            required={intake && type !== 'OTRO'}
          />
        </div>
      )}
      {purchaseLocked ? <label className="field"><span>Modelo</span>
        <input className="form-input" value={form.modelText} readOnly />
      </label> : <CatalogChoiceField
        id={fieldPrefix + 'model'}
        label="Modelo"
        value={form.modelText}
        onChange={form.changeModel}
        choices={form.modelChoices}
        required
        nameLimit={150}
        onCreate={() => {
          form.setError('');
          form.setAddingModel(true);
        }}
        createLabel="Nuevo modelo"
      />}
      {(computer || type === 'OTRO') && (
        <div className="field">
          <label htmlFor={fieldPrefix + 'description'}>
            {computer ? 'Especificaciones' : 'Descripción'}
          </label>
          <input
            className="form-input"
            id={fieldPrefix + 'description'}
            value={form.description}
            onChange={(e) => form.setDescription(e.target.value)}
            maxLength={255}
          />
        </div>
      )}
      {type === 'TELEFONO' && (
        <>
          <div className="field">
            <label htmlFor={fieldPrefix + 'imei1'}>IMEI</label>
            <input
              className="form-input"
              id={fieldPrefix + 'imei1'}
              value={form.imei1}
              onChange={(e) => form.setImei1(e.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
              minLength={15}
              maxLength={15}
              placeholder="15 dígitos"
              required={intake}
              readOnly={purchaseLocked}
            />
          </div>
          <div className="field">
            <label htmlFor={fieldPrefix + 'imei2'}>
              IMEI 2 <span className="optional-label">(opcional)</span>
            </label>
            <input
              className="form-input"
              id={fieldPrefix + 'imei2'}
              value={form.imei2}
              onChange={(e) => form.setImei2(e.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
              minLength={15}
              maxLength={15}
              readOnly={purchaseLocked}
            />
          </div>
          {!intake && <div className="field">
            <label htmlFor={fieldPrefix + 'line'}>Número telefónico</label>
            <input
              className="form-input"
              id={fieldPrefix + 'line'}
              type="tel"
              value={form.line}
              onChange={(e) => form.setLine(displayPhoneNumber(e.target.value))}
              maxLength={16}
              placeholder="4421234567"
            />
          </div>}
        </>
      )}
      {!intake && type === 'OTRO' && (
        <div className="field">
          <label htmlFor={fieldPrefix + 'parent'}>
            Equipo principal <span className="optional-label">(opcional)</span>
          </label>
          <select
            className="form-input"
            id={fieldPrefix + 'parent'}
            value={form.parentId}
            onChange={(e) => form.setParentId(e.target.value)}
          >
            <option value="">Sin vínculo</option>
            {options.parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {parent.model}{parent.serial ? ' · Serie ' + parent.serial : ''}
              </option>
            ))}
          </select>
          <p className="field-hint">
            Vincula el accesorio a una laptop o PC. Su asignación se gestiona por separado.
          </p>
        </div>
      )}
      <div className="field form-span equipment-observations">
        <label htmlFor={fieldPrefix + 'notes'}>Observaciones</label>
        <textarea
          className="form-input form-textarea"
          id={fieldPrefix + 'notes'}
          value={form.notes}
          onChange={(e) => form.setNotes(e.target.value)}
          maxLength={10000}
          rows={2}
        />
      </div>
    </>
  );
}
