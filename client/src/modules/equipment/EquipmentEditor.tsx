import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Archive, FileDown } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { errorMessage, parseOptionCreated } from '../../shared/types';
import type { CatalogModel, CatalogOption, DeviceType, EntityId, Session } from '../../shared/types';
import type { EquipmentOptions, EquipmentRecord, ResponsibleOption } from '../../shared/records';
import { equipmentStatusChoices, equipmentStatusCode, equipmentStatusLabel, parseEquipmentSaved, parseResponsibleOptions } from '../../shared/records';
import { ModelEditor } from '../catalogs/ModelEditor';
import { responsibleDestination, responsiblePickerChoices } from '../../shared/responsibles';
import { CatalogChoiceField } from '../../shared/CatalogChoiceField';
import { choiceLabel, resolveChoice } from '../../shared/catalogChoices';
import { RecordDialog, useOptionSearch, useResource } from '../../shared/RecordsUI';
import { displayPhoneNumber } from '../../shared/phoneNumber';
import { mexicoToday } from '../../shared/custody';
import { equipmentFolio } from '../../shared/inventoryDatabase';

interface Props {
  record: EquipmentRecord | null;
  reassign?: boolean;
  type: DeviceType;
  options: EquipmentOptions;
  session: Session;
  onClose: () => void;
  onExpired: () => void;
  onSaved: (result: ReturnType<typeof parseEquipmentSaved>, generatePdf?: boolean) => void;
  onModelAdded: (model: CatalogModel) => void;
  onOptionAdded?: (kind: 'areas' | 'locations', option: CatalogOption) => void;
  onRetire?: () => void;
  onCustody?: () => void;
  onAssignAvailable?: () => void;
}
interface ResponsibleDraft {
  key: string;
  value: string;
  originalId: EntityId | null;
  originalName: string | null;
  payroll: string;
}
const personQuery = (value: string) => value.trim().replace(/\s+/gu, ' ');

