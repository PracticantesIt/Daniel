import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../../shared/api';
import { errorMessage } from '../../shared/types';
import type { CatalogModel, CatalogOption, DeviceType, EntityId, Session } from '../../shared/types';
import type { EquipmentOptions, EquipmentRecord } from '../../shared/records';
import { equipmentStatusChoices, equipmentStatusCode, parseEquipmentSaved } from '../../shared/records';
import { responsibleDestination } from '../../shared/responsibles';
import { choiceLabel, resolveChoice } from '../../shared/catalogChoices';
import { displayPhoneNumber } from '../../shared/phoneNumber';
import { equipmentFolio } from '../../shared/inventoryDatabase';
import { useDestinationChoices } from './useDestinationChoices';
import type { DestinationKind } from './useDestinationChoices';
import { personQuery, useResponsibleLookup } from './useResponsibleLookup';

export interface EquipmentFormProps {
  record: EquipmentRecord | null;
  reassign?: boolean;
  type: DeviceType;
  options: EquipmentOptions;
  session: Session;
  onExpired: () => void;
  onSaved: (result: ReturnType<typeof parseEquipmentSaved>, generatePdf?: boolean) => void;
  onModelAdded: (model: CatalogModel) => void;
  onOptionAdded?: (kind: DestinationKind, option: CatalogOption) => void;
}
export interface ResponsibleDraft {
  key: string;
  value: string;
  originalId: EntityId | null;
  originalName: string | null;
  payroll: string;
}

