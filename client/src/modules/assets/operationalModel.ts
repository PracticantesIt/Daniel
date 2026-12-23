import { parsePage } from '../../shared/records';
import { entityId, integer, invalid, nullableText, object, text } from '../../shared/types';
import type { EntityId } from '../../shared/types';
import type { AssetKind } from './assetModel';

export const dashboardCategories = {
  assigned: 'Asignados', available: 'Disponibles', review: 'Por revisar',
  receipt: 'Sin resguardo firmado', return: 'Pendientes de devolución', unassigned: 'Sin responsable',
} as const;
export const followupPeriods = {
  nuevo: 'Nuevos desde el 18/11/2026',
  anterior: 'Registros anteriores',
  all: 'Todos los registros',
} as const;
export type FollowupPeriod = keyof typeof followupPeriods;
export const currentTrackingLabel = 'Desde el reinicio (30/11/2026)';
export const movementPeriods = { actual: currentTrackingLabel, all: 'Todos los movimientos', nuevo: 'De activos nuevos', anterior: 'De activos anteriores' } as const;
export type MovementPeriod = keyof typeof movementPeriods;
export type AssetTab = 'register' | 'history' | 'pending' | 'signed' | 'reports' | 'count' | 'departures';
export type TraceEntryRef = { id: EntityId; source: 'auditoria' | 'movimiento' };

export function assetTabForHash(hash: string, writer: boolean): AssetTab {
  const [section, query] = hash.split('?');
  const tab = new URLSearchParams(query).get('tab');
  if (section === '#historico' || section === '#reasignaciones' || tab === 'history' || tab === 'trace' || tab === 'movements')
    return 'history';
  if (tab === 'pending') return 'pending';
  if (tab === 'reports') return 'reports';
  if (tab === 'count' && writer) return 'count';
  if (tab === 'departures' && writer) return 'departures';
  return tab === 'signed' && writer ? 'signed' : 'register';
}

export function equipmentHistoryHref(equipment: EntityId): string {
  return '#activos?' + new URLSearchParams({ tab: 'history', equipo: equipment });
}

export function historyEquipmentForHash(hash: string): EntityId | null {
  try { return entityId(new URLSearchParams(hash.split('?')[1]).get('equipo')); }
  catch { return null; }
}
export type DashboardCategory = keyof typeof dashboardCategories;
export type AssetDashboardCounts = Record<DashboardCategory | 'total', number>;

export function parseAssetDashboard(value: unknown): AssetDashboardCounts {
  const row = object(value);
  return {
    total: integer(row.total), assigned: integer(row.assigned), available: integer(row.available),
    review: integer(row.review), receipt: integer(row.receipt), return: integer(row.return), unassigned: integer(row.unassigned),
  };
}

export interface DashboardFilters { type: string; areaId: string; responsibleId: string; period: FollowupPeriod }
export const defaultDashboardFilters: DashboardFilters = { type: 'all', areaId: 'all', responsibleId: 'all', period: 'nuevo' };

export function dashboardHref(filters: DashboardFilters, group?: DashboardCategory): string {
  return '#activos?' + new URLSearchParams({ ...filters, scope: 'equipment', ...(group ? { pending: group } : {}) });
}

export interface SignedCustody {
  id: EntityId;
  assignmentId: EntityId;
  equipmentId: EntityId;
  model: string;
  responsible: string;
  uploadedBy: string;
  uploadedAt: string;
}
export function parseSignedCustody(value: unknown): SignedCustody {
  const row = object(value);
  return {
    id: entityId(row.id), assignmentId: entityId(row.assignmentId), equipmentId: entityId(row.equipmentId),
    model: text(row.model), responsible: text(row.responsible), uploadedBy: text(row.uploadedBy), uploadedAt: text(row.uploadedAt),
  };
}
export function parseSignedCustodies(value: unknown) {
  const row = object(value);
  const current = row.current === null ? null : object(row.current);
  if (!Array.isArray(row.assignments)) return invalid();
  return {
    assignments: row.assignments.map((value) => {
      const row = object(value);
      if (typeof row.active !== 'boolean') return invalid();
      return { id: entityId(row.id), responsible: text(row.responsible), from: text(row.from), active: row.active };
    }),
    ...parsePage(row, parseSignedCustody),
    current: current ? { assignmentId: entityId(current.assignmentId), responsible: text(current.responsible) } : null,
  };
}

