import { PDFDocument, rgb } from 'pdf-lib';
import type { PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { CustodyPdfTemplate, CustodySnapshot, PdfRun } from './pdfTypes';
import type { EquipmentRecord } from './records';
export interface PdfFonts {
  regular: Uint8Array;
  bold: Uint8Array;
}
interface Token {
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
function richLines(runs: PdfRun[], normal: PDFFont, bold: PDFFont, size: number, width: number): Token[][] {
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
        line.push({ text, bold: run.bold, underline: run.underline, width: measured, space });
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
    l.paragraph.runs.map((run) => ({ ...run, text: run.amount ? '$' + amount : run.text })),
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
    start: { x: Math.min(...l.borders), y: l.pageHeight - l.tableTop - priceDelta },
    end: { x: Math.max(...l.borders), y: l.pageHeight - l.tableTop - priceDelta },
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

export async function renderEquipmentPdf(
  record: EquipmentRecord,
  fonts: PdfFonts,
  logo: Uint8Array,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const normal = await doc.embedFont(fonts.regular, { subset: true }),
    bold = await doc.embedFont(fonts.bold, { subset: true }),
    brand = await doc.embedPng(logo);
  const blue = rgb(0.02, 0.31, 0.52),
    ink = rgb(0.16, 0.23, 0.29),
    muted = rgb(0.4, 0.48, 0.56),
    line = rgb(0.82, 0.88, 0.93),
    light = rgb(0.95, 0.98, 1);
  let page = doc.addPage([612, 792]),
    cursor = 0,
    index = 0;
  const typeLabels = { LAPTOP: 'Laptop', PC: 'PC', TELEFONO: 'Teléfono', OTRO: 'Otro dispositivo' };
  function header() {
    page.drawImage(brand, { x: 48, y: 692, width: 106, height: (106 * brand.height) / brand.width });
    page.drawText('Ficha de inventario', { x: 192, y: 738, font: bold, size: 19, color: blue });
    page.drawText('Id ' + record.id, { x: 192, y: 712, font: bold, size: 14, color: ink });
    page.drawText(typeLabels[record.type], { x: 192, y: 694, font: normal, size: 10, color: muted });
    page.drawLine({ start: { x: 48, y: 676 }, end: { x: 564, y: 676 }, color: blue, thickness: 1 });
    cursor = 655;
    page.drawText('GRAMMER · Inventario IT', { x: 48, y: 29, font: normal, size: 8, color: muted });
    page.drawText('Página ' + doc.getPageCount(), { x: 515, y: 29, font: normal, size: 8, color: muted });
  }
  header();
  const fields: [string, string | null][] = [
    ['Id numérico', record.id],
    ['Código de inventario', record.code],
    ['Usuario / responsable', record.responsible],
    ['Área', record.area],
    ['Lugar', record.location],
    ['Nombre del equipo', record.hostname],
    ['No. de serie', record.serial],
    ['Modelo', record.model],
    ['Marca', record.brand],
    ['Estado', record.stateName],
    ['IMEI', record.imeis.map((i) => i.value).join(' / ') || null],
    ['Número telefónico', record.line],
    ['Equipo principal', record.parentId],
    ['Equipos vinculados', record.components.map((c) => 'Id ' + c.id + ' · ' + c.model).join('\n') || null],
    ['Descripción', record.description],
    ['Observaciones', record.notes],
  ];
  for (const [label, value] of fields) {
    const text = (value ?? '-').replace(/\r\n/g, '\n');
    const rows = text
      .split('\n')
      .flatMap((paragraph) =>
        paragraph
          ? richLines([{ text: paragraph, bold: false, underline: false }], normal, bold, 10, 351).map((r) =>
              r.map((t) => t.text).join(''),
            )
          : [''],
      );
    while (rows.length) {
      if (cursor < 91) {
        page = doc.addPage([612, 792]);
        header();
      }
      const capacity = Math.max(1, Math.floor((cursor - 65 - 16) / 13));
      const visible = rows.splice(0, capacity);
      const height = Math.max(29, visible.length * 13 + 16),
        bottom = cursor - height;
      page.drawRectangle({
        x: 48,
        y: bottom,
        width: 516,
        height,
        color: index % 2 ? rgb(1, 1, 1) : light,
        borderColor: line,
        borderWidth: 0.4,
      });
      page.drawLine({
        start: { x: 199, y: bottom },
        end: { x: 199, y: cursor },
        color: line,
        thickness: 0.4,
      });
      page.drawText(label, { x: 57, y: cursor - 18, font: bold, size: 9, color: blue });
      visible.forEach((row, i) => {
        if (row) page.drawText(row, { x: 207, y: cursor - 18 - i * 13, font: normal, size: 10, color: ink });
      });
      cursor = bottom;
      index++;
    }
  }
  doc.setTitle('Ficha del equipo ' + record.id);
  doc.setAuthor('GRAMMER');
  doc.setLanguage('es-MX');
  return doc.save();
}
