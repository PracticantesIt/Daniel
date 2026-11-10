import { Archive, ArrowRight, ArrowUpRight, Boxes, Layers, UserRound } from 'lucide-react';
import { equipmentTypes, modules } from '../shared/modules';
import { useResource } from '../shared/RecordsUI';
import { parseDashboard } from '../shared/records';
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
  const counts = dashboard.data && Object.values(dashboard.data.types);
  const total = counts?.reduce((sum, type) => sum + type.total, 0);
  const assigned = counts?.reduce((sum, type) => sum + type.assigned, 0);
  const retired = counts?.reduce((sum, type) => sum + type.retired, 0);
  const metrics = [
    { title: 'Equipos registrados', count: total, icon: Boxes, detail: 'Incluye equipos dados de baja' },
    { title: 'Con responsable', count: assigned, icon: UserRound, detail: 'Asignaciones vigentes' },
    { title: 'Dados de baja', count: retired, icon: Archive, detail: 'Conservados en el histórico' },
  ];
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
        <div className="control-metrics" aria-label="Resumen del inventario" aria-busy={dashboard.loading}>
          {metrics.map((metric) => (
            <div className="control-metric" key={metric.title}>
              <div className="control-metric-icon"><metric.icon size={19} aria-hidden="true" /></div>
              <div><h2>{metric.title}</h2><p>{metric.detail}</p></div>
              <strong>{metric.count === undefined ? '—' : number.format(metric.count)}</strong>
            </div>
          ))}
        </div>
      </header>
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
