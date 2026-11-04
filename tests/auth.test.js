import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { hashPassword, tokenHash, verifyPassword, validPassword } from '../server/security.js';

const origin = 'https://inventario.example';
const prefix = '/Daniel/inventarioIt/api';
const password = 'Una frase de prueba 2026!';
let fixtureHash;
before(async () => { fixtureHash = await hashPassword(password); });

function memoryRepository() {
  const users = new Map([['admin', { id: '1', nombre_usuario: 'admin', password_hash: fixtureHash, activo: 1, bloqueado: 0, roles: ['ADMIN'] }]]);
  const sessions = new Map();
  const events = [];
  const counters = new Map();
  return {
    users, sessions, events, counters,
    async consumeLimit(key, window, max) {
      const id = key.toString('hex') + window;
      const count = (counters.get(id) || 0) + 1;
      counters.set(id, count); return count <= max;
    },
    async findUser(name) { return users.get(name) || null; },
    async loginFailure(name) { events.push({ action: 'failure', name }); },
    async startSession(user, hash, oldHash) {
      if (oldHash) sessions.delete(oldHash.toString('hex'));
      sessions.set(hash.toString('hex'), { ...user }); events.push({ action: 'login' }); return user;
    },
    async findSession(hash) {
      const session = sessions.get(hash.toString('hex'));
      if (!session) return null;
      const user = users.get(session.nombre_usuario);
      return user?.activo && !user.bloqueado ? user : null;
    },
    async endSession(hash) { sessions.delete(hash.toString('hex')); events.push({ action: 'logout' }); },
    async changePassword(id, oldHash, nextHash) {
      const user = users.get('admin');
      if (user.id !== id || user.password_hash !== oldHash) return false;
      user.password_hash = nextHash; sessions.clear(); events.push({ action: 'password' }); return true;
    },
  };
}
async function fixture(production = false) {
  const repository = memoryRepository();
  const config = { origin, basePath: '/Daniel/inventarioIt/', sessionSecret: 'x'.repeat(64),
    production, cookieName: production ? '__Secure-grammer_session' : 'grammer_session',
    sessionHours: 8, idleMinutes: 30, trustProxy: false };
  const app = await createApp({ config, repository, logger: { error() {} } });
  return { app, repository, config };
}
const post = (app, endpoint, body) => request(app).post(prefix + endpoint).set('Origin', origin).send(body);
const login = app => post(app, '/auth/login', { username: 'admin', password });
const cookie = response => response.headers['set-cookie'][0].split(';')[0];

test('Argon2id verifica contraseñas y no acepta una distinta', async () => {
  assert.match(fixtureHash, /^\$argon2id\$/);
  assert.equal(await verifyPassword(fixtureHash, password), true);
  assert.equal(await verifyPassword(fixtureHash, 'incorrecta'), false);
  assert.equal(validPassword('corta'), false);
  assert.equal(validPassword('frase muy larga y recordable'), true);
});

test('login valida, protege cookie, devuelve perfil sin hash y recupera sesion', async () => {
  const { app, repository } = await fixture();
  const response = await login(app);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.user, { id: '1', nombre_usuario: 'admin', roles: ['ADMIN'] });
  assert.equal(JSON.stringify(response.body).includes('password_hash'), false);
  assert.match(response.headers['set-cookie'][0], /HttpOnly/);
  assert.match(response.headers['set-cookie'][0], /SameSite=Strict/);
  assert.match(response.headers['set-cookie'][0], /Path=\/Daniel\/inventarioIt\//);
  const rawToken = cookie(response).split('=')[1];
  assert(repository.sessions.has(tokenHash(rawToken).toString('hex')));
  assert(!repository.sessions.has(rawToken));
  const me = await request(app).get(prefix + '/auth/me').set('Cookie', cookie(response));
  assert.equal(me.status, 200);
  assert.equal(me.body.csrfToken, response.body.csrfToken);
  assert.equal(me.headers['cache-control'], 'no-store');
});

test('cookie de produccion exige Secure y nombre protegido', async () => {
  const { app } = await fixture(true);
  const response = await login(app);
  assert.match(response.headers['set-cookie'][0], /^__Secure-grammer_session=/);
  assert.match(response.headers['set-cookie'][0], /; Secure/);
});

test('usuario desconocido, contraseña incorrecta y cuenta inactiva usan el mismo mensaje', async () => {
  const { app, repository } = await fixture();
  const wrong = await post(app, '/auth/login', { username: 'admin', password: 'incorrecta' });
  const missing = await post(app, '/auth/login', { username: 'nadie', password });
  repository.users.get('admin').activo = 0;
  const inactive = await login(app);
  for (const result of [wrong, missing, inactive]) {
    assert.equal(result.status, 401);
    assert.deepEqual(result.body, { message: 'Usuario o contraseña incorrectos.' });
    assert.equal(result.headers['set-cookie'], undefined);
  }
});

