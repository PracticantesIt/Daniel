import type qrCodeFactory from 'qrcode-generator';
import { base } from './api';
import type { EquipmentRecord } from './records';
import type { EntityId } from './types';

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
  line: string;
  serial: string;
}

export type ZebraLabel = EquipmentLabel | LineLabel;

export const lineLabelFields = [
  { key: 'line', title: 'Línea asignada', maxLength: 24 },
  { key: 'serial', title: 'Serie', maxLength: 100 },
] as const;

export function equipmentLabel(record: EquipmentRecord): EquipmentLabel {
  const primaryImei = record.imeis.find((imei) => imei.slot === 1) ?? record.imeis[0];
  const identifier =
    record.type === 'TELEFONO' ? primaryImei?.value : record.type === 'OTRO' ? null : record.serial;
  return {
    kind: 'inventory',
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

function drawQr(
  ctx: CanvasRenderingContext2D,
  qr: ReturnType<typeof qrCodeFactory>,
  x: number,
  y: number,
  cell: number,
) {
  const modules = qr.getModuleCount();
  const quietZone = 4 * cell;
  for (let row = 0; row < modules; row++) {
    for (let column = 0; column < modules; column++) {
      if (qr.isDark(row, column))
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

function drawLineLabel(
  ctx: CanvasRenderingContext2D,
  label: LineLabel,
  qr: ReturnType<typeof qrCodeFactory>,
  dot: (value: number) => number,
  width: number,
) {
  const fields = [
    { title: 'Id', value: label.id },
    { title: 'Línea asignada', value: label.line.trim() || 'Sin línea' },
    { title: 'Serie', value: label.serial.trim() || 'Sin serie' },
  ];
  if (fields.some(({ value }) => /[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)))
    throw new Error('Escribe una sola línea de texto por campo.');

  const cell = dot(4);
  const qrSize = (qr.getModuleCount() + 8) * cell;
  const bodyHeight = dot(172);
  const margin = dot(10);
  const top = dot(60);
  const textX = margin + qrSize + dot(8);
  const textWidth = width - textX - dot(10);
  const titleHeight = dot(15);
  const gap = dot(5);
  for (const size of [18, 16, 14]) {
    const valueFont = '700 ' + dot(size) + 'px Consolas, monospace';
    const lineHeight = dot(size + 2);
    ctx.font = valueFont;
    const wrapped = fields.map(({ title, value }) => ({ title, lines: wrapValue(ctx, value, textWidth) }));
    const textHeight = wrapped.reduce((height, { lines }) => height + titleHeight + lines.length * lineHeight + gap, -gap);
    if (textHeight > bodyHeight) continue;

    drawQr(ctx, qr, margin, top + Math.floor((bodyHeight - qrSize) / 2), cell);
    let y = top + Math.floor((bodyHeight - textHeight) / 2);
    for (const { title, lines } of wrapped) {
      ctx.font = '700 ' + dot(13) + 'px Arial, sans-serif';
      ctx.fillText(title, textX, y);
      y += titleHeight;
      ctx.font = valueFont;
      for (const line of lines) {
        ctx.fillText(line, textX, y);
        y += lineHeight;
      }
      y += gap;
    }
    return;
  }
  throw new Error('La línea o serie es demasiado larga para la etiqueta de 1.6 × 1.2 pulgadas.');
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

export async function renderEquipmentLabel(label: ZebraLabel, dpi: LabelDpi) {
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
  const isLineLabel = label.kind === 'line';
  const logoWidth = dot(isLineLabel ? 65 : 76);
  ctx.drawImage(
    logo,
    margin,
    dot(isLineLabel ? 7 : 9),
    logoWidth,
    Math.round((logoWidth * logo.naturalHeight) / logo.naturalWidth),
  );
  const headerX = dot(isLineLabel ? 92 : 103);
  fitText(ctx, 'IT Querétaro', headerX, dot(isLineLabel ? 13 : 19), width - headerX - margin, dot(30), dot(24));
  ctx.fillRect(margin, dot(isLineLabel ? 53 : 61), width - 2 * margin, dot(2));

  const qr = qrCode(1, 'M');
  qr.addData(label.id, 'Numeric');
  qr.make();
  if (label.kind === 'line') {
    drawLineLabel(ctx, label, qr, dot, width);
  } else {
    const cell = dot(4);
    drawQr(ctx, qr, margin, dot(68), cell);
    const bodyX = margin + (qr.getModuleCount() + 8) * cell + dot(4);
    const bodyWidth = width - bodyX - margin;
    fitText(ctx, label.responsible, bodyX, dot(83), bodyWidth, dot(19), dot(13));
    fitText(ctx, label.area, bodyX, dot(113), bodyWidth, dot(19), dot(13));
    fitText(ctx, label.identifier, bodyX, dot(143), bodyWidth, dot(19), dot(13));
    fitText(ctx, label.model, margin, dot(196), width - 2 * margin, dot(27), dot(17));
  }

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
