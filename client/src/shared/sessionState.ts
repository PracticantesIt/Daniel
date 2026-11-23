export const sessionExpiredEvent = 'grammer:session-expired';
export const sessionRenewedEvent = 'grammer:session-renewed';

let generation = 0;
let authenticated = false;
let renewing = false;

export function sessionGeneration(): number {
  return generation;
}

export function resetSessionState(): void {
  generation++;
  authenticated = false;
  renewing = false;
}

export function recordSessionResponse(
  response: Response,
  endpoint: string,
  requestGeneration: number,
  renew: () => Promise<unknown>,
): void {
  if (requestGeneration !== generation) {
    throw new DOMException('La solicitud pertenece a una sesión anterior.', 'AbortError');
  }
  if (response.status === 401 && authenticated && endpoint !== '/auth/login' && endpoint !== '/health') {
    resetSessionState();
    window.dispatchEvent(new Event(sessionExpiredEvent));
    return;
  }
  if (!response.ok) return;
  if (endpoint === '/auth/login') {
    resetSessionState();
    authenticated = true;
  } else if (endpoint === '/auth/me') {
    authenticated = true;
  } else if (endpoint === '/auth/logout' || endpoint === '/auth/password') {
    resetSessionState();
  } else if (authenticated && !renewing && response.headers.get('X-Session-Renew') === '1') {
    renewing = true;
    // Si falla la conexión, la API volverá a pedir la renovación en la siguiente consulta.
    void renew().catch(() => {}).finally(() => {
      if (requestGeneration === generation) renewing = false;
    });
  }
}
