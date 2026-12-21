import { parseSession } from './types';
import { recordSessionResponse, sessionGeneration, sessionRenewedEvent } from './sessionState';
import { inventoryBase } from './inventoryDatabase';

export const base = import.meta.env.BASE_URL;
export const apiPath = (endpoint: string) => base + (inventoryBase === 'nueva' ? 'api/nueva' : 'api') + endpoint;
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
/** 20 s para respuestas normales; las cargas de archivos suman 1 s por cada 100 KB, hasta 2 minutos. */
export function requestTimeout(body?: object): number {
  const size = body instanceof Blob ? body.size
    : body instanceof FormData ? Array.from(body.values()).reduce((total, value) => total + (value instanceof Blob ? value.size : 0), 0) : 0;
  return Math.min(120000, 20000 + Math.ceil(size / 102400) * 1000);
}
export async function api(
  endpoint: string,
  { method = 'GET', body, csrf, signal }: Options = {},
): Promise<unknown> {
  const generation = sessionGeneration();
  let response: Response;
  const file = body instanceof Blob;
  const form = body instanceof FormData;
  try {
    response = await fetch(apiPath(endpoint), {
      method,
      credentials: 'same-origin',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(requestTimeout(body))]) : AbortSignal.timeout(requestTimeout(body)),
      headers: {
        ...(body && !form ? { 'Content-Type': file ? 'application/pdf' : 'application/json' } : {}),
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      },
      ...(body ? { body: file || form ? body : JSON.stringify(body) } : {}),
    });
  } catch (error: unknown) {
    if (signal?.aborted) throw error;
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new Error('El servicio tardó demasiado en responder. Revisa tu conexión e intenta nuevamente.');
    }
    throw new Error('No pudimos conectar con el servicio. Intenta nuevamente en unos momentos.');
  }
  recordSessionResponse(response, endpoint, generation, renewSession);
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

async function renewSession() {
  const generation = sessionGeneration();
  const session = await currentSession();
  if (generation === sessionGeneration()) {
    window.dispatchEvent(new CustomEvent(sessionRenewedEvent, { detail: session }));
  }
}

const downloadFormats = {
  docx: {
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    maximumBytes: 2097152,
    filename: 'resguardo.docx',
    pattern: /filename="([a-zA-Z0-9_.-]+\.docx)"/,
  },
  xlsx: {
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    maximumBytes: 25165824,
    filename: 'inventario-activos.xlsx',
    pattern: /filename="([a-zA-Z0-9_.-]+\.xlsx)"/,
  },
} as const;

/** El Excel completo puede pesar hasta 24 MB; los Word son pequeños. */
const downloadTimeout = { docx: 20000, xlsx: 90000 } as const;
function downloadFailure(error: unknown): Error {
  return new Error(error instanceof DOMException && error.name === 'TimeoutError'
    ? 'La descarga tardó demasiado. Revisa tu conexión e intenta nuevamente.'
    : 'No pudimos descargar el archivo. Intenta nuevamente.');
}

async function download(
  endpoint: string,
  format: keyof typeof downloadFormats,
  { method = 'GET', body, csrf }: Options = {},
): Promise<void> {
  const { contentType, maximumBytes, filename, pattern } = downloadFormats[format];
  const generation = sessionGeneration();
  let response: Response;
  try {
    response = await fetch(apiPath(endpoint), {
      method,
      credentials: 'same-origin',
      signal: AbortSignal.timeout(downloadTimeout[format]),
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (error: unknown) {
    throw downloadFailure(error);
  }
  recordSessionResponse(response, endpoint, generation, renewSession);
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
        : 'No se pudo generar el archivo.';
    throw new ApiError(message, response.status);
  }
  if (!response.headers.get('content-type')?.startsWith(contentType))
    throw new Error('El servidor no devolvió un archivo ' + format.toUpperCase() + ' válido.');
  let blob: Blob;
  try {
    blob = await response.blob();
  } catch (error: unknown) {
    throw downloadFailure(error);
  }
  if (blob.size === 0 || blob.size > maximumBytes)
    throw new Error('El documento recibido no tiene el tamaño esperado.');
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = response.headers.get('content-disposition')?.match(pattern)?.[1] ?? filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export const downloadDocx = (endpoint: string, options?: Options) => download(endpoint, 'docx', options);
export const downloadWorkbook = (endpoint: string) => download(endpoint, 'xlsx');
