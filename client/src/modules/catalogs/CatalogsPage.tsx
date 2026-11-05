import { useEffect, useState } from 'react';
import { Search, RefreshCw, ChevronLeft, ChevronRight, Database, Laptop, Monitor, Smartphone, Boxes, Plus } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { errorMessage, parseCatalogs } from '../../shared/types';
import type { Catalogs, CatalogOption, DeviceType, Session } from '../../shared/types';
import { ModelEditor } from './ModelEditor';

type CatalogKey = 'models' | 'brands' | 'areas' | 'locations';
const labels: Record<CatalogKey, string> = { models: 'Modelos', brands: 'Marcas', areas: 'Áreas', locations: 'Ubicaciones' };
const typeLabels: Record<DeviceType, string> = { LAPTOP: 'Laptop', PC: 'PC', TELEFONO: 'Teléfono', OTRO: 'Otros dispositivos' };
const normalizeSearch = (value: string): string => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');
const icons = { LAPTOP: Laptop, PC: Monitor, TELEFONO: Smartphone, OTRO: Boxes };
export function CatalogsPage({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const canCreate = session.user.roles.some(role => role === 'ADMIN' || role === 'TECNICO');
  const [editing, setEditing] = useState(false); const [notice, setNotice] = useState('');
  const [data, setData] = useState<Catalogs | null>(null);
  const [tab, setTab] = useState<CatalogKey>('models');
  const [type, setType] = useState<DeviceType | 'all'>('all');
  const [query, setQuery] = useState(''); const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    api('/catalogs', { signal: controller.signal }).then(result => { if (!controller.signal.aborted) setData(parseCatalogs(result)); })
      .catch((failure: unknown) => { if (controller.signal.aborted) return; if (failure instanceof ApiError && failure.status === 401) onExpired(); else { setError(errorMessage(failure)); setData(null); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, onExpired]);
  const search = normalizeSearch(query.trim());
  const models = data?.models.filter(model => (type === 'all' || model.type === type) && normalizeSearch(model.name + ' ' + model.brand).includes(search)) ?? [];
  const options: CatalogOption[] = tab === 'models' ? [] : data?.[tab].filter(option => normalizeSearch(option.name + ' ' + (option.code ?? '')).includes(search)) ?? [];
  const total = tab === 'models' ? models.length : options.length;
  const pages = Math.max(1, Math.ceil(total / 20)); const visiblePage = Math.min(page, pages); const offset = (visiblePage - 1) * 20;
  function selectTab(value: CatalogKey) { setTab(value); setQuery(''); setType('all'); setPage(1); }
  return <section className="module-page" aria-labelledby="catalogs-title"><header className="module-heading"><div><p className="eyebrow">CONFIGURACIONES</p><h1 id="catalogs-title">Catálogos del inventario</h1><p>Modelos, marcas, áreas y ubicaciones disponibles para los equipos.</p></div>{canCreate ? <button className="primary-button action-button" disabled={loading || !data} onClick={() => { setNotice(''); setEditing(true); }}><Plus size={17} />Agregar modelo</button> : <span className="availability-label">Consulta</span>}</header>
    {notice && <div className="message" role="status">{notice}</div>}
    <div className="catalog-summary">{(Object.keys(labels) as CatalogKey[]).map(key => <button key={key} className={tab === key ? 'selected' : ''} aria-pressed={tab === key} onClick={() => selectTab(key)}><span>{labels[key]}</span><strong>{data ? data[key].length : '—'}</strong></button>)}</div>
    <div className="data-panel"><div className="list-toolbar"><label className="search-input"><Search size={18} /><input aria-label={'Buscar ' + labels[tab].toLowerCase()} placeholder={'Buscar ' + labels[tab].toLowerCase()} value={query} maxLength={100} onChange={event => { setQuery(event.target.value); setPage(1); }} /></label>
      {tab === 'models' && <label className="state-filter"><span>Tipo</span><select value={type} onChange={event => { const value = event.target.value; if (value === 'all' || value === 'LAPTOP' || value === 'PC' || value === 'TELEFONO' || value === 'OTRO') { setType(value); setPage(1); } }}><option value="all">Todos los equipos</option>{(Object.keys(typeLabels) as DeviceType[]).map(key => <option key={key} value={key}>{typeLabels[key]}</option>)}</select></label>}
      <button className="icon-button" aria-label="Recargar catálogos" disabled={loading} onClick={() => setRevision(value => value + 1)}><RefreshCw size={18} /></button></div>
      {error && <div className="message error table-error" role="alert">{error}</div>}
      <div className="table-scroll" aria-busy={loading}><table className="data-table"><caption className="sr-only">{labels[tab]}</caption><thead><tr><th>{tab === 'models' ? 'Modelo' : 'Nombre'}</th>{tab === 'models' && <><th>Marca</th><th>Tipo de equipo</th></>}<th>Estado</th></tr></thead>
        <tbody>{loading ? <tr><td colSpan={tab === 'models' ? 4 : 2}><div className="table-empty" role="status">Cargando catálogos…</div></td></tr>
          : total === 0 ? <tr><td colSpan={tab === 'models' ? 4 : 2}><div className="table-empty"><Database size={28} /><strong>No se encontraron registros</strong><span>{error ? 'Intenta recargar los catálogos.' : 'Prueba otra búsqueda o tipo de equipo.'}</span></div></td></tr>
            : tab === 'models' ? models.slice(offset, offset + 20).map(model => { const Icon = icons[model.type]; return <tr key={model.id}><td><div className="table-user"><span className="user-icon"><Icon size={17} /></span><strong>{model.name}</strong></div></td><td>{model.brand}</td><td>{typeLabels[model.type]}</td><td><span className={'status-pill ' + (model.active ? 'active' : 'inactive')}>{model.active ? 'Activo' : 'Inactivo'}</span></td></tr>; })
              : options.slice(offset, offset + 20).map(option => <tr key={option.id}><td><strong>{option.name}</strong></td><td><span className={'status-pill ' + (option.active ? 'active' : 'inactive')}>{option.active ? 'Activo' : 'Inactivo'}</span></td></tr>)}</tbody>
      </table></div><div className="list-footer"><span>{total} registro{total === 1 ? '' : 's'}</span><div className="pagination"><button className="icon-button" disabled={loading || visiblePage <= 1} onClick={() => setPage(visiblePage - 1)} aria-label="Página anterior"><ChevronLeft size={17} /></button><span>Página {visiblePage} de {pages}</span><button className="icon-button" disabled={loading || visiblePage >= pages} onClick={() => setPage(visiblePage + 1)} aria-label="Página siguiente"><ChevronRight size={17} /></button></div></div>
    </div><p className="module-note">{canCreate ? 'Agrega modelos de cualquier marca para utilizarlos al registrar equipos.' : 'Los modelos de este catálogo están disponibles para el inventario.'}</p>
    {editing && data && <ModelEditor session={session} brands={data.brands} initialType={type === 'all' ? 'LAPTOP' : type} onExpired={onExpired} onClose={() => setEditing(false)} onSaved={created => { setEditing(false); selectTab('models'); setNotice(created ? 'Modelo agregado al catálogo.' : 'Este modelo ya existe en el catálogo.'); setRevision(value => value + 1); }} />}
  </section>;
}
