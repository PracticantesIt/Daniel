export type EntityId = string & { readonly __entityId: unique symbol };
export type Role = 'ADMIN' | 'TECNICO' | 'LECTOR';
export interface User {
  id: EntityId;
  nombre_usuario: string;
  roles: Role[];
}
export interface Session {
  user: User;
  csrfToken: string;
}
export interface Admin {
  id: EntityId;
  username: string;
  email: string | null;
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  version: string;
}
export interface AdminPage {
  items: Admin[];
  total: number;
  page: number;
  pageSize: number;
}
export type AdminState = 'all' | 'active' | 'inactive';
export interface AdminFields {
  username: string;
  email: string | null;
  active: boolean;
}
export interface CreateAdmin extends AdminFields {
  password: string;
}
export interface UpdateAdmin extends AdminFields {
  version: string;
}

export function invalid(): never {
  throw new Error('La respuesta del servidor no es válida. Recarga la página.');
}
export function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}
export function text(value: unknown): string {
  return typeof value === 'string' ? value : invalid();
}
export function nullableText(value: unknown): string | null {
  return value === null ? null : text(value);
}
export function integer(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : invalid();
}
export function entityId(value: unknown): EntityId {
  const id = text(value);
  if (!/^[1-9][0-9]{0,19}$/.test(id) || (id.length === 20 && id > '18446744073709551615')) return invalid();
  return id as EntityId;
}
export function parseSession(value: unknown): Session {
  const data = object(value);
  const user = object(data.user);
  if (
    !Array.isArray(user.roles) ||
    !user.roles.every((role: unknown) => role === 'ADMIN' || role === 'TECNICO' || role === 'LECTOR')
  )
    return invalid();
  return {
    user: { id: entityId(user.id), nombre_usuario: text(user.nombre_usuario), roles: user.roles as Role[] },
    csrfToken: text(data.csrfToken),
  };
}
export function parseAdmin(value: unknown): Admin {
  const data = object(value);
  if (typeof data.active !== 'boolean') return invalid();
  return {
    id: entityId(data.id),
    username: text(data.username),
    email: nullableText(data.email),
    active: data.active,
    createdAt: text(data.createdAt),
    lastLoginAt: nullableText(data.lastLoginAt),
    version: text(data.version),
  };
}
export function parseAdminPage(value: unknown): AdminPage {
  const data = object(value);
  if (!Array.isArray(data.items)) return invalid();
  const page = integer(data.page);
  const pageSize = integer(data.pageSize);
  if (page < 1 || pageSize < 1) return invalid();
  return { items: data.items.map(parseAdmin), total: integer(data.total), page, pageSize };
}
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'No se pudo completar la solicitud.';
}

export type DeviceType = 'LAPTOP' | 'PC' | 'TELEFONO' | 'OTRO';
export interface CatalogOption {
  id: EntityId;
  name: string;
  code: string | null;
  active: boolean;
  version: string;
}
export interface CatalogModel {
  id: EntityId;
  name: string;
  brandId: EntityId;
  brand: string;
  type: DeviceType;
  active: boolean;
  version: string;
}
export interface Catalogs {
  models: CatalogModel[];
  brands: CatalogOption[];
  areas: CatalogOption[];
  locations: CatalogOption[];
}
function parseCatalogModel(value: unknown): CatalogModel {
  const row = object(value);
  if (
    typeof row.active !== 'boolean' ||
    (row.type !== 'LAPTOP' && row.type !== 'PC' && row.type !== 'TELEFONO' && row.type !== 'OTRO')
  )
    return invalid();
  return {
    id: entityId(row.id),
    name: text(row.name),
    brandId: entityId(row.brandId),
    brand: text(row.brand),
    type: row.type,
    active: row.active,
    version: text(row.version),
  };
}
export function parseModelCreated(value: unknown): { model: CatalogModel; created: boolean } {
  const data = object(value);
  if (typeof data.created !== 'boolean') return invalid();
  return { model: parseCatalogModel(data.model), created: data.created };
}
export function parseCatalogs(value: unknown): Catalogs {
  const data = object(value);
  function options(value: unknown): CatalogOption[] {
    if (!Array.isArray(value)) return invalid();
    return value.map((item) => {
      const row = object(item);
      if (typeof row.active !== 'boolean') return invalid();
      return {
        id: entityId(row.id),
        name: text(row.name),
        code: nullableText(row.code),
        active: row.active,
        version: text(row.version),
      };
    });
  }
  if (!Array.isArray(data.models)) return invalid();
  const models = data.models.map(parseCatalogModel);
  return {
    models,
    brands: options(data.brands),
    areas: options(data.areas),
    locations: options(data.locations),
  };
}
export function parseOptionCreated(value: unknown): { option: CatalogOption; created: boolean } {
  const row = object(value);
  const option = object(row.option);
  if (typeof row.created !== 'boolean' || typeof option.active !== 'boolean') return invalid();
  return {
    created: row.created,
    option: {
      id: entityId(option.id),
      name: text(option.name),
      code: nullableText(option.code),
      active: option.active,
      version: text(option.version),
    },
  };
}
