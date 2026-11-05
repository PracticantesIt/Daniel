import { api, base } from './api';
import { parseEquipment } from './records';
import type { EquipmentRecord } from './records';
import { parseCustodyPdfTemplate, parseCustodySnapshot } from './pdfTypes';
import type { PdfFonts } from './pdfRender';

async function file(path: string): Promise<Uint8Array> {
  const response = await fetch(base + path, {
    credentials: 'same-origin',
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error('No se pudieron cargar los recursos para generar el PDF.');
  return new Uint8Array(await response.arrayBuffer());
}
async function fonts(): Promise<PdfFonts> {
  const [regular, bold] = await Promise.all([
    file('fonts/LiberationSans-Regular.ttf'),
    file('fonts/LiberationSans-Bold.ttf'),
  ]);
  return { regular, bold };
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
export async function downloadEquipmentPdf(record: EquipmentRecord): Promise<void> {
  const [current, resources, logo, render] = await Promise.all([
    api('/equipment/' + record.id).then(parseEquipment),
    fonts(),
    file('grammer-logo.png'),
    import('./pdfRender'),
  ]);
  save(await render.renderEquipmentPdf(current, resources, logo), 'equipo-' + current.id + '.pdf');
}
export async function downloadCustodyPdf(endpoint: string, csrf: string, body?: object): Promise<void> {
  const [template, resources, render] = await Promise.all([
    api('/custody/pdf-template').then(parseCustodyPdfTemplate),
    fonts(),
    import('./pdfRender'),
  ]);
  // Load protected resources before saving the canonical Word/snapshot.
  const snapshot = parseCustodySnapshot(
    await api(endpoint + (body ? '?format=pdf' : ''), body ? { method: 'POST', body, csrf } : {}),
  );
  save(await render.renderCustodyPdf(template, snapshot, resources), 'resguardo-' + snapshot.id + '.pdf');
}
