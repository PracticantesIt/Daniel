import { api, base } from './api';
import { parseCustodyPdfTemplate, parseCustodySnapshot } from './pdfTypes';
import type { PdfFonts } from './pdfRender';
import type { DeviceType } from './types';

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
function save(bytes: Uint8Array, filename: string): void {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/pdf' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export async function downloadCustodyPdf(
  endpoint: string,
  csrf: string,
  body?: object,
  type: DeviceType = 'TELEFONO',
): Promise<void> {
  const existing = body ? null : parseCustodySnapshot(await api(endpoint));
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
  save(await render.renderCustodyPdf(template, snapshot, resources), 'resguardo-' + snapshot.id + '.pdf');
}
