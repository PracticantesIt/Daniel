import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Plus, Search, RefreshCw, Pencil, ShieldCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { ApiError } from '../../shared/api';
import { errorMessage } from '../../shared/types';
import type { Admin, AdminPage, AdminState, Session } from '../../shared/types';
import { listAdmins } from './api';
import { AdminEditor } from './AdminEditor';

interface Props { session: Session; onExpired: () => void; onAccountUpdated: (admin: Admin) => void }
function lastAccess(value: string | null): string {
  if (!value) return 'Sin accesos';
  const date = new Date(value.replace(' ', 'T') + 'Z');
  return Number.isNaN(date.valueOf()) ? '—' : date.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
}
export function AdminsPage({ session, onExpired, onAccountUpdated }: Props) {
  const [data, setData] = useState<AdminPage | null>(null);
  const [search, setSearch] = useState(''); const [query, setQuery] = useState('');
  const [state, setState] = useState<AdminState>('all'); const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0); const [loading, setLoading] = useState(true);
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [editor, setEditor] = useState<{ admin: Admin | null } | null>(null);
  useEffect(() => {
    const next = search.trim();
    if (next === query) return;
    const timer = window.setTimeout(() => { setPage(1); setQuery(next); }, 300);
    return () => window.clearTimeout(timer);
  }, [search, query]);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    listAdmins(query, state, page, controller.signal).then(result => { if (controller.signal.aborted) return; const lastPage = Math.max(1, Math.ceil(result.total / result.pageSize)); if (page > lastPage) setPage(lastPage); else setData(result); })
      .catch((failure: unknown) => { if (controller.signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 401) onExpired(); else { setError(errorMessage(failure)); setData(null); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, state, page, revision, onExpired]);
  function searchAdmins(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setPage(1); setQuery(search.trim()); setRevision(value => value + 1); }
  function saved(admin: Admin) { setEditor(null); setNotice('Administrador guardado correctamente.'); onAccountUpdated(admin); setRevision(value => value + 1); }
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return <section className="module-page" aria-labelledby="admins-title">
    <header className="module-heading"><div><p className="eyebrow">ADMINISTRACIÓN</p><h1 id="admins-title">Admins</h1><p>Gestiona las cuentas con acceso administrativo.</p></div>
      <button className="primary-button action-button" onClick={() => { setNotice(''); setEditor({ admin: null }); }}><Plus size={18} />Agregar administrador</button></header>
    {notice && <div className="message success" role="status">{notice}</div>}
    <div className="data-panel">
      <div className="list-toolbar"><form className="search-form" onSubmit={searchAdmins}><label className="search-input"><Search size={18} /><input type="search" aria-label="Buscar administradores" placeholder="Buscar por usuario o correo" title="Los resultados se actualizan mientras escribes" value={search} onChange={event => setSearch(event.target.value)} maxLength={64} /></label><button className="secondary-button" type="submit">Buscar</button></form>
        <label className="state-filter"><span>Estado</span><select value={state} onChange={event => { const value = event.target.value; if (value === 'all' || value === 'active' || value === 'inactive') { setState(value); setPage(1); } }}><option value="all">Todos</option><option value="active">Activos</option><option value="inactive">Inactivos</option></select></label>
        <button className="icon-button" onClick={() => setRevision(value => value + 1)} disabled={loading} aria-label="Recargar administradores"><RefreshCw size={18} /></button></div>
      {error && <div className="message error table-error" role="alert">{error}</div>}
      <div className="table-scroll" aria-busy={loading}><table className="data-table stacked-table"><caption className="sr-only">Usuarios administradores</caption><thead><tr><th>Usuario</th><th>Correo</th><th>Estado</th><th>Último acceso</th><th><span className="sr-only">Acciones</span></th></tr></thead>
        <tbody>{loading ? <tr><td colSpan={5}><div className="table-empty" role="status">Cargando administradores…</div></td></tr> : data?.items.length ? data.items.map(admin => <tr key={admin.id}>
          <td><div className="table-user"><span className="user-icon"><ShieldCheck size={17} /></span><strong>{admin.username}</strong>{admin.id === session.user.id && <span className="you-label">Tú</span>}</div></td>
          <td data-label="Correo">{admin.email || <span className="muted-value">Sin correo</span>}</td><td data-label="Estado"><span className={'status-pill ' + (admin.active ? 'active' : 'inactive')}>{admin.active ? 'Activo' : 'Inactivo'}</span></td>
          <td className="date-cell" data-label="Último acceso">{lastAccess(admin.lastLoginAt)}</td><td data-column="actions"><button className="edit-button" onClick={() => { setNotice(''); setEditor({ admin }); }} aria-label={'Editar ' + admin.username}><Pencil size={15} />Editar</button></td>
        </tr>) : !error && <tr><td colSpan={5}><div className="table-empty"><ShieldCheck size={28} /><strong>No se encontraron administradores</strong><span>Prueba otra búsqueda o agrega una cuenta.</span></div></td></tr>}</tbody></table></div>
      <div className="list-footer"><span>{data ? `${data.total} administrador${data.total === 1 ? '' : 'es'}` : '—'}</span><div className="pagination"><button className="icon-button" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)} aria-label="Página anterior"><ChevronLeft size={17} /></button><span>Página {page} de {pages}</span><button className="icon-button" disabled={loading || page >= pages} onClick={() => setPage(value => value + 1)} aria-label="Página siguiente"><ChevronRight size={17} /></button></div></div>
    </div>
    <p className="module-note">Desactiva las cuentas que ya no necesiten acceso. Sus registros de actividad se conservarán.</p>
    {editor && <AdminEditor admin={editor.admin} session={session} onClose={() => setEditor(null)} onSaved={saved} onExpired={onExpired} />}
  </section>;
}
