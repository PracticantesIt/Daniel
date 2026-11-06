import { Plus } from 'lucide-react';
import { choiceLabel } from './catalogChoices';
import type { Choice } from './catalogChoices';

export interface CatalogChoiceFieldProps {
  id: string;
  label: string;
  value: string;
  choices: readonly Choice[];
  onChange: (value: string) => void;
  required?: boolean;
  nameLimit: number;
  onCreate?: () => void;
  createLabel?: string;
  disabled?: boolean;
  hint?: string;
}

export function CatalogChoiceField({
  id,
  label,
  value,
  choices,
  onChange,
  required = false,
  nameLimit,
  onCreate,
  createLabel = 'Agregar opción',
  disabled = false,
  hint,
}: CatalogChoiceFieldProps) {
  const listId = id + '-choices';
  const hintId = id + '-hint';
  const maximum = choices.reduce(
    (length, choice) => Math.max(length, choiceLabel(choice).length),
    nameLimit + 80,
  );
  return (
    <div className="field">
      <div className="field-label-action">
        <label htmlFor={id}>{label}</label>
        {onCreate && (
          <button type="button" className="text-button" onClick={onCreate} disabled={disabled}>
            <Plus size={13} />
            {createLabel}
          </button>
        )}
      </div>
      <input
        id={id}
        className="form-input"
        type="text"
        autoComplete="off"
        list={listId}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={maximum}
        required={required}
        disabled={disabled}
        aria-describedby={hint ? hintId : undefined}
      />
      <datalist id={listId}>
        {choices.map((choice) => (
          <option key={choice.id} value={choiceLabel(choice)} />
        ))}
      </datalist>
      {hint && (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      )}
    </div>
  );
}
