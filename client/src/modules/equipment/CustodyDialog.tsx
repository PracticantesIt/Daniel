import { useState } from 'react';
import type { FormEvent } from 'react';
import { Download, FileText, Printer } from 'lucide-react';
import { ApiError, downloadDocx } from '../../shared/api';
import { RecordDialog, useResource } from '../../shared/RecordsUI';
import { mexicoToday, parseCustodyList, parsePrices, peso } from '../../shared/custody';
import { openPdfWindow } from '../../shared/pdf';
import { SignedCustodySection } from '../assets/AssetAuditViews';
import { errorMessage } from '../../shared/types';
import type { CatalogModel, Session } from '../../shared/types';
import type { EquipmentRecord } from '../../shared/records';

export function CustodyDialog({
  record,
  models,
  session,
  onClose,
  onExpired,
}: {
  record: EquipmentRecord;
  models: CatalogModel[];
  session: Session;
  onClose: () => void;
  onExpired: () => void;
}) {
  const prices = useResource('/prices?modelId=' + record.modelId, parsePrices, onExpired);
  const previous = useResource('/equipment/' + record.id + '/custody', parseCustodyList, onExpired);
  const [date, setDate] = useState(mexicoToday);
  const [model, setModel] = useState(record.model);
  const [priceId, setPriceId] = useState('manual');
  const [manual, setManual] = useState('');
  const [savePrice, setSavePrice] = useState(false);
  const [label, setLabel] = useState('');
  const [assignmentId, setAssignmentId] = useState<string>(
    record.responsibles?.length === 1 ? record.responsibles[0]!.assignmentId : '',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const currency = record.type === 'TELEFONO' ? 'MXN' : 'USD';
  const availablePrices = prices.data?.filter((p) => p.currency === currency) ?? [];
  const selected = availablePrices.find((p) => p.id === priceId);
  const amount = priceId === 'manual' ? manual : (selected?.amount ?? '');
  async function download(endpoint: string, body?: object, format: 'pdf' | 'word' | 'print' = 'pdf') {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    let tab: Window | undefined;
    try {
      if (format === 'print') tab = openPdfWindow();
      if (format === 'word')
        await downloadDocx(endpoint, body ? { method: 'POST', body, csrf: session.csrfToken } : {});
      else {
        const { downloadCustodyPdf } = await import('../../shared/pdf');
        await downloadCustodyPdf(
          body ? endpoint : endpoint + '/pdf-data',
          session.csrfToken,
          body,
          record.type,
          tab,
        );
      }
      setNotice(format === 'print' ? 'Resguardo abierto para imprimir.' : format === 'pdf' ? 'Resguardo descargado en PDF.' : 'Resguardo descargado en Word.');
    } catch (failure: unknown) {
      tab?.close();
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally {
      if (body) {
        previous.reload();
        prices.reload();
      }
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const format = submitter instanceof HTMLButtonElement && submitter.value === 'word' ? 'word' : 'pdf';
    void download(
      '/equipment/' + record.id + '/custody',
      {
        date,
        model: model.trim(),
        amount,
        priceId: priceId === 'manual' ? null : priceId,
        savePrice: priceId === 'manual' && savePrice,
        priceLabel: priceId === 'manual' && savePrice ? label.trim() : null,
        version: record.version,
        ...(assignmentId ? { assignmentId } : {}),
      },
      format,
    );
  }
  return (
    <RecordDialog
      title="Hoja de resguardo"
      subtitle={record.model + (record.serial ? ' · Serie ' + record.serial : '')}
      busy={busy}
      onClose={onClose}
      wide
    >
      <form onSubmit={submit}>
        <div className="custody-template-note">
          <FileText size={20} />
          <p>
            {record.type === 'TELEFONO'
              ? 'La firma usa el nombre y el área del responsable. La fecha, el precio y el modelo se completan aquí.'
              : 'Se utiliza tu formato de resguardo de cómputo con el modelo y los datos registrados del equipo seleccionado. Los campos sin datos quedan en blanco.'}
          </p>
        </div>
        {(record.responsibles?.length ?? 0) > 1 && (
          <label className="field">
            <span>Persona que recibe el resguardo</span>
            <select className="form-input" value={assignmentId} onChange={(event) => setAssignmentId(event.target.value)} required>
              <option value="">Selecciona una persona</option>
              {record.responsibles?.map((person) => (
                <option key={person.assignmentId} value={person.assignmentId}>{person.name}</option>
              ))}
            </select>
          </label>
        )}
        <p className="field-hint">
          {'Responsable · ' +
            ((record.responsibles?.length ?? 0) > 1
              ? record.responsibles?.find((person) => person.assignmentId === assignmentId)?.name ?? 'Selecciona una persona'
              : record.responsible || 'Sin asignar') +
            (record.type === 'LAPTOP' || record.type === 'PC'
              ? ' · Serie ' + (record.serial || 'Sin registrar')
              : '')}
        </p>
        {record.responsible && record.area && record.area !== 'Sin área registrada' && (
          <p className="field-hint">Área en la firma · {record.area}</p>
        )}
        <fieldset disabled={busy} className="form-grid">
          <div className="field">
            <label htmlFor="custody-date">Fecha</label>
            <input
              className="form-input"
              id="custody-date"
              type="date"
              min="2000-01-01"
              max="2099-12-31"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="custody-price">Precio guardado</label>
            <select
              className="form-input"
              id="custody-price"
              value={priceId}
              onChange={(e) => setPriceId(e.target.value)}
              disabled={prices.loading}
            >
              <option value="manual">Introducir precio manual</option>
              {availablePrices.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label + ' · ' + peso(p.amount, p.currency)}
                </option>
              ))}
            </select>
            <p className="field-hint">
              {'Precios en ' +
                currency +
                ' del modelo de este equipo. También puedes agregarlos en Configuraciones → Precios.'}
              {!prices.loading &&
                availablePrices.length === 0 &&
                ' Aún no hay precios guardados; escribe uno manual y guárdalo si deseas reutilizarlo.'}
            </p>
          </div>
          <div className="field form-span">
            <label htmlFor="custody-model">Modelo en el documento</label>
            <input
              className="form-input"
              id="custody-model"
              list="custody-models"
              maxLength={150}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              required
            />
            <datalist id="custody-models">
              {models
                .filter((m) => m.type === record.type && m.active)
                .map((m) => (
                  <option key={m.id} value={m.name} />
                ))}
            </datalist>
            <p className="field-hint">
              Puedes completar color y capacidad. Este texto no modifica el equipo del inventario.
            </p>
          </div>
          <div className="field">
            <label htmlFor="custody-amount">{'Precio (' + currency + ')'}</label>
            <input
              className="form-input"
              id="custody-amount"
              type="number"
              min="0"
              max="9999999999.99"
              step="0.01"
              value={amount}
              onChange={(e) => setManual(e.target.value)}
              readOnly={priceId !== 'manual'}
              required
            />
            <p className="field-hint">
              El mismo importe se aplica en las dos partes del resguardo. La moneda se conserva según el
              formato; no se realiza conversión.
            </p>
          </div>
          {priceId === 'manual' && (
            <div className="field custody-save-price">
              <label className="checkbox-field">
                <input type="checkbox" checked={savePrice} onChange={(e) => setSavePrice(e.target.checked)} />
                Guardar este precio para próximos resguardos
              </label>
              {savePrice && (
                <>
                  <label htmlFor="custody-label">Etiqueta del precio</label>
                  <input
                    className="form-input"
                    id="custody-label"
                    placeholder="Ej. Precio de reposición 2026"
                    value={label}
                    maxLength={100}
                    onChange={(e) => setLabel(e.target.value)}
                    required
                  />
                </>
              )}
            </div>
          )}
        </fieldset>
        {prices.error && (
          <div className="message error" role="alert">
            {prices.error}{' '}
            <button type="button" className="text-button" onClick={prices.reload}>
              Recargar precios
            </button>
          </div>
        )}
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
          <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>
            Cerrar
          </button>
          <button className="primary-button" disabled={busy || (priceId !== 'manual' && !selected)}>
            <Download size={16} />
            {busy ? 'Preparando…' : 'Generar y descargar PDF'}
          </button>
          <button
            type="submit"
            name="format"
            value="word"
            className="secondary-button"
            disabled={busy || (priceId !== 'manual' && !selected)}
          >
            Descargar Word
          </button>
        </div>
      </form>
      <section className="custody-previous">
        <h3>Resguardos generados</h3>
        <p>Las últimas 30 copias conservan los datos y precios de su fecha de generación.</p>
        {previous.error ? (
          <p className="message error" role="alert">
            {previous.error}
          </p>
        ) : previous.loading ? (
          <p role="status">Cargando documentos…</p>
        ) : !previous.data?.length ? (
          <p>Aún no se ha generado un resguardo para este equipo.</p>
        ) : (
          <ul>
            {previous.data.map((item) => (
              <li key={item.id}>
                <span>
                  <strong>{item.date + ' · ' + peso(item.amount, item.currency)}</strong>
                  <small>{item.model}</small>
                </span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => void download('/custody/' + item.id)}
                  disabled={busy}
                >
                  <Download size={15} />
                  PDF
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => void download('/custody/' + item.id, undefined, 'word')}
                  disabled={busy}
                >
                  <Download size={15} />
                  Word
                </button>
                <button type="button" className="text-button" onClick={() => void download('/custody/' + item.id, undefined, 'print')} disabled={busy}>
                  <Printer size={15} /> Imprimir
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="record-body">
        <SignedCustodySection equipment={record.id} session={session} onExpired={onExpired} />
      </div>
    </RecordDialog>
  );
}
