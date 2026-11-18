import type { EntityId } from './types';
import type { ResponsibleOption } from './records';
import { choiceLabel } from './catalogChoices';

export function responsibleLabel(person: ResponsibleOption): string {
  return person.name + ' · Id ' + person.id;
}
export function responsibleChoice(person: ResponsibleOption) {
  return { id: person.id, name: person.name, detail: person.area ?? undefined };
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
  const label = people.find((person) =>
    normalize(responsibleLabel(person)) === normalize(name) ||
    normalize(choiceLabel(responsibleChoice(person))) === normalize(name),
  );
  if (label) return { responsibleId: label.id, responsibleName: null };
  if (current?.id && current.name && normalize(current.name) === normalize(name))
    return { responsibleId: current.id, responsibleName: null };
  if (Array.from(name).length > 180)
    throw new Error('El nombre del responsable admite un máximo de 180 caracteres.');
  return { responsibleId: null, responsibleName: name };
}
