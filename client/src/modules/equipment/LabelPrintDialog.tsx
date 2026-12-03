import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Printer } from 'lucide-react';
import { RecordDialog } from '../../shared/RecordsUI';
import { lineLabelFields, equipmentLabel, renderEquipmentLabel } from '../../shared/equipmentLabel';
import type { LineLabel, ZebraLabel } from '../../shared/equipmentLabel';
import type { EquipmentRecord } from '../../shared/records';
import { errorMessage } from '../../shared/types';
import { sendZebraLabel } from '../../shared/zebraPrint';
import type { ZebraSettings } from '../../shared/zebraPrint';
import { displayPhoneNumber } from '../../shared/phoneNumber';

export function LabelPrintDialog({
  record,
  settings,
  onPrinted,
  onRegister,
  onClose,
}: {
  record: EquipmentRecord;
  settings: ZebraSettings;
  onPrinted: () => void;
  onRegister?: (label: { kind: ZebraLabel['kind']; responsibleId: string | null; line: string | null; serial: string | null }) => Promise<unknown>;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<ZebraLabel['kind']>('inventory');
  const [personId, setPersonId] = useState<string>(
    record.responsibles?.length === 1 ? record.responsibles[0]!.id : '',
  );
  const [fields, setFields] = useState<LineLabel>(() => {
    const label = equipmentLabel(record);
    return {
      kind: 'line', id: label.id, responsible: label.responsible, area: label.area, model: label.model,
      line: displayPhoneNumber(record.line ?? ''), serial: record.serial ?? '',
    };
  });
  const usernameInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [previewRevision, setPreviewRevision] = useState(0);
  const shared = (record.responsibles?.length ?? 0) > 1;
  const personName = shared
    ? record.responsibles?.find((person) => person.id === personId)?.name ?? 'Selecciona una persona'
    : equipmentLabel(record).responsible;

  function refreshPreview() {
    setPreview('');
    setPreviewError('');
    setError('');
    setPreviewRevision((value) => value + 1);
  }

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      const label = { ...(format === 'inventory' ? equipmentLabel(record) : fields), responsible: personName };
      const username = usernameInput.current?.value ?? '';
      const password = passwordInput.current?.value ?? '';
      const previewLabel = username && password ? { ...label, unlock: { username, password } } : label;
      renderEquipmentLabel(previewLabel, settings.dpi)
        .then(({ canvas }) => {
          if (active) setPreview(canvas.toDataURL('image/png'));
        })
        .catch((failure: unknown) => {
          if (active) setPreviewError(errorMessage(failure));
        });
    }, 200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [record, format, fields, settings.dpi, previewRevision, personName]);

  async function print(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const label = { ...(format === 'inventory' ? equipmentLabel(record) : fields), responsible: personName };
      const unlock = {
        username: usernameInput.current?.value ?? '',
        password: passwordInput.current?.value ?? '',
      };
      await sendZebraLabel(settings, unlock.username || unlock.password ? { ...label, unlock } : label);
      if (usernameInput.current) usernameInput.current.value = '';
      if (passwordInput.current) passwordInput.current.value = '';
      try {
        await onRegister?.({ kind:label.kind,responsibleId:personId || null,
          line:label.kind === 'line' ? label.line.trim() || null : null,
          serial:label.kind === 'line' ? label.serial.trim() || null : null });
      } catch {
        setError('La etiqueta se envió a la Zebra, pero el servidor no pudo registrar el envío.');
        return;
      }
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
      subtitle={settings.printer.name + ' · ' + record.model}
      onClose={onClose}
      busy={busy}
    >
      <form className="record-body" onSubmit={print} autoComplete="off">
        {shared && (
          <label className="field">
            <span>Persona para la etiqueta</span>
            <select className="form-input" value={personId} onChange={(event) => setPersonId(event.target.value)}
              disabled={busy} required>
              <option value="">Selecciona una persona</option>
              {record.responsibles?.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
            </select>
          </label>
        )}
        <figure className="zebra-preview">
          {previewError ? (
            <p role="alert">{previewError}</p>
          ) : preview ? (
            <img src={preview} alt="Vista previa de la etiqueta del equipo" />
          ) : (
            <p role="status">Preparando vista previa…</p>
          )}
          <figcaption>Vista previa de la etiqueta</figcaption>
        </figure>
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
              refreshPreview();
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
                    onChange={(event) => {
                      const value = event.target.value;
                      setFields({ ...fields, [key]: key === 'line' ? displayPhoneNumber(value) : value });
                      refreshPreview();
                    }}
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
              onChange={refreshPreview}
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
              onChange={refreshPreview}
            />
          </div>
        </fieldset>
        <p className="field-hint" id="print-label-qr-hint">
          Al escanear el QR se abre una página con los datos de desbloqueo que agregues.
          Quien tenga la etiqueta podrá leerlos.
        </p>
        {error && error !== previewError && <div className="message error" role="alert">{error}</div>}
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
