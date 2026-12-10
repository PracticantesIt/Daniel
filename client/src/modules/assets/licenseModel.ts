import { parsePage } from '../../shared/records';
import type { Choice } from '../../shared/catalogChoices';
import { entityId, integer, invalid, nullableText, object, text } from '../../shared/types';
import type { EntityId } from '../../shared/types';

export const licenseModes = { PERSONA: 'Por persona', EQUIPO: 'Por equipo', SITIO: 'Por sitio' } as const;
export const licenseTerms = { TEMPORAL: 'Con vencimiento', PERPETUA: 'Perpetua' } as const;
export const licenseStatuses = {
  PENDIENTE: 'Por confirmar',
  PROGRAMADA: 'Programada',
  VIGENTE: 'Vigente',
  POR_VENCER: 'Por vencer',
  VENCIDA: 'Vencida',
  CERRADA: 'Cerrada',
} as const;

export type LicenseMode = keyof typeof licenseModes;
export type LicenseTerm = keyof typeof licenseTerms;
export type LicenseStatus = keyof typeof licenseStatuses;
export type LicenseStatusFilter = 'all' | 'review' | LicenseStatus;
export type LicensePeriodFilter = 'all' | 'actual' | 'nuevo' | 'anterior';

interface LicenseTerms {
  term: LicenseTerm | null;
  start: string | null;
  end: string | null;
  seats: number | null;
  provider: string | null;
  reference: string | null;
}
export interface LicensePeriod extends LicenseTerms {
  id: EntityId;
  created: string;
  actor: string | null;
}
export interface License extends LicenseTerms {
  id: EntityId;
  code: string;
  name: string;
  edition: string | null;
  mode: LicenseMode | null;
  status: LicenseStatus;
  managerId: EntityId | null;
  manager: string | null;
  areaId: EntityId | null;
  area: string | null;
  coverage: string | null;
  owner: string | null;
  classification: string | null;
  notes: string | null;
  periodId: EntityId | null;
  assigned: number;
  available: number | null;
  scheduledSeats: number | null;
  scheduledRenewal: string | null;
  supportsInstallations: boolean;
  holders: string[];
  version: string;
}

function choice<T extends object>(value: unknown, options: T): Extract<keyof T, string> {
  const parsed = text(value);
  if (!Object.hasOwn(options, parsed)) return invalid();
  return parsed as Extract<keyof T, string>;
}

function parseTerms(row: Record<string, unknown>): LicenseTerms {
  return {
    term: row.term === null ? null : choice(row.term, licenseTerms),
    start: nullableText(row.start), end: nullableText(row.end), seats: row.seats === null ? null : integer(row.seats),
    provider: nullableText(row.provider), reference: nullableText(row.reference),
  };
}

export function parseLicense(value: unknown): License {
  const row = object(value);
  return {
    ...parseTerms(row),
    id: entityId(row.id), code: text(row.code), name: text(row.name), edition: nullableText(row.edition),
    mode: row.mode === null ? null : choice(row.mode, licenseModes), status: choice(row.status, licenseStatuses),
    managerId: row.managerId === null ? null : entityId(row.managerId), manager: nullableText(row.manager),
    areaId: row.areaId === null ? null : entityId(row.areaId), area: nullableText(row.area),
    coverage: nullableText(row.coverage), owner: nullableText(row.owner), classification: nullableText(row.classification),
    notes: nullableText(row.notes), periodId: row.periodId === null ? null : entityId(row.periodId),
    assigned: integer(row.assigned), available: row.available === null ? null : integer(row.available),
    scheduledSeats: row.scheduledSeats === null ? null : integer(row.scheduledSeats), version: text(row.version),
    scheduledRenewal: nullableText(row.scheduledRenewal ?? null), supportsInstallations: row.supportsInstallations === true,
    holders: Array.isArray(row.holders) ? row.holders.map(text) : [],
  };
}

export function parseLicensePage(value: unknown) {
  const response = object(value);
  const counts = object(response.counts);
  return {
    ...parsePage(response, parseLicense),
    counts: {
      PENDIENTE: integer(counts.PENDIENTE), PROGRAMADA: integer(counts.PROGRAMADA),
      VIGENTE: integer(counts.VIGENTE), POR_VENCER: integer(counts.POR_VENCER),
      VENCIDA: integer(counts.VENCIDA), CERRADA: integer(counts.CERRADA),
    },
  };
}

export function parseLicenseDetail(value: unknown) {
  const row = object(value);
  if (!Array.isArray(row.periods)) return invalid();
  const periods: LicensePeriod[] = row.periods.map((value) => {
    const p = object(value);
    return { ...parseTerms(p), id: entityId(p.id), created: text(p.created), actor: nullableText(p.actor) };
  });
  return { ...parseLicense(row), periods };
}

export function parseLicenseAssignments(value: unknown) {
  return parsePage(value, (value) => {
    const row = object(value);
    if (typeof row.targetActive !== 'boolean' || (row.targetMode !== 'PERSONA' && row.targetMode !== 'EQUIPO')) return invalid();
    return {
      id: entityId(row.id), targetId: entityId(row.targetId), mode: row.targetMode, target: text(row.target),
      targetActive: row.targetActive, assignedAt: text(row.assignedAt), assignedBy: text(row.assignedBy),
      assignReference: text(row.assignReference), releasedAt: nullableText(row.releasedAt), releasedBy: nullableText(row.releasedBy),
      releaseReference: nullableText(row.releaseReference),
      account: nullableText(row.account ?? null), installations: parseLicenseTargets(row.installations ?? []),
    };
  });
}

export function parseLicenseTargets(value: unknown): LicenseTarget[] {
  if (!Array.isArray(value)) return invalid();
  return value.map((item) => {
    const row = object(item);
    return { id: entityId(row.id), name: text(row.name), detail: nullableText(row.detail) ?? undefined,
      searchText: nullableText(row.searchText ?? null) ?? undefined };
  });
}

export type LicenseDetail = ReturnType<typeof parseLicenseDetail>;
export type LicenseAssignment = ReturnType<typeof parseLicenseAssignments>['items'][number];
export type LicenseTarget = Choice;

export function licenseHref(id: EntityId): string {
  return '#licencias?licencia=' + id;
}
