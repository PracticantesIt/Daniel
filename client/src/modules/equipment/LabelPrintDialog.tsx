import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Printer } from 'lucide-react';
import { RecordDialog } from '../../shared/RecordsUI';
import { lineLabelFields, equipmentLabel } from '../../shared/equipmentLabel';
import type { LineLabel, ZebraLabel } from '../../shared/equipmentLabel';
import type { EquipmentRecord } from '../../shared/records';
import { errorMessage } from '../../shared/types';
import { sendZebraLabel } from '../../shared/zebraPrint';
import type { ZebraSettings } from '../../shared/zebraPrint';

export function LabelPrintDialog({
  record,
  settings,
  onPrinted,
  onClose,
}: {
  record: EquipmentRecord;
  settings: ZebraSettings;
  onPrinted: () => void;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<ZebraLabel['kind']>(record.type === 'TELEFONO' ? 'line' : 'inventory');
  const [fields, setFields] = useState<LineLabel>({
    kind: 'line',
    id: record.id,
    line: record.line ?? '',
    serial: record.serial ?? '',
  });
  const usernameInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function print(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const label = format === 'inventory'
        ? equipmentLabel(record)
        : fields;
      const unlock = {
        username: usernameInput.current?.value ?? '',
        password: passwordInput.current?.value ?? '',
      };
      await sendZebraLabel(settings, unlock.username || unlock.password ? { ...label, unlock } : label);
      if (usernameInput.current) usernameInput.current.value = '';
      if (passwordInput.current) passwordInput.current.value = '';
      onPrinted();
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <RecordDialog
      title="Imprimir etiqueta"
      subtitle={settings.printer.name + ' · Equipo ' + record.id}
      onClose={onClose}
      busy={busy}
    >
      <form className="record-body" onSubmit={print} autoComplete="off">
        <div className="field">
          <label htmlFor="print-label-format">Tipo de etiqueta</label>
          <select
            className="form-input"
            id="print-label-format"
            value={format}
            disabled={busy}
            onChange={(event) => {
              const next = event.target.value === 'line' ? 'line' : 'inventory';
              setFormat(next);
              setError('');
            }}
          >
            <option value="inventory">Inventario</option>
            <option value="line">Línea y equipo</option>
          </select>
        </div>
        {format === 'line' && (
          <>
            <div className="form-grid">
              {lineLabelFields.map(({ key, title, maxLength }) => (
                <div className="field" key={key}>
                  <label htmlFor={'print-label-' + key}>{title}</label>
                  <input
                    className="form-input"
                    id={'print-label-' + key}
                    type={key === 'line' ? 'tel' : 'text'}
                    maxLength={maxLength}
                    value={fields[key]}
                    onChange={(event) => setFields({ ...fields, [key]: event.target.value })}
                    autoCapitalize="none"
                    spellCheck={false}
                    disabled={busy}
                  />
                </div>
              ))}
            </div>
          </>
        )}
        <fieldset className="form-grid" disabled={busy}>
          <legend className="form-section-title">Desbloqueo en el QR (opcional)</legend>
          <div className="field">
            <label htmlFor="print-label-account">Usuario de desbloqueo</label>
            <input
              ref={usernameInput}
              id="print-label-account"
              className="form-input"
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="print-label-qr-hint"
            />
          </div>
          <div className="field">
            <label htmlFor="print-label-password">Contraseña de desbloqueo</label>
            <input
              ref={passwordInput}
              id="print-label-password"
              className="form-input"
              type="password"
              autoComplete="new-password"
              aria-describedby="print-label-qr-hint"
            />
          </div>
        </fieldset>
        <p className="field-hint" id="print-label-qr-hint">
          Al escanear el QR se abre una página con el Id del equipo y los datos de desbloqueo que agregues.
          Quien tenga la etiqueta podrá leerlos.
        </p>
        {error && <div className="message error" role="alert">{error}</div>}
        <div className="dialog-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary-button" disabled={busy}>
            <Printer size={16} />
            {busy ? 'Enviando…' : 'Enviar a Zebra'}
          </button>
        </div>
      </form>
    </RecordDialog>
  );
}
