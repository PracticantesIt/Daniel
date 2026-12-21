import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { LogOut, Menu, UserRound } from 'lucide-react';
import { api, ApiError, base, currentSession } from './shared/api';
import { resetSessionState, sessionExpiredEvent, sessionRenewedEvent } from './shared/sessionState';
import { errorMessage } from './shared/types';
import type { Admin, Session } from './shared/types';
import { Brand } from './shared/UI';
import { ThemeToggle } from './shared/ThemeToggle';
import { DatabaseSelector } from './shared/DatabaseSelector';
import { LinkButton } from './shared/LinkButton';
import { currentModule, equipmentTypes, modules } from './shared/modules';
import type { ModuleKey } from './shared/modules';
import { SectionGuide } from './shared/SectionGuide';
import { FloatingAssistant } from './shared/FloatingAssistant';
import { createPagePreloader, readTableDensity, saveTableDensity } from './shared/experience';
import type { TableDensity } from './shared/experience';
import { Login } from './modules/auth/Login';
import { InventoryHome } from './modules/InventoryHome';
import './modules.css';

// Páginas con carga diferida. Cada cargador se reutiliza para precargar la sección.
const loadCatalogs = createPagePreloader(() =>
  import('./modules/catalogs/CatalogsPage').then((module) => ({ default: module.CatalogsPage })),
);
const loadAdmins = createPagePreloader(() =>
  import('./modules/admins/AdminsPage').then((module) => ({ default: module.AdminsPage })),
);
const loadEquipment = createPagePreloader(() =>
  import('./modules/equipment/EquipmentPage').then((module) => ({ default: module.EquipmentPage })),
);
const loadKnowledge = createPagePreloader(() =>
  import('./modules/knowledge/KnowledgePage').then((module) => ({ default: module.KnowledgePage })),
);
const loadAssets = createPagePreloader(() =>
  import('./modules/assets/AssetsPage').then((module) => ({ default: module.AssetsPage })),
);
const loadLicenses = createPagePreloader(() =>
  import('./modules/assets/LicensesPage').then((module) => ({ default: module.LicensesPage })),
);
const loadHelp = createPagePreloader(() =>
  import('./modules/help/HelpPage').then((module) => ({ default: module.HelpPage })),
);
const CatalogsPage = lazy(loadCatalogs);
const AdminsPage = lazy(loadAdmins);
const EquipmentPage = lazy(loadEquipment);
const KnowledgePage = lazy(loadKnowledge);
const AssetsPage = lazy(loadAssets);
const LicensesPage = lazy(loadLicenses);
const HelpPage = lazy(loadHelp);

const sectionLoaders: Partial<Record<ModuleKey, () => Promise<unknown>>> = {
  licencias: loadLicenses,
  configuraciones: loadCatalogs,
  admins: loadAdmins,
  conocimiento: loadKnowledge,
  activos: loadAssets,
  ayuda: loadHelp,
};

