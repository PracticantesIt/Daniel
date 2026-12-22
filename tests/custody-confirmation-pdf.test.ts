import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { evidenceDate, renderCustodyConfirmation } from '../client/src/modules/assets/custodyConfirmationPdf';

const asset = (name: string) => new Uint8Array(readFileSync('client/public/' + name));
const sha256 = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource)),
  (byte) => byte.toString(16).padStart(2, '0')).join('');

async function original() {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  return new Uint8Array(await doc.save());
}
const person = (name: string, confirmedAt: string | null = '2026-12-21 18:30:00.000000') => ({
  name, area: 'Producción', confirmedAt, verification: 'ENLACE_NOMINA',
  acceptance: 'Leí el resguardo y confirmo que recibí el equipo y los accesorios descritos.',
});
async function render(people: ReturnType<typeof person>[], mutate: Partial<{ complete: boolean; originalHash: string | null }> = {}) {
  const bytes = await original();
  const context = { documentId: '7', date: '2026-12-21', model: 'HP ELITEBOOK 630 G11', originalHash: await sha256(bytes), complete: true, people, ...mutate };
  return { bytes, output: await renderCustodyConfirmation(bytes as Uint8Array<ArrayBuffer>, context,
    asset('fonts/LiberationSans-Regular.ttf'), asset('fonts/LiberationSans-Bold.ttf'), asset('grammer-logo.png'), '2-7') };
}

test('Constancia: la hora de la firma se fija en Querétaro sin importar el navegador', () => {
  const text = evidenceDate('2026-12-21 18:30:00.000000');
  assert.match(text, /12:30/);
  assert.match(text, /hora de Querétaro/);
  assert.equal(evidenceDate('no es fecha'), 'no es fecha');
});

test('Constancia: agrega páginas al PDF original y conserva su contenido', async () => {
  const { output } = await render([person('Ana Pérez'), person('Beto Ruiz')]);
  assert.equal((await PDFDocument.load(output)).getPageCount(), 2);
});

test('Constancia: muchas personas continúan en otra página', async () => {
  const { output } = await render(Array.from({ length: 14 }, (_, index) => person('Persona número ' + (index + 1))));
  assert.ok((await PDFDocument.load(output)).getPageCount() >= 3);
});

test('Constancia: no se genera sin todas las firmas ni con un original distinto', async () => {
  await assert.rejects(render([person('Ana Pérez'), person('Beto Ruiz', null)]), /Faltan confirmaciones/);
  await assert.rejects(render([person('Ana Pérez')], { complete: false }), /Faltan confirmaciones/);
  await assert.rejects(render([person('Ana Pérez')], { originalHash: '0'.repeat(64) }), /no coincide/);
});
