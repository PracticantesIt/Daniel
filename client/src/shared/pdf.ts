import { api, base } from './api';
import { parseCustodyPdfTemplate, parseCustodySnapshot } from './pdfTypes';
import type { PdfFonts } from './pdfRender';
import type { DeviceType } from './types';
import type { EntityId } from './types';

async function file(path: string): Promise<Uint8Array> {
  const response = await fetch(base + path, {
    credentials: 'same-origin',
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error('No se pudieron cargar los recursos para generar el PDF.');
  return new Uint8Array(await response.arrayBuffer());
}
async function fonts(): Promise<PdfFonts> {
  const [regular, bold, serif, serifBold] = await Promise.all([
    file('fonts/LiberationSans-Regular.ttf'),
    file('fonts/LiberationSans-Bold.ttf'),
    file('fonts/LiberationSerif-Regular.ttf'),
    file('fonts/LiberationSerif-Bold.ttf'),
  ]);
  return { regular, bold, serif, serifBold };
}
export function openPdfWindow(): Window {
  const tab = window.open('', '_blank');
  if (!tab) throw new Error('Permite abrir una pestaña para ver e imprimir el PDF.');
  tab.opener = null;
  tab.document.title = 'Preparando PDF';
  return tab;
}

export function pdfBlob(bytes: Uint8Array): Blob {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new Blob([buffer], { type: 'application/pdf' });
}

function pdfUrl(bytes: Uint8Array): string {
  const url = URL.createObjectURL(pdfBlob(bytes));
  window.setTimeout(() => URL.revokeObjectURL(url), 120000);
  return url;
}

export function displayPdf(tab: Window, bytes: Uint8Array): void {
  if (tab.closed) throw new Error('Abre de nuevo el comprobante para imprimirlo.');
  tab.location.replace(pdfUrl(bytes));
}

export function downloadPdf(bytes: Uint8Array, filename: string): void {
  const anchor = document.createElement('a');
  anchor.href = pdfUrl(bytes);
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

export function showOrDownloadPdf(bytes: Uint8Array, filename: string, tab: Window | null): void {
  if (tab && !tab.closed) {
    try { displayPdf(tab,bytes); return; }
    catch { tab.close(); }
  }
  downloadPdf(bytes,filename);
}

export async function downloadCustodyPdf(
  endpoint: string,
  csrf: string,
  body?: object,
  type: DeviceType = 'TELEFONO',
  preview?: Window | 'archive',
): Promise<EntityId> {
  const existing = body ? null : parseCustodySnapshot(await api(endpoint));
  const shared = existing?.equipment?.signers?.length || (body && 'shared' in body && body.shared === true);
  if (shared && (existing?.equipment?.type ?? type) !== 'TELEFONO') {
    const [resources, logo, render] = await Promise.all([fonts(), file('grammer-logo.png'), import('./pdfSharedCustody')]);
    const snapshot = existing ?? parseCustodySnapshot(await api(endpoint + '?format=pdf', { method: 'POST', body, csrf }));
    const bytes = await render.renderSharedCustodyPdf(snapshot, resources, logo);
    if (snapshot.archiveEnabled) await api('/custody/' + snapshot.id + '/pdf', { method:'POST', body:pdfBlob(bytes), csrf });
    if (preview === undefined) downloadPdf(bytes, 'resguardo-' + snapshot.id + '.pdf');
    else if (preview !== 'archive') displayPdf(preview, bytes);
    return snapshot.id;
  }
  const templateQuery = new URLSearchParams(existing ? { hash: existing.templateHash } : { type });
  if ((existing ? existing.equipment?.type : type) === 'TELEFONO') templateQuery.set('recipient', '1');
  const [template, resources, render] = await Promise.all([
    api('/custody/pdf-template?' + templateQuery).then(parseCustodyPdfTemplate),
    fonts(),
    import('./pdfRender'),
  ]);
  // Load protected resources before saving the canonical Word/snapshot.
  const snapshot =
    existing ?? parseCustodySnapshot(await api(endpoint + '?format=pdf', { method: 'POST', body, csrf }));
  const bytes = (snapshot.equipment?.signers?.length ?? 0) > 4
    ? await import('./pdfSharedCustody').then(async ({ renderSharedCustodyPdf }) =>
        renderSharedCustodyPdf(snapshot, resources, await file('grammer-logo.png')),
      )
    : await render.renderCustodyPdf(template, snapshot, resources);
  if (snapshot.archiveEnabled) await api('/custody/' + snapshot.id + '/pdf', { method:'POST', body:pdfBlob(bytes), csrf });
  if (preview === undefined) downloadPdf(bytes, 'resguardo-' + snapshot.id + '.pdf');
  else if (preview !== 'archive') displayPdf(preview, bytes);
  return snapshot.id;
}

export function archiveCustodyPdf(id:EntityId, csrf:string): Promise<EntityId> {
  return downloadCustodyPdf('/custody/'+id+'/pdf-data',csrf,undefined,undefined,'archive');
}
