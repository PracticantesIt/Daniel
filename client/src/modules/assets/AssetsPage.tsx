import { useEffect, useState } from 'react';
import { ArrowUpRight, Download, FileText, Plus, Search } from 'lucide-react';
import { LinkButton } from '../../shared/LinkButton';
import { ApiError, downloadWorkbook } from '../../shared/api';
import { EmptyState, PageFooter, useResource } from '../../shared/RecordsUI';
import { canEdit } from '../../shared/records';
import { typeLabels } from '../../shared/records';
import { entityId, errorMessage } from '../../shared/types';
import type { EntityId, Session } from '../../shared/types';
import { SignedCustodySection } from './SignedCustodySection';
import { AssetHistory } from './AssetHistory';
import { ReturnActDialog, ReturnGroupDialog } from './ReturnGroupDialog';
import { licenseHref } from './licenseModel';
import { assetTabForHash, currentTrackingLabel, dashboardCategories, defaultDashboardFilters, followupPeriods, historyEquipmentForHash } from './operationalModel';
import type { AssetTab } from './operationalModel';
import { AssetDetailDialog } from './AssetDetailDialog';
import { AssetProfileForm } from './AssetForms';
import { EquipmentReports } from './EquipmentReports';
import { PhysicalCountSection } from './PhysicalCountSection';
import { AssetDepartures } from './AssetDepartures';
import {
  assetCategories, assetClasses, assetIdentifier, assetPath, assetPendingLabels, assetRetired, assetStatus, calendarDate, choices,
  parseAssetPending, parseAssetPeople, parseAssets,
} from './assetModel';
import type { AssetCategory, AssetPending, AssetPendingCounts, AssetRecord, AssetRef } from './assetModel';

const assetRegisterFilters = { ...assetPendingLabels, ...dashboardCategories };

type RegisterFilter = keyof typeof assetRegisterFilters | 'all';
const registerPeriods = { actual: currentTrackingLabel, ...followupPeriods };
type RegisterPeriod = keyof typeof registerPeriods;

function hashFilters() {
  const params = new URLSearchParams(window.location.hash.split('?')[1]);
  const rawPeriod = params.get('period');
  const period = rawPeriod && Object.hasOwn(registerPeriods, rawPeriod) ? rawPeriod as RegisterPeriod : 'all';
  const filters = { ...defaultDashboardFilters, period, scope: params.get('scope') === 'equipment' ? 'equipment' : 'all' };
  for (const key of ['areaId', 'responsibleId'] as const) {
    const value = params.get(key);
    if (value === 'none') filters[key] = value;
    else {
      try { filters[key] = entityId(value); }
      catch { /* Link without an Id uses all entries. */ }
    }
  }
  const type = params.get('type');
  if (type && ['PC', 'LAPTOP', 'TELEFONO', 'OTRO'].includes(type)) filters.type = type;
  return filters;
}
function hashPending(): RegisterFilter {
  const value = new URLSearchParams(window.location.hash.split('?')[1]).get('pending');
  return value && Object.hasOwn(assetRegisterFilters, value) ? value as RegisterFilter : 'all';
}

function linkedAsset(): AssetRef | null {
  const params = new URLSearchParams(window.location.hash.split('?')[1]);
  const kind = params.get('kind');
  if (kind !== 'equipo' && kind !== 'catalogo') return null;
  try { return { kind, id: entityId(params.get('id')) }; }
  catch { return null; }
}

