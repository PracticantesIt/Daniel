import { base } from './api';
import { labelDpis, renderEquipmentLabel, zebraImageLabel } from './equipmentLabel';
import type { LabelDpi, ZebraLabel } from './equipmentLabel';

export interface ZebraPrinter {
  uid: string;
  name: string;
  connection: string;
  deviceType: 'printer';
  provider?: string;
  manufacturer?: string;
}

interface ZebraDevice extends ZebraPrinter {
  send: (data: string, success: () => void, failure: () => void) => void;
}

interface BrowserPrintSdk {
  Device: new (printer: ZebraPrinter) => ZebraDevice;
  getLocalDevices: (success: (devices: ZebraDevice[]) => void, failure: () => void, type: 'printer') => void;
}

declare global {
  interface Window {
    BrowserPrint?: BrowserPrintSdk;
  }
}

export interface ZebraSettings {
  printer: ZebraPrinter;
  dpi: LabelDpi;
}

const settingsKey = 'grammer.zebra.label.v1';
const connectionError =
  'Abre Zebra Browser Print y permite el acceso a la red local y al sitio si se solicita.';
let sdkLoading: Promise<BrowserPrintSdk> | undefined;
let printQueue = Promise.resolve();

export function zebraPrinterKey(printer: ZebraPrinter) {
  return printer.connection + ':' + printer.uid;
}

function readPrinter(value: unknown): ZebraPrinter | null {
  if (!value || typeof value !== 'object') return null;
  const { uid, name, connection, deviceType, provider, manufacturer } = value as Record<string, unknown>;
  if (
    typeof uid !== 'string' ||
    !uid ||
    typeof name !== 'string' ||
    !name ||
    typeof connection !== 'string' ||
    deviceType !== 'printer'
  )
    return null;
  return {
    uid,
    name,
    connection,
    deviceType,
    provider: typeof provider === 'string' ? provider : undefined,
    manufacturer: typeof manufacturer === 'string' ? manufacturer : undefined,
  };
}

export function readZebraSettings(): ZebraSettings | null {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(settingsKey) ?? 'null');
    if (!value || typeof value !== 'object') return null;
    const { printer, dpi } = value as Record<string, unknown>;
    const device = readPrinter(printer);
    const resolution = labelDpis.find((item) => item === dpi);
    if (!device || !resolution) return null;
    return { printer: device, dpi: resolution };
  } catch {
    return null;
  }
}

export function saveZebraSettings(settings: ZebraSettings) {
  window.localStorage.setItem(settingsKey, JSON.stringify(settings));
}

function loadBrowserPrint(): Promise<BrowserPrintSdk> {
  if (window.BrowserPrint) return Promise.resolve(window.BrowserPrint);
  sdkLoading ??= new Promise<BrowserPrintSdk>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = base + 'zebra/BrowserPrint-3.1.250.min.js';
    script.onload = () =>
      window.BrowserPrint
        ? resolve(window.BrowserPrint)
        : reject(new Error('No se cargó la biblioteca Zebra.'));
    script.onerror = () => reject(new Error('No se cargó la biblioteca Zebra.'));
    document.head.append(script);
  }).catch((error: unknown) => {
    sdkLoading = undefined;
    throw error;
  });
  return sdkLoading;
}

function zebraRequest<T>(
  start: (success: (value: T) => void, failure: () => void) => void,
  failureMessage: string,
  timeoutMessage = failureMessage,
): Promise<T> {
  let timer: number | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = window.setTimeout(() => reject(new Error(timeoutMessage)), 25_000);
    start(resolve, () => reject(new Error(failureMessage)));
  }).finally(() => window.clearTimeout(timer));
}

export async function discoverZebras(): Promise<ZebraPrinter[]> {
  const sdk = await loadBrowserPrint();
  const devices = await zebraRequest<ZebraDevice[]>(
    (success, failure) => sdk.getLocalDevices(success, failure, 'printer'),
    'No se pudo buscar impresoras. ' + connectionError,
  );
  const printers = new Map<string, ZebraPrinter>();
  for (const device of devices) {
    const printer = readPrinter(device);
    if (printer) printers.set(zebraPrinterKey(printer), printer);
  }
  return [...printers.values()];
}

function sendZebraJob(settings: ZebraSettings, render: () => string | Promise<string>): Promise<void> {
  const job = printQueue.then(async () => {
    const [sdk, zpl] = await Promise.all([loadBrowserPrint(), render()]);
    const printer = new sdk.Device(settings.printer);
    await zebraRequest<void>(
      (success, failure) => printer.send(zpl, success, failure),
      'No se pudo enviar la etiqueta. Verifica que la Zebra esté conectada. ' + connectionError,
      'La Zebra tardó en responder. Revisa si salió la etiqueta antes de volver a imprimir.',
    );
  });
  printQueue = job.catch(() => {});
  return job;
}

export function sendZebraLabel(settings: ZebraSettings, label: ZebraLabel): Promise<void> {
  return sendZebraJob(settings,async () => (await renderEquipmentLabel(label,settings.dpi)).zpl);
}

export function sendZebraImage(settings: ZebraSettings, canvas: HTMLCanvasElement): Promise<void> {
  return sendZebraJob(settings,() => zebraImageLabel(canvas,settings.dpi));
}
