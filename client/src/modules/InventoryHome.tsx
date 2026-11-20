import { ArrowRight, ArrowUpRight, Boxes, ClipboardCheck, Layers, PackageCheck, Smartphone, UserRound } from 'lucide-react';
import { modules } from '../shared/modules';
import { useResource } from '../shared/RecordsUI';
import { parseDashboard } from '../shared/records';
import { defaultDashboardFilters, parseAssetDashboard } from './assets/operationalModel';
import type { DashboardFilters } from './assets/operationalModel';
import type { Session } from '../shared/types';

const managementCopy: Record<string, string> = {
  activos: 'Alta, devoluciones, bajas y auditoría',
  reasignaciones: 'Custodios por fecha y coincidencias',
  historico: 'Auditoría de cambios',
  configuraciones: 'Catálogos y precios',
  conocimiento: 'Áreas, modelos, lugares y guías',
  admins: 'Cuentas y permisos',
};
const number = new Intl.NumberFormat('es-MX');

export function InventoryHome({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const dashboard = useResource('/dashboard', parseDashboard, onExpired);
  const phoneDashboardFilters: DashboardFilters = { ...defaultDashboardFilters, type: 'TELEFONO', period: 'all' };
  const filters = phoneDashboardFilters;
  const control = useResource('/assets/dashboard?' + new URLSearchParams({ ...filters }), parseAssetDashboard, onExpired);
  const metrics = [
    { title: 'Teléfonos registrados', count: control.data?.total, icon: Smartphone, detail: 'Inventario completo de teléfonos' },
    { group: 'assigned', title: 'Asignados', count: control.data?.assigned, icon: UserRound, detail: 'Con custodio vigente' },
    { group: 'available', title: 'Disponibles', count: control.data?.available, icon: PackageCheck, detail: 'Operativos o en almacén, sin custodio' },
    { group: 'review', title: 'Por revisar', count: control.data?.review, icon: ClipboardCheck, detail: 'Verificación, seguridad o estatus' },
  ] as const;
  const admin = session.user.roles.includes('ADMIN');
  return (
    <section className="module-page control-home">
      <header className="control-hero">
        <div className="control-hero-copy">
          <span className="control-site"><span aria-hidden="true" /> GRAMMER QUERÉTARO</span>
          <h1>Control de equipos</h1>
          <p>Vista inicial de teléfonos: consulta su asignación, disponibilidad y pendientes operativos.</p>
          <div className="control-hero-actions">
            <a href="#telefonos" className="control-action"><Layers size={17} aria-hidden="true" /> Ver teléfonos <ArrowRight size={17} aria-hidden="true" /></a>
            <a href="#activos" className="control-text-link">Abrir ciclo de activos <ArrowUpRight size={16} aria-hidden="true" /></a>
            <a href="#reasignaciones" className="control-text-link">Ver reasignaciones <ArrowUpRight size={16} aria-hidden="true" /></a>
          </div>
        </div>
        <div className="control-metrics" aria-label="Resumen del inventario" aria-busy={control.loading}>
          {metrics.map((metric) => (
            <a className="control-metric" key={metric.title} href="#telefonos">
              <div className="control-metric-icon"><metric.icon size={19} aria-hidden="true" /></div>
              <div><h2>{metric.title}</h2><p>{metric.detail}</p></div>
              <strong>{metric.count === undefined || control.loading ? '—' : number.format(metric.count)}</strong>
            </a>
          ))}
        </div>
      </header>
      {control.error && <div className="message error" role="alert">{control.error}<button className="text-button" onClick={control.reload}>Reintentar</button></div>}
      {dashboard.error && (
        <div className="message error" role="alert">
          {dashboard.error}<button className="text-button" onClick={dashboard.reload}>Reintentar</button>
        </div>
      )}
      <div className="control-board">
        <section aria-labelledby="control-equipment-title">
          <div className="control-heading"><h2 id="control-equipment-title">Teléfonos</h2><p>Acceso directo al inventario móvil y sus asignaciones.</p></div>
          <div className="control-equipment">
            {modules.filter((module) => module.key === 'telefonos').map((module) => {
              const count = dashboard.data?.types.TELEFONO;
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
