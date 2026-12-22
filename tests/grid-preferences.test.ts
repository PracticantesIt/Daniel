import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultGridPreferences, readGridPreferences, saveGridPreferences, toggleColumn, visibleKeys } from '../client/src/shared/gridPreferences';

function memory(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return { data, getItem: (key: string) => data[key] ?? null, setItem: (key: string, value: string) => { data[key] = value; } };
}

test('Tabla: sin preferencias guardadas se muestra todo y el texto se ajusta', () => {
  assert.deepEqual(readGridPreferences('LAPTOP', memory()), defaultGridPreferences);
  assert.equal(defaultGridPreferences.wrap, true);
  assert.deepEqual(defaultGridPreferences.hidden, []);
});

test('Tabla: las preferencias se guardan por tipo de equipo', () => {
  const storage = memory();
  saveGridPreferences('LAPTOP', { hidden: ['brand', 'notes'], wrap: false }, storage);
  assert.deepEqual(readGridPreferences('LAPTOP', storage), { hidden: ['brand', 'notes'], wrap: false });
  assert.deepEqual(readGridPreferences('TELEFONO', storage), defaultGridPreferences);
});

test('Tabla: un valor guardado dañado no rompe la vista', () => {
  assert.deepEqual(readGridPreferences('LAPTOP', memory({ 'grammer.inventory.grid.LAPTOP': '{no es json' })), defaultGridPreferences);
  const odd = memory({ 'grammer.inventory.grid.LAPTOP': JSON.stringify({ hidden: ['brand', 7, null], wrap: 'si' }) });
  assert.deepEqual(readGridPreferences('LAPTOP', odd), { hidden: ['brand'], wrap: true });
});

test('Tabla: las columnas obligatorias nunca se ocultan y el resto alterna', () => {
  const required = ['id', 'model'];
  assert.deepEqual(toggleColumn(defaultGridPreferences, 'id', required), defaultGridPreferences);
  const hidden = toggleColumn(defaultGridPreferences, 'brand', required);
  assert.deepEqual(hidden.hidden, ['brand']);
  assert.deepEqual(toggleColumn(hidden, 'brand', required).hidden, []);
});

test('Tabla: las columnas visibles conservan su orden original', () => {
  assert.deepEqual(visibleKeys(['id', 'area', 'model', 'brand'], { hidden: ['area'], wrap: true }), ['id', 'model', 'brand']);
});
