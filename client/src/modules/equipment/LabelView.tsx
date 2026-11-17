import { base } from '../../shared/api';
import { parseLabelQr } from '../../shared/labelQr';
import { Brand } from '../../shared/UI';
import { ThemeToggle } from '../../shared/ThemeToggle';

export function LabelView({ hash }: { hash: string }) {
  const label = parseLabelQr(hash);
  return (
    <div className="page">
      <header className="topbar">
        <div className="topbar-inner"><Brand /><ThemeToggle /></div>
      </header>
      <main className="label-view">
        <h1>Datos de la etiqueta</h1>
        {label ? (
          <>
            <dl>
              <div><dt>Id del equipo</dt><dd>{label.id}</dd></div>
              {label.unlock && (
                <>
                  <div><dt>Usuario de desbloqueo</dt><dd>{label.unlock.username}</dd></div>
                  <div><dt>Contraseña de desbloqueo</dt><dd>{label.unlock.password}</dd></div>
                </>
              )}
            </dl>
            <p className="field-hint">Datos incluidos al imprimir esta etiqueta.</p>
          </>
        ) : (
          <p className="message error" role="alert">El enlace de la etiqueta está incompleto o dañado. Vuelve a escanear el QR.</p>
        )}
        <a className="primary-button" href={base + '#home'}>Abrir inventario</a>
      </main>
    </div>
  );
}
