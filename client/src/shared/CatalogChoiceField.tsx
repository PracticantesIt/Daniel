import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { choiceLabels } from './catalogChoices';
import type { Choice } from './catalogChoices';

export interface CatalogChoiceFieldProps {
  id: string;
  label: string;
  value: string;
  choices: readonly Choice[];
  onChange: (value: string) => void;
  onOpen?: () => void;
  onSelect?: (choice: Choice) => void;
  selectedChoiceId?: Choice['id'] | null;
  showDetails?: boolean;
  required?: boolean;
  nameLimit: number;
  onCreate?: () => void;
  createLabel?: string;
  disabled?: boolean;
  hint?: string;
  placeholder?: string;
  floating?: boolean;
  emptyMessage?: string;
}

function normalized(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLocaleLowerCase('es-MX');
}

export function filterCatalogChoices<T extends Choice>(choices: readonly T[], query: string): readonly T[] {
  const term = normalized(query);
  const labels = choiceLabels(choices);
  return term ? choices.filter((choice) => matchesChoice(choice, labels.get(choice.id) ?? '', term)) : choices;
}

function matchesChoice(choice: Choice, label: string, normalizedQuery: string) {
  return normalized(label).includes(normalizedQuery) ||
    Boolean(choice.searchText && normalized(choice.searchText).includes(normalizedQuery));
}

export function CatalogChoiceField({
  id,
  label,
  value,
  choices,
  onChange,
  onOpen,
  onSelect,
  selectedChoiceId,
  showDetails = true,
  required = false,
  nameLimit,
  onCreate,
  createLabel = 'Agregar opción',
  disabled = false,
  hint,
  placeholder,
  floating = false,
  emptyMessage,
}: CatalogChoiceFieldProps) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(true);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [opensUp, setOpensUp] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const skipFocus = useRef(false);
  const listId = id + '-choices';
  const hintId = id + '-hint';
  const labels = useMemo(() => choiceLabels(choices), [choices]);
  const term = normalized(value);
  const visible = showAll ? choices : choices.filter((choice) => matchesChoice(choice, labels.get(choice.id) ?? '', term));
  const active = visible[activeIndex];
  const sameName = choices.filter((choice) => normalized(choice.name) === normalized(value));
  const selected =
    choices.find((choice) => choice.id === selectedChoiceId && normalized(choice.name) === normalized(value)) ??
    choices.find((choice) => labels.get(choice.id) === value) ??
    (sameName.length === 1 ? sameName[0] : undefined);
  const maximum = choices.reduce(
    (length, choice) => Math.max(length, (labels.get(choice.id) ?? '').length),
    nameLimit + 80,
  );

  function unavailable(): boolean {
    return (
      disabled ||
      Boolean(input.current?.matches(':disabled')) ||
      Boolean(input.current?.closest('fieldset[disabled]'))
    );
  }

  function close() {
    setOpen(false);
    setActiveIndex(-1);
  }

  function openAll() {
    if (unavailable()) return;
    onOpen?.();
    setShowAll(true);
    setActiveIndex(-1);
    setOpen(true);
  }

  function focusInput() {
    skipFocus.current = true;
    input.current?.focus();
    skipFocus.current = false;
  }

  function select(choice: Choice) {
    if (unavailable()) return;
    if (onSelect) onSelect(choice);
    else onChange(labels.get(choice.id) ?? choice.name);
    close();
    focusInput();
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (unavailable() || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing)
      return;
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const all = open ? visible : choices;
      if (!open) openAll();
      setActiveIndex((current) => {
        if (all.length === 0) return -1;
        if (!open || current < 0) return event.key === 'ArrowDown' ? 0 : all.length - 1;
        return Math.max(0, Math.min(all.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)));
      });
    } else if (open && !event.shiftKey && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      setActiveIndex(visible.length ? (event.key === 'Home' ? 0 : visible.length - 1) : -1);
    } else if (open && event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (active) select(active);
    }
  }

  useEffect(() => {
    if (!open) return;
    function outside(event: globalThis.PointerEvent) {
      if (event.target instanceof Node && !field.current?.contains(event.target)) close();
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  useEffect(() => {
    if (!open || !floating) return;
    function position() {
      const bounds = field.current?.getBoundingClientRect();
      if (!bounds) return;
      const below = window.innerHeight - bounds.bottom;
      setOpensUp(below < Math.min(220, window.innerHeight * .35) + 8 && bounds.top > below);
    }
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open, floating]);

  useEffect(() => {
    if (disabled) close();
  }, [disabled]);

  useEffect(() => {
    if (open && active)
      document.getElementById(listId + '-' + active.id)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, listId]);

  return (
    <div
      ref={field}
      className={'field catalog-choice-field' + (floating ? ' is-floating' : '') + (floating && opensUp ? ' opens-up' : '')}
      onBlur={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
          close();
      }}
    >
      <div className="field-label-action">
        <label htmlFor={id}>{label}</label>
        {onCreate && (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              if (unavailable()) return;
              close();
              onCreate();
            }}
            disabled={disabled}
          >
            <Plus size={13} aria-hidden="true" />
            {createLabel}
          </button>
        )}
      </div>
      <div className="catalog-choice-control">
        <input
          ref={input}
          id={id}
          className="form-input catalog-choice-input"
          type="text"
          role="combobox"
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(event) => {
            if (unavailable()) return;
            onChange(event.target.value);
            setShowAll(false);
            setActiveIndex(-1);
            setOpen(true);
          }}
          onFocus={() => {
            if (!skipFocus.current) openAll();
          }}
          onClick={() => {
            if (!open) openAll();
          }}
          onKeyDown={keyDown}
          maxLength={maximum}
          required={required}
          disabled={disabled}
          aria-expanded={open && !disabled}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && active ? listId + '-' + active.id : undefined}
          aria-describedby={hint ? hintId : undefined}
        />
        <button
          type="button"
          className="catalog-choice-toggle"
          disabled={disabled}
          aria-label={(open && showAll ? 'Ocultar opciones de ' : 'Mostrar todas las opciones de ') + label}
          aria-expanded={open && !disabled}
          aria-controls={listId}
          onClick={() => {
            if (unavailable()) return;
            if (open && showAll) close();
            else openAll();
            focusInput();
          }}
        >
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      </div>
      {open && !disabled && (
        <div className="catalog-choice-popup">
          <ul
            id={listId}
            className="catalog-choice-list"
            role="listbox"
            aria-label={label + ': opciones registradas'}
          >
            {visible.map((choice, index) => (
              <li key={choice.id} role="none">
                <button
                  id={listId + '-' + choice.id}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={selected?.id === choice.id}
                  aria-label={showDetails ? undefined : labels.get(choice.id)}
                  title={showDetails ? undefined : choice.detail}
                  className={'catalog-choice-option' + (index === activeIndex ? ' is-active' : '')}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => select(choice)}
                >
                  <span className="catalog-choice-name">{choice.name}</span>
                  {showDetails && <span className="catalog-choice-detail">
                    {(labels.get(choice.id) ?? '').slice(choice.name.length).replace(/^ · /, '')}
                    {choice.active === false ? ' · Inactiva' : ''}
                  </span>}
                </button>
              </li>
            ))}
          </ul>
          {visible.length === 0 && (
            <p className="catalog-choice-empty" role="status">
              {emptyMessage ?? (choices.length ? 'No hay coincidencias.' : 'No hay opciones registradas.')}
              {onCreate && <span> Puedes escribir un nombre y usar {createLabel}.</span>}
            </p>
          )}
        </div>
      )}
      {hint && (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      )}
    </div>
  );
}
