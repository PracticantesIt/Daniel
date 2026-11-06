import { useState } from 'react';
import type { FormEvent } from 'react';
import { Archive, FileDown } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { RecordDialog } from '../../shared/RecordsUI';
import { errorMessage, parseOptionCreated } from '../../shared/types';
import type { CatalogModel, CatalogOption, DeviceType, Session } from '../../shared/types';
import type { EquipmentOptions, EquipmentRecord } from '../../shared/records';
import { parseEquipmentSaved } from '../../shared/records';
import { ModelEditor } from '../catalogs/ModelEditor';
import { responsibleDestination, responsibleLabel } from '../../shared/responsibles';
import { CatalogChoiceField } from '../../shared/CatalogChoiceField';
import { choiceLabel, resolveChoice } from '../../shared/catalogChoices';

interface Props {
  record: EquipmentRecord | null;
  type: DeviceType;
  options: EquipmentOptions;
  session: Session;
  onClose: () => void;
  onExpired: () => void;
  onSaved: (result: ReturnType<typeof parseEquipmentSaved>, generatePdf?: boolean) => void;
  onModelAdded: (model: CatalogModel) => void;
  onOptionAdded?: (kind: 'areas' | 'locations', option: CatalogOption) => void;
  onRetire?: () => void;
}
export function EquipmentEditor({
  record,
  type,
  options,
  session,
  onClose,
  onExpired,
  onSaved,
  onModelAdded,
  onOptionAdded,
  onRetire,
}: Props) {
  const [code, setCode] = useState(record?.code ?? '');
  const [serial, setSerial] = useState(record?.serial ?? '');
  const [modelId, setModelId] = useState(record?.modelId ?? null);
  const [modelText, setModelText] = useState(record?.model ?? '');
  const [stateId, setStateId] = useState<string>(
    record?.stateId ?? options.states.find((state) => state.code === 'OPERATIVO')?.id ?? '',
  );
  const [hostname, setHostname] = useState(record?.hostname ?? '');
  const [description, setDescription] = useState(record?.description ?? '');
  const [notes, setNotes] = useState(record?.notes ?? '');
  const [imei1, setImei1] = useState(record?.imeis.find((i) => i.slot === 1)?.value ?? '');
  const [imei2, setImei2] = useState(record?.imeis.find((i) => i.slot === 2)?.value ?? '');
  const [line, setLine] = useState(record?.line ?? '');
  const [assign, setAssign] = useState(Boolean(record?.areaId));
  const [areaId, setAreaId] = useState(record?.areaId ?? null);
  const [locationId, setLocationId] = useState(record?.locationId ?? null);
  const [areaText, setAreaText] = useState(record?.area ?? '');
  const [locationText, setLocationText] = useState(record?.location ?? '');
  const [addedAreas, setAddedAreas] = useState<CatalogOption[]>([]);
  const [addedLocations, setAddedLocations] = useState<CatalogOption[]>([]);
  const [responsibleName, setResponsibleName] = useState(record?.responsible ?? '');
  const [parentId, setParentId] = useState<string>(record?.parentId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [addingModel, setAddingModel] = useState(false);
  const [creatingOption, setCreatingOption] = useState<'areas' | 'locations' | null>(null);
  const locked = busy || creatingOption !== null;
  const computer = type === 'LAPTOP' || type === 'PC';
  const retired = options.states.find((state) => state.id === stateId)?.code === 'BAJA';
  const models = options.catalogs.models.filter(
    (model) => model.type === type && (model.active || model.id === record?.modelId),
  );
  const modelChoices = models.map((model) => ({ ...model, detail: model.brand }));
  const areas = [
    ...options.catalogs.areas.filter((o) => !addedAreas.some((a) => a.id === o.id)),
    ...addedAreas,
  ].filter((o) => o.active || o.id === record?.areaId);
  const locations = [
    ...options.catalogs.locations.filter((o) => !addedLocations.some((a) => a.id === o.id)),
    ...addedLocations,
  ].filter((o) => o.active || o.id === record?.locationId);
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
      const model = resolveChoice(modelText, modelChoices, modelId || null);
      if (!model) throw new Error('Selecciona un modelo sugerido o agrégalo con Nuevo modelo.');
      const area = assign && !retired ? resolveChoice(areaText, areas, areaId || null) : null;
      const location = assign && !retired ? resolveChoice(locationText, locations, locationId || null) : null;
      if (assign && !retired && !area)
        throw new Error(
          'Selecciona un área sugerida o usa Agregar área para guardar el nombre que escribiste.',
        );
      if (assign && !retired && !location)
        throw new Error(
          'Selecciona una ubicación sugerida o usa Agregar ubicación para guardar el nombre que escribiste.',
        );
      const imeis = [
        { value: imei1.trim(), slot: 1 },
        { value: imei2.trim(), slot: 2 },
      ].filter((i) => i.value !== '');
      const body = {
        type,
        code: code.trim() || null,
        serial: serial.trim() || null,
        modelId: model.id,
        stateId,
        hostname: hostname.trim() || null,
        description: description.trim() || null,
        notes: notes.trim() || null,
        imeis,
        line: line.trim() || null,
        parentId: type === 'OTRO' && parentId ? parentId : null,
        destination:
          assign && !retired
            ? {
                areaId: area!.id,
                locationId: location!.id,
                ...responsibleDestination(responsibleName, options.responsibles, {
                  id: record?.responsibleId ?? null,
                  name: record?.responsible ?? null,
                }),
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
  return (
    <>
      <RecordDialog
        title={record ? 'Editar equipo' : 'Agregar equipo'}
        subtitle={record ? 'Id numérico ' + record.id : 'El Id numérico se genera al guardar.'}
        onClose={onClose}
        busy={locked}
        wide
      >
        <form onSubmit={save}>
          <fieldset disabled={locked}>
            <div className="form-grid">
              <h3 className="form-section-title">Identificación del equipo</h3>
              {record && (
                <div className="field form-span">
                  <label htmlFor="equipment-id">Id numérico</label>
                  <input className="form-input" id="equipment-id" value={record.id} readOnly />
                  <p className="field-hint">Identificador único del equipo, asignado automáticamente.</p>
                </div>
              )}
              <div className="field">
                <label htmlFor="equipment-code">
                  Código de inventario <span className="optional-label">(opcional)</span>
                </label>
                <input
                  className="form-input"
                  id="equipment-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  maxLength={50}
                  placeholder="Se genera al guardar"
                />
                <p className="field-hint">Referencia opcional, independiente del Id numérico.</p>
              </div>
              {computer && (
                <div className="field">
                  <label htmlFor="equipment-serial">Número de serie</label>
                  <input
                    className="form-input"
                    id="equipment-serial"
                    value={serial}
                    onChange={(e) => setSerial(e.target.value)}
                    maxLength={100}
                    autoComplete="off"
                  />
                </div>
              )}
              <CatalogChoiceField
                id="equipment-model"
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
                hint="Escribe para buscar. Si falta el modelo, créalo aquí con su marca sin perder la captura."
              />
              <div className="field">
                <label htmlFor="equipment-state">Estado</label>
                <select
                  className="form-input"
                  id="equipment-state"
                  required
                  value={stateId}
                  onChange={(e) => setStateId(e.target.value)}
                >
                  <option value="">Selecciona un estado</option>
                  {options.states.map((state) => (
                    <option key={state.id} value={state.id}>
                      {state.name}
                    </option>
                  ))}
                </select>
              </div>
              {(computer || type === 'OTRO') && (
                <>
                  <div className="field">
                    <label htmlFor="equipment-hostname">Nombre del equipo</label>
                    <input
                      className="form-input"
                      id="equipment-hostname"
                      value={hostname}
                      onChange={(e) => setHostname(e.target.value)}
                      maxLength={100}
                      placeholder={
                        computer ? 'Nombre de red o nombre interno' : 'Nombre del dispositivo'
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="equipment-description">
                      {computer ? 'Especificaciones' : 'Descripción'}
                    </label>
                    <input
                      className="form-input"
                      id="equipment-description"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      maxLength={255}
                    />
                  </div>
                </>
              )}
              {type === 'TELEFONO' && (
                <>
                  <div className="field">
                    <label htmlFor="equipment-imei1">IMEI</label>
                    <input
                      className="form-input"
                      id="equipment-imei1"
                      value={imei1}
                      onChange={(e) => setImei1(e.target.value)}
                      inputMode="numeric"
                      minLength={15}
                      maxLength={15}
                      placeholder="15 dígitos"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="equipment-imei2">
                      IMEI 2 <span className="optional-label">(opcional)</span>
                    </label>
                    <input
                      className="form-input"
                      id="equipment-imei2"
                      value={imei2}
                      onChange={(e) => setImei2(e.target.value)}
                      inputMode="numeric"
                      minLength={15}
                      maxLength={15}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="equipment-line">Número telefónico</label>
                    <input
                      className="form-input"
                      id="equipment-line"
                      value={line}
                      onChange={(e) => setLine(e.target.value)}
                      maxLength={16}
                      placeholder="+524421234567"
                    />
                    <p className="field-hint">
                      Incluye el prefijo internacional. La línea puede transferirse desde otro equipo.
                    </p>
                  </div>
                </>
              )}
              {type === 'OTRO' && (
                <div className="field">
                  <label htmlFor="equipment-parent">
                    Equipo principal <span className="optional-label">(opcional)</span>
                  </label>
                  <select
                    className="form-input"
                    id="equipment-parent"
                    value={parentId}
                    onChange={(e) => setParentId(e.target.value)}
                  >
                    <option value="">Sin vínculo</option>
                    {options.parents.map((parent) => (
                      <option key={parent.id} value={parent.id}>
                        Id {parent.id} · {parent.model}
                      </option>
                    ))}
                  </select>
                  <p className="field-hint">
                    Vincula el accesorio a una laptop o PC. Su asignación se gestiona por separado.
                  </p>
                </div>
              )}
              <h3 className="form-section-title">Ubicación y responsable</h3>
              <div className="form-span">
                <label className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={assign}
                    disabled={retired}
                    onChange={(e) => setAssign(e.target.checked)}
                  />
                  Registrar destino del equipo
                </label>
                <p className="field-hint">
                  {record
                    ? 'Al quitar el destino se cierra la asignación vigente y se conserva su histórico.'
                    : 'Si el equipo ya existe y no indicas un destino nuevo, conserva su asignación.'}
                </p>
              </div>
              {assign && !retired && (
                <>
                  <CatalogChoiceField
                    id="equipment-area"
                    label="Área"
                    value={areaText}
                    onChange={(value) => changeDestination('areas', value)}
                    choices={areas}
                    required
                    nameLimit={120}
                    onCreate={() => void createOption('areas')}
                    createLabel={creatingOption === 'areas' ? 'Guardando área…' : 'Agregar área'}
                    hint="Escribe un área existente o guarda un nombre nuevo con Agregar área."
                  />
                  <CatalogChoiceField
                    id="equipment-location"
                    label="Ubicación"
                    value={locationText}
                    onChange={(value) => changeDestination('locations', value)}
                    choices={locations}
                    required
                    nameLimit={160}
                    onCreate={() => void createOption('locations')}
                    createLabel={
                      creatingOption === 'locations' ? 'Guardando ubicación…' : 'Agregar ubicación'
                    }
                    hint="Escribe una ubicación existente o guarda un nombre nuevo con Agregar ubicación."
                  />
                  <div className="field">
                    <label htmlFor="equipment-responsible">Responsable</label>
                    <input
                      className="form-input"
                      id="equipment-responsible"
                      list="equipment-responsibles"
                      value={responsibleName}
                      onChange={(e) => setResponsibleName(e.target.value)}
                      placeholder="Escribe el nombre del responsable"
                      maxLength={220}
                      autoComplete="off"
                    />
                    <datalist id="equipment-responsibles">
                      {options.responsibles.map((r) => (
                        <option key={r.id} value={responsibleLabel(r)} label={r.area ?? undefined} />
                      ))}
                    </datalist>
                    <p className="field-hint">
                      Escribe un nombre nuevo o selecciona una sugerencia. Puedes dejarlo vacío si no hay
                      responsable personal.
                    </p>
                  </div>
                </>
              )}
              <div className="field form-span">
                <label htmlFor="equipment-notes">Observaciones</label>
                <textarea
                  className="form-input form-textarea"
                  id="equipment-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={10000}
                  rows={4}
                />
              </div>
            </div>
          </fieldset>
          {!record && (
            <p className="inline-note">
              {type === 'TELEFONO'
                ? 'Si el IMEI ya está registrado, se actualizará el mismo teléfono sin duplicarlo.'
                : computer
                  ? 'Si el número de serie ya está registrado, se actualizará el mismo equipo sin duplicarlo.'
                  : 'Si el código de inventario ya está registrado, se actualizará el mismo dispositivo sin duplicarlo.'}
            </p>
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
            <button type="button" className="secondary-button" disabled={locked} onClick={onClose}>
              Cancelar
            </button>
            <button className="primary-button" disabled={locked}>
              {locked ? 'Guardando…' : record ? 'Actualizar equipo' : 'Guardar equipo'}
            </button>
            <button type="submit" name="action" value="pdf" className="secondary-button" disabled={locked}>
              <FileDown size={16} />
              {record ? 'Actualizar y PDF' : 'Guardar y PDF'}
            </button>
          </div>
        </form>
      </RecordDialog>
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
