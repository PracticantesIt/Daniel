export const pacmanMap: readonly string[] = [
  '###############',
  '#o....#.......#',
  '#.##..#.###.#.#',
  '#.....#...#...#',
  '#.###.###.#.#.#',
  '#...#.....#.#.#',
  '###.#.###.#.#.#',
  '#...#..G..#...#',
  '#.#####.###.#.#',
  '#.......G...#.#',
  '#.###.###.###.#',
  '#...#..P..#...#',
  '#.#.#.###.#.#.#',
  '#............o#',
  '###############',
];
export const pacmanWidth = 15;
export const pacmanHeight = 15;
export const pacmanPowerDuration = 12;

export interface PacmanPoint {
  readonly x: number;
  readonly y: number;
}
export type PacmanDirection = 'up' | 'right' | 'down' | 'left';
export type PacmanStatus = 'ready' | 'running' | 'paused' | 'over' | 'won';
export interface PacmanGhost {
  readonly id: number;
  readonly position: PacmanPoint;
  readonly direction: PacmanDirection;
  readonly respawnTicks: number;
}
export interface PacmanState {
  readonly player: PacmanPoint;
  readonly ghosts: readonly PacmanGhost[];
  readonly direction: PacmanDirection;
  readonly pendingDirection: PacmanDirection | null;
  readonly pellets: readonly number[];
  readonly powerPellets: readonly number[];
  readonly powerTicks: number;
  readonly lives: number;
  readonly score: number;
  readonly status: PacmanStatus;
  readonly tick: number;
  readonly invulnerableTicks: number;
}

const vectors: Readonly<Record<PacmanDirection, PacmanPoint>> = {
  up: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};
const opposites: Readonly<Record<PacmanDirection, PacmanDirection>> = {
  up: 'down',
  right: 'left',
  down: 'up',
  left: 'right',
};
const directions: readonly PacmanDirection[] = ['up', 'right', 'down', 'left'];
const walkable: PacmanPoint[] = [];
const initialPellets: number[] = [];
const initialPowers: number[] = [];
const ghostStarts: PacmanPoint[] = [];
let playerStart: PacmanPoint = { x: 7, y: 11 };

export function pacmanIndex(point: PacmanPoint): number {
  return point.y * pacmanWidth + point.x;
}
export function isPacmanWalkable(point: PacmanPoint): boolean {
  return (
    Number.isInteger(point.x) &&
    Number.isInteger(point.y) &&
    point.x >= 0 &&
    point.y >= 0 &&
    point.x < pacmanWidth &&
    point.y < pacmanHeight &&
    pacmanMap[point.y]?.[point.x] !== '#'
  );
}
for (let y = 0; y < pacmanHeight; y++) {
  for (let x = 0; x < pacmanWidth; x++) {
    const cell = pacmanMap[y]?.[x];
    const point = { x, y };
    if (cell === '#') continue;
    walkable.push(point);
    if (cell === '.') initialPellets.push(pacmanIndex(point));
    else if (cell === 'o') initialPowers.push(pacmanIndex(point));
    else if (cell === 'P') playerStart = point;
    else if (cell === 'G') ghostStarts.push(point);
  }
}

const same = (a: PacmanPoint, b: PacmanPoint): boolean => a.x === b.x && a.y === b.y;
const distance = (a: PacmanPoint, b: PacmanPoint): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
function step(point: PacmanPoint, direction: PacmanDirection): PacmanPoint {
  return { x: point.x + vectors[direction].x, y: point.y + vectors[direction].y };
}
function freshGhosts(respawnTicks = 0): PacmanGhost[] {
  return ghostStarts.map((position, index) => ({
    id: index + 1,
    position: { ...position },
    direction: 'left',
    respawnTicks,
  }));
}
export function createPacmanGame(): PacmanState {
  return {
    player: { ...playerStart },
    ghosts: freshGhosts(),
    direction: 'left',
    pendingDirection: null,
    pellets: [...initialPellets],
    powerPellets: [...initialPowers],
    powerTicks: 0,
    lives: 3,
    score: 0,
    status: 'ready',
    tick: 0,
    invulnerableTicks: 0,
  };
}
export function startPacman(state: PacmanState): PacmanState {
  return state.status === 'ready' || state.status === 'paused' ? { ...state, status: 'running' } : state;
}
export function pausePacman(state: PacmanState): PacmanState {
  return state.status === 'running' ? { ...state, status: 'paused' } : state;
}
export function queuePacmanDirection(state: PacmanState, direction: PacmanDirection): PacmanState {
  return state.status === 'running' ? { ...state, pendingDirection: direction } : state;
}

