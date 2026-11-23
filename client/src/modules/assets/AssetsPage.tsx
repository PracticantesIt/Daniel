import { useEffect, useState } from 'react';
import { ArrowUpRight, Download, Plus, Search } from 'lucide-react';
import { ApiError, downloadWorkbook } from '../../shared/api';
import { EmptyState, PageFooter, useResource } from '../../shared/RecordsUI';
import { canEdit } from '../../shared/records';
import { entityId, errorMessage } from '../../shared/types';
import type { Session } from '../../shared/types';
import { AssetTraceView, SignedCustodySection } from './AssetAuditViews';
import { dashboardCategories, defaultDashboardFilters, followupPeriods } from './operationalModel';
import { AssetDepartures } from './AssetDepartures';
import { AssetEvidenceForm } from './AssetEvidence';
import { AssetDetailDialog, MovementList } from './AssetDetailDialog';
import { AssetProfileForm } from './AssetForms';
import {
  assetCategories, assetClasses, assetIdentifier, assetPath, assetPendingLabels, assetStatus, calendarDate, choices,
  movementTypes, parseAssetPending, parseAssets, parseMovements,
} from './assetModel';
import type { AssetCategory, AssetMovement, AssetPending, AssetPendingCounts, AssetRef, MovementType } from './assetModel';

const assetRegisterFilters = { ...assetPendingLabels, ...dashboardCategories };

type AssetTab = 'register' | 'movements' | 'pending' | 'departures' | 'trace' | 'signed';
type RegisterFilter = keyof typeof assetRegisterFilters | 'all';

