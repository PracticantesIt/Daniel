import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound, ShieldCheck, Laptop, Monitor,
  Smartphone, Boxes, LogOut, KeyRound, CircleCheck, ArrowUpRight } from 'lucide-react';
import './styles.css';

const base = import.meta.env.BASE_URL;
async function api(endpoint, { method = 'GET', body, csrf } = {}) {
  let response;
  try {
    response = await fetch(base + 'api' + endpoint, {
      method, credentials: 'same-origin', signal: AbortSignal.timeout(20000),
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error('No pudimos conectar con el servicio. Intenta nuevamente en unos momentos.');
  }
  if (response.status === 204) return null;
  let payload;
  try { payload = await response.json(); }
  catch { throw new Error('El servicio no está disponible en este momento. Intenta nuevamente.'); }
  if (!response.ok) {
    const error = new Error(payload.message || 'No se pudo completar la solicitud.');
    error.status = response.status;
    throw error;
  }
  return payload;
}

function Brand({ compact = false }) {
  return <div className={'brand ' + (compact ? 'brand-compact' : '')}>
    <img src={base + 'grammer-logo.png'} alt="GRAMMER" width="130" height="80" />
    <span className="brand-divider" />
    <div className="brand-caption"><strong>Inventario IT</strong><span>Gestión de tecnología</span></div>
  </div>;
}
function PasswordField({ id, label, value, onChange, autoComplete, hint, minLength }) {
  const [visible, setVisible] = useState(false);
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="input-shell">
      <LockKeyhole size={18} aria-hidden="true" />
      <input id={id} type={visible ? 'text' : 'password'} required value={value}
        onChange={onChange} autoComplete={autoComplete} minLength={minLength} maxLength={128}
        placeholder={autoComplete === 'new-password' ? 'Crea una contraseña segura' : 'Ingresa tu contraseña'}
        aria-describedby={hint ? id + '-hint' : undefined} />
      <button className="visibility" type="button" onClick={() => setVisible(!visible)}
        aria-label={(visible ? 'Ocultar ' : 'Mostrar ') + label.toLowerCase()} aria-pressed={visible}>
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
    {hint && <p id={id + '-hint'} className="field-hint">{hint}</p>}
  </div>;
}
function DeviceIllustration() {
  return <div className="device-art" aria-hidden="true">
    <svg viewBox="0 0 560 300" fill="none">
      <defs>
        <linearGradient id="screen" x1="146" y1="60" x2="420" y2="240" gradientUnits="userSpaceOnUse">
          <stop stopColor="#2477ad" /><stop offset="1" stopColor="#073d6c" />
        </linearGradient>
        <linearGradient id="metal" x1="110" y1="250" x2="400" y2="280" gradientUnits="userSpaceOnUse">
          <stop stopColor="#d8edfc" /><stop offset="1" stopColor="#8db9d9" />
        </linearGradient>
      </defs>
      <ellipse cx="290" cy="271" rx="218" ry="18" fill="#002b50" opacity=".24" />
      <path d="M66 120H112M66 120V208H109M448 112H491V185H464" stroke="#7dbce5" strokeDasharray="4 6" opacity=".5" />
      <circle cx="66" cy="120" r="4" fill="#a9d6f4" /><circle cx="491" cy="185" r="4" fill="#a9d6f4" />
      <rect x="125" y="56" width="294" height="184" rx="12" fill="#d1e8f8" />
      <rect x="133" y="64" width="278" height="168" rx="6" fill="url(#screen)" />
      <path d="M109 240H434L464 258C466 263 460 267 450 267H91C82 267 78 263 82 258L109 240Z" fill="url(#metal)" />
      <path d="M228 241H318L311 250H235L228 241Z" fill="#7fa9c7" />
      <rect x="153" y="84" width="40" height="129" rx="4" fill="#fff" opacity=".08" />
      <rect x="164" y="98" width="18" height="3" rx="1.5" fill="#badcf3" />
      <rect x="164" y="113" width="18" height="3" rx="1.5" fill="#badcf3" opacity=".5" />
      <rect x="164" y="128" width="18" height="3" rx="1.5" fill="#badcf3" opacity=".5" />
      <rect x="211" y="88" width="90" height="5" rx="2.5" fill="#fff" opacity=".9" />
      <rect x="211" y="101" width="138" height="3" rx="1.5" fill="#badcf3" opacity=".5" />
      <rect x="211" y="120" width="52" height="40" rx="5" fill="#fff" opacity=".13" />
      <rect x="274" y="120" width="52" height="40" rx="5" fill="#fff" opacity=".13" />
      <rect x="337" y="120" width="52" height="40" rx="5" fill="#fff" opacity=".13" />
      <path d="M222 140L231 146L249 132M285 140L294 146L312 132M348 140L357 146L375 132" stroke="#b9e4ff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="211" y="175" width="178" height="5" rx="2.5" fill="#fff" opacity=".13" />
      <rect x="211" y="190" width="146" height="5" rx="2.5" fill="#fff" opacity=".13" />
      <rect x="392" y="139" width="70" height="122" rx="12" fill="#e0effa" transform="rotate(7 392 139)" />
      <rect x="398" y="146" width="58" height="108" rx="8" fill="#0b426c" transform="rotate(7 398 146)" />
      <path d="M418 153L434 155" stroke="#accde3" strokeWidth="3" strokeLinecap="round" />
      <circle cx="422" cy="200" r="15" fill="#fff" opacity=".12" />
      <path d="M414 199L420 205L430 194" stroke="#c9edff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="73" y="169" width="102" height="62" rx="10" fill="#fff" />
      <circle cx="98" cy="191" r="10" fill="#e8f5fe" />
      <path d="M94 191L97 194L102 188" stroke="#00558c" strokeWidth="2" strokeLinecap="round" />
      <path d="M116 188H158M116 196H146M88 214H158" stroke="#a8c4d8" strokeWidth="3" strokeLinecap="round" />
    </svg>
  </div>;
}
function Login({ onLogin, notice }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try { onLogin(await api('/auth/login', { method: 'POST', body: { username, password } })); }
    catch (failure) { setError(failure.message); setPassword(''); }
    finally { setBusy(false); }
  }
  return <div className="page">
    <header className="topbar"><div className="topbar-inner"><Brand />
      <span className="internal-label"><span className="small-dot" /> Portal interno</span>
    </div></header>
    <main className="login-layout">
      <section className="hero">
        <div className="hero-topline"><span className="hero-line" /> CONTROL DE ACTIVOS</div>
        <h1>Todo tu inventario.<br /><span>En un solo lugar.</span></h1>
        <p className="hero-copy">Un espacio para organizar los equipos que mantienen a nuestro equipo en movimiento.</p>
        <DeviceIllustration />
        <div className="asset-types">
          {[['Laptops', Laptop], ['PC', Monitor], ['Teléfonos', Smartphone], ['Otros', Boxes]].map(([label, Icon]) =>
            <div key={label}><Icon size={19} strokeWidth={1.6} /><span>{label}</span></div>)}
        </div>
        <div className="hero-bottom"><span>TECNOLOGÍA QUE NOS CONECTA</span><span>GRAMMER IT <ArrowUpRight size={13} /></span></div>
      </section>
      <section className="login-panel" aria-labelledby="login-title">
        <div className="login-heading-icon"><LockKeyhole size={24} strokeWidth={1.7} /></div>
        <p className="eyebrow">TU ESPACIO DE TRABAJO</p>
        <h2 id="login-title">Bienvenido de nuevo</h2>
        <p className="intro">Ingresa con tu cuenta para continuar.</p>
        {notice && <div className="message success" role="status"><CircleCheck size={18} /><span>{notice}</span></div>}
        <form onSubmit={submit} className="login-form">
          <div className="field">
            <label htmlFor="username">Usuario</label>
            <div className="input-shell"><UserRound size={18} aria-hidden="true" />
              <input id="username" name="username" value={username} onChange={e => setUsername(e.target.value)}
                autoComplete="username" autoCapitalize="none" spellCheck="false" placeholder="Tu nombre de usuario"
                required maxLength={64} />
            </div>
          </div>
          <PasswordField id="password" label="Contraseña" value={password}
            onChange={e => setPassword(e.target.value)} autoComplete="current-password" />
          {error && <div className="message error" role="alert">{error}</div>}
          <button className="primary-button" type="submit" disabled={busy}>
            <span>{busy ? 'Ingresando…' : 'Iniciar sesión'}</span>
            {busy ? <span className="spinner" /> : <ArrowRight size={19} />}
          </button>
        </form>
        <details className="help">
          <summary>¿Necesitas ayuda para ingresar?</summary>
          <p>Contacta al administrador de IT para solicitar tu cuenta o recuperar el acceso. Nunca compartas tu contraseña.</p>
        </details>
        <div className="access-note"><ShieldCheck size={19} /><p>Acceso exclusivo para personal autorizado.<br /><span>Protegemos tu información y la de nuestro equipo.</span></p></div>
      </section>
    </main>
    <footer className="footer"><span>© {new Date().getFullYear()} GRAMMER · Inventario IT</span><span>Organización. Trazabilidad. Control.</span></footer>
  </div>;
}
function Account({ session, onEnd }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [logoutBusy, setLogoutBusy] = useState(false);
  const roles = { ADMIN: 'Administrador', TECNICO: 'Técnico de inventario', LECTOR: 'Solo lectura' };
  async function logout() {
    setLogoutBusy(true); setError('');
    try { await api('/auth/logout', { method: 'POST', body: {}, csrf: session.csrfToken }); onEnd('Cerraste tu sesión correctamente.'); }
    catch (failure) { if (failure.status === 401) onEnd('Tu sesión terminó.'); else setError(failure.message); }
    finally { setLogoutBusy(false); }
  }
  async function changePassword(event) {
    event.preventDefault(); setError('');
    if (newPassword !== confirmation) { setError('Las contraseñas nuevas no coinciden.'); return; }
    setBusy(true);
    try {
      const result = await api('/auth/password', { method: 'POST', csrf: session.csrfToken, body: { currentPassword, newPassword } });
      onEnd(result.message);
    } catch (failure) {
      if (failure.status === 401) onEnd('Tu sesión terminó. Inicia sesión nuevamente.');
      else setError(failure.message);
    } finally { setBusy(false); }
  }
  return <div className="page">
    <header className="topbar"><div className="topbar-inner"><Brand compact />
      <button className="secondary-button" onClick={logout} disabled={logoutBusy || busy}><LogOut size={17} />{logoutBusy ? 'Cerrando…' : 'Cerrar sesión'}</button>
    </div></header>
    <main className="account-layout">
      <div className="account-title"><p className="eyebrow">MI CUENTA</p><h1>Hola, {session.user.nombre_usuario}.</h1><p>Administra tu acceso al inventario IT.</p></div>
      <div className="account-grid">
        <section className="profile-card">
          <div className="avatar"><UserRound size={32} /></div>
          <h2>{session.user.nombre_usuario}</h2>
          <div className="role-tags">{session.user.roles.map(role => <span key={role}>{roles[role] || role}</span>)}</div>
          <div className="profile-divider" />
          <div className="profile-status"><CircleCheck size={19} /><span>Sesión activa</span></div>
          <p className="muted">Tu sesión se cierra después de 30 minutos sin actividad o al cumplir 8 horas.</p>
          <div className="security-tip"><ShieldCheck size={24} /><h3>Tu acceso es personal</h3><p>Usa una contraseña única y cierra tu sesión al terminar en un equipo compartido.</p></div>
        </section>
        <section className="password-card" aria-labelledby="security-title">
          <div className="section-title"><div className="login-heading-icon"><KeyRound size={23} /></div><div><h2 id="security-title">Seguridad de la cuenta</h2><p>Actualiza tu contraseña cuando lo necesites.</p></div></div>
          <form onSubmit={changePassword}>
            <PasswordField id="current-password" label="Contraseña actual" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} autoComplete="current-password" />
            <PasswordField id="new-password" label="Nueva contraseña" value={newPassword} onChange={e => setNewPassword(e.target.value)} autoComplete="new-password" minLength={15} hint="Entre 15 y 128 caracteres. Puedes usar una frase que recuerdes." />
            <PasswordField id="confirm-password" label="Confirmar nueva contraseña" value={confirmation} onChange={e => setConfirmation(e.target.value)} autoComplete="new-password" minLength={15} />
            {error && <div className="message error" role="alert">{error}</div>}
            <p className="field-hint">Al cambiarla, se cerrarán todas tus sesiones abiertas.</p>
            <button className="primary-button" disabled={busy || logoutBusy}><span>{busy ? 'Actualizando…' : 'Actualizar contraseña'}</span>{busy ? <span className="spinner" /> : <ArrowRight size={18} />}</button>
          </form>
        </section>
      </div>
    </main>
    <footer className="footer"><span>© {new Date().getFullYear()} GRAMMER · Inventario IT</span><span>Tu tecnología, bajo control.</span></footer>
  </div>;
}
function App() {
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    api('/auth/me').then(result => { if (active) setSession(result); })
      .catch(() => {}).finally(() => { if (active) setBooting(false); });
    return () => { active = false; };
  }, []);
  if (booting) return <div className="boot" role="status"><img src={base + 'grammer-logo.png'} alt="GRAMMER" /><span>Preparando tu espacio…</span></div>;
  return session ? <Account session={session} onEnd={message => { setSession(null); setNotice(message); }} />
    : <Login notice={notice} onLogin={result => { setSession(result); setNotice(''); }} />;
}
createRoot(document.getElementById('root')).render(<App />);
