import type { EntityId } from './types';
import type { ResponsibleOption } from './records';
import { choiceLabel, resolveChoice } from './catalogChoices';

export function responsibleLabel(person: ResponsibleOption): string {
  return choiceLabel(responsibleChoice(person));
}
export function responsibleChoice(person: ResponsibleOption) {
  return { id: person.id, name: person.name, detail: [person.area, person.equipment].filter(Boolean).join(' · ') || undefined };
}
const normalize = (value: string): string =>
  value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('es-MX');
export function responsibleDestination(
  value: string,
  people: ResponsibleOption[],
  current?: { id: EntityId | null; name: string | null },
): { responsibleId: EntityId | null; responsibleName: string | null } {
  const name = value.trim().replace(/\s+/gu, ' ');
  if (!name) return { responsibleId: null, responsibleName: null };
  if (current?.id && current.name && normalize(current.name) === normalize(name))
    return { responsibleId: current.id, responsibleName: null };
  const choices = people.map(responsibleChoice);
  const label = resolveChoice(name, choices);
  if (label) return { responsibleId: label.id, responsibleName: null };
  if (Array.from(name).length > 180)
    throw new Error('El nombre del responsable admite un máximo de 180 caracteres.');
  return { responsibleId: null, responsibleName: name };
}
