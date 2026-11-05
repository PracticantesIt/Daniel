import { useState } from 'react';
import type { ChangeEvent } from 'react';
import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { base } from './api';

export function Brand() {
  return <div className="brand"><img src={base + 'grammer-logo.png'} alt="GRAMMER" width="130" height="80" />
    <span className="brand-divider" /><div className="brand-caption"><strong>Inventario IT</strong><span>Gestión de tecnología</span></div></div>;
}
interface PasswordProps {
  id: string; label: string; value: string; onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  autoComplete: 'current-password' | 'new-password'; minLength?: number;
}
export function PasswordField({ id, label, value, onChange, autoComplete, minLength }: PasswordProps) {
  const [visible, setVisible] = useState(false);
  return <div className="field"><label htmlFor={id}>{label}</label><div className="input-shell">
    <LockKeyhole size={18} aria-hidden="true" /><input id={id} type={visible ? 'text' : 'password'} required value={value}
      onChange={onChange} autoComplete={autoComplete} minLength={minLength} maxLength={128} placeholder="Ingresa la contraseña" />
    <button className="visibility" type="button" onClick={() => setVisible(!visible)}
      aria-label={(visible ? 'Ocultar ' : 'Mostrar ') + label.toLowerCase()} aria-pressed={visible}>
      {visible ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></div>;
}
