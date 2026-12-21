import { useCallback, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useDismiss } from '../../shared/useDismiss';

export interface RowMenuItem {
  readonly label: string;
  readonly ariaLabel: string;
  readonly icon: ReactNode;
  readonly danger?: boolean;
  readonly onSelect: () => void;
}

/** Menú «Más acciones» de una fila. Se coloca con posición fija para no quedar recortado por la tabla. */
export function RowMenu({ label, items }: { label: string; items: readonly RowMenuItem[] }) {
  const [place, setPlace] = useState<{ top: number; right: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useCallback(() => setPlace(null), []);
  useDismiss(root, place !== null, close);
  if (items.length === 0) return null;
  return (
    <div className="row-menu" ref={root}>
      <button
        type="button"
        className="icon-button"
        aria-label={label}
        title="Más acciones"
        aria-haspopup="true"
        aria-expanded={place !== null}
        aria-controls={id}
        onClick={(event) => {
          if (place) return close();
          const box = event.currentTarget.getBoundingClientRect();
          setPlace({ top: box.bottom + 4, right: Math.max(8, window.innerWidth - box.right) });
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {place && (
        <div className="row-menu-panel" id={id} role="group" aria-label="Más acciones" style={{ top: place.top, right: place.right }}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              className={'row-menu-item' + (item.danger ? ' danger' : '')}
              aria-label={item.ariaLabel}
              onClick={() => {
                close();
                item.onSelect();
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
