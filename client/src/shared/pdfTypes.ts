import { entityId, invalid, object, text } from './types';
import type { EntityId } from './types';
export interface PdfRun {
  text: string;
  bold: boolean;
  underline: boolean;
  amount?: boolean;
}
export interface CustodyPdfLayout {
  pageWidth: number;
  pageHeight: number;
  priceSplit: number;
  modelSplit: number;
  modelBottom: number;
  footerSplit: number;
  tableTop: number;
  borders: number[];
  date: { right: number; baseline: number; size: number };
  paragraph: {
    x: number;
    baseline: number;
    width: number;
    size: number;
    lineHeight: number;
    originalLines: number;
    runs: PdfRun[];
  };
  model: { x: number; baseline: number; width: number; size: number; lineHeight: number };
  observation: { x: number; baseline: number; size: number };
}
export interface CustodyPdfTemplate {
  templateHash: string;
  pdf: Uint8Array;
  layout: CustodyPdfLayout;
}
export interface CustodySnapshot {
  id: EntityId;
  date: string;
  model: string;
  amount: string;
  templateHash: string;
}
const hash = (value: unknown): string => {
  const result = text(value);
  return /^[a-f0-9]{64}$/.test(result) ? result : invalid();
};
const number = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 2000 ? value : invalid();
export function parseCustodySnapshot(value: unknown): CustodySnapshot {
  const r = object(value);
  const date = text(r.date),
    amount = text(r.amount);
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(date) || !/^(0|[1-9][0-9]{0,9})\.\d{2}$/.test(amount)) return invalid();
  return { id: entityId(r.id), date, amount, model: text(r.model), templateHash: hash(r.templateHash) };
}
export function parseCustodyPdfTemplate(value: unknown): CustodyPdfTemplate {
  const r = object(value);
  if (r.version !== 'custody-pdf-v1') return invalid();
  const encoded = text(r.pdf);
  if (encoded.length > 3000000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return invalid();
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') return invalid();
  const l = object(r.layout),
    date = object(l.date),
    p = object(l.paragraph),
    m = object(l.model),
    o = object(l.observation);
  if (!Array.isArray(l.borders) || l.borders.length !== 3 || !Array.isArray(p.runs) || p.runs.length > 100)
    return invalid();
  const runs = p.runs.map((value): PdfRun => {
    const run = object(value);
    if (
      typeof run.bold !== 'boolean' ||
      typeof run.underline !== 'boolean' ||
      (run.amount !== undefined && typeof run.amount !== 'boolean')
    )
      return invalid();
    return { text: text(run.text), bold: run.bold, underline: run.underline, amount: run.amount === true };
  });
  return {
    templateHash: hash(r.templateHash),
    pdf: bytes,
    layout: {
      pageWidth: number(l.pageWidth),
      pageHeight: number(l.pageHeight),
      priceSplit: number(l.priceSplit),
      modelSplit: number(l.modelSplit),
      modelBottom: number(l.modelBottom),
      footerSplit: number(l.footerSplit),
      tableTop: number(l.tableTop),
      borders: l.borders.map(number),
      date: { right: number(date.right), baseline: number(date.baseline), size: number(date.size) },
      paragraph: {
        x: number(p.x),
        baseline: number(p.baseline),
        width: number(p.width),
        size: number(p.size),
        lineHeight: number(p.lineHeight),
        originalLines: number(p.originalLines),
        runs,
      },
      model: {
        x: number(m.x),
        baseline: number(m.baseline),
        width: number(m.width),
        size: number(m.size),
        lineHeight: number(m.lineHeight),
      },
      observation: { x: number(o.x), baseline: number(o.baseline), size: number(o.size) },
    },
  };
}
