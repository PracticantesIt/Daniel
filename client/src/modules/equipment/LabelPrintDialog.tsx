import { useState } from 'react';
import type { FormEvent } from 'react';
import { Printer } from 'lucide-react';
import { RecordDialog } from '../../shared/RecordsUI';
import { accountLabelFields, equipmentLabel } from '../../shared/equipmentLabel';
import type { AccountLabel, ZebraLabel } from '../../shared/equipmentLabel';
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
  const [format, setFormat] = useState<ZebraLabel['kind']>(record.type === 'TELEFONO' ? 'account' : 'inventory');
  const [fields, setFields] = useState<AccountLabel>({
    kind: 'account',
    line: record.line ?? '',
    serial: record.serial ?? '',
    account: '',
    password: '',
  });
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
        : { ...fields, line: fields.line.trim(), serial: fields.serial.trim(), account: fields.account.trim() };
      await sendZebraLabel(settings, label);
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
              const next = event.target.value === 'account' ? 'account' : 'inventory';
              setFormat(next);
              setError('');
              if (next === 'inventory') setFields((current) => ({ ...current, account: '', password: '' }));
            }}
          >
            <option value="inventory">Inventario</option>
            <option value="account">Cuenta de usuario</option>
          </select>
        </div>
        {format === 'account' && (
          <>
            <div className="form-grid">
              {accountLabelFields.map(({ key, title }) => (
                <div className="field" key={key}>
                  <label htmlFor={'print-label-' + key}>{title}</label>
                  <input
                    className="form-input"
                    id={'print-label-' + key}
                    type={key === 'password' ? 'password' : key === 'line' ? 'tel' : 'text'}
                    value={fields[key]}
                    onChange={(event) => setFields({ ...fields, [key]: event.target.value })}
                    autoComplete={key === 'password' ? 'new-password' : 'off'}
                    autoCapitalize="none"
                    spellCheck={false}
                    disabled={busy}
                    required
                  />
                </div>
              ))}
            </div>
            <p className="field-hint">
              Los cuatro datos aparecen en la etiqueta y en el QR. La cuenta y la contraseña se capturan para esta impresión.
            </p>
          </>
        )}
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
