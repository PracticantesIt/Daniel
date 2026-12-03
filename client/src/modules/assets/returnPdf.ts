import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, TextAlignment, rgb } from 'pdf-lib';
import type { PDFFont } from 'pdf-lib';
import { base } from '../../shared/api';
import type { EntityId } from '../../shared/types';
import { handoverDestinations, handoverResults, physicalConditions } from './returnModel';
import type { ReturnDraft } from './returnModel';
import { equipmentFolio } from '../../shared/inventoryDatabase';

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
  return renderReturnAct([draft]);
}

export async function renderReturnAct(drafts: readonly ReturnDraft[]): Promise<Uint8Array> {
  const draft = drafts[0];
  if (!draft) throw new Error('Selecciona al menos un equipo para el acta.');
  const [regular, bold, logoBytes] = await Promise.all([
    resource('fonts/LiberationSans-Regular.ttf'), resource('fonts/LiberationSans-Bold.ttf'), resource('grammer-logo.png'),
  ]);
  const pdf = await PDFDocument.create();
  pdf.setTitle('Acta de devolución de equipo y accesorios');
  pdf.setAuthor('GRAMMER');
  pdf.setLanguage('es-MX');
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(regular, { subset: draft.movementId !== null });
  const heading = await pdf.embedFont(bold, { subset: true });
  const logo = await pdf.embedPng(logoBytes);
  const supported = new Set(font.getCharacterSet());
  const ink = rgb(0.08, 0.08, 0.08);
  const line = rgb(0.35, 0.35, 0.35);
  const left = 64, right = 548, split = 208;
  const width = right - left;
  const data = draft.checklist;
  const form = draft.movementId === null ? pdf.getForm() : null;
  let page = pdf.addPage([612, 792]);
  let y = 0;

  function centered(text: string, x: number, baseline: number, face: PDFFont, size: number) {
    page.drawText(text,{ x:x - face.widthOfTextAtSize(text,size) / 2, y:baseline, font:face, size, color:ink });
  }
  function header() {
    page.drawImage(logo, { x: 236, y: 659, width: 140, height: 140 * logo.height / logo.width });
    page.drawText('ACTA DE DEVOLUCIÓN DE EQUIPO Y ACCESORIOS', { x:left, y:635, font:heading, size:11.5, color:ink });
    const date = new Intl.DateTimeFormat('es-MX',{ dateStyle:'long',timeZone:'UTC' }).format(new Date(data.date)).toUpperCase();
    page.drawText(date,{ x:right - heading.widthOfTextAtSize(date,10), y:635, font:heading, size:10, color:ink });
    page.drawText('IT Querétaro · Copia para Recursos Humanos', { x:left, y:618, font, size:10, color:ink });
    y = 602;
  }
  function reserve(height: number) {
    if (y - height < 64) { page = pdf.addPage([612, 792]); header(); }
  }
  function paragraph(value: string) {
    const size = 10.5;
    for (const text of lines(value,width,font,size,supported)) {
      reserve(14);
      page.drawText(text,{ x:left, y:y - size, font, size, color:ink });
      y -= 14;
    }
    y -= 10;
  }
  function field(label: string, value: string, editableName?: string) {
    const size = 10;
    const editable = Boolean(form && editableName);
    const text = lines(value,right-split-(editable ? 18 : 12),font,size,supported);
    const longInput = editable && text.length > 2;
    const padding = longInput ? 10 : drafts.length > 1 ? 6 : 8;
    const step = longInput ? 14 : drafts.length > 1 ? 11 : 12;
    const keys = lines(label,split-left-12,heading,size,supported);
    for (let offset = 0; offset < text.length;) {
      const minimumLines = Math.max(keys.length,editable ? 2 : 1);
      reserve(padding + step * minimumLines);
      const fragment = text.slice(offset,offset + Math.floor((y - 64 - padding) / step));
      const height = padding + step * Math.max(fragment.length,minimumLines);
      page.drawRectangle({ x:left,y:y-height,width,height,borderWidth:0.5,borderColor:line });
      page.drawLine({ start:{x:split,y},end:{x:split,y:y-height},color:line,thickness:0.5 });
      keys.forEach((key,i)=>page.drawText(key,{ x:left+6,y:y-14-i*step,font:heading,size,color:ink }));
      if (form && editableName) {
        const input = form.createTextField(editableName + (offset ? '-' + offset : ''));
        input.enableMultiline();
        input.disableScrolling();
        input.addToPage(page,{
          x:split+5,y:y-height+3,width:right-split-10,height:height-6,
          font,textColor:ink,borderWidth:0,backgroundColor:rgb(1,1,1),
        });
        input.setText(fragment.join('\n'));
        input.setFontSize(size);
      } else {
        fragment.forEach((part,i)=>page.drawText(part,{ x:split+6,y:y-14-i*step,font,size,color:ink }));
      }
      offset += fragment.length;
      y -= height;
    }
  }

  header();
  paragraph('Por medio de esta acta se hace constar la devolución a TI del equipo y los accesorios descritos abajo. Quien entrega y quien recibe confirman con su firma el resultado de la revisión.');
  field('Responsable',data.responsible + (drafts.length === 1 ? '  /  ' + data.area + '  /  ' + data.location : ''));
  for (const [index,entry] of drafts.entries()) {
    const data = entry.checklist;
    const suffix = drafts.length > 1 ? ' · equipo ' + (index+1) : '';
    const identifier = data.identifierLabel === 'Id del equipo'
      ? 'ID ' + equipmentFolio(data.equipmentId)
      : data.identifierLabel + ' ' + data.identifier;
    const completeness = data.completeness === 'COMPLETO' ? 'Entregados completos' : 'Entrega con faltantes';
    if (suffix) {
      reserve(76);
      y -= 9;
      field('Equipo ' + (index+1) + ' de ' + drafts.length,
        [data.model, data.identifierLabel === 'Id del equipo' ? identifier : 'ID ' + equipmentFolio(data.equipmentId) + ' · ' + identifier,
          data.area + '  /  ' + data.location].join('\n'));
    } else {
      field('Modelo', data.model);
      if (data.identifierLabel !== 'Id del equipo') field('ID del equipo', equipmentFolio(data.equipmentId));
      if (data.identifierLabel === 'Id del equipo') field('Identificación', identifier);
      else field(data.identifierLabel, data.identifier);
    }
    field('Accesorios recibidos', data.accessories,'Accesorios recibidos'+suffix);
    field('Estado físico', physicalConditions[data.condition] + (suffix && data.completeness ? '  /  ' + completeness : ''));
    if (!suffix && data.completeness) field('Equipo y accesorios', completeness);
    field('Daños o faltantes', data.damage,'Daños o faltantes'+suffix);
    if (data.completeness === 'INCOMPLETO') {
      const valuation = data.valuation;
      field('Valor de los faltantes', valuation
        ? new Intl.NumberFormat('es-MX',{ style:'currency',currency:valuation.currency,currencyDisplay:'code' }).format(Number(valuation.amount))
        : 'Pendiente de valuación');
    }
    if (data.backup) field('Respaldo de información', data.backup);
    if (data.handover) {
      const destination = handoverDestinations[data.handover.destination];
      const preparation = data.handover.destination !== 'COMPARTIDO'
        ? 'Restablecimiento ' + handoverResults[data.handover.reset] + '  /  Cambio de contraseña ' + handoverResults[data.handover.credentialChange]
        : '';
      field('Otros documentos', data.handover.documents,'Otros documentos'+suffix);
      if (suffix) {
        field('Destino y preparación', [destination, preparation].filter(Boolean).join('\n'));
      } else {
        if (preparation) field('Preparación del equipo', preparation);
        field('Destino después de la recepción', destination);
      }
    }
  }
  if (draft.receipt) field('Recepción registrada', draft.receipt.evidence);

  if (drafts.some(({checklist}) => checklist.completeness === 'INCOMPLETO')) {
    y -= 12;
    paragraph('Recursos Humanos revisará los faltantes. Si procede un descuento, la valuación asentada servirá de referencia para el importe que se acuerde con la persona trabajadora, conforme a los límites legales aplicables.');
  }
  const signatureWidth = 201;
  const signatures = [
    [left, 'Recibido por:', draft.receipt?.receivedBy ?? data.receivedBy ?? '', 'IT Querétaro'],
    [right - signatureWidth, 'Entregado por:', draft.receipt?.deliveredBy ?? data.responsible, data.deliveredArea ?? data.area],
  ] as const;
  const nameLines = signatures.map(([, , name]) => lines(name,signatureWidth,font,10,supported));
  const areaLines = signatures.map(([, , , area]) => lines(area,signatureWidth,heading,9,supported));
  reserve(76 + 11 * Math.max(...nameLines.map((entry,index)=>entry.length+(areaLines[index]?.length ?? 0))));
  y -= 20;
  signatures.forEach(([x,title],column)=>{
    const center = x + signatureWidth / 2;
    centered(title,center,y,heading,11);
    page.drawLine({ start:{x,y:y-41},end:{x:x+signatureWidth,y:y-41},thickness:0.65,color:ink });
    const names = nameLines[column] ?? [];
    if (column === 0 && form) {
      const receiver = form.createTextField('Nombre de quien recibe');
      receiver.setAlignment(TextAlignment.Center);
      receiver.setMaxLength(180);
      receiver.addToPage(page,{ x,y:y-58,width:signatureWidth,height:15,font,textColor:ink,
        borderWidth:0,backgroundColor:rgb(1,1,1) });
      receiver.setText(names.join(' '));
      receiver.setFontSize(Math.min(10, (10 * (signatureWidth - 6)) / Math.max(1,font.widthOfTextAtSize(names.join(' '),10))));
    } else {
      names.forEach((text,i)=>centered(text,center,y-54-11*i,font,10));
    }
    areaLines[column]?.forEach((text,i)=>
      centered(text,center,y-54-11*((column === 0 && form ? 1 : names.length)+i),heading,9));
  });
  pdf.getPages().forEach((item, index, pages) => {
    item.drawLine({ start: { x: left, y: 49 }, end: { x: right, y: 49 }, thickness: 0.6, color: line });
    item.drawText('Inventario IT  /  GRAMMER', { x: left, y: 32, font, size: 9, color: ink });
    item.drawText('Página ' + (index + 1) + ' de ' + pages.length, { x: right - 67, y: 32, font, size: 9, color: ink });
  });
  form?.updateFieldAppearances(font);
  return pdf.save();
}
