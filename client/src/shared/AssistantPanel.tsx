import type { RefObject } from 'react';
import { ChevronLeft, ChevronRight, GripHorizontal, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { AssistantPosition } from './assistantState';
import type { AssistantMoveHandlers } from './useAssistantDrag';

/** Panel de ayuda del ayudante: pasos de la guía de la sección y ajustes. */
export function AssistantPanel({
  panelRef, closeButtonRef, panelId, titleId, instructionsId, position, maxHeight, moduleLabel,
  steps, step, paused, moveHandlers, onClose, onStep, onTogglePause, onResetPosition,
}: {
  panelRef: RefObject<HTMLElement | null>;
  closeButtonRef: RefObject<HTMLButtonElement | null>;
  panelId: string;
  titleId: string;
  instructionsId: string;
  position: AssistantPosition;
  maxHeight: number;
  moduleLabel: string;
  steps: readonly { title: string; description: string }[];
  step: number;
  paused: boolean;
  moveHandlers: AssistantMoveHandlers;
  onClose: () => void;
  onStep: (step: number) => void;
  onTogglePause: () => void;
  onResetPosition: () => void;
}) {
  const current = steps[step] ?? steps[0]!;
  return (
    <aside
      ref={panelRef}
      id={panelId}
      className="clippy-panel"
      aria-labelledby={titleId}
      style={{
        left: position.x,
        top: position.y,
        maxHeight,
      }}
    >
      <div className="clippy-panel-header">
        <div>
          <h2 id={titleId}>GRAMMER · Tu ayudante</h2>
          <p className="clippy-caption">Guía de {moduleLabel}</p>
        </div>
        <div className="clippy-panel-tools">
          <button
            className="clippy-panel-move"
            type="button"
            aria-label="Mover al ayudante desde la ayuda"
            aria-describedby={instructionsId}
            {...moveHandlers}
          >
            <GripHorizontal size={18} aria-hidden="true" />
          </button>
          <button
            ref={closeButtonRef}
            className="clippy-close"
            type="button"
            aria-label="Minimizar ayudante"
            onClick={onClose}
          >
            <X size={19} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="clippy-progress">
        <span>
          Paso {step + 1} de {steps.length}
        </span>
        <progress value={step + 1} max={steps.length} aria-label="Progreso de la ayuda" />
      </div>
      <div className="clippy-step" aria-live="polite" aria-atomic="true">
        <h3>{current.title}</h3>
        <p>{current.description}</p>
      </div>
      <div className="clippy-step-actions">
        <button
          type="button"
          className="secondary-button"
          disabled={step === 0}
          onClick={() => onStep(step - 1)}
        >
          <ChevronLeft size={15} aria-hidden="true" /> Anterior
        </button>
        <button
          type="button"
          className="primary-button compact-button"
          onClick={() =>
            step === steps.length - 1 ? onClose() : onStep(step + 1)
          }
        >
          {step === steps.length - 1 ? 'Entendido' : 'Siguiente'}
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>
      <div className="clippy-panel-footer">
        <button
          type="button"
          className="clippy-animation-toggle"
          aria-label="Animación del ayudante"
          aria-pressed={!paused}
          onClick={onTogglePause}
        >
          {paused ? (
            <Play size={14} aria-hidden="true" />
          ) : (
            <Pause size={14} aria-hidden="true" />
          )}
          {paused ? 'Activar animación' : 'Pausar animación'}
        </button>
        <button
          type="button"
          className="clippy-reset"
          onClick={onResetPosition}
        >
          <RotateCcw size={14} aria-hidden="true" /> A la esquina
        </button>
      </div>
      <p className="clippy-instructions">
        Puedes moverme desde el botón Mover y minimizarme cuando quieras.
      </p>
    </aside>
  );
}
