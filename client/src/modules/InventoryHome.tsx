import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import { modules } from '../shared/modules';
import type { ModuleDefinition } from '../shared/modules';
import type { Session } from '../shared/types';

export function InventoryHome({ session }: { session: Session }) {
  const administrator = session.user.roles.includes('ADMIN');
  return <section className="module-page"><header className="module-heading"><div><p className="eyebrow">INVENTARIO IT</p><h1>Bienvenido, {session.user.nombre_usuario}.</h1><p>Gestiona el acceso y los equipos desde un solo lugar.</p></div></header>
    {administrator && <a className="admin-entry" href="#admins"><div className="admin-entry-icon"><ShieldCheck size={28} /></div><div><span className="eyebrow">ADMINISTRACIÓN</span><h2>Administradores</h2><p>Agrega cuentas, edita sus datos y controla su acceso.</p></div><ArrowUpRight size={24} /></a>}
    <div className="home-section-heading"><h2>Secciones del inventario</h2><span className="availability-label">Próximamente</span></div>
    <div className="module-cards">{modules.filter(module => !module.ready).map(module => <a key={module.key} className="module-card" href={'#' + module.key}><module.icon size={24} strokeWidth={1.6} /><h3>{module.label}</h3><span>En preparación</span></a>)}</div>
  </section>;
}
export function PendingModule({ module }: { module: ModuleDefinition }) {
  return <section className="module-page"><header className="module-heading"><div><p className="eyebrow">{module.group.toUpperCase()}</p><h1>{module.label}</h1></div><span className="availability-label">Próximamente</span></header>
    <div className="data-panel pending-module"><module.icon size={38} strokeWidth={1.4} /><h2>Este módulo está en preparación</h2><p>La gestión de {module.label.toLowerCase()} se habilitará en esta sección.</p><a href="#home">Volver al inicio</a></div></section>;
}
