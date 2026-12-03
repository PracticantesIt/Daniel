import type { EntityId } from './types';

export interface Choice {
  id: EntityId;
  name: string;
  detail?: string;
  searchText?: string;
  active?: boolean;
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

export function choiceLabel(choice: Choice, choices: readonly Choice[] = []): string {
  const label = choice.name + (choice.detail ? ' · ' + choice.detail : '');
  const matches = choices.filter((item) => normalize(item.name + (item.detail ? ' · ' + item.detail : '')) === normalize(label))
    .slice().sort((a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id));
  const index = matches.findIndex((item) => item.id === choice.id);
  return matches.length > 1 && index >= 0 ? label + ' · Opción ' + (index + 1) : label;
}

export function choiceLabels(choices: readonly Choice[]): Map<EntityId, string> {
  const groups = new Map<string, Choice[]>();
  for (const choice of choices) {
    const label = choiceLabel(choice);
    const group = groups.get(normalize(label)) ?? [];
    group.push(choice);
    groups.set(normalize(label), group);
  }
  const labels = new Map<EntityId, string>();
  for (const group of groups.values()) {
    group.sort((a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id));
    group.forEach((choice, index) => labels.set(choice.id,
      choiceLabel(choice) + (group.length > 1 ? ' · Opción ' + (index + 1) : '')));
  }
  return labels;
}

export function resolveChoice<T extends Choice>(
  value: string,
  choices: readonly T[],
  currentId?: EntityId | null,
): T | null {
  const name = normalize(value);
  if (!name) return null;

  const labels = choiceLabels(choices);
  const explicit = choices.find((choice) => normalize(labels.get(choice.id) ?? '') === name);
  if (explicit) return explicit;

  const current = choices.find((choice) => choice.id === currentId && normalize(choice.name) === name);
  if (current) return current;

  const matches = choices.filter((choice) => normalize(choice.name) === name);
  if (matches.length > 1)
    throw new Error('Hay varias opciones con ese nombre. Selecciona una sugerencia y confirma su área.');
  return matches[0] ?? null;
}
