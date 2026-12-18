import { useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent, RefObject } from 'react';
import {
  assistantEasterEggInitialState,
  isIntentionalAssistantDrag,
  registerAssistantEasterEggClick,
} from './assistantEasterEgg';
import { moveAssistantWithKey, normalizeAssistantPosition, saveAssistantSettings } from './assistantState';
import type { AssistantPosition, AssistantSettings, AssistantSize } from './assistantState';

interface DragState {
  pointerId: number;
  clientX: number;
  clientY: number;
  anchor: AssistantPosition;
  moved: boolean;
}

/**
 * Arrastre del ayudante con puntero o flechas. Los clics seguidos sobre el
 * botón Mover, sin arrastrar, abren los minijuegos.
 */
export function useAssistantDrag({ anchor, viewport, settingsRef, updateSettings, blocked, onEasterEgg }: {
  anchor: AssistantPosition;
  viewport: AssistantSize;
  settingsRef: RefObject<AssistantSettings>;
  updateSettings: (next: AssistantSettings, persist?: boolean) => void;
  /** Los minijuegos ya están abiertos. */
  blocked: boolean;
  onEasterEgg: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const drag = useRef<DragState | null>(null);
  const moveClicks = useRef(assistantEasterEggInitialState);
  const suppressMoveClick = useRef(false);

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
    if (blocked || document.querySelector('dialog[open]')) {
      moveClicks.current = assistantEasterEggInitialState;
      return;
    }
    const result = registerAssistantEasterEggClick(moveClicks.current, performance.now());
    moveClicks.current = result.state;
    if (result.triggered) onEasterEgg();
  }

  return {
    dragging,
    /** Manejadores para los botones que mueven al ayudante. */
    moveHandlers: {
      onPointerDown: startDrag,
      onPointerMove: moveDrag,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onLostPointerCapture: endDrag,
      onKeyDown: moveKey,
      onClick: moveClick,
    },
    resetEasterEgg() {
      moveClicks.current = assistantEasterEggInitialState;
    },
  };
}

export type AssistantMoveHandlers = ReturnType<typeof useAssistantDrag>['moveHandlers'];
