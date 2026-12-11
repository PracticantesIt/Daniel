import type qrCodeFactory from 'qrcode-generator';
import { base } from './api';
import type { EquipmentRecord } from './records';
import { equipmentStatusCode } from './records';
import type { EntityId } from './types';
import { labelQrUrl } from './labelQr';
import { displayPhoneNumber } from './phoneNumber';
import { equipmentFolio } from './inventoryDatabase';

export const labelDpis = [203, 300, 600] as const;
export type LabelDpi = (typeof labelDpis)[number];
const dotsPerMm: Record<LabelDpi, number> = { 203: 8, 300: 12, 600: 24 };

export interface EquipmentLabel {
  kind: 'inventory';
  id: EntityId;
  responsible: string;
  area: string;
  identifier: string;
  model: string;
}

export interface LineLabel {
  kind: 'line';
  id: EntityId;
  responsible: string;
  area: string;
  model: string;
  line: string;
  serial: string;
}

export type ZebraLabel = (EquipmentLabel | LineLabel) & {
  unlock?: { username: string; password: string };
};

type LabelQr = {
  code: ReturnType<typeof qrCodeFactory>;
  cell: number;
  size: number;
};

export const lineLabelFields = [
  { key: 'line', title: 'Línea asignada', maxLength: 24 },
  { key: 'serial', title: 'Serie', maxLength: 100 },
] as const;

export function equipmentLabel(record: EquipmentRecord): EquipmentLabel {
  const primaryImei = record.imeis.find((imei) => imei.slot === 1) ?? record.imeis[0];
  const identifier =
    record.type === 'TELEFONO' ? displayPhoneNumber(record.line ?? '') || primaryImei?.value : record.type === 'OTRO' ? null : record.serial;
  const person = equipmentStatusCode(record.type, record.stateCode) === 'ALMACEN'
    ? record.warehouseReturner || record.responsible
    : record.responsible;
  return {
    kind: 'inventory',
    id: record.id,
    responsible: person || 'Sin asignar',
    area: record.area || 'Sin área',
    identifier: identifier || 'Sin serie o IMEI',
    model: record.model,
  };
}

function fitText(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  width: number,
  size: number,
  min: number,
) {
  let text = value.replace(/\s+/g, ' ').trim();
  ctx.font = '700 ' + size + 'px Arial, sans-serif';
  const measured = ctx.measureText(text).width;
  if (measured > width) {
    const fitted = Math.max(min, Math.floor((size * width) / measured));
    ctx.font = '700 ' + fitted + 'px Arial, sans-serif';
    const chars = Array.from(text);
    while (ctx.measureText(text).width > width && chars.length) {
      chars.pop();
      text = chars.join('').trimEnd() + '…';
    }
  }
  ctx.fillText(text, x, y);
}

function equipmentQr(
  factory: typeof qrCodeFactory,
  label: ZebraLabel,
  dot: (value: number) => number,
): LabelQr {
  const payload = labelQrUrl(label, new URL(base, window.location.origin).href);
  const sizeError = 'El usuario y la contraseña son demasiado largos para el QR de esta etiqueta.';
  const space = dot(147);
  const minimumCell = dot(2.6);
  for (const correction of ['M', 'L'] as const) {
    const code = factory(0, correction);
    code.addData(payload, 'Byte');
    code.make();
    const modules = code.getModuleCount() + 8;
    const cell = Math.min(dot(4), Math.floor(space / modules));
    if (cell >= minimumCell) return { code, cell, size: modules * cell };
  }
  throw new Error(sizeError);
}

function drawQr(ctx: CanvasRenderingContext2D, { code, cell }: LabelQr, x: number, y: number) {
  const modules = code.getModuleCount();
  const quietZone = 4 * cell;
  for (let row = 0; row < modules; row++) {
    for (let column = 0; column < modules; column++) {
      if (code.isDark(row, column))
        ctx.fillRect(x + quietZone + column * cell, y + quietZone + row * cell, cell, cell);
    }
  }
}

function wrapValue(ctx: CanvasRenderingContext2D, value: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const character of value) {
    if (line && ctx.measureText(line + character).width > width) {
      lines.push(line);
      line = character;
    } else {
      line += character;
    }
  }
  return [...lines, line];
}

