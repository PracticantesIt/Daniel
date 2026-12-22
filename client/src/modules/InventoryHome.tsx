import { useSyncExternalStore } from 'react';
import { ArrowRight, ArrowUpRight, Boxes, ClipboardCheck, Layers, PackageCheck, UserRound } from 'lucide-react';
import { equipmentTypes, modules } from '../shared/modules';
import { useResource } from '../shared/RecordsUI';
import { parseDashboard } from '../shared/records';
import { inventoryBase } from '../shared/inventoryDatabase';
import { LinkButton } from '../shared/LinkButton';
import type { Session } from '../shared/types';
import { EquipmentLocations, maintenanceHash, warehouseHash } from './equipment/EquipmentLocations';
import { LifecycleBoard } from './LifecycleBoard';
import { AttentionPanel } from './AttentionPanel';

const managementCopy: Record<string, string> = {
  activos: 'Alta, devoluciones, bajas y auditoría',
  configuraciones: 'Catálogos y precios',
  conocimiento: 'Áreas, modelos, lugares y guías',
  ayuda: 'El recorrido de un equipo, paso a paso',
  admins: 'Cuentas y permisos',
};
const number = new Intl.NumberFormat('es-MX');
const availableLink = '?base=' + inventoryBase + warehouseHash;
const maintenanceLink = '?base=' + inventoryBase + maintenanceHash;
function subscribeToHash(notify: () => void) {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
}

export function InventoryHome(props: { session: Session; onExpired: () => void }) {
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash, () => '');
  const destination = hash === warehouseHash ? 'ALMACEN' : hash === maintenanceHash ? 'MANTENIMIENTO' : null;
  return destination
    ? <EquipmentLocations key={destination} destination={destination} onExpired={props.onExpired} />
    : <DeviceDashboard {...props} />;
}

function DeviceDashboard({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const dashboard = useResource('/dashboard', parseDashboard, onExpired);
  const deviceTotals = dashboard.data
    ? Object.values(dashboard.data.types).reduce(
        (totals, type) => ({
          total: totals.total + type.total,
          assigned: totals.assigned + type.assigned,
          assignedReview: totals.assignedReview + type.assignedReview,
          available: totals.available + type.available,
          review: totals.review + type.review,
        }),
        { total: 0, assigned: 0, assignedReview: 0, available: 0, review: 0 },
      )
    : undefined;
  const metrics = [
    { title: 'Dispositivos registrados', count: deviceTotals?.total, icon: Boxes, detail: 'Laptops, PCs, teléfonos y otros equipos', href: '#telefonos' },
    { title: 'Asignados', count: deviceTotals?.assigned, icon: UserRound, detail: 'Con custodio vigente', href: '#telefonos' },
    { title: 'Disponibles', count: deviceTotals?.available, icon: PackageCheck, detail: 'Sin custodio y operativos o en almacén', href: availableLink },
    { title: 'Por revisar', count: deviceTotals?.review, icon: ClipboardCheck, detail: 'Dispositivos en mantenimiento', href: maintenanceLink },
  ] as const;
  const admin = session.user.roles.includes('ADMIN');
  return (
    <section className="module-page control-home">
      <header className="control-hero">
        <div className="control-hero-copy">
          <span className="control-site"><span aria-hidden="true" /> GRAMMER QUERÉTARO</span>
          <h1>Control de dispositivos</h1>
          <p>Consulta el inventario físico, la asignación y la disponibilidad de todos los equipos.</p>
          <div className="control-hero-actions">
            <a href="#telefonos" className="control-action"><Layers size={17} aria-hidden="true" /> Ver dispositivos <ArrowRight size={17} aria-hidden="true" /></a>
            <LinkButton href="#activos">Abrir activos e histórico</LinkButton>
          </div>
        </div>
      </header>
      <div className="control-metrics" aria-label="Resumen de dispositivos" aria-busy={dashboard.loading}>
          {metrics.map((metric) => {
            const opensNewTab = metric.href === availableLink || metric.href === maintenanceLink;
            return (
              <a className="control-metric" key={metric.title} href={metric.href}
                target={opensNewTab ? '_blank' : undefined} rel={opensNewTab ? 'noopener' : undefined}>
                <div className="control-metric-icon"><metric.icon size={19} aria-hidden="true" /></div>
                <div><h2>{metric.title}</h2><p>{metric.detail}</p></div>
                <span className="control-metric-reading">
                  <strong>{metric.count === undefined || dashboard.loading ? '—' : number.format(metric.count)}</strong>
                  {opensNewTab ? <ArrowUpRight size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
                </span>
                {opensNewTab && <span className="sr-only">Abre en una pestaña nueva</span>}
              </a>
            );
          })}
      </div>
      {dashboard.error && (
        <div className="message error" role="alert">
          {dashboard.error}<button className="text-button" onClick={dashboard.reload}>Reintentar</button>
        </div>
      )}
      {admin && <AttentionPanel attention={dashboard.data?.attention} loading={dashboard.loading} />}
      <LifecycleBoard totals={deviceTotals} loading={dashboard.loading} availableHref={availableLink} maintenanceHref={maintenanceLink} />
      <div className="control-board">
        <section aria-labelledby="control-equipment-title">
          <div className="control-heading"><h2 id="control-equipment-title">Dispositivos</h2><p>Inventario físico por categoría de equipo.</p></div>
          <div className="control-equipment">
            {modules.filter((module) => module.group === 'Equipos').map((module) => {
              const type = equipmentTypes[module.key];
              const count = type ? dashboard.data?.types[type] : undefined;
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
