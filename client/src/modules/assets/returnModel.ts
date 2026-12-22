import { entityId, integer, invalid, object, text, nullableText } from '../../shared/types';
import type { EntityId } from '../../shared/types';
import { parseCurrency } from '../../shared/custody';
import type { Currency } from '../../shared/custody';

export const physicalConditions = { BUENO: 'Buen estado', DESGASTE: 'Desgaste de uso', DANADO: 'Dañado' } as const;
export type PhysicalCondition = keyof typeof physicalConditions;
export const handoverResults = { REALIZADO: 'Realizado', NO_APLICA: 'No aplica', PENDIENTE: 'Pendiente' } as const;
export const handoverDestinations = { ALMACEN: 'Almacén · disponible', MANTENIMIENTO: 'Mantenimiento · por revisar', COMPARTIDO: 'Custodia compartida vigente' } as const;
export interface ReturnHandover {
  review?: keyof typeof handoverResults;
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
  deliveredArea?: string;
  receivedBy?: string;
  location: string;
  identifierLabel: string;
  identifier: string;
  date: string;
  accessories: string;
  condition: PhysicalCondition;
  damage: string;
  backup: string | null;
  completeness?: 'COMPLETO' | 'INCOMPLETO' | null;
  valuation?: { amount: string; currency: Currency };
  group?: EntityId[];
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
  deliveredArea?: string;
  location: string;
  active: boolean;
  equipmentVersion: string;
  otherResponsibles: number;
  identifierLabel: string;
  identifiers: string[];
  draft: ReturnDraft | null;
}

export function verifyReturnIdentity(data: Pick<ReturnDetail, 'responsible' | 'responsibleId' | 'model' | 'equipmentId' | 'identifierLabel'>
  & Partial<Pick<ReturnDetail, 'identifiers'>>,
  responsibleName: string, equipmentIdentifier: string): { responsibleId: EntityId; identifier: string } {
  const normalize = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('es-MX');
  if (normalize(responsibleName) !== normalize(data.responsible))
    throw new Error('El nombre no coincide con la persona responsable.');
  const modelOnly = data.identifierLabel === 'Id del equipo';
  const identifier = equipmentIdentifier.trim();
  if (modelOnly) {
    if (normalize(identifier) !== normalize(data.model)) throw new Error('El modelo no coincide con el equipo asignado.');
    return { responsibleId: data.responsibleId, identifier: data.equipmentId };
  }
  const registered = data.identifiers?.find((value) => value.trim().toUpperCase() === identifier.toUpperCase());
  if (!identifier || (data.identifiers?.length && registered === undefined)) {
    const label = data.identifierLabel === 'IMEI' ? 'El IMEI' : 'El número de serie';
    throw new Error(label + ' capturado no coincide con el registrado para este equipo.');
  }
  return { responsibleId: data.responsibleId, identifier: registered?.trim() ?? identifier };
}

