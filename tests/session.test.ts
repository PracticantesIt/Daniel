import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { recordSessionResponse, resetSessionState, sessionExpiredEvent, sessionGeneration } from '../client/src/shared/sessionState';

function monitorSession(t: TestContext) {
  const originalWindow = globalThis.window;
  const events = new EventTarget();
  globalThis.window = events as unknown as Window & typeof globalThis;
  resetSessionState();
  t.after(() => {
    resetSessionState();
    globalThis.window = originalWindow;
  });
  let endings = 0;
  events.addEventListener(sessionExpiredEvent, () => endings++);
  return () => endings;
}

const noRenewal = async () => { assert.fail('No se esperaba una renovación.'); };
const ok = new Response(null, { status: 200 });
const unauthorized = new Response(null, { status: 401 });
const renewRequested = new Response(null, { headers: { 'X-Session-Renew': '1' } });

test('Sesión: una pestaña en reposo conserva la sesión y un fallo de conexión del servidor no la cierra', (t) => {
  const endings = monitorSession(t);
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  recordSessionResponse(new Response(null, { headers: { 'X-Session-Expires-In': '1800' } }), '/auth/login', sessionGeneration(), noRenewal);
  const generation = sessionGeneration();
  t.mock.timers.tick(7 * 24 * 3600 * 1000);
  recordSessionResponse(new Response(null, { status: 503 }), '/equipment', generation, noRenewal);
  recordSessionResponse(ok, '/equipment/options', generation, noRenewal);
  assert.equal(endings(), 0);
  assert.equal(sessionGeneration(), generation);
});

test('Sesión: se ignora un 401 de una sesión anterior y se atiende la revocación de la vigente', (t) => {
  const endings = monitorSession(t);
  recordSessionResponse(ok, '/auth/login', sessionGeneration(), noRenewal);
  const previous = sessionGeneration();
  recordSessionResponse(ok, '/auth/login', previous, noRenewal);
  assert.throws(() => recordSessionResponse(unauthorized, '/equipment', previous, noRenewal), { name: 'AbortError' });
  recordSessionResponse(unauthorized, '/auth/login', sessionGeneration(), noRenewal);
  assert.equal(endings(), 0);
  recordSessionResponse(unauthorized, '/equipment', sessionGeneration(), noRenewal);
  recordSessionResponse(unauthorized, '/auth/me', sessionGeneration(), noRenewal);
  assert.equal(endings(), 1);
});

test('Sesión: varias consultas comparten la renovación y permiten reintentar tras perder la red', async (t) => {
  const endings = monitorSession(t);
  recordSessionResponse(ok, '/auth/me', sessionGeneration(), noRenewal);
  let calls = 0;
  const renew = async () => {
    if (++calls === 1) throw new Error('Sin conexión');
  };
  const generation = sessionGeneration();
  recordSessionResponse(renewRequested, '/equipment', generation, renew);
  recordSessionResponse(renewRequested, '/equipment/options', generation, renew);
  assert.equal(calls, 1);
  await new Promise<void>((resolve) => setImmediate(resolve));
  recordSessionResponse(renewRequested, '/assets', generation, renew);
  assert.equal(calls, 2);
  assert.equal(endings(), 0);
  recordSessionResponse(new Response(null, { status: 204 }), '/auth/logout', generation, noRenewal);
  assert.throws(() => recordSessionResponse(ok, '/auth/me', generation, noRenewal), { name: 'AbortError' });
});
