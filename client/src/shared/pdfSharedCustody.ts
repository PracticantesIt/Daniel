import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb } from 'pdf-lib';
import type { PDFFont } from 'pdf-lib';
import { documentAmount, richLines } from './pdfRender';
import type { PdfFonts } from './pdfRender';
import type { CustodySnapshot } from './pdfTypes';

export async function renderSharedCustodyPdf(snapshot: CustodySnapshot, fonts: PdfFonts, logoBytes: Uint8Array): Promise<Uint8Array> {
  const equipment = snapshot.equipment;
  const signers = equipment?.signers ?? [];
  if (!equipment || signers.length < 2) throw new Error('El resguardo compartido requiere dos o más responsables.');
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fonts.regular, { subset: true });
  const bold = await pdf.embedFont(fonts.bold, { subset: true });
  const logo = await pdf.embedPng(logoBytes);
  const page = pdf.addPage([612, 792]);
  const ink = rgb(0.12, 0.16, 0.22);
  const rule = rgb(0.65, 0.68, 0.72);
  const left = 42, right = 570;
  const phone = equipment.type === 'TELEFONO';
  const title = phone ? 'Resguardo compartido de teléfono celular' : 'Resguardo compartido de equipo';
  const ruleAt = (x: number, end: number, y: number) => page.drawLine({ start: { x, y }, end: { x: end, y }, color: rule, thickness: 0.65 });
  const fitted = (value: string, x: number, y: number, width: number, size: number, style: PDFFont) => {
    const measured = style.widthOfTextAtSize(value, size);
    page.drawText(value, { x, y, size: measured > width ? size * width / measured : size, font: style, color: ink });
  };
  const wrapped = (value: string, style: PDFFont, size: number, width: number) =>
    richLines([{ text: value, bold: style === bold, underline: false }], font, bold, size, width)
      .map((line) => line.map((token) => token.text).join(''));
  page.drawImage(logo, { x: left, y: 718, width: 92, height: 92 * logo.height / logo.width });
  fitted('IT QUERÉTARO', 155, 753, 415, 10, bold);
  fitted(title, 155, 725, 415, 20, bold);
  ruleAt(left, right, 700);

  const date = snapshot.date.split('-').reverse().join('/');
  const idLabel = phone ? 'IMEI' : 'Número de serie';
  const id = phone ? equipment.imeis?.join(', ') : equipment.serial;
  const facts: [string, string][] = [
    ['Fecha de entrega', date], ['Modelo', snapshot.model], [idLabel, id || 'Sin registro'],
    ['Precio', snapshot.currency + ' $' + documentAmount(snapshot.amount)], ['Condición', equipment.condition],
    ['Accesorios', equipment.accessories || 'Sin registro'],
  ];
  let y = 678;
  for (const [label, value] of facts) {
    const text = wrapped(value!, font, 10, right - left - 132);
    const height = Math.max(23, text.length * 12 + 7);
    fitted(label!, left + 5, y, 120, 10, bold);
    text.forEach((line, index) => fitted(line, left + 132, y - 12 * index, right - left - 132, 10, font));
    ruleAt(left, right, y - height + 10);
    y -= height;
  }
  const names = signers.length <= 4
    ? new Intl.ListFormat('es-MX', { type: 'conjunction' }).format(signers.map((person) => person.name))
    : 'Las personas enlistadas';
  const statement = names + ' confirman que recibieron el equipo descrito para realizar sus actividades de trabajo.';
  wrapped(statement, font, 10, right - left).forEach((line) => {
    fitted(line, left, y, right - left, 10, font);
    y -= 13;
  });
  y -= 39;
  ruleAt(left, left + 175, y);
  fitted('Nombre y firma de quien entrega por TI', left, y - 13, 175, 9, font);
  y -= 41;
  fitted('Recibieron el equipo', left, y, right - left, 12, bold);

  const columns = signers.length <= 2 ? 2 : signers.length <= 18 ? 3 : 5;
  const width = (right - left + 12) / columns;
  const rowHeight = Math.min(91, (y - 53) / Math.ceil(signers.length / columns));
  const size = Math.min(10, Math.max(7, rowHeight / 5.2));
  signers.forEach(({ name, area }, index) => {
    const x = left + (index % columns) * width;
    const signatureY = y - Math.min(41, rowHeight * 0.48) - Math.floor(index / columns) * rowHeight;
    ruleAt(x, x + width - 12, signatureY);
    fitted(name, x, signatureY - size - 2, width - 12, size, bold);
    if (area) fitted(area, x, signatureY - size * 2 - 5, width - 12, size - 0.5, font);
  });
  ruleAt(left, right, 37);
  fitted('GRAMMER  /  Inventario IT', left, 23, right - left, 8, font);
  pdf.setTitle(title);
  pdf.setAuthor('GRAMMER');
  pdf.setLanguage('es-MX');
  return pdf.save();
}
