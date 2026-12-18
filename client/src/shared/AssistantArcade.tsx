import { useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import { RecordDialog } from './RecordsUI';

type Game = ComponentType<{ onClose: () => void }>;

/** Carga los minijuegos la primera vez que se abren y los conserva. */
export function useArcadeGames(open: boolean) {
  const [Game, setGame] = useState<Game | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!open || Game) return;
    let active = true;
    setError('');
    void import('./arcade/ArcadeGames')
      .then((module) => {
        if (active) setGame(() => module.ArcadeGames);
      })
      .catch(() => {
        if (active) setError('No se pudieron cargar los minijuegos. Puedes volver a intentarlo.');
      });
    return () => {
      active = false;
    };
  }, [open, Game, revision]);
  return { Game, error, retry: () => setRevision((value) => value + 1) };
}

/** Diálogo mientras cargan los minijuegos o si fallaron. */
export function ArcadeLoadingDialog({ error, onRetry, onClose }: { error: string; onRetry: () => void; onClose: () => void }) {
  return (
    <RecordDialog title="GRAMMER Arcade" subtitle="Easter egg" onClose={onClose}>
      <div className="record-body">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button
              type="button"
              className="secondary-button"
              onClick={onRetry}
            >
              Reintentar
            </button>
          </>
        ) : (
          <p role="status">Preparando juegos…</p>
        )}
      </div>
    </RecordDialog>
  );
}
