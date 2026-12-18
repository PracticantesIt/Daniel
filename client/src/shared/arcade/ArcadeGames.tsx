import { useEffect, useId, useRef, useState } from 'react';
import type { ComponentType, ReactNode, RefObject } from 'react';
import { ArrowLeft, ArrowRight, Gamepad2, RotateCcw, X } from 'lucide-react';
import { base } from '../api';

type ArcadeGameKey = 'snake' | 'pacman';
interface ArcadeGameProps {
  onClose: () => void;
  onBack?: () => void;
}
type GameComponent = ComponentType<ArcadeGameProps>;

function ArcadeDialog({
  children,
  onClose,
  initialFocus,
}: {
  children: ReactNode;
  onClose: () => void;
  initialFocus?: RefObject<HTMLButtonElement | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    (initialFocus?.current ?? closeButton.current)?.focus();
    return () => element?.close();
  }, [initialFocus]);
  return (
    <dialog
      ref={dialog}
      className="admin-dialog arcade-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-heading arcade-heading">
        <div>
          <h2 id={titleId}>GRAMMER Arcade</h2>
          <p>El rincón secreto del ayudante.</p>
        </div>
        <button
          ref={closeButton}
          className="icon-button"
          type="button"
          aria-label="Cerrar arcade"
          onClick={onClose}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function ArcadeGames({ onClose }: { onClose: () => void }) {
  const [selected, setSelected] = useState<ArcadeGameKey | null>(null);
  const [games, setGames] = useState<Partial<Record<ArcadeGameKey, GameComponent>>>({});
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const lastSelected = useRef<ArcadeGameKey>('snake');
  const snakeButton = useRef<HTMLButtonElement>(null);
  const pacmanButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (selected === null || games[selected]) return;
    let active = true;
    const load =
      selected === 'snake'
        ? import('./SnakeGame').then((module) => module.SnakeGame)
        : import('./PacmanGame').then((module) => module.PacmanGame);
    void load
      .then((Game) => {
        if (active) setGames((previous) => ({ ...previous, [selected]: Game }));
      })
      .catch(() => {
        if (active) setError('No se pudo cargar el juego. Puedes intentarlo de nuevo o elegir otro.');
      });
    return () => {
      active = false;
    };
  }, [selected, games, revision]);

  function chooseGame(game: ArcadeGameKey) {
    lastSelected.current = game;
    setError('');
    setSelected(game);
  }

  function backToMenu() {
    setError('');
    setSelected(null);
  }

  const Game = selected ? games[selected] : undefined;
  if (Game) return <Game onClose={onClose} onBack={backToMenu} />;

  if (selected) {
    const title = selected === 'snake' ? 'Snake' : 'Pac-GRAMMER';
    return (
      <ArcadeDialog key="loading" onClose={onClose}>
        <div className="arcade-body arcade-loading">
          {error ? <p role="alert">{error}</p> : <p role="status">Preparando {title}…</p>}
          <div className="arcade-load-actions">
            <button type="button" className="secondary-button" onClick={backToMenu}>
              <ArrowLeft size={16} aria-hidden="true" />
              Volver al menú
            </button>
            {error && (
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setError('');
                  setRevision((value) => value + 1);
                }}
              >
                <RotateCcw size={16} aria-hidden="true" />
                Reintentar
              </button>
            )}
          </div>
        </div>
      </ArcadeDialog>
    );
  }

  return (
    <ArcadeDialog
      key="menu"
      onClose={onClose}
      initialFocus={lastSelected.current === 'pacman' ? pacmanButton : snakeButton}
    >
      <div className="arcade-body">
        <p className="arcade-intro">Encontraste el easter egg. ¿Cuál quieres jugar?</p>
        <div className="arcade-choices">
          <button
            ref={snakeButton}
            className="arcade-choice"
            type="button"
            data-arcade-game="snake"
            onClick={() => chooseGame('snake')}
          >
            <span className="arcade-game-icon" aria-hidden="true">
              <Gamepad2 size={28} />
            </span>
            <span className="arcade-game-copy">
              <strong>Snake</strong>
              <span>Crece, recoge comida y evita las paredes.</span>
            </span>
            <ArrowRight className="arcade-game-arrow" size={18} aria-hidden="true" />
          </button>
          <button
            ref={pacmanButton}
            className="arcade-choice"
            type="button"
            data-arcade-game="pacman"
            onClick={() => chooseGame('pacman')}
          >
            <span className="arcade-game-icon arcade-mascot" aria-hidden="true">
              <img src={base + 'grammer-helper-pixel.png'} alt="" width="42" height="42" draggable={false} />
            </span>
            <span className="arcade-game-copy">
              <strong>Pac-GRAMMER</strong>
              <span>Recorre el laberinto con la mascota de GRAMMER.</span>
            </span>
            <ArrowRight className="arcade-game-arrow" size={18} aria-hidden="true" />
          </button>
        </div>
        <p className="arcade-instructions">
          Flechas, WASD o controles en pantalla. Tú decides cuándo iniciar.
        </p>
      </div>
    </ArcadeDialog>
  );
}
