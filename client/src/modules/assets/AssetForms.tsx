import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../../shared/api';
import { RecordDialog } from '../../shared/RecordsUI';
import { errorMessage } from '../../shared/types';
import type { Session } from '../../shared/types';
import {
  assetCategories, assetClasses, assetIdentifier, assetPath, assetRetired, choices, controlLabels, controlStates, impacts, movementTypes, outcomes, parseAsset,
} from './assetModel';
import type { AssetCategory, AssetRecord, Controls, ControlState, MovementType } from './assetModel';

interface FormProps {
  session: Session;
  onExpired: () => void;
  onClose: () => void;
}
interface Draft {
  code: string;
  name: string;
  category: AssetCategory;
  owner: string;
  custodian: string;
  department: string;
  location: string;
  purchaseDate: string;
  arrivalDate: string;
  provider: string;
  licenseStart: string;
  licenseEnd: string;
  contractReference: string;
  classification: string;
  confidentiality: string;
  integrity: string;
  availability: string;
  status: string;
  notes: string;
}
const blank = (value: string) => value.trim() || null;
const impactFields = [
  ['confidentiality', 'Confidencialidad'],
  ['integrity', 'Integridad'],
  ['availability', 'Disponibilidad'],
] as const;
const textFields = [
  { key: 'code', label: 'Código del activo', max: 50, required: true, physical: false },
  { key: 'name', label: 'Nombre del activo', max: 180, required: true, physical: false },
  { key: 'owner', label: 'Propietario', max: 160, required: false, physical: true },
  { key: 'custodian', label: 'Custodio', max: 180, required: false, physical: false },
  { key: 'department', label: 'Departamento', max: 120, required: false, physical: false },
  { key: 'location', label: 'Ubicación', max: 120, required: false, physical: false },
] as const;

