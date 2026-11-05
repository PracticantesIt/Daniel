import { useState } from 'react';
import type { FormEvent } from 'react';
import { Archive, FileDown, Plus } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { RecordDialog } from '../../shared/RecordsUI';
import { errorMessage } from '../../shared/types';
import type { CatalogModel, DeviceType, Session } from '../../shared/types';
import type { EquipmentOptions, EquipmentRecord } from '../../shared/records';
import { parseEquipmentSaved } from '../../shared/records';
import { ModelEditor } from '../catalogs/ModelEditor';
import { responsibleDestination, responsibleLabel } from '../../shared/responsibles';

interface Props {
  record: EquipmentRecord | null;
  type: DeviceType;
  options: EquipmentOptions;
  session: Session;
  onClose: () => void;
  onExpired: () => void;
  onSaved: (result: ReturnType<typeof parseEquipmentSaved>, generatePdf?: boolean) => void;
  onModelAdded: (model: CatalogModel) => void;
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
  onRetire,
}: Props) {
  const [code, setCode] = useState(record?.code ?? '');
  const [serial, setSerial] = useState(record?.serial ?? '');
  const [modelId, setModelId] = useState<string>(record?.modelId ?? '');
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
  const [areaId, setAreaId] = useState<string>(record?.areaId ?? '');
  const [locationId, setLocationId] = useState<string>(record?.locationId ?? '');
  const [responsibleName, setResponsibleName] = useState(record?.responsible ?? '');
  const [parentId, setParentId] = useState<string>(record?.parentId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [addingModel, setAddingModel] = useState(false);
  const retired = options.states.find((state) => state.id === stateId)?.code === 'BAJA';
  const models = options.catalogs.models.filter(
    (model) => model.type === type && (model.active || model.id === record?.modelId),
  );
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const generatePdf = submitter instanceof HTMLButtonElement && submitter.value === 'pdf';
    setBusy(true);
    setError('');
    try {
      const imeis = [
        { value: imei1.trim(), slot: 1 },
        { value: imei2.trim(), slot: 2 },
      ].filter((i) => i.value !== '');
      const body = {
        type,
        code: code.trim() || null,
        serial: serial.trim() || null,
        modelId,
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
                areaId,
                locationId,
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
        busy={busy}
        wide
      >
        <form onSubmit={save}>
          <fieldset disabled={busy}>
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
              <div className="field">
                <div className="field-label-action">
                  <label htmlFor="equipment-model">Modelo</label>
                  <button type="button" className="text-button" onClick={() => setAddingModel(true)}>
                    <Plus size={13} />
                    Nuevo modelo
                  </button>
                </div>
                <select
                  className="form-input"
                  id="equipment-model"
                  required
                  value={modelId}
                  onChange={(e) => setModelId(e.target.value)}
                >
                  <option value="">Selecciona un modelo</option>
                  {models.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.brand} · {model.name}
                      {model.active ? '' : ' (inactivo)'}
                    </option>
                  ))}
                </select>
              </div>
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
              <div className="field">
                <label htmlFor="equipment-hostname">Nombre del equipo</label>
                <input
                  className="form-input"
                  id="equipment-hostname"
                  value={hostname}
                  onChange={(e) => setHostname(e.target.value)}
                  maxLength={100}
                  placeholder="Nombre de red o nombre interno"
                />
              </div>
              <div className="field">
                <label htmlFor="equipment-description">Descripción</label>
                <input
                  className="form-input"
                  id="equipment-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={255}
                />
              </div>
              {(type === 'TELEFONO' || type === 'OTRO') && (
                <>
                  <div className="field">
                    <label htmlFor="equipment-imei1">IMEI 1</label>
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
                    <label htmlFor="equipment-line">Línea telefónica</label>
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
                  <div className="field">
                    <label htmlFor="equipment-area">Área</label>
                    <select
                      className="form-input"
                      id="equipment-area"
                      required
                      value={areaId}
                      onChange={(e) => setAreaId(e.target.value)}
                    >
                      <option value="">Selecciona un área</option>
                      {options.catalogs.areas
                        .filter((a) => a.active || a.id === record?.areaId)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                            {a.active ? '' : ' (inactiva)'}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="equipment-location">Ubicación</label>
                    <select
                      className="form-input"
                      id="equipment-location"
                      required
                      value={locationId}
                      onChange={(e) => setLocationId(e.target.value)}
                    >
                      <option value="">Selecciona una ubicación</option>
                      {options.catalogs.locations
                        .filter((a) => a.active || a.id === record?.locationId)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                            {a.active ? '' : ' (inactiva)'}
                          </option>
                        ))}
                    </select>
                  </div>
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
              Si el serial o IMEI ya está registrado, se actualizará el mismo equipo sin duplicarlo.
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
                disabled={busy}
                onClick={onRetire}
              >
                <Archive size={16} />
                Eliminar equipo
              </button>
            )}
            <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>
              Cancelar
            </button>
            <button className="primary-button" disabled={busy}>
              {busy ? 'Guardando…' : record ? 'Actualizar equipo' : 'Guardar equipo'}
            </button>
            <button type="submit" name="action" value="pdf" className="secondary-button" disabled={busy}>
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
          onClose={() => setAddingModel(false)}
          onExpired={onExpired}
          onSaved={(_created, model) => {
            onModelAdded(model);
            setModelId(model.id);
            setAddingModel(false);
          }}
        />
      )}
    </>
  );
}
