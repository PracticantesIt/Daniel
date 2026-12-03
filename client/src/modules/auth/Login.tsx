import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, LockKeyhole, UserRound, ShieldCheck, Laptop, Monitor, Smartphone, Boxes, CircleCheck, ArrowUpRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { api, ApiError, currentSession } from '../../shared/api';
import { errorMessage } from '../../shared/types';
import type { Session } from '../../shared/types';
import { Brand, PasswordField } from '../../shared/UI';
import { ThemeToggle } from '../../shared/ThemeToggle';
import { DatabaseSelector } from '../../shared/DatabaseSelector';
import { inventoryBaseLabel } from '../../shared/inventoryDatabase';
import { DeviceIllustration } from './DeviceIllustration';
const deviceTypes: ReadonlyArray<readonly [string, LucideIcon]> = [['Laptops', Laptop], ['PC', Monitor], ['Teléfonos', Smartphone], ['Otros', Boxes]];

export function Login({ onLogin, notice }: { onLogin: (session: Session) => void; notice: string }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      await api('/auth/login', { method: 'POST', body: { username, password } });
      try {
        onLogin(await currentSession());
      } catch (failure: unknown) {
        if (failure instanceof ApiError && failure.status === 401) {
          throw new Error('No se pudo confirmar la sesión en este navegador. Revisa las cookies del sitio y vuelve a ingresar.');
        }
        throw failure;
      }
    } catch (failure: unknown) { setError(errorMessage(failure)); setPassword(''); }
    finally { setBusy(false); }
  }
  return <div className="page">
    <header className="topbar"><div className="topbar-inner"><Brand />
      <div className="topbar-actions"><DatabaseSelector /><ThemeToggle /></div>
    </div></header>
    <main className="login-layout">
      <section className="hero">
        <div className="hero-topline"><span className="hero-line" /> CONTROL DE ACTIVOS</div>
        <h1>Todo tu inventario.<br /><span>En un solo lugar.</span></h1>
        <p className="hero-copy">Un espacio para organizar los equipos que mantienen a nuestro equipo en movimiento.</p>
        <DeviceIllustration />
        <div className="asset-types">
          {deviceTypes.map(([label, Icon]) =>
            <div key={label}><Icon size={19} strokeWidth={1.6} /><span>{label}</span></div>)}
        </div>
        <div className="hero-bottom"><span>TECNOLOGÍA QUE NOS CONECTA</span><span>GRAMMER IT <ArrowUpRight size={13} /></span></div>
      </section>
      <section className="login-panel" aria-labelledby="login-title">
        <div className="login-heading-icon"><LockKeyhole size={24} strokeWidth={1.7} /></div>
        <p className="eyebrow">TU ESPACIO DE TRABAJO</p>
        <h2 id="login-title">Bienvenido de nuevo</h2>
        <p className="intro">Ingresa con tu cuenta de {inventoryBaseLabel}.</p>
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