function PayrollField({ label = 'Nómina', value, required, onChange }: {
  label?: string;
  value: string;
  required: boolean;
  onChange?: (value: string) => void;
}) {
  return <label className="field">
    <span>{label}{required && onChange && <span aria-hidden="true"> *</span>}</span>
    <input className="form-input" inputMode="numeric" pattern="[0-9]{1,24}" maxLength={24}
      value={value} required={required} readOnly={!onChange} onChange={(event) => onChange?.(event.target.value)} />
  </label>;
}
export function EquipmentEditor({
  record,
  reassign,
  type,
  options,
  session,
  onClose,
  onExpired,
  onSaved,
  onModelAdded,
  onOptionAdded,
  onRetire,
  onCustody,
  onAssignAvailable,
}: Props) {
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
  const [areaId, setAreaId] = useState(record?.areaId ?? null);
  const [locationId, setLocationId] = useState(record?.locationId ?? null);
  const [areaText, setAreaText] = useState(record?.area ?? '');
  const [locationText, setLocationText] = useState(record?.location ?? '');
  const [addedAreas, setAddedAreas] = useState<CatalogOption[]>([]);
  const [addedLocations, setAddedLocations] = useState<CatalogOption[]>([]);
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
  const [responsibleSearch, setResponsibleSearch] = useState<string | null>(null);
  const [selectedPeople, setSelectedPeople] = useState<ResponsibleOption[]>([]);
  const matchesBySearch = useRef(new Map<string, ResponsibleOption[]>());
  const [parentId, setParentId] = useState<string>(record?.parentId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [addingModel, setAddingModel] = useState(false);
  const [creatingOption, setCreatingOption] = useState<'areas' | 'locations' | null>(null);
  const locked = busy || creatingOption !== null;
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
  const lookup = useOptionSearch('/equipment/responsibles', responsibleSearch, parseResponsibleOptions, onExpired);
  const suggestions = lookup.data ?? options.responsibles;
  const responsibleChoices = useMemo(() => responsiblePickerChoices(suggestions), [suggestions]);
  const responsibleMessage = lookup.loading ? 'Buscando responsables…'
    : lookup.error ? 'No se pudo cargar la lista. Puedes escribir un nombre y su nómina.'
    : 'No hay responsables coincidentes.';
  useEffect(() => {
    if (!responsibleSearch || !lookup.data) return;
    const matches = matchesBySearch.current;
    matches.set(responsibleSearch, lookup.data);
    const oldest = matches.keys().next().value;
    if (matches.size > 50 && oldest !== undefined) matches.delete(oldest);
  }, [responsibleSearch, lookup.data]);
  const knownPeople = [...selectedPeople, ...options.responsibles,
    ...(record?.responsibles ?? []).map((person) => ({ ...person, area: record?.area ?? null }))];
  const returnerId = warehouse && warehouseIdentity.id && !knownPeople.some(({ id }) => id === warehouseIdentity.id)
    ? warehouseIdentity.id : null;
  const priorReturner = useResource(returnerId ? '/equipment/responsibles?id=' + returnerId : null, parseResponsibleOptions, onExpired);
  const areas = [
    ...options.catalogs.areas.filter((o) => !addedAreas.some((a) => a.id === o.id)),
    ...addedAreas,
  ].filter((o) => o.active || o.id === record?.areaId);
  const locations = [
    ...options.catalogs.locations.filter((o) => !addedLocations.some((a) => a.id === o.id)),
    ...addedLocations,
  ].filter((o) => o.active || o.id === record?.locationId);
  function matchingPeople(value: string) {
    const term = personQuery(value);
    return (term === responsibleSearch ? lookup.data : null) ?? matchesBySearch.current.get(term) ?? options.responsibles;
  }
  function rememberResponsible(id: EntityId) {
    const selected = suggestions.find((person) => person.id === id);
    if (selected) setSelectedPeople((items) => [...items.filter((item) => item.id !== id), selected]);
  }
  function selectedResponsible(value: string, id: EntityId | null) {
    if (id) return knownPeople.find((person) => person.id === id) ?? priorReturner.data?.find((person) => person.id === id);
    try {
      const matches = matchingPeople(value);
      const destination = responsibleDestination(value, matches);
      return matches.find((person) => person.id === destination.responsibleId);
    } catch {
      return undefined;
    }
  }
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
  function changeDestination(kind: 'areas' | 'locations', value: string) {
    if (kind === 'areas') setAreaText(value);
    else setLocationText(value);
    try {
      const selected = resolveChoice(
        value,
        kind === 'areas' ? areas : locations,
        kind === 'areas' ? areaId : locationId,
      );
      if (selected) {
        if (kind === 'areas') setAreaId(selected.id);
        else setLocationId(selected.id);
      }
    } catch {
      /* Explain ambiguous choices when the user saves. */
    }
  }
  async function createOption(kind: 'areas' | 'locations') {
    if (locked) return;
    setCreatingOption(kind);
    setError('');
    try {
      const value = kind === 'areas' ? areaText : locationText;
      const choices = kind === 'areas' ? areas : locations;
      const match = resolveChoice(value, choices, (kind === 'areas' ? areaId : locationId) || null);
      const name = value.normalize('NFC').trim().replace(/\s+/gu, ' ');
      if (!match && (!name || Array.from(name).length > (kind === 'areas' ? 120 : 160)))
        throw new Error(
          kind === 'areas'
            ? 'Escribe un área de hasta 120 caracteres.'
            : 'Escribe una ubicación de hasta 160 caracteres.',
        );
      const option =
        match ??
        parseOptionCreated(
          await api('/catalogs/' + kind, { method: 'POST', body: { name }, csrf: session.csrfToken }),
        ).option;
      if (option.active === false)
        throw new Error(
          'Ese registro está inactivo. Puedes reactivarlo en Configuraciones o escribir otro nombre.',
        );
      // Keep newly created choices in the draft even if the equipment save fails later.
      const saved = option;
      if (kind === 'areas') {
        setAddedAreas((items) => [...items.filter((o) => o.id !== saved.id), saved]);
        setAreaId(saved.id);
        setAreaText(choiceLabel(saved));
      } else {
        setAddedLocations((items) => [...items.filter((o) => o.id !== saved.id), saved]);
        setLocationId(saved.id);
        setLocationText(choiceLabel(saved));
      }
      onOptionAdded?.(kind, saved);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally {
      setCreatingOption(null);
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
  const form = (
    <form onSubmit={save}>
      <fieldset disabled={locked}>
        <div className="form-grid">
          {!intake && !retired && (
            <>
              {warehouse ? (
                <div>
                  <CatalogChoiceField id={fieldPrefix + 'responsible'} label="Última persona que entregó"
                    value={warehouseReturner} onChange={(value) => {
                      setResponsibleSearch(personQuery(value));
                      setWarehouseReturner(value);
                      if (warehouseIdentity.id && value !== warehouseIdentity.name) {
                        setWarehouseIdentity({ id: null, name: null });
                        setWarehousePayroll('');
                      }
                    }}
                    onOpen={() => setResponsibleSearch('')}
                    onSelect={(choice) => {
                      rememberResponsible(choice.id);
                      setWarehouseReturner(choice.name);
                      setWarehouseIdentity({ id: choice.id, name: choice.name });
                      setWarehousePayroll('');
                    }}
                    selectedChoiceId={warehouseIdentity.id} showDetails={false}
                    choices={responsibleChoices} nameLimit={180} emptyMessage={responsibleMessage}
                    placeholder="Nombre o nómina de quien entregó" />
                  {warehouseReturner.trim() && (!warehousePerson?.type || warehousePerson.type === 'PERSONA') &&
                    <PayrollField value={warehousePerson?.payroll ?? warehousePayroll}
                      required={!warehousePerson && !warehouseIdentity.id}
                      onChange={warehousePerson?.payroll ? undefined : setWarehousePayroll} />}
                </div>
              ) : responsibleDrafts.map((person, index) => {
                const selected = selectedResponsible(person.value, person.originalId);
                const original = record?.responsibles?.find(({ id }) => id === person.originalId);
                const type = selected?.type ?? original?.type;
                const storedPayroll = selected?.payroll ?? original?.payroll;
                return (
                  <div key={person.key}>
                    <CatalogChoiceField id={fieldPrefix + 'responsible' + (index === 0 ? '' : '-' + person.key)}
                      label={index === 0 ? 'Responsable' : 'Responsable ' + (index + 1)}
                      value={person.value}
                      onOpen={() => setResponsibleSearch('')}
                      onChange={(value) => {
                        setResponsibleSearch(personQuery(value));
                        setResponsibleDrafts((items) => items.map((item) => item.key === person.key
                          ? { ...item, value, ...(item.originalId && value !== item.originalName
                            ? { originalId: null, originalName: null, payroll: '' } : {}) } : item));
                      }}
                      onSelect={(choice) => {
                        rememberResponsible(choice.id);
                        setResponsibleDrafts((items) => items.map((item) => item.key === person.key
                          ? { ...item, value: choice.name, originalId: choice.id, originalName: choice.name,
                              payroll: item.originalId === choice.id ? item.payroll : '' }
                          : item));
                      }}
                      selectedChoiceId={person.originalId} showDetails={false}
                      choices={responsibleChoices} nameLimit={180} emptyMessage={responsibleMessage}
                      placeholder="Busca por nombre o nómina"
                      onCreate={index === 0 && responsibleDrafts.length < 50 ? () => {
                        nextResponsible.current += 1;
                        setResponsibleDrafts((items) => [...items, {
                          key: 'nuevo-' + nextResponsible.current, value: '', originalId: null, originalName: null, payroll: '',
                        }]);
                      } : undefined}
                      createLabel="Agregar responsable" />
                    {person.value.trim() && (!type || type === 'PERSONA') &&
                      <PayrollField label={index === 0 ? 'Nómina' : 'Nómina · responsable ' + (index + 1)}
                        value={storedPayroll ?? person.payroll}
                        required={!keepingResponsible(selected?.id ?? person.originalId)}
                        onChange={storedPayroll ? undefined : (payroll) => setResponsibleDrafts((items) => items.map((item) =>
                          item.key === person.key ? { ...item, payroll } : item))} />}
                    {responsibleDrafts.length > 1 && (
                      <button type="button" className="text-button" onClick={() =>
                        setResponsibleDrafts((items) => items.filter((item) => item.key !== person.key))}>
                        Quitar responsable {index + 1}
                      </button>
                    )}
                  </div>
                );
              })}
              <CatalogChoiceField
                id={fieldPrefix + 'area'}
                label="Área"
                value={areaText}
                onChange={(value) => changeDestination('areas', value)}
                choices={areas}
                nameLimit={120}
                onCreate={() => void createOption('areas')}
                createLabel={creatingOption === 'areas' ? 'Guardando área…' : 'Agregar área'}
              />
              <CatalogChoiceField
                id={fieldPrefix + 'location'}
                label="Lugar"
                value={locationText}
                onChange={(value) => changeDestination('locations', value)}
                choices={locations}
                nameLimit={160}
                onCreate={() => void createOption('locations')}
                createLabel={creatingOption === 'locations' ? 'Guardando ubicación…' : 'Agregar ubicación'}
              />
            </>
          )}
          {(intake || purchaseLocked) && <label className="field">
            <span>Fecha de compra</span>
            <input className="form-input" type="date" min="1900-01-01" max={mexicoToday()} required={intake}
              readOnly={purchaseLocked} value={record?.purchaseDate ?? purchaseDate}
              onChange={(event) => setPurchaseDate(event.target.value)} />
          </label>}
          {!intake && <div className="field">
            <label htmlFor={fieldPrefix + 'status'}>Estatus</label>
            <select
              className="form-input"
              id={fieldPrefix + 'status'}
              value={displayStateId ?? ''}
              onChange={(event) => {
                const selected = statusOptions.find((option) => option.id === event.target.value);
                if (selected) {
                  const [person, ...others] = responsibleDrafts.filter((item) => item.value.trim());
                  if (options.states.find((state) => state.id === selected.id)?.code === 'ALMACEN' &&
                    !warehouseReturner && person && others.length === 0) {
                    setWarehouseReturner(person.value);
                    setWarehouseIdentity({ id: person.originalId, name: person.originalName });
                  }
                  setStateId(selected.id);
                }
              }}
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
                value={serial}
                onChange={(e) => setSerial(e.target.value)}
                maxLength={100}
                autoComplete="off"
                readOnly={purchaseLocked}
                required={intake && type !== 'OTRO'}
              />
            </div>
          )}
          {purchaseLocked ? <label className="field"><span>Modelo</span>
            <input className="form-input" value={modelText} readOnly />
          </label> : <CatalogChoiceField
            id={fieldPrefix + 'model'}
            label="Modelo"
            value={modelText}
            onChange={changeModel}
            choices={modelChoices}
            required
            nameLimit={150}
            onCreate={() => {
              setError('');
              setAddingModel(true);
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
                value={description}
                onChange={(e) => setDescription(e.target.value)}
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
                  value={imei1}
                  onChange={(e) => setImei1(e.target.value)}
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
                  value={imei2}
                  onChange={(e) => setImei2(e.target.value)}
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
                  value={line}
                  onChange={(e) => setLine(displayPhoneNumber(e.target.value))}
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
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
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
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={10000}
              rows={2}
            />
          </div>
        </div>
      </fieldset>
      {warehouse && !intake && (
        <p className="inline-note">Registra quién entregó el equipo a almacén, sin asignarlo como custodio actual. El nombre es opcional.</p>
      )}
      {!warehouse && responsibleDrafts.length > 1 && (
        <p className="inline-note">Todas las personas registradas comparten la misma responsabilidad por este equipo.</p>
      )}
      {retired && (
        <p className="inline-note">
          La baja cierra las asignaciones y los vínculos vigentes; el equipo y su histórico se conservan.
        </p>
      )}
      {error && (
        <div className="message error" role="alert">
          {error}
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
        <RecordDialog title="Asignar equipo disponible" subtitle={subtitle} onClose={onClose} busy={locked} wide>
          {form}
        </RecordDialog>
      ) : (
        <section className="data-panel equipment-capture" aria-labelledby="equipment-capture-title" data-equipment-type={type}>
          <div className="equipment-capture-heading">
            <div>
              <h2 id="equipment-capture-title" tabIndex={-1}>{record ? 'Editar equipo' : intake ? 'Ingresar equipo a Almacén' : 'Agregar equipo'}</h2>
              <p>{subtitle}</p>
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
          {form}
        </section>
      )}
      {addingModel && (
        <ModelEditor
          brands={options.catalogs.brands}
          session={session}
          initialType={type}
          fixedType={type}
          initialName={modelName()}
          onClose={() => setAddingModel(false)}
          onExpired={onExpired}
          onSaved={(_created, model) => {
            if (!model.active)
              throw new Error(
                'Ese modelo está inactivo. Reactívalo en Configuraciones o utiliza otro modelo.',
              );
            onModelAdded(model);
            setModelId(model.id);
            setModelText(choiceLabel({ ...model, detail: model.brand }));
            setError('');
            setAddingModel(false);
          }}
        />
      )}
    </>
  );
}
