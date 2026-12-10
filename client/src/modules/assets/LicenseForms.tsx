import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../../shared/api';
import { CatalogChoiceField } from '../../shared/CatalogChoiceField';
import { RecordDialog, useResource } from '../../shared/RecordsUI';
import { errorMessage } from '../../shared/types';
import type { Session } from '../../shared/types';
import { assetClasses } from './assetModel';
import { licenseModes, licenseTerms, parseLicense, parseLicenseTargets } from './licenseModel';
import type { LicenseAssignment, LicenseDetail, LicenseMode, LicensePeriod, LicenseTarget, LicenseTerm } from './licenseModel';

interface FormProps {
  session: Session;
  onExpired: () => void;
  onClose: () => void;
  onSaved: (id: LicenseDetail['id']) => void;
}
interface Selection {
  text: string;
  selected: LicenseTarget | null;
}
const emptySelection: Selection = { text: '', selected: null };
type TargetMode = Exclude<LicenseMode, 'SITIO'> | 'AREA';
const fieldText = (form: FormData, key: string) => String(form.get(key) ?? '').trim() || null;

function selectedId(value: Selection, label: string) {
  if (value.text.trim() && !value.selected) throw new Error('Selecciona ' + label + ' de las opciones registradas.');
  return value.selected?.id ?? null;
}

function TargetField({ id, label, mode, selection, onChange, required, onExpired }: {
  id: string; label: string; mode: TargetMode; selection: Selection; onChange: (value: Selection) => void;
  required?: boolean; onExpired: () => void;
}) {
  const [search, setSearch] = useState('');
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(selection.selected ? '' : selection.text.trim().slice(0,100)), 220);
    return () => window.clearTimeout(timer);
  }, [selection.selected, selection.text]);
  const result = useResource(opened ? '/assets/licenses/targets?' + new URLSearchParams({ mode, q: search }) : null,
    parseLicenseTargets, onExpired);
  const choices = result.data ?? [];
  const visible = selection.selected && !choices.some((item) => item.id === selection.selected?.id) ? [selection.selected, ...choices] : choices;
  return (
    <div>
      <CatalogChoiceField id={id} label={label} value={selection.text} choices={visible} selectedChoiceId={selection.selected?.id}
        onOpen={() => setOpened(true)} floating
        onChange={(text) => onChange({ text, selected: null })}
        onSelect={(selected) => onChange({ text: selected.name, selected })}
        placeholder={mode === 'EQUIPO' ? 'Modelo, serie, IMEI o nómina' :
          mode === 'PERSONA' ? 'Nombre o nómina' : 'Busca por nombre'}
        nameLimit={180} required={required} emptyMessage={result.loading ? 'Buscando…' : undefined} />
      {result.error && <p className="field-hint" role="alert">{result.error}
        <button className="text-button" type="button" onClick={result.reload}>Reintentar</button></p>}
    </div>
  );
}

function readPeriod(form: FormData, site: boolean) {
  const seats = fieldText(form, 'seats');
  return {
    term: fieldText(form, 'term'), start: fieldText(form, 'start'), end: fieldText(form, 'end'),
    seats: site || seats === null ? null : Number(seats), provider: fieldText(form, 'provider'), reference: fieldText(form, 'reference'),
  };
}

function PeriodFields({ initial, site, renew = false }: {
  initial?: LicensePeriod; site: boolean; renew?: boolean;
}) {
  const [term, setTerm] = useState<LicenseTerm | ''>(renew ? 'TEMPORAL' : initial?.term ?? '');
  const start = renew && initial?.end
    ? new Date(new Date(initial.end + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0,10)
    : initial?.start ?? '';
  return (
    <>
      <label className="field"><span>Vigencia contractual</span>
        <select name="term" className="form-input" value={term} required={renew}
          onChange={(event) => setTerm(event.target.value as LicenseTerm | '')}>
          <option value="">Por confirmar</option>
          {Object.entries(licenseTerms).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label className="field"><span>Inicio de vigencia</span>
        <input name="start" type="date" className="form-input" defaultValue={start} required={renew}
          min={renew && start ? start : '1900-01-01'} max="2099-12-31" />
      </label>
      {term !== 'PERPETUA' && <label className="field"><span>Fin de vigencia</span>
        <input name="end" type="date" className="form-input" defaultValue={renew ? '' : initial?.end ?? ''}
          min="1900-01-01" max="2099-12-31" required={renew && term === 'TEMPORAL'} />
      </label>}
      {!site && <label className="field"><span>Cupos adquiridos</span>
        <input name="seats" type="number" className="form-input" defaultValue={initial?.seats ?? ''}
          min={1} max={1000000} step={1} required={renew} />
      </label>}
      <label className="field"><span>Proveedor</span>
        <input name="provider" className="form-input" defaultValue={initial?.provider ?? ''} maxLength={160} />
      </label>
      <label className="field form-span"><span>Folio, orden o referencia del contrato</span>
        <input name="reference" className="form-input" defaultValue={renew ? '' : initial?.reference ?? ''}
          maxLength={500} required={renew} />
      </label>
    </>
  );
}

function useLicenseWrite({ session, onExpired, onSaved }: FormProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>, endpoint: string, method: 'POST' | 'PATCH', body: (data: FormData) => object) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = parseLicense(await api(endpoint, { method, body: body(new FormData(event.currentTarget)), csrf: session.csrfToken }));
      onSaved(result.id);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, submit };
}