function drawLineFields(
  ctx: CanvasRenderingContext2D,
  label: LineLabel,
  dot: (value: number) => number,
  x: number,
  width: number,
) {
  const fields = [
    { value: label.responsible, singleLine: true },
    { value: label.area, singleLine: true },
    { value: label.line.trim() || 'Sin línea', singleLine: false },
    { value: label.serial.trim() || 'Sin serie', singleLine: false },
  ];
  if ([label.line, label.serial].some((value) => /[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)))
    throw new Error('Escribe una sola línea de texto por campo.');

  const top = dot(83);
  const bodyHeight = dot(110);
  const gap = dot(5);
  let best: { size: number; lineHeight: number; lineCount: number; wrapped: { singleLine: boolean; lines: string[] }[] } | null = null;
  for (const size of [19, 17, 15, 13]) {
    const valueFont = '700 ' + dot(size) + 'px Arial, sans-serif';
    const lineHeight = dot(size + 2);
    ctx.font = valueFont;
    const wrapped = fields.map(({ value, singleLine }) => ({
      singleLine,
      lines: singleLine ? [value] : wrapValue(ctx, value, width),
    }));
    const textHeight = wrapped.reduce((height, { lines }) => height + lines.length * lineHeight + gap, -gap);
    if (textHeight > bodyHeight) continue;
    const lineCount = wrapped.reduce((count, { lines }) => count + lines.length, 0);
    if (best === null || lineCount < best.lineCount) {
      best = { size, lineHeight, lineCount, wrapped };
    }
    if (lineCount === fields.length) break;
  }
  if (!best) throw new Error('La línea o serie es demasiado larga para la etiqueta de 1.6 × 1.2 pulgadas.');
  const valueFont = '700 ' + dot(best.size) + 'px Arial, sans-serif';
  let y = top;
  for (const { lines, singleLine } of best.wrapped) {
    for (const line of lines) {
      ctx.font = valueFont;
      if (singleLine) fitText(ctx, line, x, y, width, dot(best.size), dot(10));
      else ctx.fillText(line, x, y);
      y += best.lineHeight;
    }
    y += gap;
  }
}

function monochromeGraphic(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const image = ctx.getImageData(0, 0, width, height);
  const stride = Math.ceil(width / 8);
  const bitmap = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = (y * width + x) * 4;
      const dark =
        image.data[pixel]! * 299 + image.data[pixel + 1]! * 587 + image.data[pixel + 2]! * 114 < 153000;
      const color = dark ? 0 : 255;
      image.data.fill(color, pixel, pixel + 3);
      if (dark) {
        const byte = y * stride + Math.floor(x / 8);
        bitmap[byte] = bitmap[byte]! | (0x80 >> (x % 8));
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  return { stride, bitmap };
}

function zebraLabelSize(dpi: LabelDpi) {
  return { width:Math.round(40.64*dotsPerMm[dpi]),height:Math.round(30.48*dotsPerMm[dpi]) };
}

function zebraGraphic(ctx: CanvasRenderingContext2D) {
  const { width,height } = ctx.canvas;
  const { stride,bitmap } = monochromeGraphic(ctx,width,height);
  const hex = Array.from(bitmap,(byte) => byte.toString(16).padStart(2,'0')).join('').toUpperCase();
  return [
    '^XA',
    '^PW'+width,
    '^LL'+height,
    '^FO0,0^GFA,'+bitmap.length+','+bitmap.length+','+stride+','+hex+'^FS',
    '^PQ1',
    '^XZ',
  ].join('\n');
}

export function zebraImageLabel(image: HTMLCanvasElement, dpi: LabelDpi): string {
  const { width,height } = zebraLabelSize(dpi);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('El navegador no pudo preparar la impresión.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,width,height);
  const margin = Math.round(dotsPerMm[dpi]);
  const scale = Math.min((width-2*margin)/image.width,(height-2*margin)/image.height);
  const w = Math.round(image.width*scale), h = Math.round(image.height*scale);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image,Math.floor((width-w)/2),Math.floor((height-h)/2),w,h);
  return zebraGraphic(ctx);
}

export async function renderEquipmentLabel(label: ZebraLabel, dpi: LabelDpi) {
  const logo = new Image();
  logo.src = base + 'grammer-logo.png';
  const [{ default: qrCode }] = await Promise.all([import('qrcode-generator'), logo.decode()]);
  const density = dotsPerMm[dpi];
  const dot = (value: number) => Math.round((value * density) / 8);
  const canvas = document.createElement('canvas');
  const { width,height } = zebraLabelSize(dpi);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('El navegador no pudo preparar la etiqueta.');

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';
  const margin = dot(13);
  const logoWidth = dot(76);
  ctx.drawImage(
    logo,
    margin,
    dot(9),
    logoWidth,
    Math.round((logoWidth * logo.naturalHeight) / logo.naturalWidth),
  );
  const headerX = dot(103);
  fitText(ctx, 'IT Querétaro', headerX, dot(19), width - headerX - margin, dot(30), dot(24));
  ctx.fillRect(margin, dot(61), width - 2 * margin, dot(2));

  const qr = equipmentQr(qrCode, label, dot);
  const qrBox = dot(147);
  const top = dot(65);
  const qrOffset = Math.floor((qrBox - qr.size) / 2);
  drawQr(ctx, qr, margin + qrOffset, top + qrOffset);
  const bodyX = margin + qrBox + dot(4);
  const bodyWidth = width - bodyX - margin;
  if (label.kind === 'line') {
    drawLineFields(ctx, label, dot, bodyX, bodyWidth);
  } else {
    fitText(ctx, label.responsible, bodyX, dot(83), bodyWidth, dot(19), dot(13));
    fitText(ctx, label.area, bodyX, dot(113), bodyWidth, dot(19), dot(13));
    fitText(ctx, label.identifier, bodyX, dot(143), bodyWidth, dot(19), dot(13));
  }
  fitText(ctx, 'ID ' + equipmentFolio(label.id), bodyX, dot(194), bodyWidth, dot(16), dot(10));
  fitText(ctx, label.model, margin, top + qrBox + dot(2), width - 2 * margin, dot(27), dot(17));

  return { canvas, zpl:zebraGraphic(ctx) };
}
