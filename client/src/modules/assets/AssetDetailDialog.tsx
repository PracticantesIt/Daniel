import { useState } from 'react';
import type { FormEvent } from 'react';
import { ClipboardPlus, Link2, Pencil } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { Confirmation, EmptyState, PageFooter, RecordDialog, useResource } from '../../shared/RecordsUI';
import { LinkButton } from '../../shared/LinkButton';
import { equipmentTypes, modules } from '../../shared/modules';
import { canEdit, typeLabels } from '../../shared/records';
import { errorMessage } from '../../shared/types';
import type { Session } from '../../shared/types';
import { SecureDisposalDialog } from '../equipment/SecureDisposalDialog';
import { SignedCustodySection } from './SignedCustodySection';
import { AssetReturnDialog } from './AssetReturnDialog';
import { ReturnGroupDialog } from './ReturnGroupDialog';
import { EquipmentLicenses } from './EquipmentLicenses';
import { licenseHref } from './licenseModel';
import { wipeMethods } from './operationalModel';
import type { EntityId } from '../../shared/types';
import { AssetEvidenceForm, EvidenceReference } from './AssetEvidence';
import { AssetMovementForm, AssetProfileForm } from './AssetForms';
import {
  assetCategories, assetClasses, assetIdentifier, assetLabel, assetPendingLabels, assetPath, assetStatus, calendarDate, choices, assetRetired,
  controlLabels, controlStates, impacts, movementTypes, outcomeLabel, parseAssetDetail,
  parseAssets, parseMovements,
} from './assetModel';
import type { AssetLink, AssetMovement, AssetRecord, AssetRef } from './assetModel';
import { AssignmentHistory } from './AssignmentHistory';
import { equipmentFolio } from '../../shared/inventoryDatabase';

export function MovementList({ items, onOpen, onEvidence, onReturn }: {
  items: AssetMovement[];
  onOpen?: (ref: AssetRef) => void;
  onEvidence?: (item: AssetMovement) => void;
  onReturn?: (id: EntityId) => void;
}) {
  return (
    <ul className="registry-events">
      {items.map((item) => (
        <li key={item.id}>
          <div className="registry-event-heading">
            <strong>{movementTypes[item.type]}</strong>
            <span>{calendarDate(item.date)}</span>
          </div>
          {onOpen && <button className="text-button" onClick={() => onOpen(item.asset)}>{assetLabel(item.asset, item.code, item.name)}</button>}
          <p>{outcomeLabel(item.type, item.outcome)} · {item.actor}{item.custodian && ' · ' + item.custodian}</p>
          {item.detail && <p className="registry-note">{item.detail}</p>}
          {item.evidence && <p><strong>Evidencia</strong> <EvidenceReference value={item.evidence} /></p>}
          {onEvidence && <button className="text-button" onClick={() => onEvidence(item)}>
            Ver o anexar evidencia
          </button>}
          {item.disposal && (
            <dl className="registry-facts">
              <div><dt>Autorizó</dt><dd>{item.disposal.authorizedBy}</dd></div>
              <div><dt>Autorización</dt><dd><EvidenceReference value={item.disposal.authorization} /></dd></div>
              <div><dt>Eliminación de información</dt><dd>{wipeMethods[item.disposal.wipeMethod]}</dd></div>
              <div><dt>Evidencia de eliminación</dt><dd><EvidenceReference value={item.disposal.wipeEvidence} /></dd></div>
              <div><dt>Responsable de disposición</dt><dd>{item.disposal.disposedBy}</dd></div>
            </dl>
          )}
          {item.returnChecklist && item.assignmentId && onReturn && (
            <button className="text-button" onClick={() => onReturn(item.assignmentId!)}>Ver comprobante de devolución</button>
          )}
          {item.vendor && <p><strong>Proveedor</strong> {item.vendor}</p>}
          {item.approvedBy && !item.disposal && <p><strong>Autorizó</strong> {item.approvedBy}</p>}
          {item.controls && (
            <dl className="registry-facts">
              {choices(controlLabels).map((key) => (
                <div key={key}><dt>{controlLabels[key]}</dt><dd>{controlStates[item.controls![key]]}</dd></div>
              ))}
            </dl>
          )}
        </li>
      ))}
    </ul>
  );
}

