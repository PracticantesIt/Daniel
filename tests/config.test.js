import test from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../server/config.js';
const env = {
  NODE_ENV: 'production', APP_ORIGIN: 'https://inventario.example',
  APP_BASE_PATH: '/Daniel/inventarioIt/', SESSION_SECRET: 'a'.repeat(64),
  DB_HOST: '127.0.0.1', DB_USER: 'runtime', DB_PASS: 'solo-para-pruebas', DB_NAME: 'inventario_test',
};
test('configuracion rechaza produccion sin HTTPS o sin secreto', () => {
  assert.throws(() => readConfig({ ...env, APP_ORIGIN: 'http://inventario.example' }), /HTTPS/);
  assert.throws(() => readConfig({ ...env, SESSION_SECRET: '' }), /SESSION_SECRET/);
});
test('configuracion rechaza origen con ruta y una base no canonica', () => {
  assert.throws(() => readConfig({ ...env, APP_ORIGIN: 'https://inventario.example/ruta' }), /APP_ORIGIN/);
  assert.throws(() => readConfig({ ...env, APP_BASE_PATH: '/ruta/../' }), /APP_BASE_PATH/);
});
test('base remota exige TLS y proxy no confia en cabeceras por defecto', () => {
  assert.throws(() => readConfig({ ...env, DB_HOST: 'db.example' }), /DB_SSL/);
  assert.equal(readConfig({ ...env, DB_HOST: 'db.example', DB_SSL: 'true' }).db.ssl, true);
  assert.equal(readConfig(env).trustProxy, false);
  assert.deepEqual(readConfig({ ...env, TRUST_PROXY: '127.0.0.1,::1' }).trustProxy, ['127.0.0.1', '::1']);
});
