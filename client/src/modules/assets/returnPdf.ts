import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFName, TextAlignment, rgb } from 'pdf-lib';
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
  const paragraphs = Array.from(value.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0B-\x1F\x7F]/g, ' '), (character) =>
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

export async function renderReturnPdf(_assignment: EntityId, draft: ReturnDraft, forSignature = false): Promise<Uint8Array> {
  return renderReturnAct([draft],forSignature);
}

export async function renderReturnAct(drafts: readonly ReturnDraft[], forSignature = false): Promise<Uint8Array> {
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
  const editable = !forSignature && draft.movementId === null;
  const font = await pdf.embedFont(regular, { subset: !editable });
  const heading = await pdf.embedFont(bold, { subset: true });
  const logo = await pdf.embedPng(logoBytes);
  const supported = new Set(font.getCharacterSet());
  const ink = rgb(0.09, 0.13, 0.17);
  const labelInk = rgb(0.14, 0.23, 0.32);
  const muted = rgb(0.31, 0.37, 0.42);
  const divider = rgb(0.68, 0.73, 0.78);
  const left = 56, right = 556, split = 222;
  const width = right - left;
  const bottom = 64;
  const compact = drafts.length > 1;
  const size = compact ? 10 : 10.5;
  const leading = font.heightAtSize(size) * 1.2;
  const topPadding = compact ? 2 : 4;
  const bottomPadding = compact ? 5 : 7;
  const rowPadding = topPadding + bottomPadding;
  const continuationTop = 689;
  const data = draft.checklist;
  const form = editable ? pdf.getForm() : null;
  // Keep the font available when a viewer rebuilds appearances after an edit.
  if (form) form.acroForm.dict.set(PDFName.of('DR'), pdf.context.obj({ Font: { [font.name]: font.ref } }));
  let page = pdf.addPage([612, 792]);
  let y = 0;

  function centered(text: string, x: number, baseline: number, face: PDFFont, fontSize: number) {
    page.drawText(text,{ x:x - face.widthOfTextAtSize(text,fontSize) / 2, y:baseline, font:face, size:fontSize, color:ink });
  }
  function editableText(name: string, value: string, x: number, top: number, width: number, lineCount: number,
    alignment = TextAlignment.Left, maxLength?: number) {
    if (!form) return;
    const input = form.createTextField(name);
    input.enableMultiline();
    input.disableScrolling();
    input.setAlignment(alignment);
    if (maxLength !== undefined) input.setMaxLength(Math.max(maxLength,value.length));
    // Match pdf-lib's text inset and reserve room below the last baseline for descenders.
    input.addToPage(page,{
      x:x-1, y:top-leading*lineCount-4, width:width+2, height:leading*lineCount+5,
      font,textColor:ink,borderWidth:0,borderColor:undefined,backgroundColor:undefined,
    });
    input.setText(value);
    input.setFontSize(size);
    for (const widget of input.acroField.getWidgets()) widget.dict.set(PDFName.of('H'),PDFName.of('N'));
  }
  function header() {
    const compactHeader = compact || pdf.getPageCount() > 1;
    const logoWidth = compactHeader ? 75 : 112;
    const titleY = compactHeader ? 724 : 652;
    page.drawImage(logo, { x:compactHeader ? left : (612-logoWidth)/2, y:compactHeader ? 705 : titleY+24,
      width:logoWidth, height:logoWidth*logo.height/logo.width });
    const headingLeft = compactHeader ? left+logoWidth+14 : left;
    page.drawText('ACTA DE DEVOLUCIÓN DE EQUIPO Y ACCESORIOS', { x:headingLeft, y:titleY, font:heading, size:12, color:ink });
    const date = new Intl.DateTimeFormat('es-MX',{ dateStyle:'long',timeZone:'UTC' }).format(new Date(data.date)).toUpperCase();
    page.drawText(date,{ x:right - heading.widthOfTextAtSize(date,10), y:titleY-(compactHeader ? 16 : 0), font:heading, size:10, color:ink });
    page.drawText('IT Querétaro · Copia para Recursos Humanos', { x:headingLeft, y:titleY-18, font, size:10, color:muted });
    y = compactHeader ? continuationTop : titleY-35;
  }
  function reserve(height: number) {
    if (y - height < bottom) { page = pdf.addPage([612, 792]); header(); }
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
    const available = right - split;
    const text = lines(value,available-2,font,size,supported);
    const keys = lines(label,split-left-12,heading,size,supported);
    const minimumLines = Math.max(keys.length,form && editableName ? 2 : 1);
    const fullHeight = rowPadding + leading * Math.max(text.length,minimumLines);
    if (fullHeight <= continuationTop-bottom) reserve(fullHeight);
    for (let offset = 0; offset < text.length;) {
      reserve(rowPadding + leading * minimumLines);
      const capacity = Math.max(minimumLines,Math.floor((y-bottom-rowPadding)/leading));
      const fragment = text.slice(offset,offset+capacity);
      const rowLines = Math.max(fragment.length,minimumLines);
      const height = rowPadding + leading * rowLines;
      const top = y-topPadding;
      keys.forEach((key,i)=>page.drawText(key,{ x:left,y:top-leading*(i+1),font:heading,size,color:labelInk }));
      if (form && editableName) {
        editableText(editableName+(offset ? '-'+offset : ''),fragment.join('\n'),split,top,available,rowLines);
      } else {
        fragment.forEach((part,i)=>page.drawText(part,{ x:split,y:top-leading*(i+1),font,size,color:ink }));
      }
      offset += fragment.length;
      y -= height;
      page.drawLine({ start:{x:left,y},end:{x:right,y},color:divider,thickness:0.45 });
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
      reserve(94);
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
        ? (data.handover.review ? 'Revisión ' + handoverResults[data.handover.review] + '  /  ' : '') + 'Restablecimiento ' + handoverResults[data.handover.reset] + '  /  Cambio de contraseña ' + handoverResults[data.handover.credentialChange]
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
  const signatureBlocks = signatures.map(([x,title,name,area]) => ({
    x,title,names:lines(name,signatureWidth-2,font,size,supported),
    area:lines(area,signatureWidth,heading,9,supported),
  }));
  const nameRows = Math.max(form ? 2 : 1,...signatureBlocks.map(({names})=>names.length));
  const areaRows = Math.max(...signatureBlocks.map(({area})=>area.length));
  reserve(80 + leading*nameRows + 11*areaRows);
  y -= 24;
  signatureBlocks.forEach(({x,title,names,area},column)=>{
    const center = x + signatureWidth / 2;
    centered(title,center,y,heading,11);
    const signatureY = y-41;
    const namesTop = signatureY-3;
    page.drawLine({ start:{x,y:signatureY},end:{x:x+signatureWidth,y:signatureY},thickness:0.65,color:ink });
    if (column === 0 && form) {
      editableText('Nombre de quien recibe',names.join('\n'),x,namesTop,signatureWidth,nameRows,TextAlignment.Center,180);
    } else {
      names.forEach((text,i)=>centered(text,center,namesTop-leading*(i+1),font,size));
    }
    area.forEach((text,i)=>
      centered(text,center,namesTop-leading*nameRows-11*(i+1),heading,9));
  });
  pdf.getPages().forEach((item, index, pages) => {
    const counter = 'Página ' + (index + 1) + ' de ' + pages.length;
    item.drawLine({ start: { x: left, y: 49 }, end: { x: right, y: 49 }, thickness: 0.5, color: divider });
    item.drawText('Inventario IT  /  GRAMMER', { x: left, y: 32, font, size: 9, color: muted });
    item.drawText(counter, { x: right-font.widthOfTextAtSize(counter,9), y: 32, font, size: 9, color: muted });
  });
  form?.updateFieldAppearances(font);
  return pdf.save();
}
