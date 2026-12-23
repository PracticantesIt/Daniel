import { entityId, integer, nullableText, object, text } from '../../shared/types';
import type { EntityId } from '../../shared/types';
import { labelQrPrefix } from '../../shared/labelQr';

export interface CountItem { id: EntityId; model: string; serial: string | null; person: string | null; area: string | null }
export interface CountSummary {
  id: EntityId; name: string; areaId: string | null; area: string | null; createdBy: string; createdAt: string; closedAt: string | null;
  expected: number; found: number; missing: number; unexpected: number;
}
export interface CountDetail extends CountSummary { missingItems: CountItem[]; unexpectedItems: CountItem[] }
export type ScanResult = 'ENCONTRADO' | 'REPETIDO' | 'FUERA_DE_ALCANCE';
export interface ScanOutcome { result: ScanResult; equipment: CountItem; count: CountSummary }

function parseItem(value: unknown): CountItem {
  const row = object(value);
  return { id: entityId(row.id), model: text(row.model), serial: nullableText(row.serial), person: nullableText(row.person), area: nullableText(row.area) };
}
export function parseCountSummary(value: unknown): CountSummary {
  const row = object(value);
  return {
    id: entityId(row.id), name: text(row.name), areaId: nullableText(row.areaId), area: nullableText(row.area), createdBy: text(row.createdBy),
    createdAt: text(row.createdAt), closedAt: nullableText(row.closedAt), expected: integer(row.expected), found: integer(row.found),
    missing: integer(row.missing), unexpected: integer(row.unexpected),
  };
}
export function parseCountList(value: unknown): CountSummary[] {
  const items = object(value).items;
  if (!Array.isArray(items)) throw new Error('Respuesta de conteos inválida.');
  return items.map(parseCountSummary);
}
export function parseCountDetail(value: unknown): CountDetail {
  const row = object(value);
  const list = (key: string) => Array.isArray(row[key]) ? (row[key] as unknown[]).map(parseItem) : [];
  return { ...parseCountSummary(value), missingItems: list('missingItems'), unexpectedItems: list('unexpectedItems') };
}
export function parseScanOutcome(value: unknown): ScanOutcome {
  const row = object(value);
  const result = row.result;
  if (result !== 'ENCONTRADO' && result !== 'REPETIDO' && result !== 'FUERA_DE_ALCANCE') throw new Error('Resultado de lectura inválido.');
  return { result, equipment: parseItem(row.equipment), count: parseCountSummary(row.count) };
}

/**
 * Interpreta lo que llega del lector: el QR de la etiqueta (solo se toma el ID, nunca las credenciales),
 * un folio como 2-42 o, si no, un serial o código de inventario escrito a mano.
 */
export function scanPayload(raw: string): { equipmentId: string } | { code: string } | null {
  const value = raw.trim();
  if (!value) return null;
  const marker = value.indexOf(labelQrPrefix);
  if (marker >= 0) {
    const id = value.slice(marker + labelQrPrefix.length).split('/')[0] ?? '';
    return /^[1-9][0-9]{0,19}$/.test(id) ? { equipmentId: id } : null;
  }
  const folio = /^(?:ID\s+)?2-([1-9][0-9]{0,19})$/i.exec(value);
  if (folio) return { equipmentId: folio[1]! };
  return value.length <= 100 ? { code: value } : null;
}
