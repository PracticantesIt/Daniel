import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import { modules } from '../shared/modules';
import { useResource } from '../shared/RecordsUI';
import { parseDashboard } from '../shared/records';
import type { DeviceType, Session } from '../shared/types';
const equipmentModules: Record<string, DeviceType> = {
  laptops: 'LAPTOP',
  pcs: 'PC',
  telefonos: 'TELEFONO',
  otros: 'OTRO',
};
export function InventoryHome({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const dashboard = useResource('/dashboard', parseDashboard, onExpired);
  const administrator = session.user.roles.includes('ADMIN');
  const total = dashboard.data
    ? Object.values(dashboard.data.types).reduce((sum, t) => sum + t.total, 0)
    : null;
  const assigned = dashboard.data
    ? Object.values(dashboard.data.types).reduce((sum, t) => sum + t.assigned, 0)
    : null;
  const retired = dashboard.data
    ? Object.values(dashboard.data.types).reduce((sum, t) => sum + t.retired, 0)
    : null;
  return (
    <section className="module-page">
      <header className="module-heading">
        <div>
          <p className="eyebrow">INVENTARIO IT</p>
          <h1>Bienvenido, {session.user.nombre_usuario}.</h1>
          <p>Gestiona los equipos, sus asignaciones y el conocimiento del equipo.</p>
        </div>
      </header>
      <div className="dashboard-stats">
        {[
          ['Equipos registrados', total],
          ['Con responsable', assigned],
          ['Dados de baja', retired],
          ['Artículos publicados', dashboard.data?.articles ?? null],
        ].map(([label, count]) => (
          <div className="dashboard-stat" key={String(label)}>
            <span>{label}</span>
            <strong>{count ?? '—'}</strong>
          </div>
        ))}
      </div>
      {dashboard.error && (
        <div className="message error" role="alert">
          {dashboard.error}
          <button className="text-button" onClick={dashboard.reload}>
            Reintentar
          </button>
        </div>
      )}
      {administrator && (
        <a className="admin-entry" href="#admins">
          <div className="admin-entry-icon">
            <ShieldCheck size={28} />
          </div>
          <div>
            <span className="eyebrow">ADMINISTRACIÓN</span>
            <h2>Administradores</h2>
            <p>Agrega cuentas, edita sus datos y controla su acceso.</p>
          </div>
          <ArrowUpRight size={24} />
        </a>
      )}
      <div className="home-section-heading">
        <h2>Secciones del inventario</h2>
        <span className="availability-label">Disponibles</span>
      </div>
      <div className="module-cards">
        {modules
          .filter((module) => module.group === 'Equipos' || module.group === 'Gestión')
          .map((module) => {
            const type = equipmentModules[module.key];
            return (
              <a key={module.key} className="module-card" href={'#' + module.key}>
                <module.icon size={24} strokeWidth={1.6} />
                <h3>{module.label}</h3>
                <span>
                  {type && dashboard.data
                    ? dashboard.data.types[type].total + ' equipos'
                    : module.key === 'historico'
                      ? 'Consulta de cambios'
                      : module.key === 'conocimiento'
                        ? 'Áreas, modelos y lugares'
                        : 'Modelos, marcas y destinos'}
                </span>
                <ArrowUpRight className="module-card-arrow" size={17} />
              </a>
            );
          })}
      </div>
    </section>
  );
}
