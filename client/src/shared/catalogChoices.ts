import type { EntityId } from './types';

export interface Choice {
  id: EntityId;
  name: string;
  detail?: string;
  active?: boolean;
}

export function choiceLabel(choice: Choice): string {
  return choice.name + (choice.detail ? ' · ' + choice.detail : '') + ' · Id ' + choice.id;
}

const normalize = (value: string): string =>
  value
    .normalize('NFC')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLocaleUpperCase('es-MX')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .normalize('NFC');

export function resolveChoice<T extends Choice>(
  value: string,
  choices: readonly T[],
  currentId?: EntityId | null,
): T | null {
  const name = normalize(value);
  if (!name) return null;

  const explicit = choices.find((choice) => normalize(choiceLabel(choice)) === name);
  if (explicit) return explicit;

  const current = choices.find((choice) => choice.id === currentId && normalize(choice.name) === name);
  if (current) return current;

  const matches = choices.filter((choice) => normalize(choice.name) === name);
  if (matches.length > 1)
    throw new Error('Hay varias opciones con ese nombre. Selecciona una de las sugerencias que muestran su Id.');
  return matches[0] ?? null;
}