export function AssetProfileForm({ asset, session, onExpired, onClose, onSaved, license = false }: FormProps & {
  asset: AssetRecord | null;
  onSaved: (asset: AssetRecord) => void;
  license?: boolean;
}) {
  const physical = asset?.kind === 'equipo';
  const [draft, setDraft] = useState<Draft>(() => ({
    code: asset?.code ?? '', name: asset?.name ?? '', category: license ? 'SOFTWARE' : asset?.category ?? 'INFORMACION',
    owner: asset?.owner ?? '', custodian: asset?.custodian ?? '', department: asset?.department ?? '',
    location: asset?.location ?? '', purchaseDate: asset?.purchaseDate ?? '', classification: asset?.classification ?? '',
    arrivalDate: asset?.arrivalDate ?? '', provider: asset?.provider ?? '', licenseStart: asset?.licenseStart ?? '',
    licenseEnd: asset?.licenseEnd ?? '', contractReference: asset?.contractReference ?? '',
    confidentiality: asset?.confidentiality ?? '', integrity: asset?.integrity ?? '',
    availability: asset?.availability ?? '', status: asset?.status ?? 'ACTIVO', notes: asset?.notes ?? '',
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function change<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const info = draft.category === 'INFORMACION';
      const response = await api(asset ? assetPath(asset) : '/assets', {
        method: asset ? 'PATCH' : 'POST', csrf: session.csrfToken,
        body: {
          code: physical ? null : draft.code.trim(), name: physical ? null : draft.name.trim(),
          category: draft.category, owner: blank(draft.owner), custodian: physical ? null : blank(draft.custodian),
          department: physical ? null : blank(draft.department), location: physical ? null : blank(draft.location),
          purchaseDate: blank(draft.purchaseDate), arrivalDate: blank(draft.arrivalDate),
          provider: blank(draft.provider), licenseStart: blank(draft.licenseStart), licenseEnd: blank(draft.licenseEnd),
          contractReference: blank(draft.contractReference), classification: blank(draft.classification),
          confidentiality: info ? blank(draft.confidentiality) : null, integrity: info ? blank(draft.integrity) : null,
          availability: info ? blank(draft.availability) : null, status: physical ? 'ACTIVO' : draft.status,
          notes: blank(draft.notes), version: asset?.version ?? null,
        },
      });
      onSaved(parseAsset(response));
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  return (
    <RecordDialog title={license ? (asset ? 'Editar licencia' : 'Agregar licencia') : (asset ? 'Editar ficha del activo' : 'Agregar activo al catálogo')} subtitle={asset ? assetIdentifier(asset, asset.code) || asset.name : undefined}
      busy={busy} wide onClose={onClose}>
      {!asset && !license && <p className="registry-caption">Para un equipo físico con modelo e identificadores, da de alta el equipo en la sección de inventario que le corresponda.</p>}
      <form className="admin-form registry-form" onSubmit={submit}>
        <fieldset disabled={busy} className="form-grid">
          {!license && <div className="field">
            <label htmlFor="asset-category">Categoría</label>
            <select id="asset-category" className="form-input" value={draft.category}
              onChange={(event) => change('category', event.target.value as AssetCategory)}>
              {choices(assetCategories).filter((key) => (key !== 'SOFTWARE' || asset?.category === 'SOFTWARE')
                && (!physical || key !== 'INFORMACION'))
                .map((key) => <option value={key} key={key}>{assetCategories[key]}</option>)}
            </select>
          </div>}
          {textFields.filter((field) => !physical || field.physical).map((field) => (
            <div className="field" key={field.key}>
              <label htmlFor={'asset-' + field.key}>
                {license && field.key === 'name' ? 'Nombre de la licencia' : field.key === 'custodian' && draft.category === 'SOFTWARE' ? 'Responsable o custodio' : field.label}
              </label>
              <input id={'asset-' + field.key} className="form-input" value={draft[field.key]}
                maxLength={field.max} required={field.required}
                onChange={(event) => change(field.key, event.target.value)} />
            </div>
          ))}
          <div className="field">
            <label htmlFor="asset-purchase">Fecha de compra</label>
            <input id="asset-purchase" className="form-input" type="date" min="1900-01-01" max="2099-12-31"
              value={draft.purchaseDate} readOnly={asset?.purchaseLocked} onChange={(event) => change('purchaseDate', event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="asset-arrival">Fecha real de llegada (si se conoce)</label>
            <input id="asset-arrival" className="form-input" type="date" min="1900-01-01" max="2099-12-31"
              value={draft.arrivalDate} onChange={(event) => change('arrivalDate', event.target.value)} />
            <p className="field-hint">Es distinta del registro en el sistema. Déjala vacía si no hay evidencia, especialmente en equipos históricos.</p>
          </div>
          <div className="field">
            <label htmlFor="asset-classification">Clasificación de la información</label>
            <select id="asset-classification" className="form-input" value={draft.classification}
              onChange={(event) => change('classification', event.target.value)}>
              <option value="">Por clasificar</option>
              {choices(assetClasses).map((key) => <option value={key} key={key}>{assetClasses[key]}</option>)}
            </select>
          </div>
          {!physical && (
            <div className="field">
              <label htmlFor="asset-status">Estado</label>
              <select id="asset-status" className="form-input" value={draft.status}
                onChange={(event) => change('status', event.target.value)}>
                <option value="ACTIVO">Activo</option>
                <option value="BAJA">Baja</option>
              </select>
            </div>
          )}
          {!physical && draft.category === 'SOFTWARE' && (
            <>
              <h3 className="form-section-title">Seguimiento de licencia (datos opcionales)</h3>
              <div className="field">
                <label htmlFor="asset-provider">Proveedor</label>
                <input id="asset-provider" className="form-input" maxLength={160}
                  value={draft.provider} onChange={(event) => change('provider', event.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="asset-license-start">Inicio de vigencia</label>
                <input id="asset-license-start" className="form-input" type="date" min="1900-01-01" max="2099-12-31"
                  value={draft.licenseStart} onChange={(event) => change('licenseStart', event.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="asset-license-end">Fin de vigencia</label>
                <input id="asset-license-end" className="form-input" type="date" min="1900-01-01" max="2099-12-31"
                  value={draft.licenseEnd} onChange={(event) => change('licenseEnd', event.target.value)} />
              </div>
              <div className="field form-span">
                <label htmlFor="asset-license-contract">Referencia del contrato</label>
                <input id="asset-license-contract" className="form-input" maxLength={500}
                  value={draft.contractReference} onChange={(event) => change('contractReference', event.target.value)} />
              </div>
              <p className="field-hint form-span">Responsable, proveedor y datos contractuales pueden completarse después; no se inventan ni se exigen para registros históricos.</p>
            </>
          )}
          {draft.category === 'INFORMACION' && (
            <>
              <h3 className="form-section-title">Impacto sobre la información</h3>
              {impactFields.map(([key, label]) => (
                <div className="field" key={key}>
                  <label htmlFor={'asset-' + key}>{label}</label>
                  <select id={'asset-' + key} className="form-input" value={draft[key]}
                    onChange={(event) => change(key, event.target.value)}>
                    <option value="">Por evaluar</option>
                    {choices(impacts).map((impact) => <option value={impact} key={impact}>{impacts[impact]}</option>)}
                  </select>
                </div>
              ))}
            </>
          )}
          <div className="field form-span">
            <label htmlFor="asset-notes">Descripción o contexto</label>
            <textarea id="asset-notes" className="form-input form-textarea" maxLength={1500}
              value={draft.notes} onChange={(event) => change('notes', event.target.value)} />
          </div>
        </fieldset>
        {error && <p className="message error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={onClose}>Cancelar</button>
          <button className="primary-button" disabled={busy}>{busy ? 'Guardando…' : 'Guardar ficha'}</button>
        </div>
      </form>
    </RecordDialog>
  );
}

export function today(): string {
  const date = new Date();
  const two = (value: number) => String(value).padStart(2, '0');
  return [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
}

export function AssetMovementForm({ asset, session, onExpired, onClose, onSaved }: FormProps & {
  asset: AssetRecord;
  onSaved: () => void;
}) {
  const [type, setType] = useState<MovementType>('VERIFICACION');
  const [outcome, setOutcome] = useState('PRESENTE');
  const [date, setDate] = useState(today);
  const [detail, setDetail] = useState('');
  const [evidence, setEvidence] = useState('');
  const [vendor, setVendor] = useState('');
  const [approvedBy, setApprovedBy] = useState('');
  const [assignmentId, setAssignmentId] = useState<string>(asset.assignmentId ?? '');
  const [controls, setControls] = useState<Controls>(() => ({
    bitlocker: 'PENDIENTE', defender: 'PENDIENTE', intune: 'PENDIENTE',
    mfa: 'PENDIENTE', screenLock: 'PENDIENTE', antivirus: 'PENDIENTE',
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const assignmentMovement = type === 'RECEPCION' || type === 'DEVOLUCION';
  const closesAssignment = type === 'DEVOLUCION' && outcome === 'RECIBIDO';
  const assigned = asset.kind === 'equipo' ? asset.assignmentId !== null : asset.custodian !== null;
  const unavailable: Partial<Record<MovementType, string>> = {
    RECEPCION: assigned && asset.custodian ? undefined : ' · requiere custodio',
    DEVOLUCION: assigned ? undefined : ' · requiere asignación',
    DISPOSICION: asset.kind === 'equipo' ? ' · usa Baja segura' : assetRetired(asset) ? undefined : ' · requiere baja',
  };
  const outcomesForType: Readonly<Record<string, string>> = type === 'DEVOLUCION' && asset.kind === 'equipo'
    ? { PENDIENTE: outcomes.DEVOLUCION.PENDIENTE } : outcomes[type];
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api(assetPath(asset) + '/movements', {
        method: 'POST', csrf: session.csrfToken,
        body: {
          type, date, outcome, detail: blank(detail), evidence: blank(evidence),
          vendor: type === 'REPARACION' ? blank(vendor) : null,
          approvedBy: type === 'REPARACION' ? blank(approvedBy) : null,
          controls: type === 'SEGURIDAD' ? controls : null,
          assignmentId: assignmentMovement ? assignmentId || null : null,
          version: assignmentMovement && asset.kind === 'catalogo' ? asset.version : null,
        },
      });
      onSaved();
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  return (
    <RecordDialog title="Registrar movimiento" subtitle={[assetIdentifier(asset, asset.code), asset.name].filter(Boolean).join(' · ')} busy={busy} wide onClose={onClose}>
      <form className="admin-form registry-form" onSubmit={submit}>
        <fieldset disabled={busy} className="form-grid">
          <div className="field">
            <label htmlFor="movement-type">Movimiento</label>
            <select id="movement-type" className="form-input" value={type} onChange={(event) => {
              const next = event.target.value as MovementType;
              setType(next);
              setOutcome(choices(outcomes[next])[0] ?? '');
            }}>
              {choices(movementTypes).map((key) => (
                <option key={key} value={key} disabled={!!unavailable[key]}>
                  {movementTypes[key]}{unavailable[key]}
                </option>
              ))}
            </select>
          </div>
          {assignmentMovement && asset.kind === 'equipo' && (asset.responsibles?.length ?? 0) > 1 && (
            <div className="field">
              <label htmlFor="movement-responsible">Persona de la asignación</label>
              <select id="movement-responsible" className="form-input" value={assignmentId}
                onChange={(event) => setAssignmentId(event.target.value)} required>
                <option value="">Selecciona una persona</option>
                {asset.responsibles?.map((person) => (
                  <option key={person.assignmentId} value={person.assignmentId}>{person.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor="movement-date">Fecha del movimiento</label>
            <input id="movement-date" className="form-input" type="date" min="1900-01-01" max="2099-12-31" required
              value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="movement-outcome">Resultado</label>
            <select id="movement-outcome" className="form-input" value={outcome} onChange={(event) => setOutcome(event.target.value)}>
              {choices(outcomesForType).map((key) => <option value={key} key={key}>{outcomesForType[key]}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="movement-evidence">Referencia de evidencia</label>
            <input id="movement-evidence" className="form-input" value={evidence} maxLength={500}
              placeholder="Folio, ticket, certificado o enlace interno"
              required={type === 'RECEPCION' || type === 'DISPOSICION'}
              onChange={(event) => setEvidence(event.target.value)} />
          </div>
          {type === 'REPARACION' && (
            <>
              <div className="field">
                <label htmlFor="movement-vendor">Proveedor</label>
                <input id="movement-vendor" className="form-input" value={vendor} maxLength={160} required
                  onChange={(event) => setVendor(event.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="movement-approval">Autorizado por</label>
                <input id="movement-approval" className="form-input" value={approvedBy} maxLength={160}
                  required={outcome === 'ENVIADO'} onChange={(event) => setApprovedBy(event.target.value)} />
              </div>
            </>
          )}
          {type === 'SEGURIDAD' && (
            <>
              <h3 className="form-section-title">Controles revisados</h3>
              {choices(controlLabels).map((key) => (
                <div className="field" key={key}>
                  <label htmlFor={'control-' + key}>{controlLabels[key]}</label>
                  <select id={'control-' + key} className="form-input" value={controls[key]}
                    onChange={(event) => setControls({ ...controls, [key]: event.target.value as ControlState })}>
                    {choices(controlStates).map((state) => <option value={state} key={state}>{controlStates[state]}</option>)}
                  </select>
                </div>
              ))}
            </>
          )}
          {closesAssignment && (
            <p className="field-hint form-span">
              Al guardar la devolución se libera el activo de {asset.custodian || 'su destino actual'}.
            </p>
          )}
          <div className="field form-span">
            <label htmlFor="movement-detail">{type === 'INCIDENTE' ? 'Acciones realizadas' : 'Detalle'}</label>
            <textarea id="movement-detail" className="form-input form-textarea" value={detail} maxLength={1500}
              required={type === 'CAMBIO' || type === 'INCIDENTE'}
              onChange={(event) => setDetail(event.target.value)} />
          </div>
        </fieldset>
        {error && <p className="message error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={onClose}>Cancelar</button>
          <button className="primary-button" disabled={busy}>{busy ? 'Guardando…' : 'Registrar movimiento'}</button>
        </div>
      </form>
    </RecordDialog>
  );
}
