import { useEffect, useState } from 'react';
import { Printer, RefreshCw } from 'lucide-react';
import { RecordDialog } from '../../shared/RecordsUI';
import { entityId, errorMessage } from '../../shared/types';
import { labelDpis, renderEquipmentLabel } from '../../shared/equipmentLabel';
import type { EquipmentLabel, LabelDpi } from '../../shared/equipmentLabel';
import {
  discoverZebras,
  readZebraSettings,
  saveZebraSettings,
  sendZebraLabel,
  zebraPrinterKey,
} from '../../shared/zebraPrint';
import type { ZebraPrinter } from '../../shared/zebraPrint';

const example: EquipmentLabel = {
  id: entityId('12345'),
  responsible: 'María López',
  area: 'Calidad',
  identifier: '5CG0240087',
  model: 'HP USB-C Dock G5',
};

export function LabelSettingsDialog({ onClose }: { onClose: () => void }) {
  const [saved] = useState(readZebraSettings);
  const [printers, setPrinters] = useState<ZebraPrinter[]>(saved ? [saved.printer] : []);
  const [selection, setSelection] = useState(saved ? zebraPrinterKey(saved.printer) : '');
  const [dpi, setDpi] = useState<LabelDpi>(saved?.dpi ?? 203);
  const [autoPrint, setAutoPrint] = useState(saved?.autoPrint ?? true);
  const [preview, setPreview] = useState('');
  const [previewError, setPreviewError] = useState(false);
  const [working, setWorking] = useState<'search' | 'test' | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const printer = printers.find((item) => zebraPrinterKey(item) === selection);
  const settings = printer ? { printer, dpi, autoPrint } : null;

  useEffect(() => {
    let active = true;
    renderEquipmentLabel(example, dpi)
      .then(({ canvas }) => {
        if (!active) return;
        setPreview(canvas.toDataURL('image/png'));
        setPreviewError(false);
      })
      .catch(() => {
        if (active) setPreviewError(true);
      });
    return () => {
      active = false;
    };
  }, [dpi]);

  async function search() {
    setWorking('search');
    setNotice('');
    setError('');
    try {
      const devices = await discoverZebras();
      if (devices.length === 0) {
        setError(
          'Browser Print está disponible. Agrega la impresora de red en Settings → Added Devices y vuelve a buscar.',
        );
        return;
      }
      setPrinters(devices);
      setSelection((current) => {
        if (devices.some((item) => zebraPrinterKey(item) === current)) return current;
        return devices.length === 1 ? zebraPrinterKey(devices[0]!) : '';
      });
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setWorking(null);
    }
  }

  async function testLabel() {
    if (!settings || working) return;
    setWorking('test');
    setNotice('');
    setError('');
    try {
      await sendZebraLabel(settings, example);
      setNotice('Etiqueta de prueba enviada a ' + settings.printer.name + '.');
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setWorking(null);
    }
  }

  return (
    <RecordDialog
      title="Impresión Zebra"
      subtitle="Etiqueta de inventario · 1.6 × 1.2 pulgadas"
      onClose={onClose}
      busy={working !== null}
    >
      <form
        className="record-body zebra-settings"
        onSubmit={(event) => {
          event.preventDefault();
          if (!settings || working) return;
          try {
            saveZebraSettings(settings);
            onClose();
          } catch {
            setError('El navegador no pudo guardar la configuración de impresión.');
          }
        }}
      >
        <div className="message zebra-install-note" role="note">
          <strong>Instala Zebra Browser Print antes de buscar impresoras.</strong>
          <p>
            Déjalo abierto en esta computadora.{' '}
            <a
              className="text-button"
              href="https://www.zebra.com/la/es/support-downloads/software/printer-software/browser-print.html"
              target="_blank"
              rel="noopener noreferrer"
            >
              Descargar desde Zebra
            </a>
          </p>
        </div>
        <figure className="zebra-preview">
          {previewError ? (
            <p role="alert">No se pudo cargar la vista previa.</p>
          ) : preview ? (
            <img
              src={preview}
              alt="Etiqueta de muestra con logo Grammer, QR, responsable, área, serie y modelo"
            />
          ) : (
            <p role="status">Preparando vista previa…</p>
          )}
          <figcaption>Vista previa con datos de ejemplo</figcaption>
        </figure>
        <div className="field">
          <label htmlFor="zebra-printer">Impresora</label>
          <div className="zebra-printer-row">
            <select
              id="zebra-printer"
              className="form-input"
              value={selection}
              disabled={working !== null || printers.length === 0}
              onChange={(event) => setSelection(event.target.value)}
            >
              <option value="">Selecciona una Zebra</option>
              {printers.map((item) => (
                <option key={zebraPrinterKey(item)} value={zebraPrinterKey(item)}>
                  {item.name} · {item.connection}
                </option>
              ))}
            </select>
            <button
              className="secondary-button"
              type="button"
              onClick={() => void search()}
              disabled={working !== null}
            >
              <RefreshCw size={15} />
              {working === 'search' ? 'Buscando…' : 'Buscar impresoras'}
            </button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="zebra-dpi">Resolución del cabezal</label>
          <select
            id="zebra-dpi"
            className="form-input"
            value={dpi}
            disabled={working !== null}
            onChange={(event) => setDpi(labelDpis.find((item) => String(item) === event.target.value) ?? 203)}
          >
            {labelDpis.map((item) => (
              <option key={item} value={item}>
                {item} dpi
              </option>
            ))}
          </select>
        </div>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={autoPrint}
            disabled={working !== null}
            onChange={(event) => setAutoPrint(event.target.checked)}
          />
          Imprimir una etiqueta al registrar o actualizar un equipo
        </label>
        <p className="field-hint">
          La selección se guarda en este navegador. El QR contiene el ID del equipo.
        </p>
        {error && (
          <div className="message error" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="message success" role="status">
            {notice}
          </div>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={!settings || working !== null}
            onClick={() => void testLabel()}
          >
            <Printer size={16} />
            {working === 'test' ? 'Enviando…' : 'Imprimir prueba'}
          </button>
          <button type="submit" className="primary-button" disabled={!settings || working !== null}>
            Guardar configuración
          </button>
        </div>
      </form>
    </RecordDialog>
  );
}
