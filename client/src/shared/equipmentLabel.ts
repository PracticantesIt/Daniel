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

function equipmentQr(
  factory: typeof qrCodeFactory,
  label: ZebraLabel,
  dot: (value: number) => number,
): LabelQr {
  if (!label.unlock) {
    const code = factory(1, 'M');
    code.addData(label.id, 'Numeric');
    code.make();
    const cell = dot(4);
    return { code, cell, size: (code.getModuleCount() + 8) * cell };
  }

  const { username, password } = label.unlock;
  const invalid = /[\p{Cc}\p{Zl}\p{Zp}]/u;
  if (!username || !password || invalid.test(username) || invalid.test(password)) {
    throw new Error('Completa el usuario y la contraseña de desbloqueo en una sola línea por campo.');
  }

  const bytes = new TextEncoder().encode('Usuario: ' + username + '\nContraseña: ' + password + '\nId: ' + label.id);
  const sizeError = 'El usuario y la contraseña son demasiado largos para el QR de esta etiqueta.';
  if (bytes.length > 200) throw new Error(sizeError);

  // La biblioteca recibe una cadena de bytes para el modo Byte.
  const payload = String.fromCharCode(...bytes);
  const space = dot(label.kind === 'line' ? 160 : 147);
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

function drawLineLabel(
  ctx: CanvasRenderingContext2D,
  label: LineLabel,
  qr: LabelQr,
  dot: (value: number) => number,
  width: number,
) {
  const fields = [
    { title: 'Id', value: label.id, singleLine: true },
    { title: 'Línea asignada', value: label.line.trim() || 'Sin línea', singleLine: false },
    { title: 'Serie', value: label.serial.trim() || 'Sin serie', singleLine: false },
  ];
  if (fields.some(({ value }) => /[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)))
    throw new Error('Escribe una sola línea de texto por campo.');

  const bodyHeight = dot(172);
  const margin = dot(10);
  const top = dot(60);
  const textX = margin + qr.size + dot(8);
  const textWidth = width - textX - dot(10);
  const titleHeight = dot(15);
  const gap = dot(5);
  for (const size of [18, 16, 14]) {
    const valueFont = '700 ' + dot(size) + 'px Consolas, monospace';
    const lineHeight = dot(size + 2);
    ctx.font = valueFont;
    const wrapped = fields.map(({ title, value, singleLine }) => ({
      title,
      singleLine,
      lines: singleLine ? [value] : wrapValue(ctx, value, textWidth),
    }));
    const textHeight = wrapped.reduce((height, { lines }) => height + titleHeight + lines.length * lineHeight + gap, -gap);
    if (textHeight > bodyHeight) continue;

    drawQr(ctx, qr, margin, top + Math.floor((bodyHeight - qr.size) / 2));
    let y = top + Math.floor((bodyHeight - textHeight) / 2);
    for (const { title, lines, singleLine } of wrapped) {
      ctx.font = '700 ' + dot(13) + 'px Arial, sans-serif';
      ctx.fillText(title, textX, y);
      y += titleHeight;
      ctx.font = valueFont;
      for (const line of lines) {
        if (singleLine) fitText(ctx, line, textX, y, textWidth, dot(size), dot(10));
        else ctx.fillText(line, textX, y);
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

  const qr = equipmentQr(qrCode, label, dot);
  if (label.kind === 'line') {
    drawLineLabel(ctx, label, qr, dot, width);
  } else {
    const top = dot(label.unlock ? 65 : 68);
    drawQr(ctx, qr, margin, top);
    const bodyX = margin + qr.size + dot(4);
    const bodyWidth = width - bodyX - margin;
    fitText(ctx, label.responsible, bodyX, dot(83), bodyWidth, dot(19), dot(13));
    fitText(ctx, label.area, bodyX, dot(113), bodyWidth, dot(19), dot(13));
    fitText(ctx, label.identifier, bodyX, dot(143), bodyWidth, dot(19), dot(13));
    const modelTop = Math.max(dot(196), top + qr.size + dot(2));
    fitText(ctx, label.model, margin, modelTop, width - 2 * margin, dot(27), dot(17));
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
