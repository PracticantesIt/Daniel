import { base } from './api';
import type { EquipmentRecord } from './records';
import type { EntityId } from './types';

export const labelDpis = [203, 300, 600] as const;
export type LabelDpi = (typeof labelDpis)[number];
const dotsPerMm: Record<LabelDpi, number> = { 203: 8, 300: 12, 600: 24 };

export interface EquipmentLabel {
  id: EntityId;
  responsible: string;
  area: string;
  identifier: string;
  model: string;
}

export function equipmentLabel(record: EquipmentRecord): EquipmentLabel {
  const primaryImei = record.imeis.find((imei) => imei.slot === 1) ?? record.imeis[0];
  const identifier =
    record.type === 'TELEFONO' ? primaryImei?.value : record.type === 'OTRO' ? null : record.serial;
  return {
    id: record.id,
    responsible: record.responsible || 'Sin asignar',
    area: record.area || 'Sin área',
    identifier: identifier || 'ID ' + record.id,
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

export async function renderEquipmentLabel(label: EquipmentLabel, dpi: LabelDpi) {
  const logo = new Image();
  logo.src = base + 'grammer-logo.png';
  const [{ default: qrCode }] = await Promise.all([import('qrcode-generator'), logo.decode()]);
  const density = dotsPerMm[dpi];
  const dot = (value: number) => Math.round((value * density) / 8);
  const canvas = document.createElement('canvas');
  const width = (canvas.width = Math.round(40.64 * density));
  const height = (canvas.height = Math.round(30.48 * density));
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
  fitText(ctx, 'IT Querétaro', dot(103), dot(19), width - dot(103) - margin, dot(30), dot(24));
  ctx.fillRect(margin, dot(61), width - 2 * margin, dot(2));

  // El QR solo identifica al equipo. Los datos de la persona quedan en el texto de la etiqueta.
  const qr = qrCode(1, 'M');
  qr.addData(label.id, 'Numeric');
  qr.make();
  const modules = qr.getModuleCount();
  const cell = dot(4);
  const quietZone = 4 * cell;
  const qrX = margin + quietZone;
  const qrY = dot(68) + quietZone;
  for (let row = 0; row < modules; row++) {
    for (let column = 0; column < modules; column++) {
      if (qr.isDark(row, column)) ctx.fillRect(qrX + column * cell, qrY + row * cell, cell, cell);
    }
  }

  const bodyX = margin + (modules + 8) * cell + dot(4);
  const bodyWidth = width - bodyX - margin;
  fitText(ctx, label.responsible, bodyX, dot(83), bodyWidth, dot(19), dot(13));
  fitText(ctx, label.area, bodyX, dot(113), bodyWidth, dot(19), dot(13));
  fitText(ctx, label.identifier, bodyX, dot(143), bodyWidth, dot(19), dot(13));
  fitText(ctx, label.model, margin, dot(196), width - 2 * margin, dot(27), dot(17));

  const { stride, bitmap } = monochromeGraphic(ctx, width, height);
  const hex = Array.from(bitmap, (byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  const zpl = [
    '^XA',
    '^PW' + width,
    '^LL' + height,
    '^FO0,0^GFA,' + bitmap.length + ',' + bitmap.length + ',' + stride + ',' + hex + '^FS',
    '^PQ1',
    '^XZ',
  ].join('\n');
  return { canvas, zpl };
}
