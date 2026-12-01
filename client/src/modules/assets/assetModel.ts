import { equipmentStatusCode, parseEquipmentResponsibles, parsePage } from '../../shared/records';
import type { EquipmentResponsible } from '../../shared/records';
import { entityId, integer, invalid, nullableText, object, text } from '../../shared/types';
import { parseDisposal } from './operationalModel';
import type { SecureDisposalDetails } from './operationalModel';
import type { DeviceType, EntityId } from '../../shared/types';

export const assetCategories = {
  INFORMACION: 'Información',
  HARDWARE: 'Hardware',
  SOFTWARE: 'Software y aplicaciones',
  RED: 'Red e infraestructura',
  OT: 'OT y producción',
  SEGURIDAD_FISICA: 'Seguridad física',
  CLOUD: 'Servicios cloud',
  TERCEROS: 'Servicios de terceros',
} as const;
export const assetClasses = {
  PUBLICA: 'Pública',
  INTERNA: 'Interna',
  CONFIDENCIAL: 'Confidencial',
  RESTRINGIDA: 'Restringida',
} as const;
export const impacts = { BAJA: 'Baja', MEDIA: 'Media', ALTA: 'Alta' } as const;
export const assetPendingLabels = {
  owner: 'Propietario pendiente',
  inventory: 'Datos de inventario incompletos',
  classification: 'Clasificación incompleta',
  support: 'Información sin apoyo activo',
  status: 'Estatus de teléfono por confirmar',
  receipt: 'Recepción firmada pendiente',
  verification: 'Verificación física pendiente',
  security: 'Revisión de seguridad pendiente',
  disposal: 'Disposición final pendiente',
  return: 'Devolución pendiente',
  unassigned: 'Sin responsable',
  licenseReview: 'Licencias vencidas o por vencer (90 días)',
} as const;
export type AssetPending = keyof typeof assetPendingLabels;
export type AssetPendingCounts = Record<AssetPending | 'informationAssets' | 'evidence', number>;

export const movementTypes = {
  RECEPCION: 'Recepción firmada',
  CAMBIO: 'Cambio técnico o de ubicación',
  VERIFICACION: 'Verificación física',
  INCIDENTE: 'Incidente',
  DEVOLUCION: 'Devolución',
  REPARACION: 'Reparación',
  DISPOSICION: 'Disposición final',
  SEGURIDAD: 'Revisión de seguridad',
} as const;
export const outcomes = {
  RECEPCION: { FIRMADA: 'Recibido con firma' },
  CAMBIO: { ACTUALIZACION: 'Actualización', UBICACION: 'Ubicación', OTRO: 'Otro cambio' },
  VERIFICACION: { PRESENTE: 'Presente', NO_LOCALIZADO: 'No localizado', DATOS_A_CORREGIR: 'Datos a corregir' },
  INCIDENTE: { PERDIDA: 'Pérdida', ROBO: 'Robo', RECUPERADO: 'Recuperado' },
  DEVOLUCION: { PENDIENTE: 'Pendiente', RECIBIDO: 'Recibido' },
  REPARACION: { ENVIADO: 'Enviado', RECIBIDO: 'Recibido del proveedor' },
  DISPOSICION: {
    BORRADO_RECICLAJE: 'Borrado y reciclaje',
    DESTRUCCION_FISICA: 'Destrucción física',
    DESECHO_CERTIFICADO: 'Disposición certificada',
    RECICLAJE: 'Reciclaje',
  },
  SEGURIDAD: { REVISADO: 'Revisión registrada' },
} as const;
export const controlLabels = {
  bitlocker: 'BitLocker',
  defender: 'Microsoft Defender',
  intune: 'Inscripción en Intune',
  mfa: 'MFA',
  screenLock: 'Bloqueo de pantalla',
  antivirus: 'Antivirus',
} as const;
export const controlStates = {
  PENDIENTE: 'Pendiente',
  VERIFICADO: 'Verificado',
  NO_CUMPLE: 'No cumple',
  NO_APLICA: 'No aplica',
} as const;
export const trackingModes = {
  reassignments: { label: 'Reasignaciones', count: 'Responsables', caption: 'Equipos con más de un responsable a lo largo del tiempo.' },
  shared: { label: 'Por responsable', count: 'Equipos vigentes', caption: 'Equipos que tiene a cargo cada persona. Abre su lista para revisar devoluciones.' },
  matches: { label: 'Posibles duplicados', count: 'Registros', caption: 'Códigos o series que coinciden al quitar separadores. Abre el grupo para revisar cada registro.' },
  names: { label: 'Nombres repetidos', count: 'Responsables', caption: 'Compara las áreas y las asignaciones de responsables cuyos nombres coinciden.' },
  lines: { label: 'Líneas reutilizadas', count: 'Equipos', caption: 'Líneas telefónicas que han pasado por distintos equipos.' },
} as const;

