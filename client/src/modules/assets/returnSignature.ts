import { api } from '../../shared/api';
import { mailIssue, parseConfirmationLink, returnConfirmationPrefix } from '../../shared/custodyConfirmation';
import { pdfBlob } from '../../shared/pdf';
import { entityId, nullableText, object, text } from '../../shared/types';
import type { EntityId } from '../../shared/types';
import type { ReturnDetail } from './returnModel';

export interface IssuedReturnSignature {
  id: EntityId;
  url: string;
  expiresAt: string;
}

export const returnSignaturePath = (assignment: EntityId) => '/assets/actas-firma/asignacion/'+assignment;

export function parseReturnSignature(value: unknown) {
  const result = object(value);
  if (result.signature === null) return null;
  const row = object(result.signature);
  return {
    id:entityId(row.id),name:text(row.name),area:text(row.area),model:text(row.model),date:text(row.date),
    originalHash:text(row.originalHash),expiresAt:text(row.expiresAt),expired:row.expired===true,
    confirmedAt:nullableText(row.confirmedAt),verification:nullableText(row.verification),acceptance:text(row.acceptance),
    mailReady:result.mailReady===true,mailIssue:mailIssue(result.mailIssue),email:nullableText(row.email ?? null),
    sentTo:nullableText(row.sentTo ?? null),sentAt:nullableText(row.sentAt ?? null),
  };
}

export type ReturnSignature = NonNullable<ReturnType<typeof parseReturnSignature>>;

export async function emailReturnSignature(document: EntityId, email: string | null, csrf: string) {
  const data = object(await api('/assets/actas-firma/'+document+'/email',{method:'POST',body:{email},csrf}));
  return {email:text(data.email),sentAt:text(data.sentAt),via:data.via === 'hosting' ? 'hosting' as const : 'smtp' as const};
}

export async function issueReturnSignature(records: readonly ReturnDetail[], pdf: Uint8Array, csrf: string): Promise<IssuedReturnSignature> {
  const first = records[0];
  if (!first) throw new Error('Selecciona los equipos del acta.');
  const items = records.map(({assignmentId,draft}) => {
    if (!draft) throw new Error('Guarda el checklist de todos los equipos.');
    return {assignmentId,version:draft.version};
  });
  const form = new FormData();
  form.set('items',JSON.stringify(items));
  form.set('pdf',pdfBlob(pdf),'acta-devolucion.pdf');
  const data = object(await api(returnSignaturePath(first.assignmentId),{method:'POST',body:form,csrf}));
  return {id:entityId(data.id),url:parseConfirmationLink(data,returnConfirmationPrefix),expiresAt:text(data.expiresAt)};
}
