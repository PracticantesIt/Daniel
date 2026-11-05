import { api } from '../../shared/api';
import { parseAdmin, parseAdminPage } from '../../shared/types';
import type { AdminState, CreateAdmin, EntityId, UpdateAdmin } from '../../shared/types';

export async function listAdmins(q: string, state: AdminState, page: number, signal: AbortSignal) {
  const query = new URLSearchParams({ q, state, page: String(page) });
  return parseAdminPage(await api('/admins?' + query, { signal }));
}
export async function createAdmin(input: CreateAdmin, csrf: string) { return parseAdmin(await api('/admins', { method: 'POST', body: input, csrf })); }
export async function updateAdmin(id: EntityId, input: UpdateAdmin, csrf: string) { return parseAdmin(await api('/admins/' + id, { method: 'PATCH', body: input, csrf })); }
