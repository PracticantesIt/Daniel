import { entityId, integer, invalid, nullableText, object, parseCatalogs, text } from './types';
import type { Catalogs, DeviceType, EntityId } from './types';

export const typeLabels: Record<DeviceType, string> = {
  LAPTOP: 'Laptops',
  PC: 'PCs',
  TELEFONO: 'Teléfonos',
  OTRO: 'Otros dispositivos',
};
export const canEdit = (roles: readonly string[]): boolean =>
  roles.some((role) => role === 'ADMIN' || role === 'TECNICO');
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
function array<T>(value: unknown, parse: (value: unknown) => T): T[] {
  if (!Array.isArray(value)) return invalid();
  return value.map(parse);
}
export function parsePage<T>(value: unknown, parse: (value: unknown) => T): Page<T> {
  const r = object(value);
  const page = integer(r.page);
  const pageSize = integer(r.pageSize);
  if (page < 1 || pageSize < 1) return invalid();
  return { items: array(r.items, parse), total: integer(r.total), page, pageSize };
}
function nullableId(value: unknown): EntityId | null {
  return value === null ? null : entityId(value);
}
export function deviceType(value: unknown): DeviceType {
  return value === 'LAPTOP' || value === 'PC' || value === 'TELEFONO' || value === 'OTRO' ? value : invalid();
}
export interface EquipmentImei {
  value: string;
  slot: number;
}
export interface LinkedEquipment {
  id: EntityId;
  code: string;
  model: string;
  serial?: string | null;
}
export interface EquipmentResponsible {
  assignmentId: EntityId;
  id: EntityId;
  name: string;
  type?: string;
  payroll?: string;
}
export function parseEquipmentResponsibles(value: unknown): EquipmentResponsible[] {
  return array(value, (entry) => {
    const row = object(entry);
    return { assignmentId: entityId(row.assignmentId), id: entityId(row.id), name: text(row.name),
      ...(row.type == null ? {} : { type: text(row.type) }),
      ...(row.payroll == null ? {} : { payroll: text(row.payroll) }) };
  });
}
export interface EquipmentRecord {
  id: EntityId;
  code: string;
  serial: string | null;
  type: DeviceType;
  modelId: EntityId;
  model: string;
  brand: string;
  stateId: EntityId;
  stateCode: string;
  stateName: string;
  hostname: string | null;
  description: string | null;
  notes: string | null;
  reportedAccessories: string | null;
  responsibleId: EntityId | null;
  responsible: string | null;
  responsibles?: EquipmentResponsible[];
  warehouseReturnerId: EntityId | null;
  warehouseReturner: string | null;
  areaId: EntityId | null;
  area: string | null;
  locationId: EntityId | null;
  location: string | null;
  imeis: EquipmentImei[];
  line: string | null;
  parentId: EntityId | null;
  parentCode: string | null;
  components: LinkedEquipment[];
  createdAt: string;
  purchaseDate?: string | null;
  version: string;
}
export const equipmentStatusChoices = [
  { code: 'OPERATIVO', label: 'Asignar' },
  { code: 'ALMACEN', label: 'Almacén' },
  { code: 'MANTENIMIENTO', label: 'Mantenimiento' },
];

export function equipmentStatusCode(type: DeviceType, code: string): string {
  switch (code) {
    case 'LEGADO_0': return type === 'OTRO' ? 'BAJA' : 'ALMACEN';
    case 'LEGADO_1': return 'OPERATIVO';
    case 'LEGADO_2': return 'MANTENIMIENTO';
    case 'LEGADO_3': return 'BAJA';
    default: return code;
  }
}

export function equipmentStatusLabel(record: EquipmentRecord): string {
  const code = equipmentStatusCode(record.type, record.stateCode);
  if (code === 'OPERATIVO') return record.responsibleId ? 'Asignado' : 'Sin asignar';
  if (code === 'BAJA') return 'Baja';
  return equipmentStatusChoices.find((choice) => choice.code === code)?.label ?? record.stateName;
}

export function equipmentAvailable(record: EquipmentRecord): boolean {
  return !record.responsibleId && !record.responsibles?.length
    && ['OPERATIVO','ALMACEN','LEGADO_1'].includes(record.stateCode);
}

