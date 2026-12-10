import { base } from './api';

interface DeliveryLabel {
  id: string;
  serial: string;
  imei: string;
  name: string;
  deliveredBy: string;
  receivedBy: string;
  area: string;
  password: string;
}

export async function renderDeliveryLabel(label: DeliveryLabel): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('El navegador no pudo preparar la etiqueta.');
  const logo = new Image();
  logo.src = base + 'grammer-logo.png';
  const [{ default: qrcode }] = await Promise.all([import('qrcode-generator'),logo.decode()]);
  const qr = qrcode(0,'M');
  qr.addData(label.serial);
  qr.make();

  const entries = [
    ['Equipo',label.name], ['IMEI',label.imei || '—'], ['Entregado por',label.deliveredBy],
    ['Recibido por',label.receivedBy], ['Área',label.area], ['Contraseña de desbloqueo',label.password || '—'],
  ] as const;
  const margin = 48;
  const side = 722;
  const width = 1040;
  const bodyWidth = side-margin-24;
  const valueFont = '600 28px Arial, sans-serif';
  ctx.font = valueFont;
  const rows = entries.map(([caption, value]) => {
    const lines: string[] = [];
    let line = '';
    for (const letter of value) {
      if (line && ctx.measureText(line + letter).width > bodyWidth) { lines.push(line); line = ''; }
      line += letter;
    }
    return { caption, lines:[...lines,line] };
  });
  const qrSize = qr.getModuleCount();
  const square = 248;
  const step = Math.floor(square / (qrSize + 8));
  const codeSize = qrSize * step;
  const qrX = side + Math.floor((square-codeSize)/2);
  const qrTop = 204;
  const qrY = qrTop + Math.floor((square-codeSize)/2);
  const contentTop = 171;
  canvas.width = width;
  canvas.height = contentTop + rows.reduce((sum,{lines}) => sum+47+lines.length*34,0) + 26;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle = '#004f87';
  ctx.fillRect(0,0,width,9);
  ctx.drawImage(logo,margin,37,110,110*logo.height/logo.width);
  ctx.font = 'bold 32px Arial, sans-serif';
  ctx.fillText('Etiqueta de entrega',185,48);
  ctx.fillStyle = '#455a6c';
  ctx.font = '22px Arial, sans-serif';
  ctx.fillText('IT Querétaro  ·  ID ' + label.id,185,92);
  ctx.fillStyle = '#d9e5ee';
  ctx.fillRect(margin,139,width-2*margin,2);
  ctx.fillStyle = '#f0f6fb';
  ctx.fillRect(side-12,contentTop-14,square+24,332);
  ctx.fillStyle = '#36556d';
  ctx.font = 'bold 18px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NÚMERO DE SERIE',side+square/2,174);
  ctx.fillStyle = '#fff';
  ctx.fillRect(side,qrTop,square,square);
  ctx.fillStyle = '#071521';
  for (let row = 0; row < qrSize; row++) {
    for (let col = 0; col < qrSize; col++) if (qr.isDark(row,col)) ctx.fillRect(qrX+col*step,qrY+row*step,step,step);
  }
  ctx.font = '600 20px Arial, sans-serif';
  ctx.fillText(label.serial,side+square/2,468,square);
  ctx.textAlign = 'left';
  let y = contentTop;
  for (const {caption,lines} of rows) {
    ctx.fillStyle = '#476479';
    ctx.font = '18px Arial, sans-serif';
    ctx.fillText(caption,margin,y);
    ctx.fillStyle = '#132c40';
    ctx.font = valueFont;
    y += 28;
    for (const line of lines) { ctx.fillText(line,margin,y); y += 34; }
    ctx.fillStyle = '#d9e5ee';
    ctx.fillRect(margin,y+1,bodyWidth,1);
    y += 19;
  }
  return new Promise((resolve,reject) => canvas.toBlob(
    (file) => file ? resolve(file) : reject(new Error('No se pudo guardar la etiqueta digital.')),'image/png',
  ));
}