/** Estado, reglas y guardado del formulario de alta, edición y asignación de equipos. */
export function useEquipmentForm({
  record, reassign, type, options, session, onExpired, onSaved, onModelAdded, onOptionAdded,
}: EquipmentFormProps) {
  const fieldPrefix = reassign ? 'assignment-' : 'equipment-';
  const intake = !record && options.purchaseIntake === true;
  const purchaseLocked = !!record?.purchaseDate;
  const [purchaseDate, setPurchaseDate] = useState('');
  const [serial, setSerial] = useState(record?.serial ?? '');
  const [modelId, setModelId] = useState(record?.modelId ?? null);
  const [modelText, setModelText] = useState(record?.model ?? '');
  const [stateId, setStateId] = useState<EntityId | null>(
    (reassign ? null : record?.stateId) ?? options.states.find((state) => state.code === (intake ? 'ALMACEN' : 'OPERATIVO'))?.id ?? null,
  );
  const [hostname] = useState(record?.hostname ?? '');
  const [description, setDescription] = useState(record?.description ?? '');
  const [notes, setNotes] = useState(record?.notes ?? '');
  const [imei1, setImei1] = useState(record?.imeis.find((i) => i.slot === 1)?.value ?? '');
  const [imei2, setImei2] = useState(record?.imeis.find((i) => i.slot === 2)?.value ?? '');
  const [line, setLine] = useState(() => displayPhoneNumber(record?.line ?? ''));
  const nextResponsible = useRef(0);
  const [responsibleDrafts, setResponsibleDrafts] = useState<ResponsibleDraft[]>(() => {
    const existing = record?.responsibles ?? [];
    if (existing.length) return existing.map((person) => ({
      key: person.assignmentId, value: person.name, originalId: person.id, originalName: person.name,
      payroll: person.payroll ?? options.responsibles.find(({ id }) => id === person.id)?.payroll ?? '',
    }));
    return [{ key: 'initial', value: record?.responsible ?? '',
      originalId: record?.responsibleId ?? null, originalName: record?.responsible ?? null,
      payroll: options.responsibles.find(({ id }) => id === record?.responsibleId)?.payroll ?? '' }];
  });
  const [warehouseReturner, setWarehouseReturner] = useState(() =>
    record && equipmentStatusCode(type, record.stateCode) === 'ALMACEN'
      ? record.warehouseReturner ?? record.responsible ?? ''
      : (record?.responsibles?.length ?? 0) > 1 ? '' : record?.responsible ?? '',
  );
  const [warehouseIdentity, setWarehouseIdentity] = useState(() => ({
    id: record && equipmentStatusCode(type, record.stateCode) === 'ALMACEN'
      ? record.warehouseReturnerId ?? record.responsibleId
      : record?.responsibleId ?? null,
    name: warehouseReturner || null,
  }));
  const [warehousePayroll, setWarehousePayroll] = useState('');
  const [parentId, setParentId] = useState<string>(record?.parentId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [addingModel, setAddingModel] = useState(false);
  const destination = useDestinationChoices({ options, record, session, busy, onExpired, onOptionAdded, setError });
  const { areaId, locationId, areaText, locationText, areas, locations, locked } = destination;
  const computer = type === 'LAPTOP' || type === 'PC';
  const identifier = type === 'TELEFONO' ? 'IMEI' : computer ? 'número de serie' : null;
  const statusOptions = equipmentStatusChoices.flatMap(({ code, label }) => {
    const state = options.states.find((state) => state.code === code);
    return state ? [{ id: state.id, label }] : [];
  });
  const stateCode = options.states.find((state) => state.id === stateId)?.code ?? record?.stateCode;
  // Use the current catalog label without treating a legacy assignment as a new transition.
  const displayStateId = record && stateId === record.stateId
    ? options.states.find((state) => state.code === equipmentStatusCode(type, record.stateCode))?.id ?? stateId
    : stateId;
  const retired = stateCode === 'BAJA';
  const warehouse = equipmentStatusCode(type, stateCode ?? '') === 'ALMACEN';
  const assign = !retired && [areaText, locationText, ...(warehouse ? [] : responsibleDrafts.map((person) => person.value))]
    .some((value) => value.trim() !== '');
  const models = options.catalogs.models.filter(
    (model) => model.type === type && (model.active || model.id === record?.modelId),
  );
  const modelChoices = models.map((model) => ({ ...model, detail: model.brand }));
  const people = useResponsibleLookup({
    options, record, onExpired, warehouseReturnerId: warehouse ? warehouseIdentity.id : null,
  });
  const { matchingPeople, selectedResponsible } = people;
  const warehousePerson = warehouse ? selectedResponsible(warehouseReturner, warehouseIdentity.id) : undefined;

  function personDestination(value: string, payroll: string, original: { id: EntityId | null; name: string | null }) {
    if (!value.trim()) return { responsibleId: null, responsibleName: null };
    const person = selectedResponsible(value, original.id);
    const number = person?.payroll ?? payroll.trim();
    if (!person && !original.id && /^[0-9]+$/.test(value.trim())) {
      throw new Error('Selecciona un responsable del resultado o escribe su nombre completo.');
    }
    const destination = number && !person && !original.id
      ? { responsibleId: null, responsibleName: value.trim().replace(/\s+/gu, ' ') }
      : responsibleDestination(value, matchingPeople(value), original);
    return { ...destination, ...(number ? { payroll: number } : {}) };
  }
  function keepingResponsible(id: EntityId | null) {
    return !!id && !reassign && areaId === record?.areaId && locationId === record?.locationId &&
      (id === record?.responsibleId || !!record?.responsibles?.some((person) => person.id === id));
  }
  function modelName(): string {
    try {
      return resolveChoice(modelText, modelChoices, modelId || null)?.name ?? modelText.trim();
    } catch {
      return modelText.trim();
    }
  }
  function changeModel(value: string) {
    setModelText(value);
    try {
      const selected = resolveChoice(value, modelChoices, modelId);
      if (selected) setModelId(selected.id);
    } catch {
      /* Keep the draft while a name is incomplete or ambiguous. */
    }
  }
  function modelCreated(model: CatalogModel) {
    if (!model.active)
      throw new Error(
        'Ese modelo está inactivo. Reactívalo en Configuraciones o utiliza otro modelo.',
      );
    onModelAdded(model);
    setModelId(model.id);
    setModelText(choiceLabel({ ...model, detail: model.brand }));
    setError('');
    setAddingModel(false);
  }

  function changeWarehouseReturner(value: string) {
    people.setResponsibleSearch(personQuery(value));
    setWarehouseReturner(value);
    if (warehouseIdentity.id && value !== warehouseIdentity.name) {
      setWarehouseIdentity({ id: null, name: null });
      setWarehousePayroll('');
    }
  }
  function selectWarehouseReturner(choice: { id: EntityId; name: string }) {
    people.rememberResponsible(choice.id);
    setWarehouseReturner(choice.name);
    setWarehouseIdentity({ id: choice.id, name: choice.name });
    setWarehousePayroll('');
  }
  function changeResponsible(key: string, value: string) {
    people.setResponsibleSearch(personQuery(value));
    setResponsibleDrafts((items) => items.map((item) => item.key === key
      ? { ...item, value, ...(item.originalId && value !== item.originalName
        ? { originalId: null, originalName: null, payroll: '' } : {}) } : item));
  }
  function selectResponsible(key: string, choice: { id: EntityId; name: string }) {
    people.rememberResponsible(choice.id);
    setResponsibleDrafts((items) => items.map((item) => item.key === key
      ? { ...item, value: choice.name, originalId: choice.id, originalName: choice.name,
          payroll: item.originalId === choice.id ? item.payroll : '' }
      : item));
  }
  function addResponsible() {
    nextResponsible.current += 1;
    setResponsibleDrafts((items) => [...items, {
      key: 'nuevo-' + nextResponsible.current, value: '', originalId: null, originalName: null, payroll: '',
    }]);
  }
  function changeResponsiblePayroll(key: string, payroll: string) {
    setResponsibleDrafts((items) => items.map((item) =>
      item.key === key ? { ...item, payroll } : item));
  }
  function removeResponsible(key: string) {
    setResponsibleDrafts((items) => items.filter((item) => item.key !== key));
  }
  function changeStatus(value: string) {
    const selected = statusOptions.find((option) => option.id === value);
    if (selected) {
      const [person, ...others] = responsibleDrafts.filter((item) => item.value.trim());
      if (options.states.find((state) => state.id === selected.id)?.code === 'ALMACEN' &&
        !warehouseReturner && person && others.length === 0) {
        setWarehouseReturner(person.value);
        setWarehouseIdentity({ id: person.originalId, name: person.originalName });
      }
      setStateId(selected.id);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (locked) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const generatePdf = submitter instanceof HTMLButtonElement && submitter.value === 'pdf';
    setBusy(true);
    setError('');
    try {
      const model = purchaseLocked ? modelChoices.find((item) => item.id === record?.modelId)
        : resolveChoice(modelText, modelChoices, modelId);
      if (!model) throw new Error('Selecciona un modelo sugerido o agrégalo con Nuevo modelo.');
      if (!stateId) throw new Error('Selecciona un estatus para el equipo.');
      const area = assign ? resolveChoice(areaText, areas, areaId || null) : null;
      const location = assign ? resolveChoice(locationText, locations, locationId || null) : null;
      if (assign && !area)
        throw new Error(
          'Selecciona un área sugerida o usa Agregar área para guardar el nombre que escribiste.',
        );
      if (assign && !location)
        throw new Error(
          'Selecciona una ubicación sugerida o usa Agregar ubicación para guardar el nombre que escribiste.',
        );
      const imeis = [
        { value: imei1.trim(), slot: 1 },
        { value: imei2.trim(), slot: 2 },
      ].filter((i) => i.value !== '');
      const responsibles = (warehouse || retired ? [] : responsibleDrafts)
        .filter((person) => person.value.trim() !== '')
        .map((person) => personDestination(person.value, person.payroll, { id: person.originalId, name: person.originalName }));
      if (reassign && stateCode === 'OPERATIVO' && !responsibles.length) {
        throw new Error('Selecciona a la persona que recibe el equipo disponible.');
      }
      const body = {
        type,
        code: null,
        ...(intake ? { purchaseDate } : {}),
        serial: serial.trim() || null,
        modelId: model.id,
        stateId: warehouse ? displayStateId ?? stateId : stateId,
        hostname: hostname.trim() || null,
        description: description.trim() || null,
        notes: notes.trim() || null,
        imeis,
        line: line.trim() || null,
        parentId: type === 'OTRO' && parentId ? parentId : null,
        destination:
          !intake && ((area && location) || warehouse)
            ? {
                areaId: area?.id ?? null,
                locationId: location?.id ?? null,
                ...(warehouse
                  ? personDestination(warehouseReturner, warehousePayroll, warehouseIdentity)
                  : { responsibleId: null, responsibleName: null, responsibles }),
              }
            : null,
        version: record?.version ?? null,
      };
      onSaved(
        parseEquipmentSaved(
          await api('/equipment' + (record ? '/' + record.id : ''), {
            method: record ? 'PATCH' : 'POST',
            body,
            csrf: session.csrfToken,
          }),
        ),
        generatePdf,
      );
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const storedImei = reassign && type === 'TELEFONO' ? record?.imeis[0]?.value : null;
  const subtitle = record
    ? record.model + ' · ID ' + equipmentFolio(record.id) + (storedImei ? ' · IMEI ' + storedImei : record.serial ? ' · Serie ' + record.serial : '')
    : intake
      ? 'El equipo ingresará a Almacén y quedará disponible para asignación.'
      : identifier
      ? 'Si el ' + identifier + ' ya existe, se actualiza el mismo equipo.'
      : 'Captura los datos para registrar el equipo.';

  return {
    fieldPrefix, intake, purchaseLocked, computer, retired, warehouse, locked, subtitle,
    purchaseDate, setPurchaseDate, serial, setSerial, modelText, modelChoices, changeModel, modelName, modelCreated,
    statusOptions, displayStateId, changeStatus, description, setDescription, notes, setNotes,
    imei1, setImei1, imei2, setImei2, line, setLine, parentId, setParentId,
    error, setError, addingModel, setAddingModel,
    destination, people, responsibleDrafts, warehouseReturner, warehousePayroll, setWarehousePayroll,
    warehouseIdentity, warehousePerson, keepingResponsible,
    changeWarehouseReturner, selectWarehouseReturner, changeResponsible, selectResponsible,
    addResponsible, changeResponsiblePayroll, removeResponsible, save,
  };
}

export type EquipmentForm = ReturnType<typeof useEquipmentForm>;