export type AssetCategory = keyof typeof assetCategories;
export type AssetClass = keyof typeof assetClasses;
export type Impact = keyof typeof impacts;
export type MovementType = keyof typeof movementTypes;
export type ControlState = keyof typeof controlStates;
export type Controls = Record<keyof typeof controlLabels, ControlState>;
export type TrackingMode = keyof typeof trackingModes;
export type AssetKind = 'equipo' | 'catalogo';
export interface AssetRef { kind: AssetKind; id: EntityId }
export interface AssetRecord extends AssetRef {
  code: string;
  name: string;
  category: AssetCategory;
  type: DeviceType | null;
  brand: string | null;
  serial: string | null;
  imeis: string | null;
  status: string;
  assignmentId: EntityId | null;
  custodian: string | null;
  responsibles?: EquipmentResponsible[];
  department: string | null;
  location: string | null;
  owner: string | null;
  purchaseDate: string | null;
  arrivalDate: string | null;
  registeredAt: string;
  followup: 'nuevo' | 'anterior';
  provider: string | null;
  licenseStart: string | null;
  licenseEnd: string | null;
  contractReference: string | null;
  classification: AssetClass | null;
  confidentiality: Impact | null;
  integrity: Impact | null;
  availability: Impact | null;
  notes: string | null;
  version: string;
  lastVerified: string | null;
}
export interface AssetLink {
  id: EntityId;
  direction: 'apoyo' | 'informacion';
  asset: AssetRef;
  code: string;
  name: string;
  category: AssetCategory;
}
export interface AssetDetail { asset: AssetRecord; links: AssetLink[]; pending: AssetPending[] }
export function parseAssetPeople(value: unknown) {
  return parsePage(value,(value) => {
    const person = object(value);
    if (!Array.isArray(person.equipment)) return invalid();
    return {
      id:entityId(person.id),name:text(person.name),
      licenses: Array.isArray(person.licenses) ? person.licenses.map((value) => {
        const license = object(value);
        return { id: entityId(license.id), name: text(license.name) };
      }) : [],
      equipment:person.equipment.map((value: unknown) => {
        const item = object(value);
        return { id:entityId(item.id),model:text(item.model),identifier:nullableText(item.identifier),
          assignmentId:entityId(item.assignmentId),type:deviceType(item.type),area:text(item.area) };
      }),
    };
  });
}
export interface AssetMovement {
  id: EntityId;
  asset: AssetRef;
  code: string;
  name: string;
  type: MovementType;
  date: string;
  outcome: string;
  custodian: string | null;
  detail: string | null;
  evidence: string | null;
  vendor: string | null;
  approvedBy: string | null;
  controls: Controls | null;
  disposal: SecureDisposalDetails | null;
  returnChecklist: boolean;
  assignmentId: EntityId | null;
  actor: string;
}
export interface TrackingGroup {
  key: string;
  title: string;
  detail: string;
  count: number;
  from: string;
  latest: string;
}
export interface AssignmentRow {
  id: EntityId;
  equipmentId: EntityId;
  code: string;
  model: string;
  type: DeviceType;
  responsible: string | null;
  responsibleId: EntityId | null;
  area: string | null;
  location: string | null;
  from: string;
  until: string | null;
  deliveredBy: string | null;
  closedBy: string | null;
}

export const choices = <T extends Record<string, unknown>>(values: T) =>
  Object.keys(values) as (keyof T & string)[];
function keyOf<T extends Record<string, unknown>>(value: unknown, choices: T): keyof T & string {
  return typeof value === 'string' && Object.hasOwn(choices, value) ? (value as keyof T & string) : invalid();
}
function optionalKey<T extends Record<string, unknown>>(value: unknown, choices: T): (keyof T & string) | null {
  return value === null ? null : keyOf(value, choices);
}
function assetKind(value: unknown): AssetKind {
  return value === 'equipo' || value === 'catalogo' ? value : invalid();
}
function deviceType(value: unknown): DeviceType {
  return value === 'LAPTOP' || value === 'PC' || value === 'TELEFONO' || value === 'OTRO' ? value : invalid();
}
const nullableId = (value: unknown) => value === null ? null : entityId(value);

