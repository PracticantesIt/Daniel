import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkSessionExpiry, recordSessionResponse, resetSessionExpiry, sessionExpiredEvent, sessionRequest,
} from '../client/src/shared/sessionExpiry';

const reply = (seconds?: number, status = 200) => new Response(null, {
  status,
  headers: seconds === undefined ? {} : { 'X-Session-Expires-In': String(seconds) },
});

test('Sesión: al agotarse el plazo del servidor vuelve al login antes de consultar los equipos', () => {
  const originalWindow = globalThis.window;
  const originalNow = Date.now;
  const events = new EventTarget();
  globalThis.window = events as unknown as Window & typeof globalThis;
  let now = 1000000;
  Date.now = () => now;
  let expired = 0;
  events.addEventListener(sessionExpiredEvent, () => expired++);
  try {
    resetSessionExpiry();
    const loginGeneration = sessionRequest('/auth/login')!;
    recordSessionResponse(reply(1800), '/auth/login', now, loginGeneration);
    assert.notEqual(sessionRequest('/equipment/options'), null);
    now += 1800000;
    assert.equal(sessionRequest('/equipment?type=LAPTOP'), null);
    assert.equal(expired, 1);
    checkSessionExpiry();
    assert.equal(expired, 1);
    assert.notEqual(sessionRequest('/auth/login'), null);
  } finally {
    resetSessionExpiry();
    Date.now = originalNow;
    globalThis.window = originalWindow;
  }
});

test('Sesión: solicitudes paralelas y respuestas antiguas conservan el login vigente', () => {
  const originalWindow = globalThis.window;
  const originalNow = Date.now;
  const events = new EventTarget();
  globalThis.window = events as unknown as Window & typeof globalThis;
  let now = 2000000;
  Date.now = () => now;
  let expired = 0;
  events.addEventListener(sessionExpiredEvent, () => expired++);
  try {
    resetSessionExpiry();
    recordSessionResponse(reply(1800), '/auth/login', now, sessionRequest('/auth/login')!);
    const oldGeneration = sessionRequest('/equipment/options')!;
    recordSessionResponse(reply(1800), '/equipment/options', now + 100000, oldGeneration);
    recordSessionResponse(reply(1800), '/equipment', now, oldGeneration);
    now += 1800000;
    assert.notEqual(sessionRequest('/equipment'), null, 'Una respuesta anterior no acorta el plazo nuevo.');
    recordSessionResponse(reply(1800), '/auth/login', now, sessionRequest('/auth/login')!);
    recordSessionResponse(reply(undefined, 401), '/equipment', now, oldGeneration);
    assert.equal(expired, 0, 'La respuesta de una sesión previa no cierra el login nuevo.');
    recordSessionResponse(reply(undefined, 401), '/equipment', now, sessionRequest('/equipment')!);
    assert.equal(expired, 1, 'La revocación de la sesión actual abre el login.');
  } finally {
    resetSessionExpiry();
    Date.now = originalNow;
    globalThis.window = originalWindow;
  }
});

test('Sesión: logout y credenciales rechazadas no mantienen un temporizador activo', () => {
  resetSessionExpiry();
  recordSessionResponse(reply(undefined, 401), '/auth/login', Date.now(), sessionRequest('/auth/login')!);
  recordSessionResponse(reply(1800), '/auth/login', Date.now(), sessionRequest('/auth/login')!);
  recordSessionResponse(reply(undefined, 204), '/auth/logout', Date.now(), sessionRequest('/auth/logout')!);
  assert.notEqual(sessionRequest('/auth/me'), null);
  resetSessionExpiry();
});