export function parseReturnDetail(value: unknown): ReturnDetail {
  const row = object(value);
  const draft = row.draft === null ? null : object(row.draft);
  const identifiers = row.identifiers ?? [];
  if (typeof row.active !== 'boolean' || !Array.isArray(identifiers)) return invalid();
  return {
    assignmentId: entityId(row.assignmentId), equipmentId: entityId(row.equipmentId), responsibleId: entityId(row.responsibleId),
    responsible: text(row.responsible), model: text(row.model), area: text(row.area), location: text(row.location),
    deliveredArea: text(row.deliveredArea ?? row.area),
    identifierLabel: text(row.identifierLabel), active: row.active, equipmentVersion: text(row.equipmentVersion),
    identifiers: identifiers.map(text),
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
  const valuation = fields.valuation == null ? null : object(fields.valuation);
  const group = fields.group;
  if (group !== undefined && !Array.isArray(group)) return invalid();
  const amount = valuation ? text(valuation.amount) : '';
  if (valuation && !/^(0|[1-9][0-9]{0,9})\.\d{2}$/.test(amount)) return invalid();
  if (completeness !== null && completeness !== 'COMPLETO' && completeness !== 'INCOMPLETO') return invalid();
  return {
    version: text(row.version), printed: row.printed,
    movementId: row.movementId === null ? null : entityId(row.movementId),
    checklist: {
      equipmentVersion: text(fields.equipmentVersion), equipmentId: entityId(fields.equipmentId),
      model: text(fields.model), responsible: text(fields.responsible), area: text(fields.area), location: text(fields.location),
      deliveredArea: text(fields.deliveredArea ?? fields.area),
      ...(fields.receivedBy == null ? {} : { receivedBy: text(fields.receivedBy) }),
      identifierLabel: text(fields.identifierLabel), identifier: text(fields.identifier), date: text(fields.date),
      accessories: text(fields.accessories), condition: condition as PhysicalCondition, damage: text(fields.damage),
      backup: nullableText(fields.backup),
      completeness,
      ...(valuation ? { valuation: { amount, currency: parseCurrency(valuation.currency) } } : {}),
      ...(Array.isArray(group) ? { group: group.map(entityId) } : {}),
      handover: fields.handover == null ? null : parseHandover(fields.handover),
    },
    receipt: receipt ? { deliveredBy: text(receipt.deliveredBy), receivedBy: text(receipt.receivedBy), evidence: text(receipt.evidence) } : null,
  };
}

export function parseReturnGroupItems(value: unknown): ReturnDetail[] {
  return Array.isArray(value) ? value.map(parseReturnDetail) : invalid();
}

export function parseReturnGroup(value: unknown) {
  const row = object(value);
  return { name:text(row.name),items:parseReturnGroupItems(row.items) };
}

export function checklistInput(data: ReturnDetail, form: FormData, prefix = '', groupDate?: string) {
  const get = (field: string) => form.get(prefix + field);
  const modelOnly = data.identifierLabel === 'Id del equipo';
  const identity = verifyReturnIdentity(data,String(get('responsibleName') ?? data.responsible),
    modelOnly ? data.model : String(get('identifier') ?? ''));
  const amount = String(get('missingAmount') ?? '').trim();
  return {
    version: data.draft?.version ?? null,
    identityConfirmed: form.has(groupDate === undefined ? 'identity' : 'groupIdentity'),
    ...identity,
    date: groupDate ?? get('date'), condition:get('condition'), completeness:get('completeness'),
    accessories:get('accessories'), damage:get('damage'), backup:get('backup') || null,
    ...(form.get('receivedBy') ? { receivedBy:String(form.get('receivedBy')).trim() } : {}),
    ...(amount ? { valuation:{ amount,currency:get('missingCurrency') } } : {}),
    handover:{
      review:data.otherResponsibles > 0 ? 'NO_APLICA' : get('review'),
      reset:data.otherResponsibles > 0 ? 'NO_APLICA' : get('reset'),
      credentialChange:data.otherResponsibles > 0 ? 'NO_APLICA' : get('credentialChange'),
      documents:String(get('documents') ?? '').trim() || 'Sin documentos adicionales',
      destination:data.otherResponsibles > 0 ? 'COMPARTIDO' : get('destination'),
    },
  };
}

function parseHandover(value: unknown): ReturnHandover {
  const data = object(value);
  const review = data.review === undefined || data.review === null ? undefined : text(data.review);
  if (review !== undefined && !Object.hasOwn(handoverResults, review)) return invalid();
  const reset = text(data.reset), credentialChange = text(data.credentialChange), destination = text(data.destination);
  if (!Object.hasOwn(handoverResults, reset) || !Object.hasOwn(handoverResults, credentialChange)
    || !Object.hasOwn(handoverDestinations, destination)) return invalid();
  return {
    ...(review === undefined ? {} : { review: review as ReturnHandover['reset'] }),
    reset: reset as ReturnHandover['reset'], credentialChange: credentialChange as ReturnHandover['credentialChange'],
    destination: destination as ReturnHandover['destination'], documents: text(data.documents),
  };
}
