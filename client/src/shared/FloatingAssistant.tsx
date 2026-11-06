import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentType, KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import { ChevronLeft, ChevronRight, GripHorizontal, Pause, Play, RotateCcw, X } from 'lucide-react';
import { base } from './api';
import { modules } from './modules';
import type { ModuleKey } from './modules';
import { getSectionGuide } from './sectionGuides';
import { RecordDialog } from './RecordsUI';
import {
  assistantEasterEggInitialState,
  isIntentionalAssistantDrag,
  registerAssistantEasterEggClick,
} from './assistantEasterEgg';
import {
  assistantDefaultSettings,
  assistantPanelMaxHeight,
  assistantPanelPosition,
  assistantPixels,
  moveAssistantWithKey,
  normalizeAssistantPosition,
  readAssistantSettings,
  saveAssistantSettings,
} from './assistantState';
import type { AssistantPosition, AssistantSettings, AssistantSize } from './assistantState';

interface DragState {
  pointerId: number;
  clientX: number;
  clientY: number;
  anchor: AssistantPosition;
  moved: boolean;
}

function viewportSize(): AssistantSize {
  return typeof window === 'undefined'
    ? { width: 1024, height: 768 }
    : { width: window.innerWidth, height: window.innerHeight };
}

export function FloatingAssistant({ moduleKey }: { moduleKey: ModuleKey }) {
  const [settings, setSettings] = useState(readAssistantSettings);
  const settingsRef = useRef(settings);
  const [viewport, setViewport] = useState(viewportSize);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [gameOpen, setGameOpen] = useState(false);
  const [Game, setGame] = useState<ComponentType<{ onClose: () => void }> | null>(null);
  const [gameError, setGameError] = useState('');
  const [gameLoadRevision, setGameLoadRevision] = useState(0);
  const [progress, setProgress] = useState({ moduleKey, step: 0 });
  const [panelSize, setPanelSize] = useState<AssistantSize>({
    width: 340,
    height: 360,
  });
  const root = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const drag = useRef<DragState | null>(null);
  const moveButton = useRef<HTMLButtonElement>(null);
  const moveClicks = useRef(assistantEasterEggInitialState);
  const suppressMoveClick = useRef(false);
  const gameWasOpen = useRef(false);
  const id = useId();
  const panelId = id + '-clippy-panel';
  const titleId = id + '-clippy-title';
  const instructionsId = id + '-clippy-movement';
  const guide = getSectionGuide(moduleKey);
  const step = progress.moduleKey === moduleKey ? progress.step : 0;
  const current = guide.steps[step] ?? guide.steps[0];
  const moduleLabel = modules.find((module) => module.key === moduleKey)?.label ?? 'Inicio';
  const anchor = assistantPixels(settings.position, viewport);
  const panelPosition = assistantPanelPosition(anchor, viewport, panelSize);

  function updateSettings(next: AssistantSettings, persist = true) {
    settingsRef.current = next;
    setSettings(next);
    if (persist) saveAssistantSettings(next);
  }

  function closePanel() {
    setOpen(false);
    launcher.current?.focus();
  }

  useEffect(() => {
    moveClicks.current = assistantEasterEggInitialState;
    setGameOpen(false);
    setProgress((previous) => (previous.moduleKey === moduleKey ? previous : { moduleKey, step: 0 }));
    const resize = () => setViewport(viewportSize());
    const show = () => {
      setProgress({ moduleKey, step: 0 });
      setOpen(true);
    };
    window.addEventListener('resize', resize);
    window.addEventListener('grammer:open-help', show);
    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('grammer:open-help', show);
    };
  }, [moduleKey]);

  useEffect(() => {
    if (!gameOpen || Game) return;
    let active = true;
    setGameError('');
    void import('./ArcadeGames')
      .then((module) => {
        if (active) setGame(() => module.ArcadeGames);
      })
      .catch(() => {
        if (active) setGameError('No se pudieron cargar los minijuegos. Puedes volver a intentarlo.');
      });
    return () => {
      active = false;
    };
  }, [gameOpen, Game, gameLoadRevision]);

  useEffect(() => {
    if (gameWasOpen.current && !gameOpen) moveButton.current?.focus();
    gameWasOpen.current = gameOpen;
  }, [gameOpen]);

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
      const target = event.target;
      if (!(target instanceof Node) || (!root.current?.contains(target) && target !== document.body)) return;
      event.preventDefault();
      setOpen(false);
      launcher.current?.focus();
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !panel.current) return;
    const element = panel.current;
    const measure = () => {
      const rectangle = element.getBoundingClientRect();
      setPanelSize((previous) =>
        previous.width === rectangle.width && previous.height === rectangle.height
          ? previous
          : { width: rectangle.width, height: rectangle.height },
      );
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [open, moduleKey, step, viewport.width, viewport.height, anchor.y]);

  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary || drag.current) return;
    drag.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      anchor,
      moved: false,
    };
    suppressMoveClick.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (
      isIntentionalAssistantDrag(
        { x: active.clientX, y: active.clientY },
        { x: event.clientX, y: event.clientY },
      )
    ) {
      active.moved = true;
      suppressMoveClick.current = true;
      moveClicks.current = assistantEasterEggInitialState;
    }
    const position = normalizeAssistantPosition(
      {
        x: active.anchor.x + event.clientX - active.clientX,
        y: active.anchor.y + event.clientY - active.clientY,
      },
      viewport,
    );
    updateSettings({ ...settingsRef.current, position }, false);
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    if (drag.current.moved || event.type === 'pointercancel' || event.type === 'lostpointercapture') {
      suppressMoveClick.current = true;
      moveClicks.current = assistantEasterEggInitialState;
    }
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    saveAssistantSettings(settingsRef.current);
  }

  function moveKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const position = moveAssistantWithKey(settingsRef.current.position, event.key, viewport);
    if (!position) return;
    moveClicks.current = assistantEasterEggInitialState;
    event.preventDefault();
    updateSettings({ ...settingsRef.current, position });
  }

  function moveClick(event: MouseEvent<HTMLButtonElement>) {
    const afterDrag = suppressMoveClick.current;
    suppressMoveClick.current = false;
    if (afterDrag && event.detail !== 0) return;
    if (gameOpen || document.querySelector('dialog[open]')) {
      moveClicks.current = assistantEasterEggInitialState;
      return;
    }
    const result = registerAssistantEasterEggClick(moveClicks.current, performance.now());
    moveClicks.current = result.state;
    if (result.triggered) {
      setOpen(false);
      setGameOpen(true);
    }
  }

  return (
    <>
      <div
        ref={root}
        className="clippy-assistant"
        data-paused={settings.paused}
        data-open={open}
        data-dragging={dragging}
        style={{ left: anchor.x, top: anchor.y }}
      >
        <button
          ref={launcher}
          className="clippy-launcher"
          type="button"
          aria-label={open ? 'Minimizar ayuda de GRAMMER' : 'Abrir ayuda de GRAMMER'}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => (open ? closePanel() : setOpen(true))}
        >
          <img
            className="clippy-sprite"
            src={base + 'grammer-helper-pixel.png'}
            alt=""
            width="80"
            height="80"
            draggable={false}
          />
          <span className="clippy-launcher-label">{open ? 'Aquí estoy' : '¿Te ayudo?'}</span>
        </button>
        <button
          ref={moveButton}
          className="clippy-move"
          type="button"
          aria-label="Mover al ayudante"
          aria-describedby={instructionsId}
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onKeyDown={moveKey}
          onClick={moveClick}
        >
          <GripHorizontal size={15} aria-hidden="true" />
          Mover
        </button>
        <span id={instructionsId} className="sr-only">
          Arrastra este botón o usa las flechas para moverme. Inicio me devuelve a la esquina.
        </span>
        {open && (
          <aside
            ref={panel}
            id={panelId}
            className="clippy-panel"
            aria-labelledby={titleId}
            style={{
              left: panelPosition.x,
              top: panelPosition.y,
              maxHeight: assistantPanelMaxHeight(anchor, viewport),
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
                  onPointerDown={startDrag}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onLostPointerCapture={endDrag}
                  onKeyDown={moveKey}
                  onClick={moveClick}
                >
                  <GripHorizontal size={18} aria-hidden="true" />
                </button>
                <button
                  ref={closeButton}
                  className="clippy-close"
                  type="button"
                  aria-label="Minimizar ayudante"
                  onClick={closePanel}
                >
                  <X size={19} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="clippy-progress">
              <span>
                Paso {step + 1} de {guide.steps.length}
              </span>
              <progress value={step + 1} max={guide.steps.length} aria-label="Progreso de la ayuda" />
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
                onClick={() => setProgress({ moduleKey, step: step - 1 })}
              >
                <ChevronLeft size={15} aria-hidden="true" /> Anterior
              </button>
              <button
                type="button"
                className="primary-button compact-button"
                onClick={() =>
                  step === guide.steps.length - 1 ? closePanel() : setProgress({ moduleKey, step: step + 1 })
                }
              >
                {step === guide.steps.length - 1 ? 'Entendido' : 'Siguiente'}
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
            <div className="clippy-panel-footer">
              <button
                type="button"
                className="clippy-animation-toggle"
                aria-label="Animación del ayudante"
                aria-pressed={!settings.paused}
                onClick={() =>
                  updateSettings({
                    ...settingsRef.current,
                    paused: !settingsRef.current.paused,
                  })
                }
              >
                {settings.paused ? (
                  <Play size={14} aria-hidden="true" />
                ) : (
                  <Pause size={14} aria-hidden="true" />
                )}
                {settings.paused ? 'Activar animación' : 'Pausar animación'}
              </button>
              <button
                type="button"
                className="clippy-reset"
                onClick={() =>
                  updateSettings({
                    ...settingsRef.current,
                    position: assistantDefaultSettings.position,
                  })
                }
              >
                <RotateCcw size={14} aria-hidden="true" /> A la esquina
              </button>
            </div>
            <p className="clippy-instructions">
              Puedes moverme desde el botón Mover y minimizarme cuando quieras.
            </p>
          </aside>
        )}
      </div>
      {gameOpen &&
        (Game ? (
          <Game onClose={() => setGameOpen(false)} />
        ) : (
          <RecordDialog title="GRAMMER Arcade" subtitle="Easter egg" onClose={() => setGameOpen(false)}>
            <div className="record-body">
              {gameError ? (
                <>
                  <p role="alert">{gameError}</p>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setGameLoadRevision((value) => value + 1)}
                  >
                    Reintentar
                  </button>
                </>
              ) : (
                <p role="status">Preparando juegos…</p>
              )}
            </div>
          </RecordDialog>
        ))}
    </>
  );
}
