import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSnakeGame,
  pauseSnake,
  queueSnakeDirection,
  snakeBoardSize,
  startSnake,
  tickSnake,
} from '../client/src/shared/arcade/snakeEngine';
import type { SnakePoint, SnakeState } from '../client/src/shared/arcade/snakeEngine';

test('Snake: inicia detenido, pausa y continúa sin modificar los estados anteriores', () => {
  const ready = createSnakeGame(() => 0);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.snake.length, 3);
  assert.equal(tickSnake(ready), ready);
  assert.equal(queueSnakeDirection(ready, 'up'), ready);
  const running = startSnake(ready);
  const original = JSON.stringify(running);
  Object.freeze(running.snake);
  Object.freeze(running);
  const moved = tickSnake(running);
  assert.equal(moved.snake[0]?.x, 9);
  assert.equal(moved.snake.length, 3);
  assert.equal(JSON.stringify(running), original);
  const paused = pauseSnake(moved);
  assert.equal(paused.status, 'paused');
  assert.equal(tickSnake(paused), paused);
  assert.equal(queueSnakeDirection(paused, 'down'), paused);
  assert.equal(startSnake(paused).status, 'running');
});

test('Snake: comer suma diez puntos, aumenta una celda y genera alimento fuera del cuerpo', () => {
  const state: SnakeState = { ...startSnake(createSnakeGame(() => 0)), food: { x: 9, y: 8 } };
  const before = JSON.stringify(state);
  const next = tickSnake(state, () => 0.5);
  assert.equal(next.score, 10);
  assert.equal(next.snake.length, 4);
  assert.deepEqual(next.snake[0], { x: 9, y: 8 });
  assert(next.food);
  assert(!next.snake.some((point) => point.x === next.food?.x && point.y === next.food?.y));
  assert.equal(JSON.stringify(state), before);
});

test('Snake: rechaza reversa y más de un giro entre avances del tablero', () => {
  const state = startSnake(createSnakeGame(() => 0));
  assert.equal(queueSnakeDirection(state, 'left'), state);
  const queued = queueSnakeDirection(state, 'up');
  assert.equal(queued.pendingDirection, 'up');
  assert.equal(queueSnakeDirection(queued, 'left'), queued);
  assert.equal(queueSnakeDirection(queued, 'down'), queued);
  const moved = tickSnake(queued);
  assert.deepEqual(moved.snake[0], { x: 8, y: 7 });
  assert.equal(moved.direction, 'up');
  assert.equal(moved.pendingDirection, null);
  assert.equal(queueSnakeDirection(moved, 'left').pendingDirection, 'left');
});

test('Snake: chocar contra pared o cuerpo termina la partida sin mover el cuerpo fuera del tablero', () => {
  const base = startSnake(createSnakeGame(() => 0));
  const wall: SnakeState = {
    ...base,
    snake: [
      { x: 15, y: 1 },
      { x: 14, y: 1 },
      { x: 13, y: 1 },
    ],
  };
  const wallResult = tickSnake(wall);
  assert.equal(wallResult.status, 'over');
  assert.deepEqual(wallResult.snake, wall.snake);
  assert.equal(startSnake(wallResult), wallResult);
  assert.equal(tickSnake(wallResult), wallResult);
  const body: SnakeState = {
    ...base,
    snake: [
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 3, y: 3 },
      { x: 2, y: 3 },
      { x: 1, y: 3 },
    ],
  };
  assert.equal(tickSnake(body).status, 'over');
});

test('Snake: permite avanzar a la celda que desocupa la cola durante el mismo movimiento', () => {
  const state: SnakeState = {
    ...startSnake(createSnakeGame(() => 0)),
    snake: [
      { x: 2, y: 2 },
      { x: 2, y: 3 },
      { x: 3, y: 3 },
      { x: 3, y: 2 },
    ],
  };
  const next = tickSnake(state);
  assert.equal(next.status, 'running');
  assert.equal(next.snake.length, state.snake.length);
  assert.deepEqual(next.snake[0], { x: 3, y: 2 });
  assert.equal(new Set(next.snake.map((point) => `${point.x},${point.y}`)).size, next.snake.length);
});

test('Snake: llenar el tablero gana y no intenta generar alimento sobre el cuerpo', () => {
  const path: SnakePoint[] = [];
  for (let y = 0; y < snakeBoardSize; y++)
    for (let i = 0; i < snakeBoardSize; i++) path.push({ x: y % 2 ? snakeBoardSize - 1 - i : i, y });
  const food = path[path.length - 1]!;
  const state: SnakeState = {
    ...startSnake(createSnakeGame(() => 0)),
    snake: path.slice(0, -1).reverse(),
    direction: 'left',
    food,
    score: 2520,
  };
  const next = tickSnake(state, () => {
    throw new Error('No debe pedir azar cuando no hay celdas libres.');
  });
  assert.equal(next.status, 'won');
  assert.equal(next.food, null);
  assert.equal(next.score, 2530);
  assert.equal(next.snake.length, snakeBoardSize * snakeBoardSize);
  assert.equal(startSnake(next), next);
});

test('Snake: el generador permanece dentro del tablero incluso con valores aleatorios extremos', () => {
  for (const value of [-100, 0, 0.5, 1, 100, NaN, Infinity, -Infinity]) {
    const state = createSnakeGame(() => value);
    assert(state.food);
    assert(state.food.x >= 0 && state.food.x < snakeBoardSize);
    assert(state.food.y >= 0 && state.food.y < snakeBoardSize);
    assert(!state.snake.some((point) => point.x === state.food?.x && point.y === state.food?.y));
  }
});
