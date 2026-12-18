export const snakeBoardSize = 16;

export interface SnakePoint {
  readonly x: number;
  readonly y: number;
}

export type SnakeDirection = 'up' | 'right' | 'down' | 'left';
export type SnakeStatus = 'ready' | 'running' | 'paused' | 'over' | 'won';

export interface SnakeState {
  readonly snake: readonly SnakePoint[];
  readonly direction: SnakeDirection;
  readonly pendingDirection: SnakeDirection | null;
  readonly food: SnakePoint | null;
  readonly status: SnakeStatus;
  readonly score: number;
}

const vectors: Readonly<Record<SnakeDirection, SnakePoint>> = {
  up: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};
const opposites: Readonly<Record<SnakeDirection, SnakeDirection>> = {
  up: 'down',
  right: 'left',
  down: 'up',
  left: 'right',
};

function samePoint(first: SnakePoint, second: SnakePoint | null): boolean {
  return second !== null && first.x === second.x && first.y === second.y;
}

function nextFood(snake: readonly SnakePoint[], random: () => number): SnakePoint | null {
  const occupied = new Set(snake.map((point) => point.y * snakeBoardSize + point.x));
  const free: SnakePoint[] = [];
  for (let y = 0; y < snakeBoardSize; y++)
    for (let x = 0; x < snakeBoardSize; x++) if (!occupied.has(y * snakeBoardSize + x)) free.push({ x, y });
  if (free.length === 0) return null;
  const value = random();
  const fraction = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  return free[Math.min(free.length - 1, Math.floor(fraction * free.length))] ?? null;
}

export function createSnakeGame(random: () => number = Math.random): SnakeState {
  const center = Math.floor(snakeBoardSize / 2);
  const snake: readonly SnakePoint[] = [
    { x: center, y: center },
    { x: center - 1, y: center },
    { x: center - 2, y: center },
  ];
  return {
    snake,
    direction: 'right',
    pendingDirection: null,
    food: nextFood(snake, random),
    status: 'ready',
    score: 0,
  };
}

export function startSnake(state: SnakeState): SnakeState {
  return state.status === 'ready' || state.status === 'paused' ? { ...state, status: 'running' } : state;
}

export function pauseSnake(state: SnakeState): SnakeState {
  return state.status === 'running' ? { ...state, status: 'paused' } : state;
}

export function queueSnakeDirection(state: SnakeState, direction: SnakeDirection): SnakeState {
  if (
    state.status !== 'running' ||
    state.pendingDirection !== null ||
    direction === state.direction ||
    direction === opposites[state.direction]
  )
    return state;
  return { ...state, pendingDirection: direction };
}

export function tickSnake(state: SnakeState, random: () => number = Math.random): SnakeState {
  if (state.status !== 'running') return state;
  const head = state.snake[0];
  if (!head) return { ...state, pendingDirection: null, status: 'over' };
  const direction = state.pendingDirection ?? state.direction;
  const vector = vectors[direction];
  const next = { x: head.x + vector.x, y: head.y + vector.y };
  const growing = samePoint(next, state.food);
  // The tail vacates its cell in the same tick unless food makes the snake grow.
  const occupied = growing ? state.snake : state.snake.slice(0, -1);
  if (
    next.x < 0 ||
    next.y < 0 ||
    next.x >= snakeBoardSize ||
    next.y >= snakeBoardSize ||
    occupied.some((point) => samePoint(next, point))
  )
    return { ...state, direction, pendingDirection: null, status: 'over' };
  const snake = [next, ...(growing ? state.snake : state.snake.slice(0, -1))];
  const food = growing ? nextFood(snake, random) : state.food;
  return {
    snake,
    direction,
    pendingDirection: null,
    food,
    status: growing && food === null ? 'won' : 'running',
    score: state.score + (growing ? 10 : 0),
  };
}
