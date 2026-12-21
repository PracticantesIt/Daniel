import { useCallback, useId, useRef, useState } from 'react';
import { useDismiss } from '../../shared/useDismiss';
import type { GridPreferences } from '../../shared/gridPreferences';

export interface GridColumnOption {
  readonly key: string;
  readonly label: string;
  readonly required: boolean;
}

/** Menú «Vista» de la tabla: elige columnas y si los textos largos se parten en líneas. */
export function GridColumnMenu({ columns, preferences, onToggle, onWrap, onReset }: {
  columns: readonly GridColumnOption[];
  preferences: GridPreferences;
  onToggle: (key: string) => void;
  onWrap: (wrap: boolean) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(root, open, close);
  const hidden = preferences.hidden.length;
  return (
    <div className="grid-menu" ref={root}>
      <button
        type="button"
        className="secondary-button compact-button grid-menu-trigger"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 6h16M4 12h10M4 18h6" />
        </svg>
        Columnas
        {hidden > 0 && <span className="grid-menu-count">{hidden} ocultas</span>}
      </button>
      {open && (
        <div className="grid-menu-panel" id={id} role="group" aria-label="Columnas de la tabla">
          <p className="grid-menu-title">Columnas visibles</p>
          {columns.map((column) => (
            <label key={column.key} className="grid-menu-option">
              <input
                type="checkbox"
                checked={!preferences.hidden.includes(column.key)}
                disabled={column.required}
                onChange={() => onToggle(column.key)}
              />
              <span>{column.label}</span>
              {column.required && <small>siempre</small>}
            </label>
          ))}
          <hr />
          <label className="grid-menu-option">
            <input type="checkbox" checked={preferences.wrap} onChange={(event) => onWrap(event.target.checked)} />
            <span>Ajustar texto largo</span>
          </label>
          <button type="button" className="text-button grid-menu-reset" onClick={onReset}>
            Restablecer vista
          </button>
        </div>
      )}
    </div>
  );
}