function linked(value: unknown): LinkedEquipment {
  const r = object(value);
  return { id: entityId(r.id), code: text(r.code), model: text(r.model), serial: nullableText(r.serial ?? null) };
}
export function parseEquipment(value: unknown): EquipmentRecord {
  const r = object(value);
  return {
    id: entityId(r.id),
    code: text(r.code),
    serial: nullableText(r.serial),
    type: deviceType(r.type),
    modelId: entityId(r.modelId),
    model: text(r.model),
    brand: text(r.brand),
    stateId: entityId(r.stateId),
    stateCode: text(r.stateCode),
    stateName: text(r.stateName),
    hostname: nullableText(r.hostname),
    description: nullableText(r.description),
    notes: nullableText(r.notes),
    reportedAccessories: nullableText(r.reportedAccessories ?? null),
    responsibleId: nullableId(r.responsibleId),
    responsible: nullableText(r.responsible),
    responsibles: parseEquipmentResponsibles(r.responsibles ?? []),
    warehouseReturnerId: nullableId(r.warehouseReturnerId ?? null),
    warehouseReturner: nullableText(r.warehouseReturner ?? null),
    areaId: nullableId(r.areaId),
    area: nullableText(r.area),
    locationId: nullableId(r.locationId),
    location: nullableText(r.location),
    imeis: array(r.imeis, (value) => {
      const i = object(value);
      return { value: text(i.value), slot: integer(i.slot) };
    }),
    line: nullableText(r.line),
    parentId: nullableId(r.parentId),
    parentCode: nullableText(r.parentCode),
    components: array(r.components, linked),
    createdAt: text(r.createdAt),
    purchaseDate: nullableText(r.purchaseDate ?? null),
    version: text(r.version),
  };
}
export const parseEquipmentPage = (value: unknown): Page<EquipmentRecord> => parsePage(value, parseEquipment);
export interface StateOption {
  id: EntityId;
  code: string;
  name: string;
}
export interface ResponsibleOption {
  id: EntityId;
  name: string;
  area: string | null;
  equipment?: string | null;
  type?: string;
  payroll?: string;
}
export interface EquipmentOptions {
  catalogs: Catalogs;
  states: StateOption[];
  responsibles: ResponsibleOption[];
  parents: LinkedEquipment[];
  purchaseIntake?: boolean;
}
export function parseResponsibleOptions(value: unknown): ResponsibleOption[] {
  return array(value, (value) => {
    const s = object(value);
    return { id: entityId(s.id), name: text(s.name), area: nullableText(s.area), equipment: nullableText(s.equipment ?? null),
      ...(s.type == null ? {} : { type: text(s.type) }),
      ...(s.payroll == null ? {} : { payroll: text(s.payroll) }) };
  });
}
export function parseEquipmentOptions(value: unknown): EquipmentOptions {
  const r = object(value);
  return {
    catalogs: parseCatalogs(r.catalogs),
    states: array(r.states, (value) => {
      const s = object(value);
      return { id: entityId(s.id), code: text(s.code), name: text(s.name) };
    }),
    responsibles: parseResponsibleOptions(r.responsibles),
    parents: array(r.parents, linked),
    purchaseIntake: r.purchaseIntake === true,
  };
}
export function parseEquipmentSaved(value: unknown): {
  item: EquipmentRecord;
  created: boolean;
  reassigned: boolean;
} {
  const r = object(value);
  if (typeof r.created !== 'boolean' || typeof r.reassigned !== 'boolean') return invalid();
  return { item: parseEquipment(r.item), created: r.created, reassigned: r.reassigned };
}
export interface Dashboard {
  types: Record<DeviceType, { total: number; assigned: number; assignedReview: number; available: number; review: number; retired: number }>;
  articles: number;
  /** Cada cifra es null si el esquema que la sustenta no está aplicado. */
  attention: Record<'unsignedCustodies' | 'unsignedOverWeek' | 'licensesDue' | 'licensesExpired' | 'withoutPayroll' | 'agingEquipment' | 'openDepartures', number | null>;
}
const attentionKeys = ['unsignedCustodies', 'unsignedOverWeek', 'licensesDue', 'licensesExpired', 'withoutPayroll', 'agingEquipment', 'openDepartures'] as const;
export function parseDashboard(value: unknown): Dashboard {
  const r = object(value);
  const types = object(r.types);
  const count = (type: DeviceType) => {
    const c = object(types[type]);
    return {
      total: integer(c.total), assigned: integer(c.assigned), assignedReview: integer(c.assignedReview),
      available: integer(c.available), review: integer(c.review), retired: integer(c.retired),
    };
  };
  return {
    types: { LAPTOP: count('LAPTOP'), PC: count('PC'), TELEFONO: count('TELEFONO'), OTRO: count('OTRO') },
    articles: integer(r.articles),
    attention: Object.fromEntries(attentionKeys.map((key) => [key, object(r.attention)[key] == null ? null : integer(object(r.attention)[key])])) as Dashboard['attention'],
  };
}
export type JsonValue = null | string | number | boolean | JsonValue[] | { [key: string]: JsonValue };
function json(value: unknown): JsonValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
    return value;
  if (Array.isArray(value)) return value.map(json);
  const r = object(value);
  return Object.fromEntries(Object.entries(r).map(([key, value]) => [key, json(value)]));
}
export interface HistoryRecord {
  id: EntityId;
  equipmentId: EntityId | null;
  equipmentCode: string | null;
  equipmentModel?: string | null;
  actor: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  reason: string | null;
  occurredAt: string;
  originalDate: string | null;
}
export interface HistoryEvent extends HistoryRecord {
  before: JsonValue;
  after: JsonValue;
}
function parseHistoryRecord(value: unknown): HistoryRecord {
  const r = object(value);
  return {
    id: entityId(r.id),
    equipmentId: nullableId(r.equipmentId),
    equipmentCode: nullableText(r.equipmentCode),
    equipmentModel: nullableText(r.equipmentModel ?? null),
    actor: nullableText(r.actor),
    action: text(r.action),
    entity: text(r.entity),
    entityId: nullableText(r.entityId),
    reason: nullableText(r.reason),
    occurredAt: text(r.occurredAt),
    originalDate: nullableText(r.originalDate),
  };
}
export const parseHistoryPage = (value: unknown): Page<HistoryRecord> => parsePage(value, parseHistoryRecord);
export function parseHistoryEvent(value: unknown): HistoryEvent {
  const r = object(value);
  return { ...parseHistoryRecord(value), before: json(r.before), after: json(r.after) };
}
export type ArticleState = 'BORRADOR' | 'PUBLICADO' | 'ARCHIVADO';
export const articleStateLabels: Record<ArticleState, string> = {
  BORRADOR: 'Borrador',
  PUBLICADO: 'Publicado',
  ARCHIVADO: 'Archivado',
};
export interface KnowledgeCategory {
  id: EntityId;
  name: string;
}
export interface ArticleInfo {
  id: EntityId;
  title: string;
  categoryId: EntityId;
  category: string;
  slug: string;
  state: ArticleState;
  author: string;
  createdAt: string;
  version: string;
}
export interface ArticleSummary extends ArticleInfo {
  excerpt: string;
}
export interface Article extends ArticleInfo {
  content: string;
}
function articleInfo(value: unknown): ArticleInfo {
  const r = object(value);
  if (r.state !== 'BORRADOR' && r.state !== 'PUBLICADO' && r.state !== 'ARCHIVADO') return invalid();
  return {
    id: entityId(r.id),
    title: text(r.title),
    categoryId: entityId(r.categoryId),
    category: text(r.category),
    slug: text(r.slug),
    state: r.state,
    author: text(r.author),
    createdAt: text(r.createdAt),
    version: text(r.version),
  };
}
export const parseArticle = (value: unknown): Article => ({
  ...articleInfo(value),
  content: text(object(value).content),
});
export const parseArticlePage = (value: unknown): Page<ArticleSummary> =>
  parsePage(value, (value) => ({ ...articleInfo(value), excerpt: text(object(value).excerpt) }));
export const parseCategory = (value: unknown): KnowledgeCategory => {
  const r = object(value);
  return { id: entityId(r.id), name: text(r.name) };
};
export const parseCategories = (value: unknown): KnowledgeCategory[] => array(value, parseCategory);
export function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value.replace(' ', 'T') + (value.endsWith('Z') ? '' : 'Z'));
  return Number.isNaN(date.valueOf())
    ? value
    : new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
export function historyDate(item: HistoryRecord): string {
  return item.originalDate ? item.originalDate.slice(0, 19).replace('T', ' ') : formatDate(item.occurredAt);
}
export { csvContent, downloadCsv } from './csv';
