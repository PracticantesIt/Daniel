import { entityId, invalid, object, text } from './types';
import type { DeviceType, EntityId } from './types';
import { parseCurrency } from './custody';
import type { Currency } from './custody';
export interface PdfRun {
  text: string;
  bold: boolean;
  underline: boolean;
  amount?: boolean;
}
export interface CustodyPdfLayout {
  kind?: 'phone';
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
  model: {
    x: number;
    baseline: number;
    width: number;
    size: number;
    lineHeight: number;
  };
  observation: { x: number; baseline: number; size: number };
  recipient?: {
    intro: Omit<CustodyPdfLayout['paragraph'], 'runs'> & { prefix: string; suffix: string };
    signature: { center: number; baseline: number; width: number; size: number };
  };
}
export interface CustodyEquipmentData {
  signers?: { name: string; area: string }[];
  imeis?: string[];
  line?: string;
  type: DeviceType;
  recipient: string;
  jobTitle?: string;
  serial: string;
  hostname: string;
  specifications: string;
  condition: string;
  accessories: string;
  accessoryCount: string;
}
export interface ComputerPdfLayout {
  kind: 'computer';
  pageWidth: number;
  pageHeight: number;
  date: { right: number; baseline: number; size: number };
  intro: {
    x: number;
    baseline: number;
    width: number;
    size: number;
    lineHeight: number;
    originalLines: number;
    prefix: string;
    suffix: string;
  };
  paragraph: CustodyPdfLayout['paragraph'];
  introSplit: number;
  priceSplit: number;
  tableHeaderBottom: number;
  rowBottom: number;
  accessoryBottom: number;
  footerSplit: number;
  model: CustodyPdfLayout['model'];
  borders: number[];
  signature: {
    x: number;
    baseline: number;
    size: number;
    width: number;
    lineHeight: number;
    notesTop: number;
    notesBottom: number;
  };
}
export interface CustodyPdfTemplate {
  templateHash: string;
  pdf: Uint8Array;
  layout: CustodyPdfLayout | ComputerPdfLayout;
}
export interface CustodySnapshot {
  id: EntityId;
  date: string;
  model: string;
  amount: string;
  templateHash: string;
  currency: Currency;
  equipment: CustodyEquipmentData | null;
  archiveEnabled?: boolean;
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
  let equipment: CustodyEquipmentData | null = null;
  if (r.equipment !== null) {
    const e = object(r.equipment);
    if (e.type !== 'LAPTOP' && e.type !== 'PC' && e.type !== 'OTRO' && e.type !== 'TELEFONO') return invalid();
    equipment = {
      signers: Array.isArray(e.signers) ? e.signers.map((value) => {
        const signer = object(value);
        return { name: text(signer.name), area: text(signer.area) };
      }) : [],
      imeis: Array.isArray(e.imeis) ? e.imeis.map(text) : [],
      line: e.line === undefined ? undefined : text(e.line),
      type: e.type,
      recipient: text(e.recipient),
      jobTitle: e.jobTitle === undefined ? undefined : text(e.jobTitle),
      serial: text(e.serial),
      hostname: text(e.hostname),
      specifications: text(e.specifications),
      condition: text(e.condition),
      accessories: text(e.accessories),
      accessoryCount: text(e.accessoryCount),
    };
  }
  const currency = parseCurrency(r.currency);
  const computer = equipment !== null && equipment.type !== 'TELEFONO';
  if (currency !== (computer ? 'USD' : 'MXN')) return invalid();
  return {
    id: entityId(r.id),
    date,
    amount,
    currency,
    equipment,
    model: text(r.model),
    templateHash: hash(r.templateHash),
    ...(r.archiveEnabled === true ? { archiveEnabled: true } : {}),
  };
}
export function parseCustodyPdfTemplate(value: unknown): CustodyPdfTemplate {
  const r = object(value);
  if (r.version !== 'custody-pdf-v1') return invalid();
  const encoded = text(r.pdf);
  if (encoded.length > 3000000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return invalid();
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') return invalid();
  const l = object(r.layout);
  if (l.kind === 'computer')
    return {
      templateHash: hash(r.templateHash),
      pdf: bytes,
      layout: parseComputerLayout(l),
    };
  const date = object(l.date),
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
    return {
      text: text(run.text),
      bold: run.bold,
      underline: run.underline,
      amount: run.amount === true,
    };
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
      date: {
        right: number(date.right),
        baseline: number(date.baseline),
        size: number(date.size),
      },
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
      observation: {
        x: number(o.x),
        baseline: number(o.baseline),
        size: number(o.size),
      },
      recipient: l.recipient === undefined ? undefined : parsePhoneRecipient(l.recipient),
    },
  };
}
function parsePhoneRecipient(value: unknown): NonNullable<CustodyPdfLayout['recipient']> {
  const recipient = object(value);
  const intro = object(recipient.intro);
  const signature = object(recipient.signature);
  return {
    intro: {
      x: number(intro.x),
      baseline: number(intro.baseline),
      width: number(intro.width),
      size: number(intro.size),
      lineHeight: number(intro.lineHeight),
      originalLines: number(intro.originalLines),
      prefix: text(intro.prefix),
      suffix: text(intro.suffix),
    },
    signature: {
      center: number(signature.center),
      baseline: number(signature.baseline),
      width: number(signature.width),
      size: number(signature.size),
    },
  };
}
function parseComputerLayout(l: Record<string, unknown>): ComputerPdfLayout {
  const date = object(l.date),
    intro = object(l.intro),
    p = object(l.paragraph),
    m = object(l.model),
    s = object(l.signature);
  if (!Array.isArray(l.borders) || l.borders.length !== 5 || !Array.isArray(p.runs) || p.runs.length > 100)
    return invalid();
  return {
    kind: 'computer',
    pageWidth: number(l.pageWidth),
    pageHeight: number(l.pageHeight),
    date: {
      right: number(date.right),
      baseline: number(date.baseline),
      size: number(date.size),
    },
    intro: {
      x: number(intro.x),
      baseline: number(intro.baseline),
      width: number(intro.width),
      size: number(intro.size),
      lineHeight: number(intro.lineHeight),
      originalLines: number(intro.originalLines),
      prefix: text(intro.prefix),
      suffix: text(intro.suffix),
    },
    paragraph: {
      x: number(p.x),
      baseline: number(p.baseline),
      width: number(p.width),
      size: number(p.size),
      lineHeight: number(p.lineHeight),
      originalLines: number(p.originalLines),
      runs: p.runs.map((v): PdfRun => {
        const r = object(v);
        if (
          typeof r.bold !== 'boolean' ||
          typeof r.underline !== 'boolean' ||
          (r.amount !== undefined && typeof r.amount !== 'boolean')
        )
          return invalid();
        return {
          text: text(r.text),
          bold: r.bold,
          underline: r.underline,
          amount: r.amount === true,
        };
      }),
    },
    introSplit: number(l.introSplit),
    priceSplit: number(l.priceSplit),
    tableHeaderBottom: number(l.tableHeaderBottom),
    rowBottom: number(l.rowBottom),
    accessoryBottom: number(l.accessoryBottom),
    footerSplit: number(l.footerSplit),
    model: {
      x: number(m.x),
      baseline: number(m.baseline),
      width: number(m.width),
      size: number(m.size),
      lineHeight: number(m.lineHeight),
    },
    borders: l.borders.map(number),
    signature: {
      x: number(s.x),
      baseline: number(s.baseline),
      size: number(s.size),
      width: number(s.width),
      lineHeight: number(s.lineHeight),
      notesTop: number(s.notesTop),
      notesBottom: number(s.notesBottom),
    },
  };
}
