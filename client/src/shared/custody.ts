import { entityId, invalid, object, text } from './types';
import type { DeviceType, EntityId } from './types';
export interface ModelPrice {
  id: EntityId;
  modelId: EntityId;
  model: string;
  brand: string;
  type: DeviceType;
  label: string;
  amount: string;
  currency: Currency;
  active: boolean;
  version: string;
}
export type Currency = 'MXN' | 'USD';
export function parseCurrency(value: unknown): Currency {
  return value === 'MXN' || value === 'USD' ? value : invalid();
}
function amount(value: unknown): string {
  const result = text(value);
  return /^(0|[1-9][0-9]{0,9})\.[0-9]{2}$/.test(result) ? result : invalid();
}
export function parsePrice(value: unknown): ModelPrice {
  const r = object(value);
  if (
    typeof r.active !== 'boolean' ||
    !['MXN', 'USD'].includes(text(r.currency)) ||
    !['LAPTOP', 'PC', 'TELEFONO', 'OTRO'].includes(text(r.type))
  )
    return invalid();
  return {
    id: entityId(r.id),
    modelId: entityId(r.modelId),
    model: text(r.model),
    brand: text(r.brand),
    type: r.type as DeviceType,
    label: text(r.label),
    amount: amount(r.amount),
    currency: parseCurrency(r.currency),
    active: r.active,
    version: text(r.version),
  };
}
export function parsePrices(value: unknown): ModelPrice[] {
  return Array.isArray(value) ? value.map(parsePrice) : invalid();
}
export interface CustodyRecord {
  id: EntityId;
  date: string;
  model: string;
  amount: string;
  currency: Currency;
  createdAt: string;
}
export function parseCustodyList(value: unknown): CustodyRecord[] {
  return Array.isArray(value)
    ? value.map((value) => {
        const r = object(value);
        return {
          id: entityId(r.id),
          date: text(r.date),
          model: text(r.model),
          amount: amount(r.amount),
          currency: parseCurrency(r.currency),
          createdAt: text(r.createdAt),
        };
      })
    : invalid();
}
export function peso(value: string, currency: Currency = 'MXN'): string {
  return (
    new Intl.NumberFormat('es-MX', { style: 'currency', currency }).format(Number(value)) + ' ' + currency
  );
}
export function mexicoToday(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
