import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPacmanGame,
  isPacmanWalkable,
  pacmanHeight,
  pacmanIndex,
  pacmanMap,
  pacmanPowerDuration,
  pacmanWidth,
  pausePacman,
  queuePacmanDirection,
  startPacman,
  tickPacman,
} from '../client/src/shared/arcade/pacmanEngine';
import type { PacmanPoint, PacmanState } from '../client/src/shared/arcade/pacmanEngine';

const point = (index: number): PacmanPoint => ({
  x: index % pacmanWidth,
  y: Math.floor(index / pacmanWidth),
});
const distantPellet = pacmanIndex({ x: 13, y: 1 });
function running(changes: Partial<PacmanState> = {}): PacmanState {
  return { ...startPacman(createPacmanGame()), ...changes };
}

test('Pac-Man: todos los puntos y pasillos del laberinto son accesibles desde GRAMMER', () => {
  const state = createPacmanGame();
  assert.equal(pacmanMap.length, pacmanHeight);
  assert(pacmanMap.every((row) => row.length === pacmanWidth));
  const seen = new Set<number>([pacmanIndex(state.player)]);
  const queue = [state.player];
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index]!;
    for (const offset of [
      { x: 0, y: -1 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
    ]) {
      const next = { x: current.x + offset.x, y: current.y + offset.y };
      if (isPacmanWalkable(next) && !seen.has(pacmanIndex(next))) {
        seen.add(pacmanIndex(next));
        queue.push(next);
      }
    }
  }
  for (let y = 0; y < pacmanHeight; y++)
    for (let x = 0; x < pacmanWidth; x++)
      if (isPacmanWalkable({ x, y })) assert(seen.has(pacmanIndex({ x, y })));
  assert([...state.pellets, ...state.powerPellets].every((cell) => seen.has(cell)));
  assert.equal(
    new Set([...state.pellets, ...state.powerPellets]).size,
    state.pellets.length + state.powerPellets.length,
  );
  assert.equal(state.powerPellets.length, 2);
  assert(state.ghosts.every((ghost) => seen.has(pacmanIndex(ghost.position))));
  assert.equal(isPacmanWalkable({ x: -1, y: 1 }), false);
  assert.equal(isPacmanWalkable({ x: NaN, y: 1 }), false);
});

test('Pac-Man: comienza detenido, conserva los estados previos y permite pausa y continuación', () => {
  const ready = createPacmanGame();
  assert.equal(ready.status, 'ready');
  assert.equal(ready.lives, 3);
  assert.equal(ready.score, 0);
  assert.equal(tickPacman(ready), ready);
  assert.equal(queuePacmanDirection(ready, 'up'), ready);
  const state = startPacman(ready);
  const original = JSON.stringify(state);
  Object.freeze(state);
  Object.freeze(state.ghosts);
  Object.freeze(state.pellets);
  const next = tickPacman(state, () => 0);
  assert.notDeepEqual(next.player, state.player);
  assert.equal(JSON.stringify(state), original);
  const paused = pausePacman(next);
  assert.equal(paused.status, 'paused');
  assert.equal(tickPacman(paused), paused);
  assert.equal(startPacman(paused).status, 'running');
});

test('Pac-Man: las paredes bloquean y un giro pendiente se aplica al alcanzar una intersección', () => {
  const state = running({ ghosts: [] });
  const queued = queuePacmanDirection(state, 'up');
  const first = tickPacman(queued);
  assert.deepEqual(first.player, { x: 6, y: 11 });
  assert.equal(first.pendingDirection, 'up');
  const second = tickPacman(first);
  assert.deepEqual(second.player, { x: 5, y: 11 });
  const third = tickPacman(second);
  assert.deepEqual(third.player, { x: 5, y: 10 });
  assert.equal(third.pendingDirection, null);
  assert.equal(third.direction, 'up');
  const blocked = tickPacman(running({ player: { x: 1, y: 1 }, direction: 'left', ghosts: [] }));
  assert.deepEqual(blocked.player, { x: 1, y: 1 });
});

