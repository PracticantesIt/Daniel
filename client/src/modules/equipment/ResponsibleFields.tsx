import type { EquipmentRecord } from '../../shared/records';
import { CatalogChoiceField } from '../../shared/CatalogChoiceField';
import { PayrollField } from './PayrollField';
import type { EquipmentForm } from './useEquipmentForm';

/** Responsables del equipo o, en Almacén, la última persona que lo entregó. */
export function ResponsibleFields({ form, record }: { form: EquipmentForm; record: EquipmentRecord | null }) {
  const { fieldPrefix, people, warehouseIdentity, warehousePerson, warehouseReturner, responsibleDrafts } = form;
  if (form.warehouse) return (
    <div>
      <CatalogChoiceField id={fieldPrefix + 'responsible'} label="Última persona que entregó"
        value={warehouseReturner} onChange={form.changeWarehouseReturner}
        onOpen={() => people.setResponsibleSearch('')}
        onSelect={form.selectWarehouseReturner}
        selectedChoiceId={warehouseIdentity.id} showDetails={false}
        choices={people.responsibleChoices} nameLimit={180} emptyMessage={people.responsibleMessage}
        placeholder="Nombre o nómina de quien entregó" />
      {warehouseReturner.trim() && (!warehousePerson?.type || warehousePerson.type === 'PERSONA') &&
        <PayrollField value={warehousePerson?.payroll ?? form.warehousePayroll}
          required={!warehousePerson && !warehouseIdentity.id}
          onChange={warehousePerson?.payroll ? undefined : form.setWarehousePayroll} />}
    </div>
  );
  return <>{responsibleDrafts.map((person, index) => {
    const selected = people.selectedResponsible(person.value, person.originalId);
    const original = record?.responsibles?.find(({ id }) => id === person.originalId);
    const type = selected?.type ?? original?.type;
    const storedPayroll = selected?.payroll ?? original?.payroll;
    return (
      <div key={person.key}>
        <CatalogChoiceField id={fieldPrefix + 'responsible' + (index === 0 ? '' : '-' + person.key)}
          label={index === 0 ? 'Responsable' : 'Responsable ' + (index + 1)}
          value={person.value}
          onOpen={() => people.setResponsibleSearch('')}
          onChange={(value) => form.changeResponsible(person.key, value)}
          onSelect={(choice) => form.selectResponsible(person.key, choice)}
          selectedChoiceId={person.originalId} showDetails={false}
          choices={people.responsibleChoices} nameLimit={180} emptyMessage={people.responsibleMessage}
          placeholder="Busca por nombre o nómina"
          onCreate={index === 0 && responsibleDrafts.length < 50 ? form.addResponsible : undefined}
          createLabel="Agregar responsable" />
        {person.value.trim() && (!type || type === 'PERSONA') &&
          <PayrollField label={index === 0 ? 'Nómina' : 'Nómina · responsable ' + (index + 1)}
            value={storedPayroll ?? person.payroll}
            required={!form.keepingResponsible(selected?.id ?? person.originalId)}
            onChange={storedPayroll ? undefined : (payroll) => form.changeResponsiblePayroll(person.key, payroll)} />}
        {responsibleDrafts.length > 1 && (
          <button type="button" className="text-button" onClick={() => form.removeResponsible(person.key)}>
            Quitar responsable {index + 1}
          </button>
        )}
      </div>
    );
  })}</>;
}
