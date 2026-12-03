import { useId, useState } from 'react';
import { CatalogChoiceField } from './CatalogChoiceField';
import type { Choice } from './catalogChoices';

export function PersonChoiceField({
  label,
  name,
  choices,
  initial,
  selectionName,
}: {
  label: string;
  name: string;
  choices: readonly Choice[];
  initial?: { name: string; id?: Choice['id'] };
  selectionName?: string;
}) {
  const id = useId();
  const [value, setValue] = useState(initial?.name ?? '');
  const [selected, setSelected] = useState<Choice['id'] | null>(initial?.id ?? null);
  const byPayroll = !selected ? choices.find((choice) => choice.searchText === 'Nómina ' + value.trim()) : undefined;
  return (
    <div>
      <CatalogChoiceField
        id={id}
        label={label}
        value={value}
        choices={choices}
        selectedChoiceId={selected}
        onChange={(input) => {
          setValue(input);
          setSelected(null);
        }}
        onSelect={(choice) => {
          setValue(choice.name);
          setSelected(choice.id);
        }}
        placeholder="Busca por nombre o nómina"
        showDetails={false}
        floating
        nameLimit={180}
        required
      />
      <input type="hidden" name={name} value={byPayroll?.name ?? value} />
      {selectionName && <input type="hidden" name={selectionName} value={selected ?? byPayroll?.id ?? ''} />}
    </div>
  );
}
