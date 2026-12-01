import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { LogOut, Menu, UserRound } from 'lucide-react';
import { api, ApiError, base, currentSession } from './shared/api';
import { resetSessionState, sessionExpiredEvent, sessionRenewedEvent } from './shared/sessionState';
import { errorMessage } from './shared/types';
import type { Admin, Session } from './shared/types';
import { Brand } from './shared/UI';
import { ThemeToggle } from './shared/ThemeToggle';
import { currentModule, equipmentTypes, modules } from './shared/modules';
import type { ModuleKey } from './shared/modules';
import { SectionGuide } from './shared/SectionGuide';
import { FloatingAssistant } from './shared/FloatingAssistant';
import { createPagePreloader, readTableDensity, saveTableDensity } from './shared/experience';
import type { TableDensity } from './shared/experience';
import { Login } from './modules/auth/Login';
const loadCatalogs = createPagePreloader(() =>
  import('./modules/catalogs/CatalogsPage').then((module) => ({ default: module.CatalogsPage })),
);
const loadAdmins = createPagePreloader(() =>
  import('./modules/admins/AdminsPage').then((module) => ({ default: module.AdminsPage })),
);
import { InventoryHome } from './modules/InventoryHome';
import './modules.css';
const loadEquipment = createPagePreloader(() =>
  import('./modules/equipment/EquipmentPage').then((module) => ({ default: module.EquipmentPage })),
);
const loadKnowledge = createPagePreloader(() =>
  import('./modules/knowledge/KnowledgePage').then((module) => ({ default: module.KnowledgePage })),
);
const loadAssets = createPagePreloader(() =>
  import('./modules/assets/AssetsPage').then((module) => ({ default: module.AssetsPage })),
);
const loadTracking = createPagePreloader(() =>
  import('./modules/assets/TrackingPage').then((module) => ({ default: module.TrackingPage })),
);
const CatalogsPage = lazy(loadCatalogs);
const AdminsPage = lazy(loadAdmins);
const EquipmentPage = lazy(loadEquipment);
const KnowledgePage = lazy(loadKnowledge);
const AssetsPage = lazy(loadAssets);
const loadLicenses = createPagePreloader(() =>
  import('./modules/assets/LicensesPage').then((module) => ({ default: module.LicensesPage })),
);
const LicensesPage = lazy(loadLicenses);
const TrackingPage = lazy(loadTracking);
function preloadSection(key: ModuleKey) {
  if (key === 'licencias') { void loadLicenses().catch(() => {}); return; }
  const load = equipmentTypes[key]
    ? loadEquipment
    : key === 'configuraciones'
      ? loadCatalogs
      : key === 'admins'
        ? loadAdmins
        : key === 'conocimiento'
          ? loadKnowledge
          : key === 'activos'
            ? loadAssets
            : key === 'reasignaciones'
              ? loadTracking
              : null;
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
        <div className="workspace-user">
          <span className="workspace-avatar" aria-hidden="true">
            <UserRound size={18} />
          </span>
          <div>
            <span>{session.user.nombre_usuario}</span>
            <small className="workspace-role">{roleLabel}</small>
          </div>
        </div>
        <label className="workspace-view-control">
          Vista
          <select
            value={density}
            onChange={(event) => {
              const value = event.target.value === 'compact' ? 'compact' : 'comfortable';
              setDensity(value);
              saveTableDensity(value);
            }}
          >
            <option value="comfortable">Cómoda</option>
            <option value="compact">Compacta</option>
          </select>
        </label>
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
          <div className="nav-footer">
            <span className="small-dot" />
            GRAMMER · Inventario IT
          </div>
        </nav>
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
                  <a href="#home">Volver al inicio</a>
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
            ) : moduleKey === 'licencias' ? (
              <LicensesPage session={session} onExpired={expired} />
            ) : moduleKey === 'reasignaciones' ? (
              <TrackingPage onExpired={expired} />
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
