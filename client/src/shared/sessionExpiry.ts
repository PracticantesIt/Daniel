export const sessionExpiredEvent = 'grammer:session-expired';
const publicEndpoints = new Set(['/auth/login', '/health']);

let generation = 0;
let deadline: number | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let authenticated = false;

function clearTimer() {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}

export function resetSessionExpiry(): void {
  generation++;
  authenticated = false;
  deadline = null;
  clearTimer();
}

function expire() {
  resetSessionExpiry();
  window.dispatchEvent(new Event(sessionExpiredEvent));
}

export function sessionRequest(endpoint: string): number | null {
  if (!publicEndpoints.has(endpoint) && authenticated && deadline !== null && Date.now() >= deadline) {
    expire();
    return null;
  }
  return generation;
}

export function checkSessionExpiry(): void {
  if (authenticated && deadline !== null && Date.now() >= deadline) expire();
}

export function recordSessionResponse(response: Response, endpoint: string, startedAt: number, requestGeneration: number): void {
  if (requestGeneration !== generation) return;
  if (response.status === 401) {
    if (!publicEndpoints.has(endpoint) && authenticated) expire();
    return;
  }
  if (!response.ok) return;
  if (endpoint === '/auth/logout' || endpoint === '/auth/password') {
    resetSessionExpiry();
    return;
  }
  if (endpoint === '/auth/login') {
    resetSessionExpiry();
    authenticated = true;
  } else if (endpoint === '/auth/me') {
    authenticated = true;
  } else if (!authenticated) return;

  const lifetime = response.headers.get('X-Session-Expires-In');
  if (lifetime === null || !/^[0-9]+$/.test(lifetime)) return;
  const seconds = Number(lifetime);
  if (!Number.isSafeInteger(seconds) || seconds > 28800) return;
  const expiresAt = startedAt + seconds * 1000;
  deadline = Math.max(deadline ?? 0, expiresAt);
  clearTimer();
  timer = setTimeout(checkSessionExpiry, Math.max(0, deadline - Date.now()));
}