export function parseCustodyLibrary(value: unknown) {
  const page = parsePage(value,(value) => {
    const row = object(value);
    const kind = row.kind;
    if ((kind !== 'resguardo' && kind !== 'firmado' && kind !== 'devolucion') ||
        typeof row.originalPdf !== 'boolean' || typeof row.linked !== 'boolean') return invalid();
    return { kind, id:entityId(row.id), equipmentId:entityId(row.equipmentId), model:text(row.model),
      responsible:text(row.responsible), actor:text(row.actor), date:text(row.date),
      signedId:row.signedId === null ? null : entityId(row.signedId), originalPdf:row.originalPdf, linked:row.linked, closed:row.closed === true,
      confirmed:integer(row.confirmed ?? 0), people:integer(row.people ?? 0),signedByLinkAt:nullableText(row.signedByLinkAt ?? null) };
  });
  return {...page,linkConfirmations:object(value).linkConfirmations===true};
}

export const traceTypes = {
  ALTA: 'Alta', ENTREGA: 'Entrega', TRANSFERENCIA: 'Transferencia', AREA: 'Cambio de área', UBICACION: 'Cambio de ubicación',
  DEVOLUCION: 'Devolución', REPARACION: 'Reparación', BAJA: 'Baja', DISPOSICION: 'Disposición final',
  RECEPCION: 'Recepción firmada', INCIDENTE: 'Incidente', VERIFICACION: 'Verificación física',
  SEGURIDAD: 'Revisión de seguridad', CAMBIO: 'Cambio técnico', CUSTODIA_CERRADA: 'Custodia cerrada',
  LEGADO: 'Movimiento del programa anterior',
  LICENCIA_ASIGNADA: 'Licencia asignada', LICENCIA_LIBERADA: 'Cupo liberado',
  LICENCIA_INSTALACIONES_ACTUALIZADAS: 'Instalaciones de licencia actualizadas',
  CONFIRMACION_RESGUARDO: 'Resguardo confirmado por enlace',
  FIRMA_ACTA_DEVOLUCION: 'Acta de devolución firmada por enlace',
  LICENCIA_RENOVADA: 'Licencia renovada', LICENCIA_CERRADA: 'Licencia cerrada',
} as const;
export function parseTraceChoices(value: unknown) {
  const group = object(value);
  if (!Array.isArray(group.items) || !Array.isArray(group.payrolls) || typeof group.truncated !== 'boolean') return invalid();
  const items = group.items.map((item) => {
    const name = text(item);
    return { value: name, label: name };
  });
  const people = group.payrolls.map((item) => {
    const person = object(item);
    const payroll = text(person.payroll);
    return { value: 'nomina:' + payroll, label: text(person.name) + ' · Nómina ' + payroll };
  });
  return { items: [...items, ...people], truncated: group.truncated };
}
export function parseTrace(value: unknown) {
  return parsePage(value, (value) => {
    const row = object(value);
    if ((row.kind !== 'equipo' && row.kind !== 'catalogo') ||
        (row.source !== 'auditoria' && row.source !== 'movimiento')) return invalid();
    return {
      id: entityId(row.id), source: row.source as TraceEntryRef['source'], kind: row.kind as AssetKind, assetId: entityId(row.assetId),
      name: text(row.name), type: text(row.type), label: text(row.typeLabel), date: text(row.date), actor: nullableText(row.actor),
      outcome: nullableText(row.outcome), from: nullableText(row.from), to: nullableText(row.to),
      oldLocation: nullableText(row.oldLocation), newLocation: nullableText(row.newLocation),
      detail: nullableText(row.detail), evidence: nullableText(row.evidence),
      serial: nullableText(row.serial ?? null), imeis: nullableText(row.imeis ?? null),
      oldArea: nullableText(row.oldArea ?? null), newArea: nullableText(row.newArea ?? null),
      currentArea: nullableText(row.currentArea ?? null),
    };
  });
}

export const wipeMethods = {
  BORRADO_CRIPTOGRAFICO: 'Borrado criptográfico',
  SOBRESCRITURA: 'Sobrescritura',
  DESTRUCCION_FISICA: 'Destrucción física del medio',
  NO_APLICA: 'Sin medio de almacenamiento',
} as const;
export interface SecureDisposalDetails {
  authorizedBy: string;
  authorization: string;
  wipeMethod: keyof typeof wipeMethods;
  wipeEvidence: string;
  disposedBy: string;
}
export function parseDisposal(value: unknown): SecureDisposalDetails | null {
  if (value === null) return null;
  const row = object(value);
  const method = text(row.wipeMethod);
  if (!Object.hasOwn(wipeMethods, method)) return invalid();
  return {
    wipeMethod: method as keyof typeof wipeMethods, authorizedBy: text(row.authorizedBy),
    authorization: text(row.authorization), wipeEvidence: text(row.wipeEvidence), disposedBy: text(row.disposedBy),
  };
}
