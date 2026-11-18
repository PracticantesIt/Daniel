import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { ChevronDown } from 'lucide-react';

interface FilterOption {
  value: string;
  label: string;
}

export function FilterSelectField({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: readonly FilterOption[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [opensUp, setOpensUp] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const typed = useRef('');
  const typingTimer = useRef<number | null>(null);
  const id = useId();
  const listId = id + '-options';
  const selected = options.find((option) => option.value === value);

  function show() {
    setActive(Math.max(0, options.findIndex((option) => option.value === value)));
    setOpen(true);
  }
  function choose(index: number) {
    if (options[index]) onChange(options[index].value);
    setOpen(false);
  }
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === 'Tab') {
      setOpen(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) show();
      else setActive((index) => Math.max(0, Math.min(options.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))));
    } else if (open && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      setActive(event.key === 'Home' ? 0 : Math.max(0, options.length - 1));
    } else if (open && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      choose(active);
    } else if (event.key.length === 1 && event.key !== ' ') {
      event.preventDefault();
      const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es-MX');
      const next = typed.current + event.key;
      let index = options.findIndex((option) => normalize(option.label).startsWith(normalize(next)));
      if (index < 0) index = options.findIndex((option) => normalize(option.label).startsWith(normalize(event.key)));
      const match = options[index];
      typed.current = match ? (normalize(match.label).startsWith(normalize(next)) ? next : event.key) : '';
      if (match) { setActive(index); setOpen(true); }
      if (typingTimer.current !== null) window.clearTimeout(typingTimer.current);
      typingTimer.current = window.setTimeout(() => { typed.current = ''; }, 700);
    }
  }

  useEffect(() => () => {
    if (typingTimer.current !== null) window.clearTimeout(typingTimer.current);
  }, []);
  useEffect(() => {
    if (!open) return;
    function position() {
      const bounds = field.current?.getBoundingClientRect();
      if (!bounds) return;
      const below = window.innerHeight - bounds.bottom;
      setOpensUp(below < Math.min(240, window.innerHeight * .35) + 8 && bounds.top > below);
    }
    function outside(event: globalThis.PointerEvent) {
      if (event.target instanceof Node && !field.current?.contains(event.target)) setOpen(false);
    }
    position();
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(listId + '-' + active)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, listId]);

  return (
    <div className={'field filter-select-field' + (opensUp ? ' opens-up' : '')} ref={field}
      onBlur={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}>
      <span className="filter-select-label" id={id + '-label'}>{label}</span>
      <button type="button" className="form-input filter-select-trigger" role="combobox"
        aria-labelledby={id + '-label'} aria-expanded={open} aria-controls={listId}
        aria-activedescendant={open ? listId + '-' + active : undefined} aria-haspopup="listbox"
        onKeyDown={onKeyDown} onClick={() => open ? setOpen(false) : show()}>
        <span>{selected?.label ?? 'Selecciona una opción'}</span><ChevronDown size={17} aria-hidden="true" />
      </button>
      {open && <ul id={listId} role="listbox" aria-label={label + ': opciones'} className="filter-select-popup">
        {options.map((option, index) => <li key={option.value} id={listId + '-' + index} role="option"
          aria-selected={option.value === value} className={'filter-select-option' + (index === active ? ' is-active' : '')}
          onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActive(index)}
          onClick={() => choose(index)}>{option.label}</li>)}
      </ul>}
    </div>
  );
}
