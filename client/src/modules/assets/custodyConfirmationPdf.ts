import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb } from 'pdf-lib';
import type { PDFPage } from 'pdf-lib';
import { ApiError, apiPath, base } from '../../shared/api';
import { custodyConfirmationLimit } from '../../shared/custodyConfirmation';
import type { CustodyConfirmations } from '../../shared/custodyConfirmation';
import { equipmentFolio } from '../../shared/inventoryDatabase';
import { downloadPdf } from '../../shared/pdf';
import { richLines } from '../../shared/pdfRender';
import { calendarDate } from './assetModel';
import type { ReturnSignature } from './returnSignature';

type ConfirmationEvidence = Pick<CustodyConfirmations,'documentId'|'date'|'model'|'originalHash'|'complete'> & {
  people: Pick<CustodyConfirmations['people'][number],'name'|'area'|'confirmedAt'|'verification'|'acceptance'>[];
};

async function resource(url:string): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url,{credentials:'same-origin',signal:AbortSignal.timeout(20000)});
  if (!response.ok) throw new ApiError('No se pudo abrir el documento o los recursos de la constancia.',response.status);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > custodyConfirmationLimit) throw new Error('El archivo supera el tamaño permitido.');
  return bytes;
}

/** La constancia es evidencia: la hora se fija en Querétaro para que no cambie según el navegador de quien la descarga. */
export function evidenceDate(value:string): string {
  const date = new Date(value.replace(' ','T')+(value.endsWith('Z') ? '' : 'Z'));
  return Number.isNaN(date.valueOf()) ? value : new Intl.DateTimeFormat('es-MX',
    { dateStyle:'medium', timeStyle:'short', timeZone:'America/Mexico_City' }).format(date)+' (hora de Querétaro)';
}

export async function renderCustodyConfirmation(
  original:Uint8Array<ArrayBuffer>, context:ConfirmationEvidence,
  fontBytes:Uint8Array, boldBytes:Uint8Array, logoBytes:Uint8Array, folio:string|null,
): Promise<Uint8Array> {
  if (!context.complete || !context.originalHash || !context.people.length
    || context.people.some(({confirmedAt}) => confirmedAt===null)) throw new Error('Faltan confirmaciones.');
  const hex = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',original)),
    (byte) => byte.toString(16).padStart(2,'0')).join('');
  if (hex!==context.originalHash) throw new Error('El PDF original no coincide con el documento confirmado.');
  const doc = await PDFDocument.load(original,{updateMetadata:false});
  doc.registerFontkit(fontkit);
  const [regular,bold,logo] = await Promise.all([
    doc.embedFont(fontBytes,{subset:true}),doc.embedFont(boldBytes,{subset:true}),doc.embedPng(logoBytes),
  ]);
  const blue=rgb(.02,.30,.50), ink=rgb(.07,.15,.22), muted=rgb(.24,.35,.44), border=rgb(.81,.87,.92);
  const width=612, height=792, margin=46, content=width-2*margin;
  function lines(text:string,size:number,max:number,strong=false) {
    return richLines([{text,bold:strong,underline:false}],regular,bold,size,max).map((line) => line.map(({text}) => text).join(''));
  }
  function addPage() {
    const page=doc.addPage([width,height]);
    page.drawRectangle({x:0,y:height-7,width,height:7,color:blue});
    page.drawImage(logo,{x:margin,y:height-99,width:72,height:72*logo.height/logo.width});
    page.drawText('Constancia de confirmación por enlace',{x:margin+88,y:height-72,font:bold,size:18,color:blue});
    const title = folio === null ? 'Acta de devolución '+context.documentId : 'Resguardo '+context.documentId+'  ·  Equipo '+folio;
    page.drawText(title+'  ·  '+calendarDate(context.date),
      {x:margin+88,y:height-92,font:regular,size:10,color:muted});
    const names=lines(context.model,11,content,true);
    names.forEach((line,index) => page.drawText(line,{x:margin,y:height-133-14*index,font:bold,size:11,color:ink}));
    page.drawLine({start:{x:margin,y:83},end:{x:width-margin,y:83},color:border,thickness:1});
    page.drawText('SHA-256 del documento confirmado',{x:margin,y:65,font:bold,size:9,color:muted});
    page.drawText(hex,{x:margin,y:51,font:regular,size:8,color:muted});
    return {page,y:height-157-14*names.length};
  }
  let {page,y} = addPage();
  function drawLines(target:PDFPage, contentLines:string[], x:number, top:number, size:number, step:number, strong=false) {
    contentLines.forEach((line,index) => target.drawText(line,{x,y:top-index*step,font:strong ? bold : regular,size,color:ink}));
  }
  for (const person of context.people) {
    const name = lines(person.name,12,content-30,true);
    const area = person.area ? lines(person.area,10,content-30) : [];
    const date = evidenceDate(person.confirmedAt!)+'  ·  '+(person.verification==='ENLACE_NOMINA' ? 'Enlace y nómina' : 'Enlace personal');
    const acceptance = lines(person.acceptance ?? '',10,content-30);
    const box = 49+name.length*16+area.length*13+acceptance.length*13;
    if (y-box < 96) ({page,y} = addPage());
    page.drawRectangle({x:margin,y:y-box,width:content,height:box,borderColor:border,borderWidth:1});
    let top=y-19;
    drawLines(page,name,margin+14,top,12,16,true);
    top -= name.length*16;
    drawLines(page,area,margin+14,top,10,13);
    top -= area.length*13;
    page.drawText(date,{x:margin+14,y:top,font:regular,size:10,color:muted});
    drawLines(page,acceptance,margin+14,top-17,10,13);
    y -= box+13;
  }
  return doc.save();
}

async function downloadConfirmation(context:ConfirmationEvidence, path:string, filename:string, folio:string|null) {
  const [original,regular,bold,logo] = await Promise.all([
    resource(apiPath(path)),
    resource(base+'fonts/LiberationSans-Regular.ttf'),resource(base+'fonts/LiberationSans-Bold.ttf'),resource(base+'grammer-logo.png'),
  ]);
  const pdf = await renderCustodyConfirmation(original,context,regular,bold,logo,folio);
  downloadPdf(pdf,filename);
}

export function downloadCustodyConfirmation(context:CustodyConfirmations) {
  return downloadConfirmation(context,'/custody/'+context.documentId+'/pdf','resguardo-confirmado-'+context.documentId+'.pdf',
    equipmentFolio(context.equipmentId));
}

export function downloadReturnConfirmation(signature:ReturnSignature) {
  return downloadConfirmation({
    documentId:signature.id,model:signature.model,date:signature.date,originalHash:signature.originalHash,
    complete:signature.confirmedAt!==null,people:[signature],
  },'/assets/actas-firma/'+signature.id+'/pdf','acta-devolucion-confirmada-'+signature.id+'.pdf',null);
}
