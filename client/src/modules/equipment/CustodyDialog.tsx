import { useState } from 'react';
import type { FormEvent } from 'react';
import { Download, FileText, Send } from 'lucide-react';
import { ApiError, downloadDocx } from '../../shared/api';
import { RecordDialog, useResource } from '../../shared/RecordsUI';
import { mexicoToday, parsePrices, peso } from '../../shared/custody';
import { SignedCustodySection } from '../assets/SignedCustodySection';
import { CustodyLinksDialog } from '../assets/CustodyLinksDialog';
import { errorMessage } from '../../shared/types';
import type { CatalogModel, EntityId, Session } from '../../shared/types';
import { equipmentFolio } from '../../shared/inventoryDatabase';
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
  const [archiveRevision, setArchiveRevision] = useState(0);
  const [document, setDocument] = useState<EntityId | null>(null);
  const [digital, setDigital] = useState<EntityId | null>(null);
  const [date, setDate] = useState(mexicoToday);
  const [model, setModel] = useState(record.model);
  const [priceId, setPriceId] = useState('manual');
  const [manual, setManual] = useState('');
  const [savePrice, setSavePrice] = useState(false);
  const [label, setLabel] = useState('');
  const people = record.responsibles ?? [];
  const shared = people.length > 1;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const currency = record.type === 'TELEFONO' ? 'MXN' : 'USD';
  const availablePrices = prices.data?.filter((p) => p.currency === currency) ?? [];
  const selected = availablePrices.find((p) => p.id === priceId);
  const amount = priceId === 'manual' ? manual : (selected?.amount ?? '');
  async function generate(endpoint: string, body: object, format: 'pdf' | 'word' | 'digital') {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (format === 'word')
        await downloadDocx(endpoint, { method: 'POST', body, csrf: session.csrfToken });
      else {
        const { downloadCustodyPdf } = await import('../../shared/pdf');
        const id = await downloadCustodyPdf(endpoint,session.csrfToken,body,record.type,format==='digital' ? 'archive' : undefined);
        if (format==='digital') setDigital(id);
        else setDocument(id);
      }
      setNotice(format==='digital' ? 'Resguardo guardado para firma por correo.' : 'Resguardo descargado.');
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally {
      setArchiveRevision((current) => current + 1);
      prices.reload();
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const choice = submitter instanceof HTMLButtonElement ? submitter.value : '';
    const format = choice==='word' || choice==='digital' ? choice : 'pdf';
    if (format==='digital' && !people.length) return;
    void generate(
      '/equipment/' + record.id + '/custody',
      {
        date,
        model: model.trim(),
        amount,
        priceId: priceId === 'manual' ? null : priceId,
        savePrice: priceId === 'manual' && savePrice,
        priceLabel: priceId === 'manual' && savePrice ? label.trim() : null,
        version: record.version,
        ...(shared ? { shared: true } : people[0] ? { assignmentId: people[0].assignmentId } : {}),
      },
      format,
    );
  }
  return (
    <><RecordDialog
      title="Hoja de resguardo"
      subtitle={record.model + ' · ID ' + equipmentFolio(record.id) + (record.serial ? ' · Serie ' + record.serial : '')}
      busy={busy}
      onClose={onClose}
      wide
    >
      <form onSubmit={submit}>
        <div className="custody-template-note">
          <FileText size={20} />
          <p>
            {shared ? 'Se generará un solo resguardo con el espacio de firma de cada responsable vigente.'
              : record.type === 'TELEFONO'
              ? 'La firma usa el nombre y el área del responsable. La fecha, el precio y el modelo se completan aquí.'
              : 'Se utiliza tu formato de resguardo de cómputo con el modelo y los datos registrados del equipo seleccionado. Los campos sin datos quedan en blanco.'}
          </p>
        </div>
        <p className="field-hint">
          {(shared ? 'Responsables · ' : 'Responsable · ') +
            (shared ? people.map((person) => person.name).join(', ') : record.responsible || 'Sin asignar') +
            (record.type === 'LAPTOP' || record.type === 'PC'
              ? ' · Serie ' + (record.serial || 'Sin registrar')
              : '')}
        </p>
        {!shared && record.responsible && record.area && record.area !== 'Sin área registrada' && (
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
        {!people.length && <p className="field-hint">Asigna el equipo a un responsable para generar un resguardo para firma por correo.</p>}
        <div className="dialog-actions">
          <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>
            Cerrar
          </button>
          <button className="primary-button" disabled={busy || (priceId !== 'manual' && !selected)}>
            <Download size={16} />
            {busy ? 'Preparando…' : 'Generar y descargar PDF'}
          </button>
          <button type="submit" name="format" value="digital" className="secondary-button"
            disabled={busy || !people.length || (priceId !== 'manual' && !selected)}>
            <Send size={16} aria-hidden="true" /> Generar resguardo digital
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
      <div className="record-body">
        <SignedCustodySection equipment={record.id} session={session} onExpired={onExpired} revision={archiveRevision} focused={document} />
      </div>
    </RecordDialog>
    {digital && <CustodyLinksDialog id={digital} session={session} onExpired={onExpired}
      onClose={() => { setDigital(null); setArchiveRevision((current) => current + 1); }} />}
    </>
  );
}
