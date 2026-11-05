export type EntityId = string & { readonly __entityId: unique symbol };
export type Role = 'ADMIN' | 'TECNICO' | 'LECTOR';
export interface User { id: EntityId; nombre_usuario: string; roles: Role[] }
export interface Session { user: User; csrfToken: string }
export interface Admin {
  id: EntityId; username: string; email: string | null; active: boolean;
  createdAt: string; lastLoginAt: string | null; version: string;
}
export interface AdminPage { items: Admin[]; total: number; page: number; pageSize: number }
export type AdminState = 'all' | 'active' | 'inactive';
export interface AdminFields { username: string; email: string | null; active: boolean }
export interface CreateAdmin extends AdminFields { password: string }
export interface UpdateAdmin extends AdminFields { version: string }

function invalid(): never { throw new Error('La respuesta del servidor no es válida. Recarga la página.'); }
function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}
function text(value: unknown): string { return typeof value === 'string' ? value : invalid(); }
function nullableText(value: unknown): string | null { return value === null ? null : text(value); }
function integer(value: unknown): number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : invalid(); }
export function entityId(value: unknown): EntityId {
  const id = text(value);
  if (!/^[1-9][0-9]{0,19}$/.test(id) || (id.length === 20 && id > '18446744073709551615')) return invalid();
  return id as EntityId;
}
export function parseSession(value: unknown): Session {
  const data = object(value); const user = object(data.user);
  if (!Array.isArray(user.roles) || !user.roles.every((role: unknown) => role === 'ADMIN' || role === 'TECNICO' || role === 'LECTOR')) return invalid();
  return { user: { id: entityId(user.id), nombre_usuario: text(user.nombre_usuario), roles: user.roles as Role[] }, csrfToken: text(data.csrfToken) };
}
export function parseAdmin(value: unknown): Admin {
  const data = object(value);
  if (typeof data.active !== 'boolean') return invalid();
  return { id: entityId(data.id), username: text(data.username), email: nullableText(data.email), active: data.active,
    createdAt: text(data.createdAt), lastLoginAt: nullableText(data.lastLoginAt), version: text(data.version) };
}
export function parseAdminPage(value: unknown): AdminPage {
  const data = object(value); if (!Array.isArray(data.items)) return invalid();
  const page = integer(data.page); const pageSize = integer(data.pageSize);
  if (page < 1 || pageSize < 1) return invalid();
  return { items: data.items.map(parseAdmin), total: integer(data.total), page, pageSize };
}
export function errorMessage(error: unknown): string { return error instanceof Error ? error.message : 'No se pudo completar la solicitud.'; }