export function AssetsPage({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const writer = canEdit(session.user.roles);
  const [tab, setTab] = useState<AssetTab>(() => assetTabForHash(window.location.hash, writer));
  const [historyEquipment, setHistoryEquipment] = useState(() => historyEquipmentForHash(window.location.hash));
  const [missingHistoryEvidence, setMissingHistoryEvidence] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [filters, setFilters] = useState(hashFilters);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | AssetCategory>('all');
  const [pending, setPending] = useState<RegisterFilter>(hashPending);
  const [target, setTarget] = useState<AssetRef | null>(linkedAsset);
  const [returnAct, setReturnAct] = useState<AssetRecord | null>(null);
  const [groupReturn, setGroupReturn] = useState<{person: EntityId; initialAssignment?: EntityId} | null>(null);
  const [registerView, setRegisterView] = useState<'people'|'equipment'|'catalog'>(() =>
    hashPending() === 'all' && hashFilters().scope === 'all' ? 'people' : 'equipment');
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const assets = useResource(tab === 'register' && registerView !== 'people'
    ? '/assets?' + new URLSearchParams({ ...filters, scope:registerView === 'catalog' ? 'catalog' : filters.scope === 'equipment' ? 'equipment' : 'registry',
      q: search, category, pending, page: String(page) })
    : null, parseAssets, onExpired);
  const people = useResource(tab === 'register' && registerView === 'people'
    ? '/assets/responsibles?' + new URLSearchParams({ period:filters.period,type:filters.type,areaId:filters.areaId,
      responsibleId:filters.responsibleId === 'none' ? 'all' : filters.responsibleId,
      q:search,page:String(page) }) : null,parseAssetPeople,onExpired);
  const counts = useResource(tab === 'pending' ? '/assets/pending?period=actual' : null, parseAssetPending, onExpired);
  useEffect(() => {
    function changed() {
      const target = linkedAsset();
      setTarget(target);
      if (!target) {
        setFilters(hashFilters()); setPending(hashPending()); setCategory('all'); setPage(1);
        setRegisterView(hashPending() === 'all' && hashFilters().scope === 'all' ? 'people' : 'equipment');
        setHistoryEquipment(historyEquipmentForHash(window.location.hash));
        setMissingHistoryEvidence(false);
        setTab(assetTabForHash(window.location.hash, writer));
      }
    }
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, [writer]);
  function closeTarget() {
    if (linkedAsset()) window.history.replaceState(window.history.state, '', '#activos');
    setTarget(null);
  }
  function reload() { assets.reload(); people.reload(); counts.reload(); setHistoryRevision((value) => value + 1); }
  function openTab(next: AssetTab) {
    if (tab === next) return;
    setTab(next);
    setPage(1);
    setHistoryEquipment(null);
    setMissingHistoryEvidence(false);
    window.history.replaceState(window.history.state, '', next === 'register' ? '#activos' : '#activos?tab=' + next);
  }
  function clearHistoryEquipment() {
    setHistoryEquipment(null);
    window.history.replaceState(window.history.state, '', '#activos?tab=history');
  }
  function showPending(filter: AssetPending | 'evidence') {
    setQuery('');
    setSearch('');
    setFilters({ ...defaultDashboardFilters, period: 'actual', scope: 'all' });
    setPage(1);
    if (filter === 'evidence') {
      openTab('history');
      setMissingHistoryEvidence(true);
    } else {
      if (filter === 'licenseReview') { window.location.hash = '#licencias?estado=review&period=actual'; return; }
      setRegisterView('equipment');
      setCategory('all');
      setPending(filter);
      openTab('register');
      window.history.replaceState(window.history.state, '', '#activos?period=actual&pending=' + filter);
    }
  }
  async function exportReport(kind: 'equipos' | 'licencias') {
    setError('');
    setExporting(true);
    try { await downloadWorkbook('/assets/report?type=' + kind); }
    catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setExporting(false); }
  }
  return (
    <section className="module-page registry-page">
      <header className="module-heading">
        <div>
          <h1>Activos e histórico</h1>
          <p>Consulta el registro, sigue los movimientos de cada equipo y encuentra sus evidencias.</p>
        </div>
        {writer && (
          <div className="registry-actions">
            <button className="secondary-button" onClick={() => exportReport('equipos')} disabled={exporting}>
              <Download size={17} /> {exporting ? 'Generando…' : 'Excel de equipos'}
            </button>
            <button className="secondary-button" onClick={() => exportReport('licencias')} disabled={exporting}>
              <Download size={17} /> {exporting ? 'Generando…' : 'Excel de licencias'}
            </button>
            <button className="primary-button" onClick={() => setCreating(true)}>
              <Plus size={18} /> Agregar activo
            </button>
          </div>
        )}
      </header>
      {error && <div className="message error" role="alert">{error}</div>}
      <div className="registry-tabs" aria-label="Activos e histórico">
        <button aria-pressed={tab === 'register'} onClick={() => openTab('register')}>Registro</button>
        <button aria-pressed={tab === 'history'} onClick={() => openTab('history')}>Histórico</button>
        {writer && <button aria-pressed={tab === 'signed'} onClick={() => openTab('signed')}>Resguardos firmados</button>}
        <button aria-pressed={tab === 'pending'} onClick={() => openTab('pending')}>Pendientes</button>
        {writer && <button aria-pressed={tab === 'departures'} onClick={() => openTab('departures')}>Bajas de personal</button>}
        {writer && <button aria-pressed={tab === 'count'} onClick={() => openTab('count')}>Conteo físico</button>}
        <button aria-pressed={tab === 'reports'} onClick={() => openTab('reports')}>Reportes</button>
      </div>
      {tab === 'history' && <AssetHistory key={(historyEquipment ?? 'all') + (missingHistoryEvidence ? '-sin-referencia' : '')}
        equipment={historyEquipment} missingEvidence={missingHistoryEvidence}
        revision={historyRevision} session={session} onExpired={onExpired} onOpen={setTarget}
        onClearEquipment={clearHistoryEquipment} onChanged={reload} />}
      {writer && tab === 'signed' && <SignedCustodySection session={session} onExpired={onExpired} />}
      {writer && tab === 'departures' && <AssetDepartures session={session} onExpired={onExpired} onChanged={reload} />}
      {writer && tab === 'count' && <PhysicalCountSection session={session} onExpired={onExpired} />}
      {tab === 'reports' && <EquipmentReports onExpired={onExpired} />}
      {tab === 'pending' && (
        <section aria-label="Pendientes de activos" aria-busy={counts.loading}>
          {counts.error && <div className="message error" role="alert">{counts.error}<button className="text-button" onClick={counts.reload}>Reintentar</button></div>}
          {counts.loading && <EmptyState loading />}
          {!counts.loading && counts.data && <PendingAssets counts={counts.data} onSelect={showPending} />}
        </section>
      )}
      {tab === 'register' && <section className="data-panel" aria-busy={assets.loading}>
        {filters.scope === 'equipment' && (
          <div className="registry-active-filters">
            <span>Filtros del dashboard aplicados</span>
            <button className="text-button" onClick={() => {
              setFilters({ ...defaultDashboardFilters, period: 'all', scope: 'all' });
              setPending('all'); setPage(1);
              window.history.replaceState(window.history.state, '', '#activos');
            }}>Quitar filtros</button>
          </div>
        )}
        <div className="registry-tabs" aria-label="Vista del registro">
          {([['people','Por responsable'],['equipment','Inventario'],['catalog','Otros activos']] as const).map(([view,label]) => (
            <button key={view} type="button" aria-pressed={registerView===view} onClick={() => {
              setRegisterView(view); setPage(1); setCategory('all'); setPending('all');
              setFilters({ ...defaultDashboardFilters,period:'all',scope:'all' });
            }}>{label}</button>
          ))}
        </div>
        <form className="list-toolbar" onSubmit={(event) => {
          event.preventDefault(); setPage(1); setSearch(query.trim());
        }}>
          <label className="registry-search">
            <Search size={17} aria-hidden="true" />
            <input className="form-input" type="search" aria-label="Buscar activo" placeholder="Persona, nómina, modelo, serie o licencia"
              value={query} maxLength={100} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <button className="secondary-button">Buscar</button>
          <select className="form-input" aria-label="Etapa de seguimiento" value={filters.period}
            onChange={(event) => {
              const value = event.target.value;
              if (Object.hasOwn(registerPeriods, value)) {
                setFilters({ ...filters, period: value as RegisterPeriod }); setPage(1);
              }
            }}>
            {Object.entries(registerPeriods).map(([value,label]) =>
              <option key={value} value={value}>{label}</option>)}
          </select>
          {registerView !== 'people' && <><select className="form-input" aria-label="Categoría" value={category} onChange={(event) => {
            setCategory(event.target.value as typeof category); setPage(1);
          }}>
            <option value="all">Todas las categorías</option>
            {choices(assetCategories).filter(key => key!=='SOFTWARE').map((key) => <option key={key} value={key}>{assetCategories[key]}</option>)}
          </select>
          <select className="form-input" aria-label="Pendiente" value={pending} onChange={(event) => {
            setPending(event.target.value as typeof pending); setPage(1);
          }}>
            <option value="all">Todos los activos</option>
            {choices(assetRegisterFilters).filter(key => key!=='licenseReview').map((key) => <option key={key} value={key}>{assetRegisterFilters[key]}</option>)}
          </select></>}
        </form>
        {registerView === 'people' && <>
          {people.error && <p className="message error" role="alert">{people.error}</p>}
          {!people.error && (!people.data?.items.length || people.loading) && <EmptyState loading={people.loading}
            title="No se encontraron responsables con asignaciones" hint="Busca por nombre, nómina, modelo, serie, IMEI o licencia." />}
          {!people.loading && !!people.data?.items.length && <div className="table-scroll">
            <table className="records-table registry-table stacked-table" aria-label="Equipos y licencias por responsable">
              <thead><tr><th scope="col">Responsable</th><th scope="col">Equipos asignados</th><th scope="col">Licencias personales</th>
                {writer && <th scope="col">Acciones</th>}</tr></thead>
              <tbody>{people.data.items.map((person) => (
                <tr key={person.id}>
                  <td>{writer && person.equipment.length ? <button type="button" className="text-button" onClick={() => setGroupReturn({person:person.id})}>{person.name}</button>
                    : <strong>{person.name}</strong>} <small>({person.equipment.length})</small></td>
                  <td data-label="Equipos"><div className="registry-person-equipment">{person.equipment.map((item) => (
                    <button key={item.assignmentId} type="button" className="text-button"
                      title={typeLabels[item.type]+' · '+item.area}
                      onClick={() => writer ? setGroupReturn({person:person.id,initialAssignment:item.assignmentId})
                        : setTarget({kind:'equipo',id:item.id})}>{item.model}{item.identifier && ' · '+item.identifier}</button>
                  ))}{person.equipment.length === 0 && '—'}</div></td>
                  <td data-label="Licencias"><div className="registry-person-equipment">{person.licenses.map((item) => (
                    <LinkButton key={item.id} href={licenseHref(item.id)}>{item.name}</LinkButton>
                  ))}{person.licenses.length === 0 && '—'}</div></td>
                  {writer && <td data-column="actions">{person.equipment.length > 0 && <button type="button" className="text-button" onClick={() => setGroupReturn({person:person.id})}>
                    <FileText size={15} /> Generar acta
                  </button>}</td>}
                </tr>
              ))}</tbody>
            </table>
          </div>}
          {people.data && <PageFooter {...people.data} loading={people.loading} onPage={setPage} />}
        </>}
        {registerView !== 'people' && <>
        {assets.error && <div className="message error" role="alert">{assets.error}<button className="text-button" onClick={assets.reload}>Reintentar</button></div>}
        {!assets.error && (!assets.data?.items.length || assets.loading) && <EmptyState loading={assets.loading} hint="Prueba otro filtro o busca por nombre o modelo del activo." />}
        {!assets.loading && !!assets.data?.items.length && (
          <div className="table-scroll">
            <table className="records-table registry-table stacked-table">
              <thead><tr>
                <th scope="col">Activo</th><th scope="col">Categoría</th><th scope="col">Custodio</th>
                <th scope="col">Propietario</th><th scope="col">Clasificación</th>
                <th scope="col">Verificación</th><th scope="col">Estado</th><th scope="col">Seguimiento</th>
                {writer && <th scope="col">Acciones</th>}
              </tr></thead>
              <tbody>
                {assets.data.items.map((asset) => (
                  <tr key={assetPath(asset)}>
                    <td><button className="text-button registry-item-link" onClick={() => setTarget(asset)}>
                      <span><strong>{asset.name}</strong>{(assetIdentifier(asset, asset.code) || asset.serial || asset.imeis) && <small>{assetIdentifier(asset, asset.code) || asset.serial || asset.imeis}</small>}</span><ArrowUpRight size={16} aria-hidden="true" />
                    </button></td>
                    <td data-label="Categoría">{assetCategories[asset.category]}</td>
                    <td data-label="Custodio">{asset.responsibles?.map((person) => person.name).join(', ') || asset.custodian || '—'}</td>
                    <td data-label="Propietario">{asset.owner ?? '—'}</td><td data-label="Clasificación">{asset.classification ? assetClasses[asset.classification] : '—'}</td>
                    <td data-label="Verificación">{calendarDate(asset.lastVerified)}</td><td data-label="Estado">{assetStatus(asset)}</td>
                    <td data-label="Seguimiento">{asset.followup === 'nuevo' ? 'Nuevo desde 18/11/2026' : 'Anterior'}</td>
                    {writer && <td data-column="actions">{asset.kind === 'equipo' && !assetRetired(asset)
                      && !!asset.responsibles?.length && (
                        <button type="button" className="text-button"
                          title="Abrir el checklist de devolución" onClick={() => setReturnAct(asset)}>
                          <FileText size={15} /> Generar acta
                        </button>
                      )}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {assets.data && <PageFooter {...assets.data} loading={assets.loading} onPage={setPage} />}
        </>}
      </section>}
      {target && <AssetDetailDialog key={assetPath(target)} target={target} session={session} onExpired={onExpired}
        onChanged={reload} onClose={closeTarget} onOpen={setTarget} />}
      {returnAct && <ReturnActDialog name={returnAct.name} people={returnAct.responsibles ?? []}
        session={session} onExpired={onExpired} onClose={() => setReturnAct(null)} onSaved={reload} />}
      {groupReturn && <ReturnGroupDialog {...groupReturn} session={session} onExpired={onExpired} onClose={() => setGroupReturn(null)} onSaved={reload} />}
      {creating && <AssetProfileForm asset={null} session={session} onExpired={onExpired} onClose={() => setCreating(false)}
        onSaved={(asset) => { setCreating(false); setTarget(asset); reload(); }} />}
    </section>
  );
}

const pendingCards = {
  ...assetPendingLabels,
  evidence: 'Movimientos sin referencia',
} as const;

function PendingAssets({ counts, onSelect }: {
  counts: AssetPendingCounts;
  onSelect: (key: keyof typeof pendingCards) => void;
}) {
  const visible = choices(pendingCards).filter((key) => counts[key] > 0);
  if (!visible.length) {
    return <EmptyState loading={false} title="No hay pendientes en el seguimiento actual"
      hint="Aquí aparecerán los pendientes de las nuevas altas, devoluciones y movimientos." />;
  }
  return (
    <>
      <p className="registry-caption">{currentTrackingLabel}</p>
      <div className="registry-summary">
        {visible.map((key) => (
          <button key={key} className="registry-summary-card" onClick={() => onSelect(key)}>
            <span>{pendingCards[key]}</span>
            <strong>{counts[key]}</strong>
            <ArrowUpRight size={16} aria-hidden="true" />
          </button>
        ))}
      </div>
    </>
  );
}