export function LicenseEditor({ license, ...props }: FormProps & { license?: LicenseDetail }) {
  const [mode, setMode] = useState<LicenseMode | ''>(license?.mode ?? '');
  const [manager, setManager] = useState<Selection>(() => license?.managerId && license.manager
    ? { text: license.manager, selected: { id: license.managerId, name: license.manager } } : emptySelection);
  const [area, setArea] = useState<Selection>(() => license?.areaId && license.area
    ? { text: license.area, selected: { id: license.areaId, name: license.area } } : emptySelection);
  const site = mode === 'SITIO';
  const { busy, error, submit } = useLicenseWrite(props);
  const endpoint = '/assets/licenses' + (license ? '/' + license.id : '');
  return (
    <RecordDialog title={license ? 'Editar licencia' : 'Agregar licencia'} subtitle={license?.name}
      wide busy={busy} onClose={props.onClose}>
      <form onSubmit={(event) => void submit(event, endpoint, license ? 'PATCH' : 'POST', (form) => ({
        code: fieldText(form, 'code'), name: fieldText(form, 'name'), edition: fieldText(form, 'edition'), mode: mode || null,
        managerId: selectedId(manager, 'al gestor'), areaId: selectedId(area, 'un área'), coverage: site ? fieldText(form, 'coverage') : null,
        notes: fieldText(form, 'notes'), classification: fieldText(form, 'classification'), owner: fieldText(form, 'owner'),
        period: readPeriod(form, site), version: license?.version ?? null,
      }))}>
        <fieldset className="form-grid" disabled={busy}>
          <label className="field"><span>Producto o licencia</span>
            <input name="name" className="form-input" defaultValue={license?.name} maxLength={180} required />
          </label>
          <label className="field"><span>Código interno</span>
            <input name="code" className="form-input" defaultValue={license?.code} maxLength={50} required placeholder="Ej. LIC-001" />
          </label>
          <label className="field"><span>Edición o plan</span>
            <input name="edition" className="form-input" defaultValue={license?.edition ?? ''} maxLength={120} />
          </label>
          <label className="field"><span>Modalidad</span>
            <select className="form-input" value={mode} onChange={(event) => setMode(event.target.value as LicenseMode | '')}>
              <option value="">Por confirmar</option>
              {Object.entries(licenseModes).map(([key,label]) => <option value={key} key={key}>{label}</option>)}
            </select>
          </label>
          <TargetField id="license-manager" label="Gestor de renovaciones" mode="PERSONA" selection={manager} onChange={setManager} onExpired={props.onExpired} />
          <TargetField id="license-area" label="Área" mode="AREA" selection={area} onChange={setArea} onExpired={props.onExpired} />
          <label className="field"><span>Propietario</span>
            <input name="owner" className="form-input" defaultValue={license?.owner ?? ''} maxLength={160} />
          </label>
          <label className="field"><span>Clasificación</span>
            <select name="classification" className="form-input" defaultValue={license?.classification ?? ''}>
              <option value="">Por clasificar</option>
              {Object.entries(assetClasses).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {site && <label className="field form-span"><span>Cobertura autorizada</span>
            <input name="coverage" className="form-input" defaultValue={license?.coverage ?? ''} maxLength={250} placeholder="Planta, sitio o alcance" />
          </label>}
          <h3 className="form-section-title">{license && license.periods.length > 1 ? 'Último periodo registrado' : 'Vigencia y compra'}</h3>
          <PeriodFields initial={license?.periods[0]} site={site} />
          <label className="field form-span"><span>Observaciones</span>
            <textarea className="form-input form-textarea" name="notes" defaultValue={license?.notes ?? ''} maxLength={1500} />
          </label>
        </fieldset>
        {error && <p className="message error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={props.onClose}>Cancelar</button>
          <button className="primary-button" disabled={busy}>{busy ? 'Guardando…' : 'Guardar licencia'}</button>
        </div>
      </form>
    </RecordDialog>
  );
}

export type LicenseAction = { action: 'assign' | 'renew' | 'close' }
  | { action: 'release' | 'installations'; assignment: LicenseAssignment };
const actions = {
  assign: ['Asignar cupo','Confirmar asignación'],
  renew: ['Renovar licencia','Registrar renovación'],
  close: ['Cerrar licencia','Confirmar cierre'],
  release: ['Liberar cupo','Confirmar liberación'],
  installations: ['Cuenta e instalaciones','Guardar instalaciones'],
} as const;

export function LicenseOperation({ license, operation, ...props }: FormProps & { license: LicenseDetail; operation: LicenseAction }) {
  const { action } = operation;
  const { busy, error, submit } = useLicenseWrite(props);
  const [target, setTarget] = useState<Selection>(emptySelection);
  const targetMode = license.mode === 'EQUIPO' ? 'EQUIPO' : 'PERSONA';
  const assignment = 'assignment' in operation ? operation.assignment : undefined;
  const recordsInstallations = action === 'installations' || (action === 'assign' && targetMode === 'PERSONA' && license.supportsInstallations);
  const [devices, setDevices] = useState<Selection[]>(() => Array.from({length:3},(_,index) => {
    const item = assignment?.installations[index];
    return item ? { text:item.name, selected:item } : emptySelection;
  }));
  const path = '/assets/licenses/' + license.id + '/' + (assignment ? 'assignments/' + assignment.id + '/' + action : action);
  return (
    <RecordDialog title={actions[action][0]} subtitle={assignment?.target ?? license.name}
      onClose={props.onClose} busy={busy} wide={action === 'renew' || recordsInstallations}>
      <form onSubmit={(event) => void submit(event, path, action === 'installations' ? 'PATCH' : 'POST', (form) => {
        if (action === 'renew') return { version: license.version, period: readPeriod(form, license.mode === 'SITIO') };
        const installations = recordsInstallations
          ? { account:fieldText(form,'account'), equipmentIds:devices.map((device,index) => selectedId(device,'el equipo '+(index+1)))
              .filter((id) => id !== null) }
          : {};
        if (action === 'installations') return { ...installations,version:license.version };
        const reference = fieldText(form, 'reference');
        if (action === 'assign') {
          const targetId = selectedId(target, targetMode === 'EQUIPO' ? 'el equipo' : 'la persona');
          if (!targetId) throw new Error('Selecciona un destino.');
          return { targetId, mode: targetMode, reference, ...installations };
        }
        if (action === 'close') return { version: license.version, reason: fieldText(form, 'reason'), reference };
        return { reference };
      })}>
        <fieldset disabled={busy} className={action === 'renew' || recordsInstallations ? 'form-grid' : undefined}>
          {action === 'renew' ? <PeriodFields initial={license.periods[0]} site={license.mode === 'SITIO'} renew /> : <>
            {action === 'assign' && (
              <TargetField id="license-assignment-target" label={targetMode === 'EQUIPO' ? 'Equipo' : 'Persona'}
                mode={targetMode} selection={target} onChange={setTarget} onExpired={props.onExpired} required />
            )}
            {action === 'release' && <p className="confirm-description">Confirma el retiro del acceso o de la instalación con el proveedor antes de liberar el cupo.</p>}
            {action === 'close' && <label className="field"><span>Motivo del cierre</span>
              <input name="reason" className="form-input" maxLength={220} required />
            </label>}
            {recordsInstallations && <>
              <label className="field"><span>Usuario o correo de la cuenta</span>
                <input name="account" className="form-input" defaultValue={assignment?.account ?? ''} maxLength={180} required />
              </label>
              <p className="field-hint form-span">La cuenta pertenece a una persona y ocupa un cupo. Registra hasta tres equipos donde esté instalada.</p>
              {devices.map((device,index) => <TargetField key={index} id={'license-installation-'+index} label={'Equipo '+(index+1)}
                mode="EQUIPO" selection={device} onChange={(value) => setDevices((items) => items.map((item,i) => i === index ? value : item))}
                onExpired={props.onExpired} />)}
            </>}
            {action !== 'installations' && <label className="field"><span>Ticket, folio o referencia de confirmación</span>
              <input name="reference" className="form-input" maxLength={500} required />
            </label>}
          </>}
        </fieldset>
        {error && <p className="message error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={props.onClose}>Cancelar</button>
          <button className="primary-button" disabled={busy}>{busy ? 'Guardando…' : actions[action][1]}</button>
        </div>
      </form>
    </RecordDialog>
  );
}
