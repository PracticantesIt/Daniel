import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Pause, Play, RotateCcw, X } from 'lucide-react';
import { base } from '../api';
import {
  createPacmanGame,
  pacmanHeight,
  pacmanIndex,
  pacmanMap,
  pacmanWidth,
  pausePacman,
  queuePacmanDirection,
  startPacman,
  tickPacman,
} from './pacmanEngine';
import type { PacmanDirection, PacmanState } from './pacmanEngine';

const directions: Readonly<Record<string, PacmanDirection>> = {
  ArrowUp: 'up',
  ArrowRight: 'right',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  w: 'up',
  d: 'right',
  s: 'down',
  a: 'left',
};

function message(game: PacmanState): string {
  if (game.status === 'ready') return game.lives < 3 ? 'Vida perdida · Pulsa Continuar' : 'Listo para jugar';
  if (game.status === 'paused') return 'En pausa · Pulsa Continuar';
  if (game.status === 'over') return 'Fin de partida';
  if (game.status === 'won') return '¡Completaste el laberinto!';
  return game.powerTicks > 0 ? 'Poder activo: atrapa fantasmas' : 'Recoge todos los puntos';
}

export function PacmanGame({ onClose, onBack }: { onClose: () => void; onBack?: () => void }) {
  const [game, setGame] = useState(createPacmanGame);
  const dialog = useRef<HTMLDialogElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  const titleId = id + '-pacman-title';
  const instructionsId = id + '-pacman-instructions';
  const running = game.status === 'running';
  const finished = game.status === 'over' || game.status === 'won';
  const powered = game.powerTicks > 0;
  const pellets = new Set(game.pellets);
  const powerPellets = new Set(game.powerPellets);
  const playerIndex = pacmanIndex(game.player);
  const ghosts = new Map(game.ghosts.map((ghost) => [pacmanIndex(ghost.position), ghost]));

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    startButton.current?.focus();
    return () => element?.close();
  }, []);

  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => setGame((current) => tickPacman(current)), 180);
    return () => window.clearInterval(interval);
  }, [running]);

  useEffect(() => {
    const pause = () => setGame((current) => pausePacman(current));
    const visibility = () => {
      if (document.hidden) pause();
    };
    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('blur', pause);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  useEffect(() => {
    if (finished || (game.status === 'ready' && game.lives < 3)) startButton.current?.focus();
  }, [finished, game.status, game.lives]);

  function changeDirection(direction: PacmanDirection) {
    setGame((current) => queuePacmanDirection(current, direction));
  }

  function keyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.nativeEvent.isComposing
    )
      return;
    const key = Object.hasOwn(directions, event.key) ? event.key : event.key.toLowerCase();
    const direction = Object.hasOwn(directions, key) ? directions[key] : undefined;
    if (!direction) return;
    event.preventDefault();
    changeDirection(direction);
  }

  function playPause() {
    if (running) {
      setGame((current) => pausePacman(current));
      startButton.current?.focus();
    } else {
      if (finished) setGame(() => startPacman(createPacmanGame()));
      else setGame((current) => startPacman(current));
      board.current?.focus();
    }
  }

  return (
    <dialog
      ref={dialog}
      className="admin-dialog pacman-dialog"
      aria-labelledby={titleId}
      aria-describedby={instructionsId}
      onKeyDown={keyDown}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-heading pacman-heading">
        <div className="pacman-header-copy">
          <img src={base + 'grammer-helper-pixel.png'} alt="" width="28" height="28" />
          <h2 id={titleId}>Pac-GRAMMER</h2>
        </div>
        <div className="pacman-header-actions">
          {onBack && (
            <button
              type="button"
              className="icon-button"
              aria-label="Volver al menú"
              title="Volver al menú"
              onClick={onBack}
            >
              <ArrowLeft size={20} aria-hidden="true" />
            </button>
          )}
          <button type="button" className="icon-button" aria-label="Cerrar juego" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="pacman-game">
        <div className="pacman-scoreboard">
          <span>
            Puntos <strong className="pacman-score">{game.score}</strong>
          </span>
          <span>
            Vidas <strong className="pacman-lives">{game.lives}</strong>
          </span>
          <span className={'pacman-power-label' + (powered ? ' is-powered' : '')}>
            {powered ? 'Poder activo' : 'Superpunto +50'}
          </span>
        </div>
        <div
          ref={board}
          className="pacman-board"
          role="img"
          aria-label="Laberinto Pac-GRAMMER. El logo con halo blanco es tu personaje; recoge los puntos y evita los fantasmas."
          aria-describedby={instructionsId}
          tabIndex={0}
          data-status={game.status}
          data-player-index={playerIndex}
          data-pellets={game.pellets.length + game.powerPellets.length}
          data-power={powered}
          style={{
            gridTemplateColumns: 'repeat(' + pacmanWidth + ', minmax(0, 1fr))',
            gridTemplateRows: 'repeat(' + pacmanHeight + ', minmax(0, 1fr))',
          }}
        >
          {Array.from({ length: pacmanWidth * pacmanHeight }, (_, index) => {
            const wall = pacmanMap[Math.floor(index / pacmanWidth)]?.[index % pacmanWidth] === '#';
            const ghost = ghosts.get(index);
            return (
              <span
                key={index}
                aria-hidden="true"
                data-cell={index}
                className={'pacman-cell' + (wall ? ' is-wall' : '')}
              >
                {pellets.has(index) && <span className="pacman-pellet" />}
                {powerPellets.has(index) && <span className="pacman-power-pellet" />}
                {ghost && (
                  <span
                    className={
                      'pacman-ghost pacman-ghost-' +
                      (ghost.id % 2) +
                      (powered ? ' is-frightened' : '') +
                      (ghost.respawnTicks > 0 ? ' is-returning' : '')
                    }
                    data-ghost-id={ghost.id}
                  >
                    <span />
                    <span />
                  </span>
                )}
                {index === playerIndex && (
                  <span className="pacman-player" data-invulnerable={game.invulnerableTicks > 0}>
                    <img src={base + 'grammer-helper-pixel.png'} alt="" draggable={false} />
                  </span>
                )}
              </span>
            );
          })}
        </div>
        <p className="pacman-status" role="status" aria-live="polite" aria-atomic="true">
          {message(game)}
          <span className="sr-only">
            . Vidas: {game.lives}. Puntos: {game.score}.
          </span>
        </p>
        <div className="pacman-actions">
          <button
            ref={startButton}
            type="button"
            className="primary-button pacman-primary"
            onClick={playPause}
          >
            {running ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            {running
              ? 'Pausar'
              : game.status === 'paused' || (game.status === 'ready' && game.lives < 3)
                ? 'Continuar'
                : finished
                  ? 'Volver a jugar'
                  : 'Iniciar juego'}
          </button>
          <button
            type="button"
            className="secondary-button pacman-restart"
            onClick={() => {
              setGame(() => createPacmanGame());
              startButton.current?.focus();
            }}
          >
            <RotateCcw size={16} aria-hidden="true" />
            Reiniciar
          </button>
        </div>
        <div className="pacman-direction-pad" role="group" aria-label="Dirección del personaje">
          <button
            type="button"
            className="pacman-direction pacman-direction-up"
            aria-label="Arriba"
            disabled={!running}
            onClick={() => changeDirection('up')}
          >
            <ArrowUp size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="pacman-direction pacman-direction-left"
            aria-label="Izquierda"
            disabled={!running}
            onClick={() => changeDirection('left')}
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="pacman-direction pacman-direction-down"
            aria-label="Abajo"
            disabled={!running}
            onClick={() => changeDirection('down')}
          >
            <ArrowDown size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="pacman-direction pacman-direction-right"
            aria-label="Derecha"
            disabled={!running}
            onClick={() => changeDirection('right')}
          >
            <ArrowRight size={20} aria-hidden="true" />
          </button>
        </div>
        <p id={instructionsId} className="pacman-instructions">
          Flechas, WASD o botones de dirección.
          <span className="pacman-extra-hint">
            {' '}
            Los superpuntos permiten atrapar fantasmas; al salir de la ventana se pausa.
          </span>
        </p>
      </div>
    </dialog>
  );
}
