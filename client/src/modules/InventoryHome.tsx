import { useState } from 'react';
import { ArrowRight, ArrowUpRight, Boxes, ClipboardCheck, Layers, PackageCheck, UserRound } from 'lucide-react';
import { CatalogChoiceField } from '../shared/CatalogChoiceField';
import { FilterSelectField } from '../shared/FilterSelectField';
import { resolveChoice } from '../shared/catalogChoices';
import { equipmentTypes, modules } from '../shared/modules';
import { useResource } from '../shared/RecordsUI';
import { canEdit, parseDashboard, parseEquipmentOptions, typeLabels } from '../shared/records';
import { errorMessage } from '../shared/types';
import { dashboardCategories, dashboardHref, defaultDashboardFilters, followupPeriods, parseAssetDashboard } from './assets/operationalModel';
import type { DashboardCategory, DashboardFilters } from './assets/operationalModel';
import type { Session } from '../shared/types';

const managementCopy: Record<string, string> = {
  activos: 'Registro, clasificación y evidencias',
  reasignaciones: 'Custodios por fecha y coincidencias',
  historico: 'Auditoría de cambios',
  configuraciones: 'Catálogos y precios',
  conocimiento: 'Áreas, modelos, lugares y guías',
  admins: 'Cuentas y permisos',
};
const number = new Intl.NumberFormat('es-MX');