test('Pac-Man: puntos, superpuntos y duración de poder se contabilizan una sola vez', () => {
  const pellet = tickPacman(running({ ghosts: [] }));
  assert.equal(pellet.score, 10);
  assert(!pellet.pellets.includes(pacmanIndex(pellet.player)));
  const state = running({ player: { x: 2, y: 1 }, direction: 'left', ghosts: [] });
  const power = tickPacman(state);
  assert.equal(power.score, 50);
  assert.equal(power.powerTicks, pacmanPowerDuration);
  assert(!power.powerPellets.includes(pacmanIndex({ x: 1, y: 1 })));
  let next = power;
  for (let index = 0; index < pacmanPowerDuration; index++) next = tickPacman(next);
  assert.equal(next.powerTicks, 0);
  assert.equal(next.score, 50);
});

test('Pac-Man: los enemigos caminan por pasillos cada dos avances y el azar extremo es seguro', () => {
  for (const value of [0, 0.5, 1, -100, 100, NaN, Infinity, -Infinity]) {
    let state = running({ invulnerableTicks: 1000 });
    const originalPositions = state.ghosts.map((ghost) => ghost.position);
    state = tickPacman(state, () => value);
    assert.deepEqual(
      state.ghosts.map((ghost) => ghost.position),
      originalPositions,
    );
    const second = tickPacman(state, () => value);
    assert(second.ghosts.some((ghost, index) => !assertSame(ghost.position, originalPositions[index]!)));
    state = second;
    for (let index = 0; index < 50; index++) {
      state = tickPacman(state, () => value);
      assert(state.ghosts.every((ghost) => isPacmanWalkable(ghost.position)));
    }
  }
});
function assertSame(a: PacmanPoint, b: PacmanPoint): boolean {
  return a.x === b.x && a.y === b.y;
}

test('Pac-Man: el contacto y el cruce de posiciones quitan una sola vida y esperan a continuar', () => {
  const start = createPacmanGame();
  const ghost = start.ghosts[0]!;
  let state = running({ ghosts: [{ ...ghost, position: { x: 6, y: 11 }, direction: 'right' }], tick: 1 });
  state = tickPacman(state, () => 0);
  assert.equal(state.lives, 2);
  assert.equal(state.status, 'ready');
  assert.deepEqual(state.player, start.player);
  assert(state.invulnerableTicks > 0);
  assert.equal(tickPacman(state), state);
  const protectedState = running({
    ...state,
    status: 'running',
    ghosts: [{ ...ghost, position: state.player, respawnTicks: 0 }],
  });
  assert.equal(tickPacman(protectedState).lives, 2);
  for (let life = 2; life > 0; life--) {
    state = tickPacman(
      running({
        ...state,
        status: 'running',
        invulnerableTicks: 0,
        ghosts: [{ ...ghost, position: state.player }],
      }),
    );
    assert.equal(state.lives, life - 1);
  }
  assert.equal(state.status, 'over');
  assert.equal(startPacman(state), state);
  assert.equal(tickPacman(state), state);
});

test('Pac-Man: el poder come enemigos y los devuelve lejos con un periodo sin colisiones', () => {
  const base = createPacmanGame();
  const ghost = base.ghosts[0]!;
  const state = running({
    powerTicks: 6,
    ghosts: [{ ...ghost, position: base.player }],
    pellets: [distantPellet],
    powerPellets: [],
  });
  const next = tickPacman(state, () => 0);
  assert.equal(next.lives, 3);
  assert.equal(next.score, 200);
  const respawned = next.ghosts[0]!;
  assert(respawned.respawnTicks > 0);
  assert(!assertSame(respawned.position, next.player));
  assert(isPacmanWalkable(respawned.position));
  const protectedGhost = running({
    player: respawned.position,
    direction: 'left',
    ghosts: [respawned],
    pellets: [distantPellet],
    powerPellets: [],
    powerTicks: 0,
  });
  assert.equal(tickPacman(protectedGhost).lives, 3);
  const pickup = tickPacman(
    running({ player: { x: 2, y: 1 }, direction: 'left', ghosts: [{ ...ghost, position: { x: 1, y: 1 } }] }),
  );
  assert.equal(pickup.score, 250);
  assert.equal(pickup.lives, 3);
});

test('Pac-Man: recoger el último punto gana y detiene la ronda', () => {
  const next = tickPacman(running({ ghosts: [], pellets: [pacmanIndex({ x: 6, y: 11 })], powerPellets: [] }));
  assert.equal(next.status, 'won');
  assert.equal(next.score, 10);
  assert.equal(next.pellets.length, 0);
  assert.equal(tickPacman(next), next);
  assert.equal(startPacman(next), next);
  const noFood = tickPacman(running({ pellets: [], powerPellets: [] }));
  assert.equal(noFood.status, 'won');
});