function loseLife(state: PacmanState): PacmanState {
  const lives = Math.max(0, state.lives - 1);
  return {
    ...state,
    lives,
    player: { ...playerStart },
    ghosts: freshGhosts(6),
    direction: 'left',
    pendingDirection: null,
    powerTicks: 0,
    invulnerableTicks: lives ? 6 : 0,
    tick: 0,
    status: lives ? 'ready' : 'over',
  };
}
function respawnGhost(ghost: PacmanGhost, player: PacmanPoint): PacmanGhost {
  const original = ghostStarts[ghost.id - 1];
  let position = original && distance(original, player) >= 4 ? original : undefined;
  if (!position) {
    for (const point of walkable)
      if (!position || distance(point, player) > distance(position, player)) position = point;
  }
  return { ...ghost, position: { ...(position ?? playerStart) }, respawnTicks: 6 };
}
function collisions(
  state: PacmanState,
  oldPlayer?: PacmanPoint,
  oldGhosts?: readonly PacmanGhost[],
): PacmanState {
  if (state.invulnerableTicks > 0) return state;
  const hits = state.ghosts.filter((ghost) => {
    if (ghost.respawnTicks > 0) return false;
    if (same(ghost.position, state.player)) return true;
    const before = oldGhosts?.find((previous) => previous.id === ghost.id);
    return (
      oldPlayer !== undefined &&
      before !== undefined &&
      same(before.position, state.player) &&
      same(ghost.position, oldPlayer)
    );
  });
  if (!hits.length) return state;
  if (state.powerTicks === 0) return loseLife(state);
  return {
    ...state,
    score: state.score + hits.length * 200,
    ghosts: state.ghosts.map((ghost) =>
      hits.some((hit) => hit.id === ghost.id) ? respawnGhost(ghost, state.player) : ghost,
    ),
  };
}
function moveGhost(
  ghost: PacmanGhost,
  player: PacmanPoint,
  powered: boolean,
  random: () => number,
): PacmanGhost {
  if (ghost.respawnTicks > 0) return ghost;
  const available = directions.filter((direction) => isPacmanWalkable(step(ghost.position, direction)));
  const forward = available.filter((direction) => direction !== opposites[ghost.direction]);
  const options = forward.length ? forward : available;
  if (!options.length) return ghost;
  const value = random();
  const fraction = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  const distances = options.map((direction) => distance(step(ghost.position, direction), player));
  const goal = powered ? Math.max(...distances) : Math.min(...distances);
  const preferred = options.filter((_, index) => distances[index] === goal);
  const candidates = powered || fraction < 0.75 ? preferred : options;
  const direction = candidates[Math.min(candidates.length - 1, Math.floor(fraction * candidates.length))];
  return direction ? { ...ghost, direction, position: step(ghost.position, direction) } : ghost;
}
export function tickPacman(state: PacmanState, random: () => number = Math.random): PacmanState {
  if (state.status !== 'running') return state;
  if (!state.pellets.length && !state.powerPellets.length) return { ...state, status: 'won' };
  let current: PacmanState = {
    ...state,
    tick: state.tick + 1,
    ghosts: state.ghosts.map((ghost) =>
      ghost.respawnTicks > 0 ? { ...ghost, respawnTicks: ghost.respawnTicks - 1 } : ghost,
    ),
  };
  current = collisions(current);
  if (current.status !== 'running') return current;
  let direction = current.direction;
  let pendingDirection = current.pendingDirection;
  if (pendingDirection && isPacmanWalkable(step(current.player, pendingDirection))) {
    direction = pendingDirection;
    pendingDirection = null;
  }
  const candidate = step(current.player, direction);
  const player = isPacmanWalkable(candidate) ? candidate : current.player;
  const index = pacmanIndex(player);
  const atePellet = current.pellets.includes(index);
  const atePower = current.powerPellets.includes(index);
  current = {
    ...current,
    player,
    direction,
    pendingDirection,
    pellets: atePellet ? current.pellets.filter((cell) => cell !== index) : current.pellets,
    powerPellets: atePower ? current.powerPellets.filter((cell) => cell !== index) : current.powerPellets,
    powerTicks: atePower ? pacmanPowerDuration : Math.max(0, current.powerTicks - 1),
    score: current.score + (atePellet ? 10 : 0) + (atePower ? 50 : 0),
  };
  // Completing the last collectible ends the round immediately.
  if (!current.pellets.length && !current.powerPellets.length)
    return { ...current, status: 'won', invulnerableTicks: Math.max(0, current.invulnerableTicks - 1) };
  current = collisions(current);
  if (current.status !== 'running') return current;
  const beforeGhosts = current.ghosts;
  if (current.tick % 2 === 0)
    current = {
      ...current,
      ghosts: current.ghosts.map((ghost) => moveGhost(ghost, player, current.powerTicks > 0, random)),
    };
  current = collisions(current, state.player, beforeGhosts);
  return current.status === 'running'
    ? { ...current, invulnerableTicks: Math.max(0, current.invulnerableTicks - 1) }
    : current;
}
