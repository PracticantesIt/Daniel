import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { GripHorizontal } from 'lucide-react';
import { base } from './api';
import { modules } from './modules';
import type { ModuleKey } from './modules';
import { getSectionGuide } from './sectionGuides';
import {
  assistantDefaultSettings,
  assistantPanelMaxHeight,
  assistantPanelPosition,
  assistantPixels,
  readAssistantSettings,
  saveAssistantSettings,
} from './assistantState';
import type { AssistantSettings, AssistantSize } from './assistantState';
import { AssistantPanel } from './AssistantPanel';
import { ArcadeLoadingDialog, useArcadeGames } from './AssistantArcade';
import { useAssistantDrag } from './useAssistantDrag';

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
  const [gameOpen, setGameOpen] = useState(false);
  const [progress, setProgress] = useState({ moduleKey, step: 0 });
  const [panelSize, setPanelSize] = useState<AssistantSize>({
    width: 340,
    height: 360,
  });
  const root = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const moveButton = useRef<HTMLButtonElement>(null);
  const gameWasOpen = useRef(false);
  const id = useId();
  const panelId = id + '-clippy-panel';
  const titleId = id + '-clippy-title';
  const instructionsId = id + '-clippy-movement';
  const guide = getSectionGuide(moduleKey);
  const step = progress.moduleKey === moduleKey ? progress.step : 0;
  const moduleLabel = modules.find((module) => module.key === moduleKey)?.label ?? 'Inicio';
  const anchor = assistantPixels(settings.position, viewport);
  const panelPosition = assistantPanelPosition(anchor, viewport, panelSize);
  const { dragging, moveHandlers, resetEasterEgg } = useAssistantDrag({
    anchor,
    viewport,
    settingsRef,
    updateSettings,
    blocked: gameOpen,
    onEasterEgg: () => {
      setOpen(false);
      setGameOpen(true);
    },
  });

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
    resetEasterEgg();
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

  const arcade = useArcadeGames(gameOpen);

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
          {...moveHandlers}
        >
          <GripHorizontal size={15} aria-hidden="true" />
          Mover
        </button>
        <span id={instructionsId} className="sr-only">
          Arrastra este botón o usa las flechas para moverme. Inicio me devuelve a la esquina.
        </span>
        {open && (
          <AssistantPanel
            panelRef={panel}
            closeButtonRef={closeButton}
            panelId={panelId}
            titleId={titleId}
            instructionsId={instructionsId}
            position={panelPosition}
            maxHeight={assistantPanelMaxHeight(anchor, viewport)}
            moduleLabel={moduleLabel}
            steps={guide.steps}
            step={step}
            paused={settings.paused}
            moveHandlers={moveHandlers}
            onClose={closePanel}
            onStep={(next) => setProgress({ moduleKey, step: next })}
            onTogglePause={() =>
              updateSettings({
                ...settingsRef.current,
                paused: !settingsRef.current.paused,
              })
            }
            onResetPosition={() =>
              updateSettings({
                ...settingsRef.current,
                position: assistantDefaultSettings.position,
              })
            }
          />
        )}
      </div>
      {gameOpen &&
        (arcade.Game ? (
          <arcade.Game onClose={() => setGameOpen(false)} />
        ) : (
          <ArcadeLoadingDialog error={arcade.error} onRetry={arcade.retry} onClose={() => setGameOpen(false)} />
        ))}
    </>
  );
}
