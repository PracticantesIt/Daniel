import type { PDFDocument, PDFFont, PDFPage } from 'pdf-lib';
import { documentAmount, richLines } from './pdfRender';
import type { CustodyEquipmentData, CustodyPdfLayout, CustodySnapshot } from './pdfTypes';

const handoverNote = '• El usuario se compromete a entregar el equipo desbloqueado o dejarnos sus claves PIN';

export function drawSharedPhoneTable(
  page: PDFPage,
  layout: CustodyPdfLayout,
  delta: number,
  snapshot: CustodySnapshot,
  equipment: CustodyEquipmentData,
  font: PDFFont,
  bold: PDFFont,
): number {
  const [left = 64, divider = 179, right = 548] = layout.borders;
  const identified = equipment.imeis?.length ? '(' + equipment.imeis.join(', ') + ')' : '';
  const amount = documentAmount(snapshot.amount);
  const price = 'El costo del equipo es de $' + amount + (snapshot.amount.endsWith('.00') ? '.-' : '');
  const [first = '', second = '', ...remaining] = (equipment.accessories || '—').split(';');
  const accessoryWidth = right - divider;
  const rows = [
    [['Marca, Modelo, IME'], [[divider, right, [snapshot.model, identified], bold]]],
    [
      ['Contenido del', 'Equipo'],
      [
        [divider, divider + accessoryWidth * 0.23, [first.trim()], font],
        [divider + accessoryWidth * 0.23, divider + accessoryWidth * 0.51, [second.trim()], font],
        [divider + accessoryWidth * 0.51, right, [remaining.join(';').trim()], font],
      ],
    ],
    [
      ['Condiciones', 'Número: ' + (equipment.line || 'N/A')],
      [[divider, right, [equipment.condition], font]],
    ],
    [['Observaciones'], [[divider, right, [price, handoverNote], font]]],
  ] as const;
  const size = 10.5;
  const lineHeight = 12;
  const pad = 4;
  let top = layout.tableTop + delta;
  const y = (value: number) => layout.pageHeight - value;
  const rule = (x1: number, y1: number, x2: number, y2: number) =>
    page.drawLine({
      start: { x: x1, y: y(y1) },
      end: { x: x2, y: y(y2) },
      thickness: 0.55,
    });
  rule(left, top, right, top);
  for (const [labels, cells] of rows) {
    const lines = (items: readonly string[], width: number, face: PDFFont) =>
      items.flatMap((text) =>
        richLines([{ text, bold: face === bold, underline: false }], font, bold, size, width - 2 * pad).map(
          (line) => line.map((token) => token.text).join(''),
        ),
      );
    const values = [[left, divider, labels, font] as const, ...cells].map(([start, end, items, face]) => ({
      start,
      face,
      text: lines(items, end - start, face),
    }));
    const bottom = top + Math.max(2, ...values.map(({ text }) => text.length)) * lineHeight + 2 * pad;
    for (const { start, face, text } of values) {
      rule(start, top, start, bottom);
      text.forEach((line, i) =>
        page.drawText(line, {
          x: start + pad,
          y: y(top + pad + size + i * lineHeight),
          size,
          font: face,
        }),
      );
    }
    rule(right, top, right, bottom);
    rule(left, bottom, right, bottom);
    top = bottom;
  }
  return top;
}

export async function drawSharedPhoneSignatures(
  doc: PDFDocument,
  page: PDFPage,
  source: PDFPage,
  layout: CustodyPdfLayout,
  tableEnd: number,
  signers: NonNullable<CustodyEquipmentData['signers']>,
  font: PDFFont,
  bold: PDFFont,
): Promise<void> {
  const y = (value: number) => layout.pageHeight - value;
  const section = async (left: number, top: number, right: number, bottom: number, destination: number) => {
    const embedded = await doc.embedPage(source, {
      left,
      top: y(top),
      right,
      bottom: y(bottom),
    });
    page.drawPage(embedded, { x: left, y: y(destination + bottom - top) });
  };
  const left = 64;
  const right = 548;
  const receivedStart = 279;
  const lineTop = tableEnd + 63;
  const width = (right - receivedStart) / signers.length;
  const centered = (value: string, center: number, top: number, face: PDFFont, size: number) =>
    page.drawText(value, {
      x: center - face.widthOfTextAtSize(value, size) / 2,
      y: y(top),
      size,
      font: face,
    });
  const signatureLines = signers.map(({ name, area }) => {
    const wrap = (value: string, face: PDFFont, size: number) =>
      richLines([{ text: value, bold: face === bold, underline: false }], font, bold, size, width - 9).map(
        (line) => line.map((token) => token.text).join(''),
      );
    return {
      names: wrap(name, font, 9.5),
      areas: wrap(area.toLocaleUpperCase('es-MX'), bold, 8.5),
    };
  });
  const end =
    lineTop + 12 + Math.max(...signatureLines.map(({ names, areas }) => names.length + areas.length)) * 10;
  if (end > 748)
    throw new Error('Los datos exceden el espacio de una página. Descarga el resguardo en Word.');

  await section(left, 555, 269, 635, tableEnd + 8);
  centered('Recibido por:', (receivedStart + right) / 2, tableEnd + 27, bold, 12);
  signatureLines.forEach(({ names, areas }, index) => {
    const x = receivedStart + index * width;
    const center = x + width / 2;
    page.drawLine({
      start: { x: x + 4, y: y(lineTop) },
      end: { x: x + width - 4, y: y(lineTop) },
      thickness: 0.65,
    });
    names.forEach((name, row) => centered(name, center, lineTop + 12 + row * 10, font, 9.5));
    areas.forEach((area, row) => centered(area, center, lineTop + 12 + (row + names.length) * 10, bold, 8.5));
  });
  if (end + 80 <= layout.footerSplit) await section(left, 641, right, 717, end + 4);
  await section(0, layout.footerSplit, layout.pageWidth, layout.pageHeight, layout.footerSplit);
}
