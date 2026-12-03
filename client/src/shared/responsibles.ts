import type { EntityId } from './types';
import type { ResponsibleOption } from './records';
import { choiceLabel, resolveChoice } from './catalogChoices';
import type { Choice } from './catalogChoices';

export function responsibleLabel(person: ResponsibleOption): string {
  return choiceLabel(responsibleChoice(person));
}
export function responsibleChoice(person: ResponsibleOption) {
  return { id: person.id, name: person.name,
    searchText: person.payroll ? 'Nómina ' + person.payroll : undefined,
    detail: [person.area, person.payroll ? 'Nómina ' + person.payroll : person.equipment].filter(Boolean).join(' · ') || undefined };
}
const normalize = (value: string): string =>
  value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('es-MX');

export function responsiblePickerChoices(people: ResponsibleOption[]): Choice[] {
  const key = (name: string) => normalize(name).normalize('NFD').replace(/\p{M}/gu, '');
  const counts = new Map<string, number>();
  for (const { name } of people) {
    const label = key(name);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return people.map((person) => {
    const name = person.name.trim().replace(/\s+/gu, ' ');
    const choice = responsibleChoice({ ...person, name });
    return counts.get(key(name)) === 1
      ? { id: person.id, name, ...(choice.searchText ? { searchText: choice.searchText } : {}) }
      : choice;
  });
}
export function responsibleDestination(
  value: string,
  people: ResponsibleOption[],
  current?: { id: EntityId | null; name: string | null },
): { responsibleId: EntityId | null; responsibleName: string | null } {
  const name = value.trim().replace(/\s+/gu, ' ');
  if (!name) return { responsibleId: null, responsibleName: null };
  if (current?.id && current.name && normalize(current.name) === normalize(name))
    return { responsibleId: current.id, responsibleName: null };
  const byPayroll = people.find((person) => person.payroll === name);
  if (byPayroll) return { responsibleId: byPayroll.id, responsibleName: null };
  const choices = people.map(responsibleChoice);
  const label = resolveChoice(name, choices);
  if (label) return { responsibleId: label.id, responsibleName: null };
  if (Array.from(name).length > 180)
    throw new Error('El nombre del responsable admite un máximo de 180 caracteres.');
  return { responsibleId: null, responsibleName: name };
}
