export interface AssistantEasterEggState {
  readonly count: number;
  readonly startedAt: number;
}

export interface AssistantEasterEggResult {
  readonly state: AssistantEasterEggState;
  readonly triggered: boolean;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

export const assistantEasterEggClicks = 7;
export const assistantEasterEggWindowMs = 4000;
export const assistantEasterEggDragThreshold = 6;
export const assistantEasterEggInitialState: AssistantEasterEggState = Object.freeze({
  count: 0,
  startedAt: 0,
});

export function registerAssistantEasterEggClick(
  previous: AssistantEasterEggState,
  now: number,
): AssistantEasterEggResult {
  if (!Number.isFinite(now) || now < 0)
    return { state: assistantEasterEggInitialState, triggered: false };

  const continuing =
    Number.isInteger(previous.count) &&
    previous.count > 0 &&
    previous.count < assistantEasterEggClicks &&
    Number.isFinite(previous.startedAt) &&
    previous.startedAt >= 0 &&
    now >= previous.startedAt &&
    now - previous.startedAt <= assistantEasterEggWindowMs;
  const count = continuing ? previous.count + 1 : 1;

  if (count === assistantEasterEggClicks)
    return { state: assistantEasterEggInitialState, triggered: true };

  return {
    state: { count, startedAt: continuing ? previous.startedAt : now },
    triggered: false,
  };
}

export function isIntentionalAssistantDrag(start: Point, current: Point): boolean {
  if (![start.x, start.y, current.x, current.y].every(Number.isFinite)) return true;
  return Math.hypot(current.x - start.x, current.y - start.y) > assistantEasterEggDragThreshold;
}
