import { PDFDocument, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } from 'pdf-lib';
import type { PDFFont, PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { richLines } from './pdfRender';
import type { PdfFonts, Token } from './pdfRender';
import type { ComputerPdfLayout, CustodySnapshot, PdfRun } from './pdfTypes';

export async function renderComputerCustodyPdf(
  background: Uint8Array,
  l: ComputerPdfLayout,
  snapshot: CustodySnapshot,
  fonts: PdfFonts,
): Promise<Uint8Array> {
  const e = snapshot.equipment;
  if (snapshot.currency !== 'USD' || !e)
    throw new Error('El resguardo de cómputo necesita sus datos y el precio en USD.');
  if (!fonts.serif || !fonts.serifBold)
    throw new Error('No se pudieron cargar las fuentes del resguardo de cómputo.');
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const normal = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  const serif = await doc.embedFont(fonts.serif, { subset: true });
  const serifBold = await doc.embedFont(fonts.serifBold, { subset: true });
  const source = await PDFDocument.load(background);
  if (source.getPageCount() !== 1) throw new Error('La plantilla de cómputo no es válida.');
  const page = doc.addPage([l.pageWidth, l.pageHeight]);
  const line = (text: string, size = l.model.size, width = l.model.width, strong = false) =>
    richLines([{ text, bold: strong, underline: false }], normal, bold, size, width);
  function drawLines(
    target: PDFPage,
    lines: Token[][],
    x: number,
    baseline: number,
    size: number,
    leading: number,
    width: number,
    regular: PDFFont,
    strong: PDFFont,
    align: 'left' | 'center' | 'justify' = 'left',
  ) {
    lines.forEach((tokens, index) => {
      const used = tokens.reduce((n, t) => n + t.width, 0),
        spaces = tokens.filter((t) => t.space).length;
      let cursor = x + (align === 'center' ? (width - used) / 2 : 0);
      const extra = align === 'justify' && index < lines.length - 1 && spaces ? (width - used) / spaces : 0;
      const y = l.pageHeight - baseline - index * leading;
      for (const token of tokens) {
        if (!token.space) {
          target.drawText(token.text, {
            x: cursor,
            y,
            size,
            font: token.bold ? strong : regular,
          });
          if (token.underline)
            target.drawLine({
              start: { x: cursor, y: y - 1.25 },
              end: { x: cursor + token.width, y: y - 1.25 },
              thickness: 0.6,
            });
        }
        cursor += token.width + (token.space ? extra : 0);
      }
    });
  }
  async function section(target: PDFPage, top: number, bottom: number, delta: number) {
    const embedded = await doc.embedPage(source.getPage(0), {
      left: 0,
      bottom: l.pageHeight - bottom,
      right: l.pageWidth,
      top: l.pageHeight - top,
    });
    target.pushOperators(
      pushGraphicsState(),
      rectangle(0, l.pageHeight - bottom - delta, l.pageWidth, bottom - top),
      clip(),
      endPath(),
    );
    target.drawPage(embedded, {
      x: 0,
      y: l.pageHeight - bottom - delta,
      width: l.pageWidth,
      height: bottom - top,
    });
    target.pushOperators(popGraphicsState());
  }
  const phrase =
    e.type === 'LAPTOP'
      ? ' cómputo portátil (Laptop) para'
      : e.type === 'PC'
        ? ' cómputo de escritorio (PC) para'
        : ' cómputo o dispositivo para';
  const receipt =
    e.type === 'LAPTOP'
      ? 'Resguardo el siguiente equipo de computo portátil recibido:'
      : e.type === 'PC'
        ? 'Resguardo el siguiente equipo de cómputo de escritorio recibido:'
        : 'Resguardo el siguiente dispositivo recibido:';
  const introRuns: PdfRun[] = [
    { text: l.intro.prefix + phrase + ' ', bold: false, underline: false },
    { text: e.recipient, bold: true, underline: true },
    { text: l.intro.suffix, bold: false, underline: false },
  ];
  const intro = richLines(introRuns, serif, serifBold, l.intro.size, l.intro.width);
  const paragraph = richLines(
    l.paragraph.runs.map((r) => ({
      ...r,
      text: r.amount ? '$' + snapshot.amount + ' USD' : r.text,
    })),
    normal,
    bold,
    l.paragraph.size,
    l.paragraph.width,
  );
  const receiptLines = line(receipt, 9.931, 393);
  const introDelta = Math.max(0, intro.length - l.intro.originalLines) * l.intro.lineHeight;
  const priceDelta = Math.max(0, paragraph.length - l.paragraph.originalLines) * l.paragraph.lineHeight;
  const receiptDelta = Math.max(0, receiptLines.length - 1) * 11.7;
  const textDelta = introDelta + priceDelta + receiptDelta;
  const model = line(snapshot.model, l.model.size, l.model.width, true);
  const specs = line(e.specifications);
  const state = line(e.condition, 9.931, 47, true);
  const serial = line(e.serial, 10.995, 137);
  const hostname = line(e.hostname, 9.931, 137);
  const serialLast = 483.29 + Math.max(0, serial.length - 1) * 12.77;
  const hostnameTop = Math.max(508.85, serialLast + 25.56);
  const hostnameLast = hostnameTop + Math.max(0, hostname.length - 1) * 11.7;
  const valueLabel = Math.max(531.55, hostnameLast + 22.7);
  const valueTop = valueLabel + 12.79;
  const price = line('$' + snapshot.amount + ' Dólares', 10.995, 137);
  const rowBottom = Math.max(
    l.rowBottom,
    l.model.baseline + (model.length + specs.length - 1) * l.model.lineHeight + 10.5,
    valueTop + Math.max(0, price.length - 1) * 12.77 + 13,
    493.24 + Math.max(0, state.length - 1) * 11.7 + 10.5,
  );
  const rowDelta = rowBottom - l.rowBottom;
  const accessories = line(e.accessories);
  const accessoryDelta = Math.max(0, accessories.length - 1) * l.model.lineHeight;
  const totalDelta = textDelta + rowDelta + accessoryDelta;
  if (l.accessoryBottom + totalDelta > 734)
    throw new Error(
      'Las especificaciones o accesorios exceden el espacio de la hoja de resguardo. Descarga el Word para conservar todos los datos.',
    );
  const signature = richLines(
    [{ text: e.recipient, bold: false, underline: false }],
    normal,
    bold,
    l.signature.size,
    l.signature.width,
  );
  if (e.jobTitle) {
    signature.push(...richLines(
      [{ text: e.jobTitle.toLocaleUpperCase('es-MX'), bold: true, underline: false }],
      normal, bold, l.signature.size, l.signature.width,
    ));
  }
  const notesDelta = Math.max(0, signature.length - 2) * l.signature.lineHeight;
  const continued = l.signature.notesBottom + totalDelta + notesDelta > l.footerSplit - 8;
  await section(page, 0, l.introSplit, 0);
  await section(page, l.introSplit, l.priceSplit, introDelta);
  await section(page, l.priceSplit, 445.6, introDelta + priceDelta);
  await section(page, 445.6, l.tableHeaderBottom, textDelta);
  await section(page, l.footerSplit, l.pageHeight, 0);
  const months = [
    'ENERO',
    'FEBRERO',
    'MARZO',
    'ABRIL',
    'MAYO',
    'JUNIO',
    'JULIO',
    'AGOSTO',
    'SEPTIEMBRE',
    'OCTUBRE',
    'NOVIEMBRE',
    'DICIEMBRE',
  ];
  const [year, month, day] = snapshot.date.split('-');
  const date = day + ' DE ' + months[Number(month) - 1] + ' DEL ' + year;
  function drawDate(target: PDFPage) {
    target.drawText(date, {
      x: l.date.right - bold.widthOfTextAtSize(date, l.date.size),
      y: l.pageHeight - l.date.baseline,
      size: l.date.size,
      font: bold,
    });
  }
  drawDate(page);
  drawLines(
    page,
    intro,
    l.intro.x,
    l.intro.baseline,
    l.intro.size,
    l.intro.lineHeight,
    l.intro.width,
    serif,
    serifBold,
    'justify',
  );
  drawLines(
    page,
    paragraph,
    l.paragraph.x,
    l.paragraph.baseline + introDelta,
    l.paragraph.size,
    l.paragraph.lineHeight,
    l.paragraph.width,
    normal,
    bold,
    'justify',
  );
  drawLines(page, receiptLines, 121.37, 443.56 + introDelta + priceDelta, 9.931, 11.7, 393, normal, bold);
  drawLines(
    page,
    model,
    l.model.x,
    l.model.baseline + textDelta,
    l.model.size,
    l.model.lineHeight,
    l.model.width,
    normal,
    bold,
  );
  drawLines(
    page,
    line('1', 9.931, 48),
    85,
    l.model.baseline + textDelta,
    9.931,
    11.7,
    48,
    normal,
    bold,
    'center',
  );
  drawLines(
    page,
    specs,
    l.model.x,
    l.model.baseline + textDelta + model.length * l.model.lineHeight,
    l.model.size,
    l.model.lineHeight,
    l.model.width,
    normal,
    bold,
  );
  drawLines(page, state, 315, 493.24 + textDelta, 9.931, 11.7, 47, normal, bold, 'center');
  const obs = (value: string, baseline: number, size: number) =>
    drawLines(
      page,
      line(value, size, 137),
      374.5,
      baseline + textDelta,
      size,
      12.77,
      137,
      normal,
      bold,
      'center',
    );
  obs('Número de Serie:', 470.52, 9.931);
  obs(e.serial, 483.29, 10.995);
  obs(e.hostname, hostnameTop, 9.931);
  obs('Valor del Equipo:', valueLabel, 9.931);
  obs('$' + snapshot.amount + ' Dólares', valueTop, 10.995);
  drawLines(
    page,
    accessories,
    l.model.x,
    575.55 + textDelta + rowDelta,
    l.model.size,
    l.model.lineHeight,
    l.model.width,
    normal,
    bold,
  );
  drawLines(
    page,
    line(e.accessoryCount, 9.931, 48),
    85,
    575.55 + textDelta + rowDelta,
    9.931,
    11.7,
    48,
    normal,
    bold,
    'center',
  );
  const bottom = l.accessoryBottom + totalDelta - 0.355;
  let signaturePage = page,
    signatureDelta = totalDelta;
  if (continued) {
    signaturePage = doc.addPage([l.pageWidth, l.pageHeight]);
    await section(signaturePage, 0, 146, 0);
    drawDate(signaturePage);
    await section(signaturePage, l.footerSplit, l.pageHeight, 0);
    signatureDelta = 155 - l.accessoryBottom;
  }
  await section(signaturePage, l.accessoryBottom, l.signature.notesTop, signatureDelta);
  await section(signaturePage, l.signature.notesTop, l.footerSplit - notesDelta, signatureDelta + notesDelta);
  drawLines(
    signaturePage,
    signature,
    l.signature.x - l.signature.width / 2,
    l.signature.baseline + signatureDelta,
    l.signature.size,
    l.signature.lineHeight,
    l.signature.width,
    normal,
    bold,
    'center',
  );
  // Paint the original grid last, after the clipped native background sections.
  // This keeps all separators visible when a body row or the signature block moves.
  l.borders.forEach((x, index) =>
    page.drawLine({
      start: { x, y: l.pageHeight - 446.045 - textDelta },
      end: { x, y: l.pageHeight - bottom },
      thickness: index === 3 || index === 4 ? 0.355 : 0.709,
    }),
  );
  for (const y of [
    446.045 + textDelta,
    460.585 + textDelta,
    l.rowBottom + 0.355 + textDelta + rowDelta,
    bottom,
  ])
    page.drawLine({
      start: { x: l.borders[0]!, y: l.pageHeight - y },
      end: { x: l.borders[4]!, y: l.pageHeight - y },
      thickness: 0.709,
    });
  doc.setTitle('Resguardo de equipo de cómputo');
  doc.setAuthor('GRAMMER');
  doc.setSubject('Resguardo ' + snapshot.id);
  doc.setLanguage('es-MX');
  return doc.save();
}
