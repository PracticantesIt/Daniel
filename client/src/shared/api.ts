import { parseSession } from './types';

export const base = import.meta.env.BASE_URL;
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
interface Options {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: object;
  csrf?: string;
  signal?: AbortSignal;
}
export async function api(
  endpoint: string,
  { method = 'GET', body, csrf, signal }: Options = {},
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(base + 'api' + endpoint, {
      method,
      credentials: 'same-origin',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (error: unknown) {
    if (signal?.aborted) throw error;
    throw new Error('No pudimos conectar con el servicio. Intenta nuevamente en unos momentos.');
  }
  if (response.status === 204) return null;
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('El servicio no está disponible en este momento. Intenta nuevamente.');
  }
  if (!response.ok) {
    const message =
      typeof payload === 'object' &&
      payload !== null &&
      'message' in payload &&
      typeof payload.message === 'string'
        ? payload.message
        : 'No se pudo completar la solicitud.';
    throw new ApiError(message, response.status);
  }
  return payload;
}
export async function currentSession() {
  return parseSession(await api('/auth/me'));
}

export async function downloadDocx(
  endpoint: string,
  { method = 'GET', body, csrf }: Options = {},
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(base + 'api' + endpoint, {
      method,
      credentials: 'same-origin',
      signal: AbortSignal.timeout(20000),
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error('No pudimos descargar el resguardo. Intenta nuevamente.');
  }
  if (!response.ok) {
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const message =
      typeof payload === 'object' &&
      payload !== null &&
      'message' in payload &&
      typeof payload.message === 'string'
        ? payload.message
        : 'No se pudo generar el resguardo.';
    throw new ApiError(message, response.status);
  }
  if (
    !response.headers
      .get('content-type')
      ?.startsWith('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  )
    throw new Error('El servidor no devolvió un documento Word válido.');
  const blob = await response.blob();
  if (blob.size === 0 || blob.size > 2097152)
    throw new Error('El documento recibido no tiene el tamaño esperado.');
  const filename =
    response.headers.get('content-disposition')?.match(/filename="([a-zA-Z0-9_.-]+\.docx)"/)?.[1] ??
    'resguardo.docx';
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