test('origen externo, Origin ausente y contenido no JSON se rechazan', async () => {
  const { app } = await fixture();
  const external = await request(app).post(prefix + '/auth/login').set('Origin', 'https://otro.example').send({ username: 'admin', password });
  const absent = await request(app).post(prefix + '/auth/login').send({ username: 'admin', password });
  const form = await request(app).post(prefix + '/auth/login').set('Origin', origin).type('form').send({ username: 'admin', password });
  assert.equal(external.status, 403); assert.equal(absent.status, 403); assert.equal(form.status, 415);
});

test('perfil protegido, cookie manipulada y sesion revocada no permiten acceso', async () => {
  const { app, repository } = await fixture();
  assert.equal((await request(app).get(prefix + '/auth/me')).status, 401);
  assert.equal((await request(app).get(prefix + '/auth/me').set('Cookie', 'grammer_session=invalid')).status, 401);
  const response = await login(app);
  repository.sessions.clear();
  assert.equal((await request(app).get(prefix + '/auth/me').set('Cookie', cookie(response))).status, 401);
});

test('logout exige CSRF y revoca la sesion en servidor', async () => {
  const { app } = await fixture();
  const response = await login(app);
  const denied = await post(app, '/auth/logout', {}).set('Cookie', cookie(response));
  assert.equal(denied.status, 403);
  const accepted = await post(app, '/auth/logout', {}).set('Cookie', cookie(response)).set('X-CSRF-Token', response.body.csrfToken);
  assert.equal(accepted.status, 204);
  assert.equal((await request(app).get(prefix + '/auth/me').set('Cookie', cookie(response))).status, 401);
});

test('un nuevo login rota la sesion anterior y el token CSRF', async () => {
  const { app } = await fixture();
  const first = await login(app);
  const second = await login(app).set('Cookie', cookie(first));
  assert.notEqual(cookie(first), cookie(second));
  assert.notEqual(first.body.csrfToken, second.body.csrfToken);
  assert.equal((await request(app).get(prefix + '/auth/me').set('Cookie', cookie(first))).status, 401);
});

test('cambiar contraseña verifica la actual y revoca todas las sesiones', async () => {
  const { app, repository } = await fixture();
  const first = await login(app);
  const second = await login(app);
  const fail = await post(app, '/auth/password', { currentPassword: 'incorrecta', newPassword: 'Otra frase muy larga 2026!' })
    .set('Cookie', cookie(first)).set('X-CSRF-Token', first.body.csrfToken);
  assert.equal(fail.status, 400);
  const changed = await post(app, '/auth/password', { currentPassword: password, newPassword: 'Otra frase muy larga 2026!' })
    .set('Cookie', cookie(first)).set('X-CSRF-Token', first.body.csrfToken);
  assert.equal(changed.status, 200);
  assert.equal(await verifyPassword(repository.users.get('admin').password_hash, 'Otra frase muy larga 2026!'), true);
  for (const session of [first, second]) {
    assert.equal((await request(app).get(prefix + '/auth/me').set('Cookie', cookie(session))).status, 401);
  }
});

test('limita intentos por cuenta y devuelve Retry-After', async () => {
  const { app } = await fixture();
  for (let i = 0; i < 10; i++) assert.equal((await post(app, '/auth/login', { username: 'admin', password: 'fallo' })).status, 401);
  const response = await login(app);
  assert.equal(response.status, 429);
  assert(Number(response.headers['retry-after']) > 0);
});

test('errores de base y JSON malformado no filtran SQL ni secretos', async () => {
  const { app, repository } = await fixture();
  repository.findUser = async () => { throw Object.assign(new Error('SELECT secreto password=privado'), { code: 'ER_TEST' }); };
  const response = await login(app);
  assert.equal(response.status, 503);
  assert(!JSON.stringify(response.body).includes('privado'));
  const malformed = await request(app).post(prefix + '/auth/login').set('Origin', origin).type('json').send('{');
  assert.equal(malformed.status, 400);
});

test('entradas inesperadas y contraseñas demasiado grandes se rechazan antes del hash', async () => {
  const { app } = await fixture();
  assert.equal((await post(app, '/auth/login', { username: 'admin', password, rol: 'ADMIN' })).status, 400);
  assert.equal((await post(app, '/auth/login', { username: "' OR 1=1 --", password })).status, 400);
  assert.equal((await post(app, '/auth/login', { username: 'admin', password: 'a'.repeat(17000) })).status, 413);
});