export function InventoryHome({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const dashboard = useResource('/dashboard', parseDashboard, onExpired);
  const [filters, setFilters] = useState<DashboardFilters>(defaultDashboardFilters);
  const [draft, setDraft] = useState(defaultDashboardFilters);
  const [responsible, setResponsible] = useState('');
  const [filterError, setFilterError] = useState('');
  const control = useResource('/assets/dashboard?' + new URLSearchParams({ ...filters }), parseAssetDashboard, onExpired);
  const options = useResource('/equipment/options', parseEquipmentOptions, onExpired);
  const people = options.data?.responsibles.map(({ id, name, area }) => ({ id, name, detail: area ?? undefined })) ?? [];
  const metrics = [
    { group: undefined, title: 'Total de activos', count: control.data?.total, icon: Boxes, detail: 'Equipos registrados, incluidas bajas' },
    { group: 'assigned', title: 'Asignados', count: control.data?.assigned, icon: UserRound, detail: 'Con custodio vigente' },
    { group: 'available', title: 'Disponibles', count: control.data?.available, icon: PackageCheck, detail: 'Operativos o en almacén, sin custodio' },
    { group: 'review', title: 'Por revisar', count: control.data?.review, icon: ClipboardCheck, detail: 'Verificación, seguridad o estatus' },
  ] as const;
  function clear() {
    setFilters(defaultDashboardFilters); setDraft(defaultDashboardFilters); setResponsible(''); setFilterError('');
  }
  const admin = session.user.roles.includes('ADMIN');
  return (
    <section className="module-page control-home">
      <header className="control-hero">
        <div className="control-hero-copy">
          <span className="control-site"><span aria-hidden="true" /> GRAMMER QUERÉTARO</span>
          <h1>Inventario IT</h1>
          <p>Consulta tus equipos, sigue sus asignaciones y registra las evidencias de cada activo.</p>
          <div className="control-hero-actions">
            <a href="#activos" className="control-action"><Layers size={17} aria-hidden="true" /> Ciclo de activos <ArrowRight size={17} aria-hidden="true" /></a>
            <a href="#reasignaciones" className="control-text-link">Ver reasignaciones <ArrowUpRight size={16} aria-hidden="true" /></a>
          </div>
        </div>
        <div className="control-metrics" aria-label="Resumen del inventario" aria-busy={control.loading}>
          {metrics.map((metric) => (
            <a className="control-metric" key={metric.title} href={dashboardHref(filters, metric.group)}>
              <div className="control-metric-icon"><metric.icon size={19} aria-hidden="true" /></div>
              <div><h2>{metric.title}</h2><p>{metric.detail}</p></div>
              <strong>{metric.count === undefined || control.loading ? '—' : number.format(metric.count)}</strong>
            </a>
          ))}
        </div>
      </header>
      <section className="data-panel control-filters" aria-label="Filtros y listas de seguimiento">
        <form className="list-toolbar" onSubmit={(event) => {
          event.preventDefault();
          try {
            const selected = draft.responsibleId === 'none' ? null : resolveChoice(responsible, people);
            if (draft.responsibleId !== 'none' && responsible.trim() && !selected)
              throw new Error('Selecciona un responsable registrado.');
            setFilters({ ...draft, responsibleId: draft.responsibleId === 'none' ? 'none' : selected?.id ?? 'all' });
            setFilterError('');
          } catch (error: unknown) { setFilterError(errorMessage(error)); }
        }}>
          <FilterSelectField label="Etapa de seguimiento" value={draft.period}
            options={Object.entries(followupPeriods).map(([value, label]) => ({ value, label }))}
            onChange={(period) => setDraft({ ...draft, period: period as DashboardFilters['period'] })} />
          <FilterSelectField label="Área" value={draft.areaId}
            options={[{ value: 'all', label: 'Todas las áreas' }, { value: 'none', label: 'Sin área' },
              ...(options.data?.catalogs.areas.map((area) => ({ value: area.id, label: area.name })) ?? [])]}
            onChange={(areaId) => setDraft({ ...draft, areaId })} />
          <FilterSelectField label="Tipo de equipo" value={draft.type}
            options={[{ value: 'all', label: 'Todos los tipos' },
              ...Object.entries(typeLabels).map(([type, label]) => ({ value: type, label }))]}
            onChange={(type) => setDraft({ ...draft, type })} />
          <CatalogChoiceField id="dashboard-responsible" label="Responsable" value={responsible} choices={people}
            disabled={options.loading || draft.responsibleId === 'none'} nameLimit={180}
            placeholder="Busca por nombre o área" floating
            onChange={setResponsible} />
          <label className="checkbox-field control-no-owner">
            <input type="checkbox" checked={draft.responsibleId === 'none'}
              onChange={(event) => setDraft({ ...draft, responsibleId: event.target.checked ? 'none' : 'all' })} /> Sin responsable
          </label>
          <button className="primary-button">Aplicar filtros</button>
          <button className="secondary-button" type="button" onClick={clear}>Limpiar</button>
        </form>
        {(filterError || options.error) && <p className="message error" role="alert">{filterError || options.error}</p>}
        {control.error && <div className="message error" role="alert">{control.error}<button className="text-button" onClick={control.reload}>Reintentar</button></div>}
        <div className="control-followups">
          {(['receipt', 'return', 'unassigned'] satisfies DashboardCategory[]).map((group) => (
            <a href={dashboardHref(filters, group)} key={group}>
              <strong>{control.loading || !control.data ? '—' : number.format(control.data[group])}</strong>
              {dashboardCategories[group]} <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          ))}
          {canEdit(session.user.roles) && <a href="#activos?tab=signed">Resguardos firmados <ArrowUpRight size={15} aria-hidden="true" /></a>}
        </div>
      </section>
      {dashboard.error && (
        <div className="message error" role="alert">
          {dashboard.error}<button className="text-button" onClick={dashboard.reload}>Reintentar</button>
        </div>
      )}
      <div className="control-board">
        <section aria-labelledby="control-equipment-title">
          <div className="control-heading"><h2 id="control-equipment-title">Equipos</h2><p>Abre una sección para consultar su inventario.</p></div>
          <div className="control-equipment">
            {modules.filter((module) => module.group === 'Equipos').map((module) => {
              const type = equipmentTypes[module.key];
              const count = type && dashboard.data?.types[type];
              const share = count && count.total > 0 ? Math.round(100 * count.assigned / count.total) : 0;
              return (
                <a key={module.key} href={'#' + module.key} className="control-tile">
                  <div className="control-tile-top">
                    <span className="control-tile-icon"><module.icon size={21} aria-hidden="true" /></span>
                    <ArrowUpRight size={18} aria-hidden="true" />
                  </div>
                  <div className="control-tile-label">
                    <h3>{module.label}</h3>
                    <strong>{count ? number.format(count.total) : '—'}</strong>
                  </div>
                  <div className="control-tile-bar" aria-hidden="true"><span style={{ width: share + '%' }} /></div>
                  <p>{count ? number.format(count.assigned) + ' con responsable' : 'Abrir inventario'}</p>
                </a>
              );
            })}
          </div>
        </section>
        <section aria-labelledby="control-management-title">
          <div className="control-heading"><h2 id="control-management-title">Gestión</h2><p>Registros y herramientas de trabajo.</p></div>
          <div className="control-management">
            {modules.filter((module) => module.group === 'Gestión' || (module.group === 'Administración' && admin)).map((module) => (
              <a className="control-management-link" key={module.key} href={'#' + module.key}>
                <span className="control-tile-icon"><module.icon size={19} aria-hidden="true" /></span>
                <span><strong>{module.label}</strong><small>{managementCopy[module.key]}</small></span>
                <ArrowUpRight size={16} aria-hidden="true" />
              </a>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}
