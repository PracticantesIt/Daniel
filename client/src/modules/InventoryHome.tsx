import { Archive, ArrowRight, ArrowUpRight, BookOpen, Boxes, ShieldCheck, UserRound } from 'lucide-react';
import { modules } from '../shared/modules';
import { useResource } from '../shared/RecordsUI';
import { canEdit, parseDashboard } from '../shared/records';
import type { DeviceType, Session } from '../shared/types';
const equipmentModules: Record<string, DeviceType> = {
  laptops: 'LAPTOP',
  pcs: 'PC',
  telefonos: 'TELEFONO',
  otros: 'OTRO',
};
const descriptions: Record<string, string> = {
  laptops: 'Consulta series, responsables y asignaciones de las laptops.',
  pcs: 'Organiza los equipos de escritorio y sus ubicaciones.',
  telefonos: 'Consulta IMEI, líneas y responsables de los teléfonos.',
  otros: 'Mantén ubicados los accesorios y demás dispositivos.',
  historico: 'Revisa qué cambió, cuándo y quién realizó el movimiento.',
  configuraciones: 'Consulta marcas, modelos, destinos y precios.',
  conocimiento: 'Encuentra las áreas, los modelos y los lugares en sus tablas.',
};
export function InventoryHome({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const dashboard = useResource('/dashboard', parseDashboard, onExpired);
  const administrator = session.user.roles.includes('ADMIN');
  const writer = canEdit(session.user.roles);
  const total = dashboard.data
    ? Object.values(dashboard.data.types).reduce((sum, t) => sum + t.total, 0)
    : null;
  const assigned = dashboard.data
    ? Object.values(dashboard.data.types).reduce((sum, t) => sum + t.assigned, 0)
    : null;
  const retired = dashboard.data
    ? Object.values(dashboard.data.types).reduce((sum, t) => sum + t.retired, 0)
    : null;
  const stats = [
    { label: 'Equipos registrados', count: total, detail: 'Todas las secciones del inventario', icon: Boxes },
    { label: 'Con responsable', count: assigned, detail: 'Con una asignación vigente', icon: UserRound },
    { label: 'Dados de baja', count: retired, detail: 'Conservan sus datos e histórico', icon: Archive },
    {
      label: 'Guías publicadas',
      count: dashboard.data?.articles ?? null,
      detail: 'Disponibles en Artículos y guías',
      icon: BookOpen,
    },
  ];
  const steps = [
    { title: 'Elige una sección', detail: 'Abre el tipo de equipo que necesitas consultar.' },
    writer
      ? {
          title: 'Captura o actualiza',
          detail: 'Agrega un equipo o selecciona una fila para editar sus datos.',
        }
      : { title: 'Encuentra el equipo', detail: 'Busca por número de serie, IMEI o responsable.' },
    writer
      ? { title: 'Genera el resguardo', detail: 'Abre Resguardo, elige el precio y descarga el PDF.' }
      : {
          title: 'Consulta sus detalles',
          detail: 'Selecciona una fila para revisar la información del equipo.',
        },
  ];
  return (
    <section className="module-page">
      <header className="home-welcome">
        <div className="home-welcome-copy">
          <p className="eyebrow">TU ESPACIO DE TRABAJO</p>
          <h1>Bienvenido, {session.user.nombre_usuario}.</h1>
          <p>
            {writer
              ? 'Encuentra tus equipos, actualiza sus datos y prepara los resguardos desde un solo lugar.'
              : 'Encuentra tus equipos y consulta su información desde un solo lugar.'}
          </p>
        </div>
        <div className="home-welcome-actions">
          <a className="primary-button" href="#laptops">
            {writer ? 'Gestionar equipos' : 'Consultar equipos'} <ArrowRight size={17} aria-hidden="true" />
          </a>
          <a className="secondary-button" href="#conocimiento">
            <BookOpen size={17} aria-hidden="true" /> {writer ? 'Administrar catálogos' : 'Ver catálogos'}
          </a>
        </div>
      </header>
      <div className="dashboard-stats" aria-label="Resumen del inventario" aria-busy={dashboard.loading}>
        {stats.map((stat) => (
          <div className="dashboard-stat" key={stat.label}>
            <div className="home-stat-icon">
              <stat.icon size={19} aria-hidden="true" />
            </div>
            <span>{stat.label}</span>
            <strong
              aria-label={
                stat.count === null ? (dashboard.loading ? 'Cargando' : 'Sin datos disponibles') : undefined
              }
            >
              {stat.count ?? '—'}
            </strong>
            <small>{stat.detail}</small>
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
      <div className="home-section-heading">
        <h2>Tu inventario por sección</h2>
        <span className="availability-label">Accesos directos</span>
      </div>
      <div className="module-cards">
        {modules
          .filter((module) => module.group === 'Equipos' || module.group === 'Gestión')
          .map((module) => {
            const type = equipmentModules[module.key];
            return (
              <a key={module.key} className="module-card" href={'#' + module.key}>
                <module.icon size={23} strokeWidth={1.7} aria-hidden="true" />
                <h3>{module.label}</h3>
                <p>{descriptions[module.key]}</p>
                <div className="module-card-footer">
                  <span>
                    {type
                      ? dashboard.data
                        ? dashboard.data.types[type].total + ' equipos'
                        : dashboard.loading
                          ? 'Cargando equipos…'
                          : 'Abrir inventario'
                      : module.key === 'historico'
                        ? 'Consultar movimientos'
                        : module.key === 'conocimiento'
                          ? 'Abrir base de conocimiento'
                          : 'Abrir configuraciones'}
                  </span>
                  <ArrowUpRight size={17} aria-hidden="true" />
                </div>
              </a>
            );
          })}
      </div>
      <div className="home-section-heading">
        <h2>Un recorrido sencillo</h2>
      </div>
      <ol className="home-shortcuts" aria-label="Cómo utilizar el inventario">
        {steps.map((step, index) => (
          <li className="home-shortcut" key={step.title}>
            <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
            <div>
              <h3>{step.title}</h3>
              <p>{step.detail}</p>
            </div>
          </li>
        ))}
      </ol>
      {administrator && (
        <a className="admin-entry" href="#admins">
          <div className="admin-entry-icon">
            <ShieldCheck size={23} aria-hidden="true" />
          </div>
          <div>
            <span className="eyebrow">SOLO ADMINISTRADORES</span>
            <h2>Gestión de administradores</h2>
            <p>Administra las cuentas y el acceso del equipo de trabajo.</p>
          </div>
          <ArrowUpRight size={20} aria-hidden="true" />
        </a>
      )}
    </section>
  );
}