function hashFilters() {
  const params = new URLSearchParams(window.location.hash.split('?')[1]);
  const rawPeriod = params.get('period');
  const period = rawPeriod === 'nuevo' || rawPeriod === 'anterior' || rawPeriod === 'all' ? rawPeriod : 'all';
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
  const [tab, setTab] = useState<AssetTab>(() => new URLSearchParams(window.location.hash.split('?')[1]).get('tab') === 'signed'
    && canEdit(session.user.roles) ? 'signed' : 'register');
  const [filters, setFilters] = useState(hashFilters);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | AssetCategory>('all');
  const [pending, setPending] = useState<RegisterFilter>(hashPending);
  const [pendingPeriod, setPendingPeriod] = useState<'nuevo' | 'anterior' | 'all'>('all');
  const [evidenceFilter, setEvidenceFilter] = useState('all');
  const [evidence, setEvidence] = useState<AssetMovement | null>(null);
  const [movement, setMovement] = useState<'all' | MovementType>('all');
  const [movementPeriod, setMovementPeriod] = useState<'nuevo' | 'anterior' | 'all'>('all');
  const [target, setTarget] = useState<AssetRef | null>(linkedAsset);
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const writer = canEdit(session.user.roles);
  const assets = useResource(tab === 'register'
    ? '/assets?' + new URLSearchParams({ ...filters, q: search, category, pending, page: String(page) })
    : null, parseAssets, onExpired);
  const movements = useResource(tab === 'movements'
    ? '/assets/movements?' + new URLSearchParams({ q: search, type: movement, evidence: evidenceFilter, period: movementPeriod, page: String(page) })
    : null, parseMovements, onExpired);
  const counts = useResource(tab === 'pending' ? '/assets/pending?period=' + pendingPeriod : null, parseAssetPending, onExpired);
  const result = tab === 'register' ? assets : movements;
  useEffect(() => {
    function changed() {
      const target = linkedAsset();
      setTarget(target);
      if (!target) {
        setFilters(hashFilters()); setPending(hashPending()); setCategory('all'); setPage(1);
        setTab(new URLSearchParams(window.location.hash.split('?')[1]).get('tab') === 'signed' && writer ? 'signed' : 'register');
      }
    }
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, [writer]);
  function closeTarget() {
    if (linkedAsset()) window.history.replaceState(window.history.state, '', '#activos');
    setTarget(null);
  }
  function reload() { assets.reload(); movements.reload(); counts.reload(); }
  function showPending(filter: AssetPending | 'informationAssets' | 'evidence') {
    setQuery('');
    setSearch('');
    setFilters({ ...defaultDashboardFilters, period: pendingPeriod, scope: 'all' });
    setPage(1);
    if (filter === 'evidence') {
      setMovement('all');
      setMovementPeriod(pendingPeriod);
      setEvidenceFilter('missing');
      setTab('movements');
    } else {
      setCategory(filter === 'informationAssets' ? 'INFORMACION' : 'all');
      setPending(filter === 'informationAssets' ? 'all' : filter);
      setTab('register');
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
          <p className="eyebrow">INVENTARIO Y EVIDENCIAS</p>
          <h1>Ciclo de activos</h1>
          <p>Consulta el registro, clasifica la información y documenta los movimientos de cada activo.</p>
        </div>
        {writer && (
          <div className="registry-actions">
            <button className="secondary-button" onClick={exportReport} disabled={exporting || !!result.error}>
              <Download size={17} /> {exporting ? 'Generando…' : 'Exportar Excel'}
            </button>
            <button className="primary-button" onClick={() => setCreating(true)} disabled={!!result.error}>
              <Plus size={18} /> Agregar activo
            </button>
          </div>
        )}
      </header>
      {error && <div className="message error" role="alert">{error}</div>}
      <div className="registry-tabs" aria-label="Ciclo de activos">
        <button aria-pressed={tab === 'register'} onClick={() => { setTab('register'); setPage(1); }}>Registro</button>
        <button aria-pressed={tab === 'movements'} onClick={() => { setTab('movements'); setPage(1); }}>Movimientos</button>
        <button aria-pressed={tab === 'trace'} onClick={() => setTab('trace')}>Trazabilidad</button>
        {writer && <button aria-pressed={tab === 'signed'} onClick={() => setTab('signed')}>Resguardos firmados</button>}
        <button aria-pressed={tab === 'pending'} onClick={() => setTab('pending')}>Pendientes</button>
        {writer && <button aria-pressed={tab === 'departures'} onClick={() => setTab('departures')}>Bajas de personal</button>}
      </div>
      {tab === 'trace' && <AssetTraceView onExpired={onExpired} onOpen={setTarget} />}
      {writer && tab === 'signed' && <SignedCustodySection session={session} onExpired={onExpired} />}
      {writer && tab === 'departures' && <AssetDepartures session={session} onExpired={onExpired} onChanged={reload} />}
      {tab === 'pending' && (
        <section aria-label="Pendientes de activos" aria-busy={counts.loading}>
          <label className="state-filter registry-period-filter">
            <span>Etapa de seguimiento</span>
            <select aria-label="Etapa de seguimiento de pendientes" value={pendingPeriod}
              onChange={(event) => {
                const value = event.target.value;
                if (value === 'nuevo' || value === 'anterior' || value === 'all') setPendingPeriod(value);
              }}>
              {Object.entries(followupPeriods).map(([value,label]) =>
                <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {counts.error && <div className="message error" role="alert">{counts.error}<button className="text-button" onClick={counts.reload}>Reintentar</button></div>}
          {counts.loading && <EmptyState loading />}
          {!counts.loading && counts.data && <PendingAssets counts={counts.data} onSelect={showPending} />}
        </section>
      )}
      {(tab === 'register' || tab === 'movements') && <section className="data-panel" aria-busy={result.loading}>
        {tab === 'register' && filters.scope === 'equipment' && (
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
          {tab === 'register' ? (
            <>
              <select className="form-input" aria-label="Etapa de seguimiento" value={filters.period}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === 'nuevo' || value === 'anterior' || value === 'all') {
                    setFilters({ ...filters, period: value }); setPage(1);
                  }
                }}>
                {Object.entries(followupPeriods).map(([value,label]) =>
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
            </>
          ) : (
            <>
              <select className="form-input" aria-label="Etapa de seguimiento" value={movementPeriod}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === 'nuevo' || value === 'anterior' || value === 'all') {
                    setMovementPeriod(value); setPage(1);
                  }
                }}>
                {Object.entries(followupPeriods).map(([value,label]) =>
                  <option key={value} value={value}>{label}</option>)}
              </select>
              <select className="form-input" aria-label="Tipo de movimiento" value={movement} onChange={(event) => {
                setMovement(event.target.value as typeof movement); setPage(1);
              }}>
                <option value="all">Todos los movimientos</option>
                {choices(movementTypes).map((key) => <option key={key} value={key}>{movementTypes[key]}</option>)}
              </select>
              <select className="form-input" aria-label="Evidencia" value={evidenceFilter} onChange={(event) => {
                setEvidenceFilter(event.target.value); setPage(1);
              }}>
                <option value="all">Con o sin evidencia</option>
                <option value="missing">Sin referencia</option>
              </select>
            </>
          )}
        </form>
        {result.error && <div className="message error" role="alert">{result.error}<button className="text-button" onClick={result.reload}>Reintentar</button></div>}
        {!result.error && (!result.data?.items.length || result.loading) && <EmptyState loading={result.loading} hint="Prueba otro filtro o busca por nombre o modelo del activo." />}
        {tab === 'register' && !assets.loading && !!assets.data?.items.length && (
          <div className="table-scroll">
            <table className="records-table registry-table">
              <thead><tr>
                <th scope="col">Activo</th><th scope="col">Categoría</th><th scope="col">Custodio</th>
                <th scope="col">Propietario</th><th scope="col">Clasificación</th>
                <th scope="col">Verificación</th><th scope="col">Estado</th><th scope="col">Seguimiento</th>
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {tab === 'movements' && !movements.loading && !!movements.data?.items.length && (
          <MovementList items={movements.data.items} onOpen={setTarget} onEvidence={writer ? setEvidence : undefined} />
        )}
        {result.data && <PageFooter {...result.data} loading={result.loading} onPage={setPage} />}
      </section>}
      {evidence && <AssetEvidenceForm item={evidence} session={session} onExpired={onExpired} onClose={() => setEvidence(null)}
        onSaved={() => { setEvidence(null); setPage(1); reload(); }} />}
      {target && <AssetDetailDialog key={assetPath(target)} target={target} session={session} onExpired={onExpired}
        onChanged={reload} onClose={closeTarget} onOpen={setTarget} />}
      {creating && <AssetProfileForm asset={null} session={session} onExpired={onExpired} onClose={() => setCreating(false)}
        onSaved={(asset) => { setCreating(false); setTarget(asset); reload(); }} />}
    </section>
  );
}

const pendingCards = {
  ...assetPendingLabels,
  informationAssets: 'Activos de información registrados',
  evidence: 'Movimientos sin referencia',
} as const;

function PendingAssets({ counts, onSelect }: {
  counts: AssetPendingCounts;
  onSelect: (key: keyof AssetPendingCounts) => void;
}) {
  return (
    <>
      <p className="registry-caption">Abre un grupo para revisar sus registros. Un activo puede tener varios pendientes.</p>
      <div className="registry-summary">
        {choices(pendingCards).map((key) => (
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
