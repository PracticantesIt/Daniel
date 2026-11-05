import { PDFDocument } from 'pdf-lib';
import type { PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { CustodyPdfTemplate, CustodySnapshot, PdfRun } from './pdfTypes';
export interface PdfFonts {
  regular: Uint8Array;
  bold: Uint8Array;
  serif?: Uint8Array;
  serifBold?: Uint8Array;
}
export interface Token {
  text: string;
  bold: boolean;
  underline: boolean;
  width: number;
  space: boolean;
}
export function documentAmount(amount: string): string {
  if (!/^(0|[1-9][0-9]{0,9})\.[0-9]{2}$/.test(amount)) throw new Error('Precio inválido para el PDF.');
  const [whole = '0', fraction = '00'] = amount.split('.');
  return whole.replace(/\B(?=(?:[0-9]{3})+(?![0-9]))/g, ',') + (fraction === '00' ? '' : '.' + fraction);
}
export function richLines(
  runs: PdfRun[],
  normal: PDFFont,
  bold: PDFFont,
  size: number,
  width: number,
): Token[][] {
  let line: Token[] = [];
  const lines: Token[][] = [line];
  let used = 0;
  const merged: PdfRun[] = [];
  for (const run of runs) {
    const previous = merged.at(-1);
    if (previous && previous.bold === run.bold && previous.underline === run.underline)
      previous.text += run.text;
    else merged.push({ ...run });
  }
  for (const run of merged) {
    const font = run.bold ? bold : normal;
    for (const part of run.text.split(/(\s+)/u).filter(Boolean)) {
      const space = /^\s+$/u.test(part);
      const value = space ? ' ' : part;
      const pieces: string[] = [];
      let piece = '';
      for (const c of value) {
        if (piece && font.widthOfTextAtSize(piece + c, size) > width) {
          pieces.push(piece);
          piece = '';
        }
        piece += c;
      }
      if (piece) pieces.push(piece);
      for (const text of pieces) {
        const measured = font.widthOfTextAtSize(text, size);
        if (!space && used + measured > width && line.length) {
          while (line.at(-1)?.space) line.pop();
          line = [];
          lines.push(line);
          used = 0;
        }
        if (space && line.length === 0) continue;
        line.push({
          text,
          bold: run.bold,
          underline: run.underline,
          width: measured,
          space,
        });
        used += measured;
      }
    }
  }
  for (const line of lines) while (line.at(-1)?.space) line.pop();
  return lines.filter((line) => line.length > 0);
}
export async function renderCustodyPdf(
  template: CustodyPdfTemplate,
  snapshot: CustodySnapshot,
  fonts: PdfFonts,
): Promise<Uint8Array> {
  if (template.templateHash !== snapshot.templateHash)
    throw new Error(
      'La plantilla del resguardo cambió. Descarga su copia Word para conservar el documento original.',
    );
  if (template.layout.kind === 'computer') {
    const { renderComputerCustodyPdf } = await import('./pdfComputer');
    return renderComputerCustodyPdf(template.pdf, template.layout, snapshot, fonts);
  }
  if (snapshot.currency !== 'MXN' || snapshot.equipment !== null)
    throw new Error('La moneda o el equipo no corresponden al formato de teléfono.');
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const normal = await doc.embedFont(fonts.regular, { subset: true }),
    bold = await doc.embedFont(fonts.bold, { subset: true });
  const source = await PDFDocument.load(template.pdf);
  if (source.getPageCount() !== 1) throw new Error('La plantilla PDF no es válida.');
  const l = template.layout,
    page = doc.addPage([l.pageWidth, l.pageHeight]);
  const amount = documentAmount(snapshot.amount);
  const paragraph = richLines(
    l.paragraph.runs.map((run) => ({
      ...run,
      text: run.amount ? '$' + amount : run.text,
    })),
    normal,
    bold,
    l.paragraph.size,
    l.paragraph.width,
  );
  const model = richLines(
    [{ text: snapshot.model, bold: true, underline: false }],
    normal,
    bold,
    l.model.size,
    l.model.width,
  );
  const priceDelta = Math.max(0, paragraph.length - l.paragraph.originalLines) * l.paragraph.lineHeight;
  const modelDelta = Math.max(0, model.length - 1) * l.model.lineHeight;
  if (priceDelta + modelDelta > 42)
    throw new Error('Acorta la descripción del modelo para que el resguardo conserve una sola página.');
  async function section(top: number, bottom: number, delta: number, left = 0, right = l.pageWidth) {
    const embedded = await doc.embedPage(source.getPage(0), {
      left,
      bottom: l.pageHeight - bottom,
      right,
      top: l.pageHeight - top,
    });
    page.drawPage(embedded, {
      x: left,
      y: l.pageHeight - bottom - delta,
      width: right - left,
      height: bottom - top,
    });
  }
  await section(0, l.priceSplit, 0);
  await section(l.priceSplit, l.modelSplit, priceDelta);
  await section(l.modelSplit, l.modelBottom, priceDelta, 0, 179.6);
  await section(l.modelSplit, l.modelBottom, priceDelta + modelDelta, 179.6);
  await section(l.modelBottom, l.footerSplit, priceDelta + modelDelta);
  await section(l.footerSplit, l.pageHeight, 0);
  const [year, month, day] = snapshot.date.split('-');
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
  const date = day + ' DE ' + months[Number(month) - 1] + '  DEL ' + year;
  page.drawText(date, {
    x: l.date.right - bold.widthOfTextAtSize(date, l.date.size),
    y: l.pageHeight - l.date.baseline,
    font: bold,
    size: l.date.size,
  });
  paragraph.forEach((line, index) => {
    let x = l.paragraph.x;
    const baseline = l.pageHeight - l.paragraph.baseline - index * l.paragraph.lineHeight;
    const spaces = line.filter((t) => t.space).length;
    const additional =
      index < paragraph.length - 1 && spaces
        ? (l.paragraph.width - line.reduce((n, t) => n + t.width, 0)) / spaces
        : 0;
    for (const token of line) {
      if (!token.space) {
        page.drawText(token.text, {
          x,
          y: baseline,
          font: token.bold ? bold : normal,
          size: l.paragraph.size,
        });
        if (token.underline)
          page.drawLine({
            start: { x, y: baseline - 1.25 },
            end: { x: x + token.width, y: baseline - 1.25 },
            thickness: 0.6,
          });
      }
      x += token.width + (token.space ? additional : 0);
    }
  });
  model.forEach((line, index) =>
    page.drawText(line.map((t) => t.text).join(''), {
      x: l.model.x,
      y: l.pageHeight - l.model.baseline - priceDelta - index * l.model.lineHeight,
      font: bold,
      size: l.model.size,
    }),
  );
  for (const x of l.borders)
    page.drawLine({
      start: { x, y: l.pageHeight - l.tableTop - priceDelta },
      end: { x, y: l.pageHeight - l.modelBottom - priceDelta - modelDelta },
      thickness: 0.355,
    });
  page.drawLine({
    start: {
      x: Math.min(...l.borders),
      y: l.pageHeight - l.tableTop - priceDelta,
    },
    end: {
      x: Math.max(...l.borders),
      y: l.pageHeight - l.tableTop - priceDelta,
    },
    thickness: 0.355,
  });
  page.drawText('$' + amount + (snapshot.amount.endsWith('.00') ? '.-' : ''), {
    x: l.observation.x,
    y: l.pageHeight - l.observation.baseline - priceDelta - modelDelta,
    font: normal,
    size: l.observation.size,
  });
  doc.setTitle('Resguardo de teléfono celular');
  doc.setAuthor('GRAMMER');
  doc.setSubject('Resguardo ' + snapshot.id);
  doc.setLanguage('es-MX');
  return doc.save();
}
