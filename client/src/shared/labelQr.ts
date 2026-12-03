import { entityId } from './types';
import type { EntityId } from './types';
import type { ZebraLabel } from './equipmentLabel';
import { inventoryBase } from './inventoryDatabase';

export const labelQrPrefix = '#etiqueta/';
const invalidLine = /[\p{Cc}\p{Zl}\p{Zp}]/u;

export interface ScannedLabel {
  id: EntityId;
  unlock?: { username: string; password: string };
}

function validateUnlock(username: string, password: string) {
  if (!username || !password || invalidLine.test(username) || invalidLine.test(password)) {
    throw new Error('Completa el usuario y la contraseña de desbloqueo en una sola línea por campo.');
  }
}

export function labelQrUrl(label: ZebraLabel, appUrl: string): string {
  const url = new URL(appUrl);
  url.search = '';
  if (inventoryBase === 'nueva') url.searchParams.set('base','nueva');
  let fragment = labelQrPrefix + entityId(label.id);
  if (label.unlock) {
    const { username, password } = label.unlock;
    validateUnlock(username, password);
    const bytes = new TextEncoder().encode(username + '\n' + password);
    if (bytes.length > 200) {
      throw new Error('El usuario y la contraseña son demasiado largos para el QR de esta etiqueta.');
    }
    const encoded = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    fragment += '/' + encoded;
  }
  // El fragmento se lee en el navegador y queda fuera de las solicitudes al servidor.
  url.hash = fragment;
  return url.href;
}

export function parseLabelQr(hash: string): ScannedLabel | null {
  if (!hash.startsWith(labelQrPrefix) || hash.length > 512) return null;
  try {
    const [id, encoded, ...extra] = hash.slice(labelQrPrefix.length).split('/');
    if (extra.length) return null;
    const label: ScannedLabel = { id: entityId(id) };
    if (encoded === undefined) return label;
    if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
    const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(binary, (character) => character.charCodeAt(0)),
    );
    const [username, password, ...otherLines] = decoded.split('\n');
    if (username === undefined || password === undefined || otherLines.length) return null;
    validateUnlock(username, password);
    label.unlock = { username, password };
    return label;
  } catch {
    return null;
  }
}
