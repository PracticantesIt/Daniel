import { parseSession } from './types';

export const base = import.meta.env.BASE_URL;
export class ApiError extends Error {
  constructor(message: string, public readonly status: number) { super(message); this.name = 'ApiError'; }
}
interface Options { method?: 'GET' | 'POST' | 'PATCH'; body?: object; csrf?: string; signal?: AbortSignal }
export async function api(endpoint: string, { method = 'GET', body, csrf, signal }: Options = {}): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(base + 'api' + endpoint, {
      method, credentials: 'same-origin', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (error: unknown) {
    if (signal?.aborted) throw error;
    throw new Error('No pudimos conectar con el servicio. Intenta nuevamente en unos momentos.');
  }
  if (response.status === 204) return null;
  let payload: unknown;
  try { payload = await response.json(); }
  catch { throw new Error('El servicio no está disponible en este momento. Intenta nuevamente.'); }
  if (!response.ok) {
    const message = typeof payload === 'object' && payload !== null && 'message' in payload && typeof payload.message === 'string'
      ? payload.message : 'No se pudo completar la solicitud.';
    throw new ApiError(message, response.status);
  }
  return payload;
}
export async function currentSession() { return parseSession(await api('/auth/me')); }