function preloadSection(key: ModuleKey) {
  const load = sectionLoaders[key] ?? (equipmentTypes[key] ? loadEquipment : undefined);
  if (load) void load().catch(() => {});
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState('');
  const [notice, setNotice] = useState('');
  const [moduleKey, setModuleKey] = useState(currentModule);
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [error, setError] = useState('');
  const [density, setDensity] = useState<TableDensity>(readTableDensity);
  function changeDensity(value: TableDensity) {
    setDensity(value);
    saveTableDensity(value);
  }
  useEffect(() => {
    let active = true;
    currentSession()
      .then((result) => {
        if (active) setSession(result);
      })
      .catch((failure: unknown) => {
        if (active && !(failure instanceof ApiError && failure.status === 401)) setBootError(errorMessage(failure));
      })
      .finally(() => {
        if (active) setBooting(false);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    function changed() {
      setModuleKey(currentModule());
      setMenuOpen(false);
      setError('');
    }
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false);
    }
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [menuOpen]);
  const expired = useCallback(() => {
    setSession(null);
    setNotice('Tu sesión terminó. Inicia sesión nuevamente.');
  }, []);
  useEffect(() => {
    const renewed = (event: Event) => setSession((event as CustomEvent<Session>).detail);
    window.addEventListener(sessionExpiredEvent, expired);
    window.addEventListener(sessionRenewedEvent, renewed);
    return () => {
      window.removeEventListener(sessionExpiredEvent, expired);
      window.removeEventListener(sessionRenewedEvent, renewed);
      resetSessionState();
    };
  }, [expired]);
  const accountUpdated = useCallback((admin: Admin) => {
    setSession((current) =>
      current && current.user.id === admin.id
        ? { ...current, user: { ...current.user, nombre_usuario: admin.username } }
        : current,
    );
  }, []);
  async function logout() {
    if (!session || logoutBusy) return;
    setLogoutBusy(true);
    setError('');
    try {
      await api('/auth/logout', { method: 'POST', body: {}, csrf: session.csrfToken });
      setSession(null);
      setNotice('Cerraste tu sesión correctamente.');
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) expired();
      else setError(errorMessage(failure));
    } finally {
      setLogoutBusy(false);
    }
  }
  if (booting || bootError)
    return (
      <div className="boot" role={bootError ? 'alert' : 'status'}>
        <img src={base + 'grammer-logo.png'} alt="GRAMMER" />
        <DatabaseSelector />
        <span>{bootError || 'Preparando tu espacio…'}</span>
        {bootError && <button type="button" className="secondary-button" onClick={() => window.location.reload()}>Reintentar conexión</button>}
      </div>
    );
  if (!session)
    return (
      <Login
        notice={notice}
        onLogin={(result) => {
          setSession(result);
          setNotice('');
          setMenuOpen(false);
        }}
      />
    );
  const administrator = session.user.roles.includes('ADMIN');
  const equipmentType = equipmentTypes[moduleKey];
  const activeModule = modules.find((module) => module.key === moduleKey);
  const roleLabel = administrator
    ? 'Administrador'
    : session.user.roles.includes('TECNICO')
      ? 'Técnico'
      : 'Consulta';
  return (
    <div className="workspace" data-density={density}>
      <a
        className="workspace-skip"
        href="#workspace-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('workspace-content')?.focus();
        }}
      >
        Saltar al contenido
      </a>
      <header className="workspace-header">
        <button
          className="icon-button mobile-menu"
          aria-label="Menú de secciones"
          aria-expanded={menuOpen}
          aria-controls="workspace-nav"
          onClick={() => setMenuOpen((value) => !value)}
        >
          <Menu size={22} />
        </button>
        <Brand />
        <div className="workspace-context">
          <span aria-hidden="true">/</span>
          <span>{activeModule?.label ?? 'Inicio'}</span>
        </div>
        <DatabaseSelector />
        <div className="workspace-user">
          <span className="workspace-avatar" aria-hidden="true">
            <UserRound size={18} />
          </span>
          <div>
            <span>{session.user.nombre_usuario}</span>
            <small className="workspace-role">{roleLabel}</small>
          </div>
        </div>
        <DensityControl className="workspace-view-control" density={density} onChange={changeDensity} />
        <ThemeToggle />
        <button
          className="secondary-button logout-button"
          onClick={logout}
          disabled={logoutBusy}
          aria-label="Cerrar sesión"
        >
          <LogOut size={17} />
          <span>{logoutBusy ? 'Cerrando…' : 'Cerrar sesión'}</span>
        </button>
      </header>
      <div className="workspace-body">
        <nav
          id="workspace-nav"
          className={'workspace-nav' + (menuOpen ? ' open' : '')}
          aria-label="Secciones del sistema"
        >
          {(['Inicio', 'Equipos', 'Gestión', 'Administración'] as const)
            .filter((group) => group !== 'Administración' || administrator)
            .map((group) => (
              <div className="nav-group" key={group}>
                {group !== 'Inicio' && <p>{group}</p>}
                {modules
                  .filter((module) => module.group === group)
                  .map((module) => (
                    <a
                      key={module.key}
                      href={'#' + module.key}
                      onPointerEnter={() => preloadSection(module.key)}
                      onFocus={() => preloadSection(module.key)}
                      onClick={() => setMenuOpen(false)}
                      aria-current={module.key === moduleKey ? 'page' : undefined}
                    >
                      <module.icon size={19} />
                      <span>{module.label}</span>
                      {!module.ready && <span className="nav-pending" aria-label="En preparación" />}
                    </a>
                  ))}
              </div>
            ))}
          <DensityControl className="nav-view-control" density={density} onChange={changeDensity} />
          <div className="nav-footer">
            <span className="small-dot" />
            GRAMMER · Inventario IT
          </div>
        </nav>
        {menuOpen && <div className="nav-backdrop" aria-hidden="true" onClick={() => setMenuOpen(false)} />}
        <main className="workspace-main" id="workspace-content" tabIndex={-1}>
          {error && (
            <div className="message error" role="alert">
              {error}
            </div>
          )}
          <SectionGuide
            moduleKey={moduleKey}
            onOpenAssistant={() => window.dispatchEvent(new Event('grammer:open-help'))}
          />
          <Suspense
            fallback={
              <div className="section-loading" role="status" aria-live="polite">
                <span className="loading-block" aria-hidden="true" />
                <span className="loading-block" aria-hidden="true" />
                <p>Preparando sección…</p>
              </div>
            }
          >
            {moduleKey === 'admins' ? (
              administrator ? (
                <AdminsPage session={session} onExpired={expired} onAccountUpdated={accountUpdated} />
              ) : (
                <section className="data-panel pending-module">
                  <h1>Acceso restringido</h1>
                  <p>Este módulo es exclusivo para administradores.</p>
                  <LinkButton href="#home">Volver al inicio</LinkButton>
                </section>
              )
            ) : moduleKey === 'configuraciones' ? (
              <CatalogsPage session={session} onExpired={expired} />
            ) : equipmentType ? (
              <EquipmentPage key={equipmentType} type={equipmentType} session={session} onExpired={expired} />
            ) : moduleKey === 'conocimiento' ? (
              <KnowledgePage session={session} onExpired={expired} />
            ) : moduleKey === 'activos' ? (
              <AssetsPage session={session} onExpired={expired} />
            ) : moduleKey === 'ayuda' ? (
              <HelpPage />
            ) : moduleKey === 'licencias' ? (
              <LicensesPage session={session} onExpired={expired} />
            ) : (
              <InventoryHome session={session} onExpired={expired} />
            )}
          </Suspense>
        </main>
      </div>
      <FloatingAssistant moduleKey={moduleKey === 'admins' && !administrator ? 'home' : moduleKey} />
    </div>
  );
}

/** Selector de densidad de tablas. En escritorio va en el encabezado; en móvil, dentro del menú. */
function DensityControl({ className, density, onChange }: {
  className: string;
  density: TableDensity;
  onChange: (value: TableDensity) => void;
}) {
  return (
    <label className={className}>
      Vista
      <select
        value={density}
        onChange={(event) => onChange(event.target.value === 'compact' ? 'compact' : 'comfortable')}
      >
        <option value="comfortable">Cómoda</option>
        <option value="compact">Compacta</option>
      </select>
    </label>
  );
}