export function parseAsset(value: unknown): AssetRecord {
  const row = object(value);
  if (row.followup !== 'nuevo' && row.followup !== 'anterior') return invalid();
  return {
    kind: assetKind(row.kind), id: entityId(row.id), code: text(row.code), name: text(row.name),
    category: keyOf(row.category, assetCategories), type: row.type === null ? null : deviceType(row.type),
    brand: nullableText(row.brand), serial: nullableText(row.serial), imeis: nullableText(row.imeis), status: text(row.status),
    assignmentId: nullableId(row.assignmentId), custodian: nullableText(row.custodian),
    responsibles: parseEquipmentResponsibles(row.responsibles ?? []),
    department: nullableText(row.department), location: nullableText(row.location), owner: nullableText(row.owner),
    purchaseDate: nullableText(row.purchaseDate), arrivalDate: nullableText(row.arrivalDate),
    registeredAt: text(row.registeredAt), followup: row.followup,
    provider: nullableText(row.provider), licenseStart: nullableText(row.licenseStart), licenseEnd: nullableText(row.licenseEnd),
    contractReference: nullableText(row.contractReference), classification: optionalKey(row.classification, assetClasses),
    confidentiality: optionalKey(row.confidentiality, impacts), integrity: optionalKey(row.integrity, impacts),
    availability: optionalKey(row.availability, impacts), notes: nullableText(row.notes), version: text(row.version),
    lastVerified: nullableText(row.lastVerified),
  };
}
export function parseAssetDetail(value: unknown): AssetDetail {
  const row = object(value);
  if (!Array.isArray(row.links) || !Array.isArray(row.pending)) return invalid();
  return {
    asset: parseAsset(row.asset),
    pending: row.pending.map((key) => keyOf(key, assetPendingLabels)),
    links: row.links.map((value): AssetLink => {
      const link = object(value);
      if (link.direction !== 'apoyo' && link.direction !== 'informacion') return invalid();
      return {
        id: entityId(link.id), direction: link.direction,
        asset: { kind: assetKind(link.kind), id: entityId(link.assetId) },
        code: text(link.code), name: text(link.name), category: keyOf(link.category, assetCategories),
      };
    }),
  };
}
export function parseMovement(value: unknown): AssetMovement {
  const row = object(value);
  const raw = row.controls === null ? null : object(row.controls);
  if (typeof row.returnChecklist !== 'boolean') return invalid();
  const controls = raw
    ? (Object.fromEntries(choices(controlLabels).map((key) => [key, keyOf(raw[key], controlStates)])) as Controls)
    : null;
  return {
    id: entityId(row.id), asset: { kind: assetKind(row.kind), id: entityId(row.assetId) },
    code: text(row.code), name: text(row.name), type: keyOf(row.type, movementTypes), date: text(row.date),
    outcome: text(row.outcome), custodian: nullableText(row.custodian), detail: nullableText(row.detail),
    evidence: nullableText(row.evidence), vendor: nullableText(row.vendor), approvedBy: nullableText(row.approvedBy),
    controls, disposal: parseDisposal(row.disposal), returnChecklist: row.returnChecklist,
    assignmentId: nullableId(row.assignmentId), actor: text(row.actor),
  };
}
function parseGroup(value: unknown): TrackingGroup {
  const row = object(value);
  return { key: text(row.key), title: text(row.title), detail: text(row.detail), count: integer(row.count), from: text(row.from), latest: text(row.latest) };
}
function parseAssignment(value: unknown): AssignmentRow {
  const row = object(value);
  return {
    id: entityId(row.id), equipmentId: entityId(row.equipmentId), code: text(row.code), model: text(row.model),
    type: deviceType(row.type), responsible: nullableText(row.responsible), area: nullableText(row.area),
      responsibleId: nullableId(row.responsibleId ?? null),
    location: nullableText(row.location), from: text(row.from), until: nullableText(row.until),
    deliveredBy: nullableText(row.deliveredBy), closedBy: nullableText(row.closedBy),
  };
}
export function parseAssetPending(value: unknown): AssetPendingCounts {
  const row = object(value);
  const keys = [...choices(assetPendingLabels), 'informationAssets', 'evidence'] as const;
  return Object.fromEntries(keys.map((key) => [key, integer(row[key])])) as AssetPendingCounts;
}
export const parseAssets = (value: unknown) => parsePage(value, parseAsset);
export const parseMovements = (value: unknown) => parsePage(value, parseMovement);
export const parseTrackingGroups = (value: unknown) => parsePage(value, parseGroup);
export const parseAssignments = (value: unknown) => parsePage(value, parseAssignment);
export function outcomeLabel(type: MovementType, outcome: string): string {
  const options: Readonly<Record<string, string>> = outcomes[type];
  return options[outcome] ?? outcome;
}
export const assetPath = (ref: AssetRef) => '/assets/' + ref.kind + '/' + ref.id;
export const assetHref = (ref: AssetRef) => '#activos?' + new URLSearchParams({ kind: ref.kind, id: ref.id });
export const assetIdentifier = (ref: AssetRef, code: string) => ref.kind === 'equipo' ? '' : code;
export const assetLabel = (ref: AssetRef, code: string, name: string) =>
  assetIdentifier(ref, code) ? assetIdentifier(ref, code) + ' · ' + name : name;
export function assetStatus({ status, type }: Pick<AssetRecord, 'status' | 'type'>) {
  const labels: Record<string, string> = {
    ACTIVO: 'Activo', OPERATIVO: 'Operativo', MANTENIMIENTO: 'En mantenimiento',
    ALMACEN: 'Almacén', DANADO: 'Dañado', EXTRAVIADO: 'Extraviado', BAJA: 'Baja',
  };
  if (type === 'TELEFONO' && status === 'LEGADO_0') return 'Por confirmar';
  const code = type ? equipmentStatusCode(type, status) : status;
  return labels[code] ?? code;
}
export function assetRetired({ status, type }: Pick<AssetRecord, 'status' | 'type'>) {
  return (type ? equipmentStatusCode(type, status) : status) === 'BAJA';
}
export function calendarDate(value: string | null) {
  if (value === null) return '—';
  const [year, month, day] = value.split('-');
  return day + '/' + month + '/' + year;
}