export function AssetDetailDialog({ target, session, onExpired, onClose, onChanged, onOpen }: {
  target: AssetRef;
  session: Session;
  onExpired: () => void;
  onClose: () => void;
  onChanged: () => void;
  onOpen: (ref: AssetRef) => void;
}) {
  const endpoint = assetPath(target);
  const [section, setSection] = useState<'profile' | 'movements' | 'assignments' | 'signed'>('profile');
  const [editor, setEditor] = useState<'profile' | 'movement' | 'link' | 'disposal' | null>(null);
  const [returnId, setReturnId] = useState<EntityId | null>(null);
  const [returnGroup, setReturnGroup] = useState<{ person: EntityId; initialAssignment: EntityId } | null>(null);
  const [evidence, setEvidence] = useState<AssetMovement | null>(null);
  const [remove, setRemove] = useState<AssetLink | null>(null);
  const [page, setPage] = useState(1);
  const detail = useResource(endpoint, parseAssetDetail, onExpired);
  const movements = useResource(
    section === 'movements' ? endpoint + '/movements?page=' + page : null, parseMovements, onExpired,
  );
  const writer = canEdit(session.user.roles);
  const asset = detail.data?.asset;
  const software = asset?.kind === 'catalogo' && asset.category === 'SOFTWARE';
  const pending = detail.data?.pending ?? [];
  const equipmentModule = asset?.type && modules.find(({ key }) => equipmentTypes[key] === asset.type);
  function saved() {
    setEditor(null);
    detail.reload();
    movements.reload();
    onChanged();
  }
  return (
    <>
      <RecordDialog title={asset?.name ?? 'Detalle del activo'} subtitle={asset && [
        asset.kind === 'equipo' ? 'ID ' + equipmentFolio(asset.id) : assetIdentifier(asset, asset.code),
        assetCategories[asset.category],
      ].filter(Boolean).join(' · ')} onClose={onClose} wide>
        <div className="record-body">
          {detail.error && <div className="message error" role="alert">{detail.error}</div>}
          {!asset && !detail.error && <EmptyState loading={detail.loading} />}
          {asset && (
            <>
              <div className="registry-detail-tools">
                <div className="registry-tabs" aria-label="Detalle del activo">
                  <button aria-pressed={section === 'profile'} onClick={() => setSection('profile')}>Datos</button>
                  <button aria-pressed={section === 'movements'} onClick={() => setSection('movements')}>Movimientos</button>
                  {asset.kind === 'equipo' && (
                    <button aria-pressed={section === 'assignments'} onClick={() => setSection('assignments')}>Asignaciones</button>
                  )}
                  {writer && asset.kind === 'equipo' && (
                    <button aria-pressed={section === 'signed'} onClick={() => setSection('signed')}>Resguardos firmados</button>
                  )}
                </div>
                {software && <a className="primary-button compact-button" href={licenseHref(asset.id)}>Abrir licencia</a>}
                {writer && !software && (
                  <div className="registry-actions">
                    <button className="secondary-button" onClick={() => setEditor('profile')}><Pencil size={15} /> Editar datos</button>
                    {asset.kind === 'equipo' && !assetRetired(asset) &&
                      (asset.responsibles?.length
                        ? asset.responsibles.map((person) => (
                            <button key={person.assignmentId} className="secondary-button"
                              onClick={() => setReturnGroup({ person: person.id, initialAssignment: person.assignmentId })}>
                              {asset.responsibles!.length > 1 ? 'Devolución · ' + person.name : 'Devolver equipos'}
                            </button>
                          ))
                        : asset.assignmentId && asset.custodian && (
                            <button className="secondary-button" onClick={() => setReturnId(asset.assignmentId)}>Devolver equipo</button>
                          ))}
                    {asset.kind === 'equipo' && (!assetRetired(asset) || pending.includes('disposal')) && (
                      <button className="secondary-button" onClick={() => setEditor('disposal')}>Baja segura</button>
                    )}
                    <button className="primary-button" onClick={() => setEditor('movement')}><ClipboardPlus size={17} /> Registrar movimiento</button>
                  </div>
                )}
              </div>
              {section === 'profile' && (
                <>
                  <AssetFacts asset={asset} />
                  {asset.kind === 'equipo' && <EquipmentLicenses key={asset.id} equipment={asset.id} onExpired={onExpired} />}
                  {!!pending.length && (
                    <section className="registry-links">
                      <div className="registry-section-heading">
                        <h3>Pendientes del activo</h3>
                        {equipmentModule && (pending.includes('status') || pending.includes('inventory')) && (
                          <LinkButton href={'#' + equipmentModule.key + '?equipo=' + asset.id}>Abrir en {equipmentModule.label}</LinkButton>
                        )}
                      </div>
                      <ul className="registry-pending-tags">{pending.map((key) => <li key={key}>{assetPendingLabels[key]}</li>)}</ul>
                    </section>
                  )}
                  <section className="registry-links">
                    <div className="registry-section-heading">
                      <h3>{asset.category === 'INFORMACION' ? 'Activos de apoyo' : 'Información que soporta'}</h3>
                      {writer && asset.category === 'INFORMACION' && (
                        <button className="secondary-button" onClick={() => setEditor('link')}><Link2 size={16} /> Vincular apoyo</button>
                      )}
                    </div>
                    {(detail.data?.links ?? []).length === 0 && <p>Sin activos vinculados.</p>}
                    <ul>
                      {detail.data?.links.map((link) => (
                        <li key={link.id}>
                          <button className="text-button" onClick={() => onOpen(link.asset)}>{assetLabel(link.asset, link.code, link.name)}</button>
                          <span>{assetCategories[link.category]}</span>
                          {writer && link.direction === 'apoyo' && (
                            <button className="text-button" onClick={() => setRemove(link)}>Retirar vínculo</button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                </>
              )}
              {section === 'movements' && (
                <>
                  {movements.error && <div className="message error" role="alert">{movements.error}</div>}
                  {movements.data?.items.length ? <MovementList items={movements.data.items} onEvidence={writer ? setEvidence : undefined} onReturn={writer ? setReturnId : undefined} /> :
                    !movements.error && <EmptyState loading={movements.loading} hint="Los movimientos registrados aparecerán aquí." />}
                  {movements.data && <PageFooter {...movements.data} loading={movements.loading} onPage={setPage} />}
                </>
              )}
              {asset.kind === 'equipo' && writer && section === 'signed' && (
                <SignedCustodySection equipment={asset.id} session={session} onExpired={onExpired}
                  onUploaded={() => { detail.reload(); onChanged(); }} />
              )}
              {section === 'assignments' && (
                <AssignmentHistory equipmentId={asset.id} onExpired={onExpired} />
              )}
            </>
          )}
        </div>
      </RecordDialog>
      {asset?.kind === 'equipo' && editor === 'disposal' && (
        <SecureDisposalDialog id={asset.id} session={session} onExpired={onExpired} onClose={() => setEditor(null)}
          onSaved={() => { setSection('movements'); setPage(1); saved(); }} />
      )}
      {returnId && <AssetReturnDialog key={returnId} assignment={returnId} session={session} onExpired={onExpired}
        onClose={() => setReturnId(null)} onSaved={() => { detail.reload(); movements.reload(); onChanged(); }} />}
      {returnGroup && <ReturnGroupDialog {...returnGroup} session={session} onExpired={onExpired}
        onClose={() => setReturnGroup(null)} onSaved={() => { detail.reload(); movements.reload(); onChanged(); }} />}
      {asset && editor === 'profile' && (
        <AssetProfileForm asset={asset} session={session} onExpired={onExpired} onClose={() => setEditor(null)} onSaved={saved} />
      )}
      {asset && editor === 'movement' && (
        <AssetMovementForm asset={asset} session={session} onExpired={onExpired} onClose={() => setEditor(null)}
          onSaved={() => { setPage(1); setSection('movements'); saved(); }} />
      )}
      {editor === 'link' && (
        <LinkAssetForm target={target} session={session} onExpired={onExpired} onClose={() => setEditor(null)} onSaved={saved} />
      )}
      {evidence && <AssetEvidenceForm item={evidence} session={session} onExpired={onExpired} onClose={() => setEvidence(null)}
        onSaved={() => { setEvidence(null); saved(); }} />}
      {remove && (
        <Confirmation title="Retirar vínculo" description={'Se retirará la relación con ' + remove.name + '.'} action="Retirar vínculo"
          onClose={() => setRemove(null)} onExpired={onExpired}
          onConfirm={async () => {
            await api(endpoint + '/links/' + remove.id + '/remove', { method: 'POST', body: {}, csrf: session.csrfToken });
            detail.reload();
            onChanged();
          }} />
      )}
    </>
  );
}

function AssetFacts({ asset }: { asset: AssetRecord }) {
  const facts = [
    ['Tipo', asset.type ? typeLabels[asset.type] : assetCategories[asset.category]],
    ['Marca', asset.brand], asset.type === 'TELEFONO' ? ['IMEI', asset.imeis] : ['Serie', asset.serial],
    ['Responsables', asset.responsibles?.map((person) => person.name).join(', ') || asset.custodian],
    ['Área', asset.department], ['Ubicación', asset.location], ['Propietario', asset.owner],
    ['Fecha de compra', calendarDate(asset.purchaseDate)], ['Estado', assetStatus(asset)],
    ['Seguimiento', asset.followup === 'nuevo' ? 'Nuevo desde 18/11/2026' : 'Registro anterior'],
    ['Registro en el sistema (UTC)', asset.registeredAt.slice(0, 10)],
    ['Fecha real de llegada', calendarDate(asset.arrivalDate)],
    ...(asset.category === 'SOFTWARE' ? [
      ['Proveedor de licencia', asset.provider],
      ['Inicio de vigencia', calendarDate(asset.licenseStart)],
      ['Fin de vigencia', calendarDate(asset.licenseEnd)],
      ['Referencia del contrato', asset.contractReference],
    ] : []),
    ['Clasificación', asset.classification && assetClasses[asset.classification]],
    ['Confidencialidad', asset.confidentiality && impacts[asset.confidentiality]],
    ['Integridad', asset.integrity && impacts[asset.integrity]],
    ['Disponibilidad', asset.availability && impacts[asset.availability]], ['Última verificación', calendarDate(asset.lastVerified)],
  ];
  return (
    <>
      <dl className="registry-facts">
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
      </dl>
      {asset.notes && <p className="registry-note">{asset.notes}</p>}
    </>
  );
}

function LinkAssetForm({ target, session, onExpired, onClose, onSaved }: {
  target: AssetRef;
  session: Session;
  onExpired: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [selection, setSelection] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const result = useResource(search ? '/assets?' + new URLSearchParams({ q: search }) : null, parseAssets, onExpired);
  const options = result.data?.items.filter((asset) => asset.category !== 'INFORMACION') ?? [];
  async function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const item = options.find((asset) => assetPath(asset) === selection);
    if (!item || busy || result.loading) return;
    setBusy(true);
    setError('');
    try {
      await api(assetPath(target) + '/links', {
        method: 'POST', csrf: session.csrfToken, body: { kind: item.kind, id: item.id },
      });
      onSaved();
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  return (
    <RecordDialog title="Vincular un activo de apoyo" onClose={onClose} busy={busy}>
      <form className="registry-search-form" onSubmit={(event) => {
        event.preventDefault(); setSelection(''); setSearch(query.trim());
      }}>
        <div className="field">
          <label htmlFor="asset-link-search">Nombre, modelo o serie</label>
          <input id="asset-link-search" className="form-input" value={query}
            onChange={(event) => setQuery(event.target.value)} required maxLength={100} />
        </div>
        <button className="secondary-button" disabled={busy}>Buscar</button>
      </form>
      {(error || result.error) && <div className="message error" role="alert">{error || result.error}</div>}
      <form className="admin-form" onSubmit={link}>
        <div className="field">
          <label htmlFor="asset-link-target">Activo de apoyo</label>
          <select id="asset-link-target" className="form-input" value={selection} onChange={(event) => setSelection(event.target.value)}
            disabled={busy || result.loading || !options.length} required>
            <option value="">{result.loading ? 'Buscando…' : options.length ? 'Selecciona un activo' : 'Busca un activo de apoyo'}</option>
            {options.map((asset) => <option key={assetPath(asset)} value={assetPath(asset)}>{assetLabel(asset, asset.code, asset.name)}{asset.serial ? ' · Serie ' + asset.serial : asset.imeis ? ' · IMEI ' + asset.imeis : ''}</option>)}
          </select>
        </div>
        {search && result.data && !options.length && <p>No se encontraron activos de apoyo. Busca por nombre o serie.</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="primary-button" disabled={busy || result.loading || !selection}>Vincular</button>
        </div>
      </form>
    </RecordDialog>
  );
}
