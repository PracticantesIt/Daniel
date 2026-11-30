import { useEffect, useState } from 'react';
import { ArrowUpRight, Download, FileText, Plus, Search } from 'lucide-react';
import { ApiError, downloadWorkbook } from '../../shared/api';
import { EmptyState, PageFooter, useResource } from '../../shared/RecordsUI';
import { canEdit } from '../../shared/records';
import { entityId, errorMessage } from '../../shared/types';
import type { Session } from '../../shared/types';
import { SignedCustodySection } from './AssetAuditViews';
import { AssetHistory } from './AssetHistory';
import { ReturnActDialog } from './AssetReturnDialog';
import { assetTabForHash, currentTrackingLabel, dashboardCategories, defaultDashboardFilters, followupPeriods, historyEquipmentForHash } from './operationalModel';
import type { AssetTab } from './operationalModel';
import { AssetDetailDialog } from './AssetDetailDialog';
import { AssetProfileForm } from './AssetForms';
import {
  assetCategories, assetClasses, assetIdentifier, assetPath, assetPendingLabels, assetRetired, assetStatus, calendarDate, choices,
  parseAssetPending, parseAssets,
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
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const assets = useResource(tab === 'register'
    ? '/assets?' + new URLSearchParams({ ...filters, q: search, category, pending, page: String(page) })
    : null, parseAssets, onExpired);
  const counts = useResource(tab === 'pending' ? '/assets/pending?period=actual' : null, parseAssetPending, onExpired);
  useEffect(() => {
    function changed() {
      const target = linkedAsset();
      setTarget(target);
      if (!target) {
        setFilters(hashFilters()); setPending(hashPending()); setCategory('all'); setPage(1);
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
  function reload() { assets.reload(); counts.reload(); setHistoryRevision((value) => value + 1); }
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
      setCategory('all');
      setPending(filter);
      openTab('register');
      window.history.replaceState(window.history.state, '', '#activos?period=actual&pending=' + filter);
    }
  }
  async function exportReport() {
    setError('');
    setExporting(true);
    try { await downloadWorkbook('/assets/report'); }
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
            <button className="secondary-button" onClick={exportReport} disabled={exporting}>
              <Download size={17} /> {exporting ? 'Generando…' : 'Exportar Excel'}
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
      </div>
      {tab === 'history' && <AssetHistory key={(historyEquipment ?? 'all') + (missingHistoryEvidence ? '-sin-referencia' : '')}
        equipment={historyEquipment} missingEvidence={missingHistoryEvidence}
        revision={historyRevision} session={session} onExpired={onExpired} onOpen={setTarget}
        onClearEquipment={clearHistoryEquipment} onChanged={reload} />}
      {writer && tab === 'signed' && <SignedCustodySection session={session} onExpired={onExpired} />}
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
        <form className="list-toolbar" onSubmit={(event) => {
          event.preventDefault(); setPage(1); setSearch(query.trim());
        }}>
          <label className="registry-search">
            <Search size={17} aria-hidden="true" />
            <input className="form-input" type="search" aria-label="Buscar activo" placeholder="Nombre, modelo o responsable"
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
          <select className="form-input" aria-label="Categoría" value={category} onChange={(event) => {
            setCategory(event.target.value as typeof category); setPage(1);
          }}>
            <option value="all">Todas las categorías</option>
            {choices(assetCategories).map((key) => <option key={key} value={key}>{assetCategories[key]}</option>)}
          </select>
          <select className="form-input" aria-label="Pendiente" value={pending} onChange={(event) => {
            setPending(event.target.value as typeof pending); setPage(1);
          }}>
            <option value="all">Todos los activos</option>
            {choices(assetRegisterFilters).map((key) => <option key={key} value={key}>{assetRegisterFilters[key]}</option>)}
          </select>
        </form>
        {assets.error && <div className="message error" role="alert">{assets.error}<button className="text-button" onClick={assets.reload}>Reintentar</button></div>}
        {!assets.error && (!assets.data?.items.length || assets.loading) && <EmptyState loading={assets.loading} hint="Prueba otro filtro o busca por nombre o modelo del activo." />}
        {!assets.loading && !!assets.data?.items.length && (
          <div className="table-scroll">
            <table className="records-table registry-table">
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
                      <span><strong>{asset.name}</strong>{(assetIdentifier(asset, asset.code) || asset.serial || asset.imeis) && <small>{assetIdentifier(asset, asset.code) || asset.serial || asset.imeis}</small>}</span><ArrowUpRight size={16} />
                    </button></td>
                    <td>{assetCategories[asset.category]}</td>
                    <td>{asset.responsibles?.map((person) => person.name).join(', ') || asset.custodian || '—'}</td>
                    <td>{asset.owner ?? '—'}</td><td>{asset.classification ? assetClasses[asset.classification] : '—'}</td>
                    <td>{calendarDate(asset.lastVerified)}</td><td>{assetStatus(asset)}</td>
                    <td>{asset.followup === 'nuevo' ? 'Nuevo desde 18/11/2026' : 'Anterior'}</td>
                    {writer && <td>{asset.kind === 'equipo' && !assetRetired(asset)
                      && !!(asset.responsibles?.length || (asset.assignmentId && asset.custodian)) && (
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
      </section>}
      {target && <AssetDetailDialog key={assetPath(target)} target={target} session={session} onExpired={onExpired}
        onChanged={reload} onClose={closeTarget} onOpen={setTarget} />}
      {returnAct && <ReturnActDialog name={returnAct.name} people={returnAct.responsibles?.length
        ? returnAct.responsibles
        : returnAct.assignmentId && returnAct.custodian ? [{ assignmentId:returnAct.assignmentId,name:returnAct.custodian }] : []}
        session={session} onExpired={onExpired} onClose={() => setReturnAct(null)} onSaved={reload} />}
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
