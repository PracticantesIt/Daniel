import assert from 'node:assert/strict';
import test from 'node:test';
import { requestTimeout } from '../client/src/shared/api';

test('Tiempo de espera: 20 s sin archivo y más margen para un PDF de 8 MB', () => {
  assert.equal(requestTimeout(), 20000);
  assert.equal(requestTimeout({ nombre: 'dato' }), 20000);
  const pdf = requestTimeout(new Blob([new Uint8Array(8 * 1024 * 1024)]));
  assert.ok(pdf > 90000 && pdf <= 120000);
});

test('Tiempo de espera: los formularios con archivo suman el tamaño del archivo y nunca pasan de 2 minutos', () => {
  const form = new FormData();
  form.set('campo', 'texto');
  form.set('pdf', new Blob([new Uint8Array(1024 * 1024)]), 'acta.pdf');
  assert.equal(requestTimeout(form), 31000);
  assert.equal(requestTimeout(new Blob([new Uint8Array(40 * 1024 * 1024)])), 120000);
});
