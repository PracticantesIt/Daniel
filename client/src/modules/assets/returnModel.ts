import { entityId, integer, invalid, object, text, nullableText } from '../../shared/types';
import type { EntityId } from '../../shared/types';

export const physicalConditions = { BUENO: 'Buen estado', DESGASTE: 'Desgaste de uso', DANADO: 'Dañado' } as const;
export type PhysicalCondition = keyof typeof physicalConditions;
export const handoverResults = { REALIZADO: 'Realizado', NO_APLICA: 'No aplica', PENDIENTE: 'Pendiente' } as const;
export const handoverDestinations = { ALMACEN: 'Almacén · disponible', MANTENIMIENTO: 'Mantenimiento · por revisar', COMPARTIDO: 'Custodia compartida vigente' } as const;
export interface ReturnHandover {
  reset: keyof typeof handoverResults;
  credentialChange: keyof typeof handoverResults;
  documents: string;
  destination: keyof typeof handoverDestinations;
}
export interface ReturnChecks {
  equipmentVersion: string;
  equipmentId: EntityId;
  model: string;
  responsible: string;
  area: string;
  location: string;
  identifierLabel: string;
  identifier: string;
  date: string;
  accessories: string;
  condition: PhysicalCondition;
  damage: string;
  backup: string | null;
  completeness?: 'COMPLETO' | 'INCOMPLETO' | null;
  handover?: ReturnHandover | null;
}
export interface ReturnReceipt { deliveredBy: string; receivedBy: string; evidence: string }
export interface ReturnDraft {
  version: string;
  printed: boolean;
  checklist: ReturnChecks;
  movementId: EntityId | null;
  receipt: ReturnReceipt | null;
}
export interface ReturnDetail {
  assignmentId: EntityId;
  equipmentId: EntityId;
  responsibleId: EntityId;
  responsible: string;
  model: string;
  area: string;
  location: string;
  active: boolean;
  equipmentVersion: string;
  otherResponsibles: number;
  identifierLabel: string;
  draft: ReturnDraft | null;
}

export function verifyReturnIdentity(data: Pick<ReturnDetail, 'responsible' | 'responsibleId' | 'model' | 'equipmentId' | 'identifierLabel'>,
  responsibleName: string, equipmentIdentifier: string): { responsibleId: EntityId; identifier: string } {
  const normalize = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('es-MX');
  if (normalize(responsibleName) !== normalize(data.responsible))
    throw new Error('El nombre no coincide con la persona responsable.');
  const modelOnly = data.identifierLabel === 'Id del equipo';
  const identifier = equipmentIdentifier.trim();
  if (!identifier || (modelOnly && normalize(identifier) !== normalize(data.model)))
    throw new Error('El modelo no coincide con el equipo asignado.');
  return { responsibleId: data.responsibleId, identifier: modelOnly ? data.equipmentId : identifier };
}

export function parseReturnDetail(value: unknown): ReturnDetail {
  const row = object(value);
  const draft = row.draft === null ? null : object(row.draft);
  if (typeof row.active !== 'boolean') return invalid();
  return {
    assignmentId: entityId(row.assignmentId), equipmentId: entityId(row.equipmentId), responsibleId: entityId(row.responsibleId),
    responsible: text(row.responsible), model: text(row.model), area: text(row.area), location: text(row.location),
    identifierLabel: text(row.identifierLabel), active: row.active, equipmentVersion: text(row.equipmentVersion),
    otherResponsibles: integer(row.otherResponsibles ?? 0),
    draft: draft ? parseDraft(draft) : null,
  };
}
function parseDraft(row: Record<string, unknown>): ReturnDraft {
  if (typeof row.printed !== 'boolean') return invalid();
  const fields = object(row.checklist);
  const condition = text(fields.condition);
  if (!Object.hasOwn(physicalConditions, condition)) return invalid();
  const receipt = row.receipt === null ? null : object(row.receipt);
  const completeness = fields.completeness ?? null;
  if (completeness !== null && completeness !== 'COMPLETO' && completeness !== 'INCOMPLETO') return invalid();
  return {
    version: text(row.version), printed: row.printed,
    movementId: row.movementId === null ? null : entityId(row.movementId),
    checklist: {
      equipmentVersion: text(fields.equipmentVersion), equipmentId: entityId(fields.equipmentId),
      model: text(fields.model), responsible: text(fields.responsible), area: text(fields.area), location: text(fields.location),
      identifierLabel: text(fields.identifierLabel), identifier: text(fields.identifier), date: text(fields.date),
      accessories: text(fields.accessories), condition: condition as PhysicalCondition, damage: text(fields.damage),
      backup: nullableText(fields.backup),
      completeness,
      handover: fields.handover == null ? null : parseHandover(fields.handover),
    },
    receipt: receipt ? { deliveredBy: text(receipt.deliveredBy), receivedBy: text(receipt.receivedBy), evidence: text(receipt.evidence) } : null,
  };
}

function parseHandover(value: unknown): ReturnHandover {
  const data = object(value);
  const reset = text(data.reset), credentialChange = text(data.credentialChange), destination = text(data.destination);
  if (!Object.hasOwn(handoverResults, reset) || !Object.hasOwn(handoverResults, credentialChange)
    || !Object.hasOwn(handoverDestinations, destination)) return invalid();
  return {
    reset: reset as ReturnHandover['reset'], credentialChange: credentialChange as ReturnHandover['credentialChange'],
    destination: destination as ReturnHandover['destination'], documents: text(data.documents),
  };
}
