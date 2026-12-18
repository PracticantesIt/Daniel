import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Pause, Play, RotateCcw, X } from 'lucide-react';
import {
  createSnakeGame,
  pauseSnake,
  queueSnakeDirection,
  snakeBoardSize,
  startSnake,
  tickSnake,
} from './snakeEngine';
import type { SnakeDirection, SnakeState } from './snakeEngine';

const directions: Readonly<Record<string, SnakeDirection>> = {
  ArrowUp: 'up',
  ArrowRight: 'right',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  w: 'up',
  d: 'right',
  s: 'down',
  a: 'left',
};

function gameMessage(game: SnakeState): string {
  if (game.status === 'ready') return 'Inicia cuando estés listo.';
  if (game.status === 'paused') return 'En pausa. Continúa cuando quieras.';
  if (game.status === 'over') return 'Fin de partida. Vuelve a intentarlo.';
  if (game.status === 'won') return '¡Tablero completo! Ganaste.';
  return 'Evita las paredes y tu propia cola.';
}

export function SnakeGame({ onClose, onBack }: { onClose: () => void; onBack?: () => void }) {
  const [game, setGame] = useState(createSnakeGame);
  const dialog = useRef<HTMLDialogElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  const titleId = id + '-snake-title';
  const instructionsId = id + '-snake-instructions';
  const running = game.status === 'running';
  const finished = game.status === 'over' || game.status === 'won';
  const occupied = new Set(game.snake.map((point) => point.y * snakeBoardSize + point.x));
  const head = game.snake[0];
  const headIndex = head ? head.y * snakeBoardSize + head.x : -1;
  const foodIndex = game.food ? game.food.y * snakeBoardSize + game.food.x : -1;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    startButton.current?.focus();
    return () => element?.close();
  }, []);

  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => setGame((current) => tickSnake(current)), 150);
    return () => window.clearInterval(interval);
  }, [running]);

  useEffect(() => {
    const pause = () => setGame((current) => pauseSnake(current));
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

  function changeDirection(direction: SnakeDirection) {
    setGame((current) => queueSnakeDirection(current, direction));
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
      setGame((current) => pauseSnake(current));
      startButton.current?.focus();
    } else {
      if (finished) setGame(() => startSnake(createSnakeGame()));
      else setGame((current) => startSnake(current));
      board.current?.focus();
    }
  }

  return (
    <dialog
      ref={dialog}
      className="admin-dialog snake-dialog"
      aria-labelledby={titleId}
      aria-describedby={instructionsId}
      onKeyDown={keyDown}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-heading snake-heading">
        <div>
          <h2 id={titleId}>Snake · GRAMMER</h2>
          <p>Encontraste el easter egg del ayudante.</p>
        </div>
        <div className="snake-header-actions">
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
      <div className="snake-game">
        <div className="snake-scoreboard">
          <span>Puntuación</span>
          <strong className="snake-score">{game.score}</strong>
          <span className="snake-reward">+10 por comida</span>
        </div>
        <div
          ref={board}
          className="snake-board"
          role="img"
          aria-label="Tablero de Snake. La serpiente es azul y blanca; la comida tiene forma de rombo."
          aria-describedby={instructionsId}
          tabIndex={0}
          data-status={game.status}
          style={{ gridTemplateColumns: 'repeat(' + snakeBoardSize + ', minmax(0, 1fr))' }}
        >
          {Array.from({ length: snakeBoardSize * snakeBoardSize }, (_, index) => (
            <span
              key={index}
              aria-hidden="true"
              className={
                'snake-cell' +
                (index === headIndex ? ' is-head' : occupied.has(index) ? ' is-body' : '') +
                (index === foodIndex ? ' is-food' : '')
              }
            />
          ))}
        </div>
        <p className="snake-status" role="status" aria-live="polite" aria-atomic="true">
          {gameMessage(game)} Puntuación: {game.score}.
        </p>
        <div className="snake-actions">
          <button
            ref={startButton}
            type="button"
            className="primary-button snake-primary"
            onClick={playPause}
          >
            {running ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            {running
              ? 'Pausar'
              : game.status === 'paused'
                ? 'Continuar'
                : finished
                  ? 'Volver a jugar'
                  : 'Iniciar juego'}
          </button>
          <button
            type="button"
            className="secondary-button snake-restart"
            onClick={() => {
              setGame(() => createSnakeGame());
              startButton.current?.focus();
            }}
          >
            <RotateCcw size={16} aria-hidden="true" />
            Reiniciar
          </button>
        </div>
        <div className="snake-direction-pad" role="group" aria-label="Dirección de la serpiente">
          <button
            type="button"
            className="snake-direction snake-direction-up"
            aria-label="Arriba"
            disabled={!running}
            onClick={() => changeDirection('up')}
          >
            <ArrowUp size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="snake-direction snake-direction-left"
            aria-label="Izquierda"
            disabled={!running}
            onClick={() => changeDirection('left')}
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="snake-direction snake-direction-down"
            aria-label="Abajo"
            disabled={!running}
            onClick={() => changeDirection('down')}
          >
            <ArrowDown size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="snake-direction snake-direction-right"
            aria-label="Derecha"
            disabled={!running}
            onClick={() => changeDirection('right')}
          >
            <ArrowRight size={20} aria-hidden="true" />
          </button>
        </div>
        <p id={instructionsId} className="snake-instructions">
          Flechas, WASD o botones de dirección.
          <span className="snake-background-hint"> La partida se pausa al cambiar de ventana.</span>
        </p>
      </div>
    </dialog>
  );
}
