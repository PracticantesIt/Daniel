import { apiPath, base } from './api';
import { inventoryBase } from './inventoryDatabase';
import { entityId, invalid, nullableText, object, text } from './types';

export const custodyConfirmationPrefix = '#confirmar-resguardo?';
export const returnConfirmationPrefix = '#confirmar-acta?';
export const custodyConfirmationLimit = 8 * 1024 * 1024;

export function custodyConfirmationLink(token: string, requiresPayroll: boolean, prefix = custodyConfirmationPrefix): string {
  const url = new URL(base, window.location.origin);
  url.searchParams.set('base', inventoryBase);
  url.hash = prefix + new URLSearchParams({ t:token, n:requiresPayroll ? '1' : '0' });
  return url.href;
}

export function parseConfirmationLink(value: unknown, prefix = custodyConfirmationPrefix) {
  const row = object(value);
  const token = text(row.token);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return invalid();
  return custodyConfirmationLink(token,row.requiresPayroll === true,prefix);
}

export function parseCustodyConfirmations(value: unknown) {
  const row = object(value);
  if (!Array.isArray(row.people)) return invalid();
  const people = row.people.map((item) => {
    const person = object(item);
    return {
      assignmentId:entityId(person.assignmentId), name:text(person.name), area:nullableText(person.area),
      status:text(person.status), active:person.active===true, requiresPayroll:person.requiresPayroll===true,
      expiresAt:nullableText(person.expiresAt), confirmedAt:nullableText(person.confirmedAt),
      verification:nullableText(person.verification), acceptance:nullableText(person.acceptance),
      email:nullableText(person.email ?? null), sentAt:nullableText(person.sentAt ?? null),
    };
  });
  return {documentId:entityId(row.documentId),equipmentId:entityId(row.equipmentId),model:text(row.model),
    date:text(row.date),originalHash:nullableText(row.originalHash),complete:row.complete===true,mailReady:row.mailReady===true,mailIssue:mailIssue(row.mailIssue),people};
}

export type CustodyConfirmations = ReturnType<typeof parseCustodyConfirmations>;

export function parseConfirmationPreview(value: unknown) {
  const row = object(value);
  if (row.confirmed === true) return null;
  if (row.confirmed !== false) return invalid();
  return {name:text(row.name),model:text(row.model),date:text(row.date),hash:text(row.hash),acceptance:text(row.acceptance)};
}

export async function fetchConfirmationPdf(credentials: { token:string; payroll:string|null }, returnAct = false): Promise<Blob> {
  const fileType = returnAct ? 'acta' : 'resguardo';
  const response = await fetch(apiPath(returnAct ? '/confirmaciones-acta/documento' : '/confirmaciones/documento'), {
    method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify(credentials),
    signal:AbortSignal.timeout(20000),
  });
  if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== 'application/pdf')
    throw new Error('El '+fileType+' no está disponible. Vuelve a abrir el enlace o contacta a TI.');
  const file = await response.blob();
  if (file.size === 0 || file.size > custodyConfirmationLimit) throw new Error('El PDF no se pudo abrir.');
  return file;
}

export type MailIssue = 'SCHEMA' | 'TRANSPORT' | null;
export function mailIssue(value: unknown): MailIssue { return value === 'SCHEMA' || value === 'TRANSPORT' ? value : null; }
/** Explica por qué no se puede enviar el correo, con lo que debe hacer quien administra el servidor. */
export function mailIssueMessage(issue: MailIssue): string {
  return issue === 'SCHEMA'
    ? 'El envío por correo no está habilitado en esta base: falta aplicar las migraciones 020 y 021 (actas de devolución: 022 y 023).'
    : issue === 'TRANSPORT'
      ? 'El servidor no tiene un buzón para enviar correos: configura los secretos CUSTODY_SMTP_USER y CUSTODY_SMTP_PASS y vuelve a desplegar.'
      : 'El envío por correo no está disponible en esta base.';
}

/** El hosting acepta el correo, pero no garantiza que llegue: solo el buzón SMTP de TI confirma la entrega. */
export const hostingMailNotice =
  ' Salió por el correo del hosting y no se puede confirmar la entrega; si no le llega, pide a TI configurar el buzón de resguardos (CUSTODY_SMTP_USER y CUSTODY_SMTP_PASS).';
