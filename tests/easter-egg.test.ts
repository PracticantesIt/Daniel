import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assistantEasterEggClicks,
  assistantEasterEggInitialState,
  assistantEasterEggWindowMs,
  isIntentionalAssistantDrag,
  registerAssistantEasterEggClick,
} from '../client/src/shared/assistantEasterEgg';
import type { AssistantEasterEggState } from '../client/src/shared/assistantEasterEgg';

test('Easter egg: siete clics dentro de la ventana abren una vez y reinician el contador', () => {
  let state = assistantEasterEggInitialState;
  for (let count = 1; count < assistantEasterEggClicks; count++) {
    const result = registerAssistantEasterEggClick(state, 100 + count * 100);
    assert.equal(result.triggered, false);
    assert.equal(result.state.count, count);
    state = result.state;
  }
  const result = registerAssistantEasterEggClick(state, 900);
  assert.equal(result.triggered, true);
  assert.deepEqual(result.state, assistantEasterEggInitialState);
  const next = registerAssistantEasterEggClick(result.state, 950);
  assert.equal(next.triggered, false);
  assert.deepEqual(next.state, { count: 1, startedAt: 950 });
});

test('Easter egg: la ventana se mide desde el primer clic y admite exactamente cuatro segundos', () => {
  const first = registerAssistantEasterEggClick(assistantEasterEggInitialState, 100);
  const second = registerAssistantEasterEggClick(first.state, 3000);
  assert.deepEqual(second.state, { count: 2, startedAt: 100 });
  const expired = registerAssistantEasterEggClick(second.state, 4101);
  assert.deepEqual(expired.state, { count: 1, startedAt: 4101 });
  assert.equal(expired.triggered, false);
  const boundary = registerAssistantEasterEggClick({ count: 6, startedAt: 100 }, 100 + assistantEasterEggWindowMs);
  assert.equal(boundary.triggered, true);
});

test('Easter egg: conserva el estado recibido y recupera tiempos o contadores inválidos', () => {
  const previous: AssistantEasterEggState = Object.freeze({ count: 3, startedAt: 100 });
  assert.deepEqual(registerAssistantEasterEggClick(previous, 500).state, { count: 4, startedAt: 100 });
  assert.deepEqual(previous, { count: 3, startedAt: 100 });
  assert.deepEqual(registerAssistantEasterEggClick(previous, 50).state, { count: 1, startedAt: 50 });
  for (const now of [NaN, Infinity, -1]) {
    const result = registerAssistantEasterEggClick(previous, now);
    assert.equal(result.triggered, false);
    assert.deepEqual(result.state, assistantEasterEggInitialState);
  }
  for (const invalid of [
    { count: 6.5, startedAt: 100 },
    { count: 7, startedAt: 100 },
    { count: -1, startedAt: 100 },
    { count: 6, startedAt: NaN },
  ]) {
    assert.deepEqual(registerAssistantEasterEggClick(invalid, 500), {
      state: { count: 1, startedAt: 500 },
      triggered: false,
    });
  }
});

test('Easter egg: diferencia la vibración de un clic de un arrastre intencional', () => {
  const start = { x: 100, y: 200 };
  assert.equal(isIntentionalAssistantDrag(start, start), false);
  assert.equal(isIntentionalAssistantDrag(start, { x: 106, y: 200 }), false);
  assert.equal(isIntentionalAssistantDrag(start, { x: 103, y: 204 }), false);
  assert.equal(isIntentionalAssistantDrag(start, { x: 105, y: 205 }), true);
  assert.equal(isIntentionalAssistantDrag(start, { x: 107, y: 200 }), true);
  assert.equal(isIntentionalAssistantDrag(start, { x: NaN, y: 200 }), true);
  assert.equal(isIntentionalAssistantDrag(start, { x: 100, y: Infinity }), true);
});
