import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb } from 'pdf-lib';
import type { PDFFont } from 'pdf-lib';
import { base } from '../../shared/api';
import type { EntityId } from '../../shared/types';
import { calendarDate } from './assetModel';
import { handoverDestinations, handoverResults, physicalConditions } from './returnModel';
import type { ReturnDraft } from './returnModel';

async function resource(path: string): Promise<ArrayBuffer> {
  const response = await fetch(base + path, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('No se pudieron preparar los recursos del comprobante.');
  return response.arrayBuffer();
}

function lines(value: string, width: number, font: PDFFont, size: number, supported: Set<number>): string[] {
  const paragraphs = Array.from(value.replace(/[\x00-\x09\x0B-\x1F\x7F]/g, ' '), (character) =>
    character === '\n' || supported.has(character.codePointAt(0)!) ? character : '?').join('').split('\n');
  return paragraphs.flatMap((paragraph) => {
    const output: string[] = [];
    let line = '';
    for (const word of paragraph.trim().split(/\s+/u)) {
      const proposed = line ? line + ' ' + word : word;
      if (font.widthOfTextAtSize(proposed, size) <= width) {
        line = proposed;
        continue;
      }
      if (line) output.push(line);
      line = '';
      for (const character of word) {
        if (font.widthOfTextAtSize(line + character, size) > width) {
          output.push(line);
          line = character;
        } else line += character;
      }
    }
    return [...output, line];
  });
}

export async function renderReturnPdf(_assignment: EntityId, draft: ReturnDraft): Promise<Uint8Array> {
  const [regular, bold, logoBytes] = await Promise.all([
    resource('fonts/LiberationSans-Regular.ttf'), resource('fonts/LiberationSans-Bold.ttf'), resource('grammer-logo.png'),
  ]);
  const pdf = await PDFDocument.create();
  pdf.setTitle('Comprobante de devolución');
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(regular, { subset: true });
  const heading = await pdf.embedFont(bold, { subset: true });
  const logo = await pdf.embedPng(logoBytes);
  const supported = new Set(font.getCharacterSet());
  const ink = rgb(0.10, 0.20, 0.31);
  const blue = rgb(0.00, 0.31, 0.54);
  const line = rgb(0.73, 0.81, 0.88);
  const left = 47, right = 565;
  let page = pdf.addPage([612, 792]);
  let y = 0;

  function header() {
    page.drawImage(logo, { x: left, y: 709, width: 72, height: 72 * logo.height / logo.width });
    page.drawText('Comprobante de devolución', { x: 147, y: 732, font: heading, size: 23, color: blue });
    page.drawText('IT Querétaro  /  Copia para Recursos Humanos', { x: 147, y: 711, font, size: 11, color: ink });
    page.drawLine({ start: { x: left, y: 693 }, end: { x: right, y: 693 }, thickness: 1, color: line });
    y = 670;
  }
  function reserve(height: number) {
    if (y - height < 64) { page = pdf.addPage([612, 792]); header(); }
  }
  function field(label: string, value: string) {
    reserve(38);
    page.drawText(label, { x: left, y, font: heading, size: 11, color: blue });
    y -= 17;
    for (const text of lines(value, right - left, font, 11, supported)) {
      reserve(16);
      if (text) page.drawText(text, { x: left, y, font, size: 11, color: ink });
      y -= 15;
    }
    y -= 10;
  }

  const data = draft.checklist;
  header();
  field('Fecha y equipo', calendarDate(data.date) + '  /  ' + data.model);
  field('Custodio verificado', data.responsible + '  /  ' + data.area + '  /  ' + data.location);
  if (data.identifierLabel === 'Id del equipo') field('Identificación', 'Sin serie o IMEI registrado; modelo verificado.');
  else field(data.identifierLabel + ' validado', data.identifier);
  field('Accesorios verificados', data.accessories);
  field('Estado físico', physicalConditions[data.condition]);
  if (data.completeness) field('Equipo y accesorios',
    data.completeness === 'COMPLETO' ? 'Entregados completos' : 'Entrega con faltantes');
  field('Daños o faltantes', data.damage);
  if (data.backup) field('Respaldo de información', data.backup);
  if (data.handover) {
    field('Documentos entregados', data.handover.documents);
    if (data.handover.destination !== 'COMPARTIDO') {
      field('Preparación del equipo', 'Restablecimiento: ' + handoverResults[data.handover.reset]
        + '  /  Cambio de contraseña: ' + handoverResults[data.handover.credentialChange]);
    }
    field('Destino después de la recepción', handoverDestinations[data.handover.destination]);
    field('Confirmación', 'Las firmas hacen constar la entrega del equipo y de los documentos anotados en este comprobante.');
  }
  if (draft.receipt) field('Recepción registrada', draft.receipt.evidence);

  reserve(88);
  const width = 222;
  for (const [x, title, name] of [
    [left, 'Nombre y firma de quien entrega', draft.receipt?.deliveredBy],
    [right - width, 'Nombre y firma de quien recibe', draft.receipt?.receivedBy],
  ] as const) {
    page.drawLine({ start: { x, y: y - 36 }, end: { x: x + width, y: y - 36 }, thickness: 0.65, color: ink });
    page.drawText(title, { x, y: y - 51, font, size: 10, color: ink });
    if (name) lines(name, width, font, 10, supported).slice(0, 2).forEach((text, index) =>
      page.drawText(text, { x, y: y - 64 - 12 * index, font, size: 10, color: ink }));
  }
  pdf.getPages().forEach((item, index, pages) => {
    item.drawLine({ start: { x: left, y: 49 }, end: { x: right, y: 49 }, thickness: 0.6, color: line });
    item.drawText('Inventario IT  /  GRAMMER', { x: left, y: 32, font, size: 9, color: ink });
    item.drawText('Página ' + (index + 1) + ' de ' + pages.length, { x: right - 67, y: 32, font, size: 9, color: ink });
  });
  return pdf.save();
}
