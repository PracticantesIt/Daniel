import assert from 'node:assert/strict';
import test from 'node:test';
import { lifecycleStages } from '../client/src/modules/lifecycleStages';

test('Etapas: un equipo en mantenimiento con responsable se cuenta solo en mantenimiento', () => {
  // 10 equipos: 4 en almacén, 3 asignados operativos, 2 en mantenimiento con responsable, 1 en mantenimiento sin él.
  const stages = lifecycleStages({ total: 10, available: 4, assigned: 5, assignedReview: 2, review: 3 });
  assert.deepEqual(stages, { available: 4, assigned: 3, review: 3, outside: 0 });
  assert.equal(stages.available + stages.assigned + stages.review + stages.outside, 10);
});

test('Etapas: baja, dañados y extraviados quedan fuera de las tres etapas', () => {
  const stages = lifecycleStages({ total: 12, available: 4, assigned: 5, assignedReview: 2, review: 3 });
  assert.equal(stages.outside, 2);
  assert.equal(stages.available + stages.assigned + stages.review + stages.outside, 12);
});

test('Etapas: sin equipos todo es cero y nunca resulta negativo', () => {
  assert.deepEqual(lifecycleStages({ total: 0, available: 0, assigned: 0, assignedReview: 0, review: 0 }), { available: 0, assigned: 0, review: 0, outside: 0 });
  assert.equal(lifecycleStages({ total: 3, available: 2, assigned: 1, assignedReview: 3, review: 3 }).assigned, 0);
});
