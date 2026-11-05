import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { X, ShieldCheck } from 'lucide-react';
import { PasswordField } from '../../shared/UI';
import { ApiError } from '../../shared/api';
import { errorMessage } from '../../shared/types';
import type { Admin, Session } from '../../shared/types';
import { createAdmin, updateAdmin } from './api';

interface Props { admin: Admin | null; session: Session; onClose: () => void; onSaved: (admin: Admin) => void; onExpired: () => void }
export function AdminEditor({ admin, session, onClose, onSaved, onExpired }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [username, setUsername] = useState(admin?.username ?? '');
  const [email, setEmail] = useState(admin?.email ?? '');
  const [active, setActive] = useState(admin?.active ?? true);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const ownAccount = admin?.id === session.user.id;
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (saving) return; setError('');
    if (!admin && password !== confirmation) { setError('Las contraseñas no coinciden.'); return; }
    setSaving(true);
    try {
      const fields = { username: username.trim(), email: email.trim() || null, active };
      const result = admin ? await updateAdmin(admin.id, { ...fields, version: admin.version }, session.csrfToken)
        : await createAdmin({ ...fields, password }, session.csrfToken);
      setPassword(''); setConfirmation(''); onSaved(result);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setSaving(false); }
  }
  return <dialog ref={dialog} className="admin-dialog" aria-labelledby="admin-editor-title" onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
    <div className="dialog-heading"><div className="dialog-icon"><ShieldCheck size={23} /></div>
      <div><h2 id="admin-editor-title">{admin ? 'Editar administrador' : 'Agregar administrador'}</h2><p>Acceso administrativo al inventario.</p></div>
      <button type="button" className="icon-button" onClick={onClose} disabled={saving} aria-label="Cerrar formulario"><X size={20} /></button></div>
    <form onSubmit={save}>
      <fieldset disabled={saving}>
        <div className="field"><label htmlFor="admin-username">Usuario</label><input className="form-input" id="admin-username" value={username} onChange={event => setUsername(event.target.value)} required maxLength={64} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          <p className="field-hint">Letras, números, puntos, guiones y guiones bajos.</p></div>
        <div className="field"><label htmlFor="admin-email">Correo <span className="optional-label">(opcional)</span></label><input className="form-input" id="admin-email" type="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} autoComplete="off" /></div>
        {!admin && <><PasswordField id="admin-password" label="Contraseña" value={password} onChange={event => setPassword(event.target.value)} autoComplete="new-password" minLength={8} />
          <p className="field-hint">Mínimo 8 caracteres.</p><PasswordField id="admin-confirm" label="Confirmar contraseña" value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="new-password" minLength={8} /></>}
        <label className="checkbox-field"><input type="checkbox" checked={active} disabled={ownAccount} onChange={event => setActive(event.target.checked)} />Cuenta activa</label>
        <p className="field-hint">{ownAccount ? 'Tu cuenta debe permanecer activa.' : active ? 'Podrá iniciar sesión y gestionar el sistema.' : 'No podrá iniciar sesión. Sus sesiones abiertas se cerrarán al guardar.'}</p>
      </fieldset>
      {error && <div className="message error" role="alert">{error}</div>}
      <div className="dialog-actions"><button type="button" className="secondary-button" disabled={saving} onClick={onClose}>Cancelar</button>
        <button className="primary-button" disabled={saving}>{saving ? 'Guardando…' : admin ? 'Guardar cambios' : 'Crear administrador'}</button></div>
    </form>
  </dialog>;
}
