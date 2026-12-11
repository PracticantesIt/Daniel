import { useState } from 'react';
import type { FormEvent } from 'react';
import { Download, ImageIcon, Printer } from 'lucide-react';
import { EmptyState, RecordDialog, useResource } from '../../shared/RecordsUI';
import { parseEquipment } from '../../shared/records';
import { equipmentFolio } from '../../shared/inventoryDatabase';
import { errorMessage, nullableText, object } from '../../shared/types';
import type { EntityId } from '../../shared/types';
import { readZebraSettings, sendZebraImage } from '../../shared/zebraPrint';
import { LabelSettingsDialog } from './LabelSettingsDialog';

function parseDelivery(value: unknown) {
  const row = object(value);
  return {equipment:parseEquipment(row.equipment),deliveredBy:nullableText(row.deliveredBy),
    receivedBy:nullableText(row.receivedBy),area:nullableText(row.area)};
}

export function DeliveryLabelDialog({ equipmentId, assignmentId, onClose, onExpired }: {
  equipmentId: EntityId; assignmentId?: EntityId; onClose: () => void; onExpired: () => void;
}) {
  const query = assignmentId ? '?assignmentId=' + assignmentId : '';
  const delivery = useResource('/equipment/' + equipmentId + '/delivery-label' + query,parseDelivery,onExpired);
  const [preview, setPreview] = useState('');
  const [working, setWorking] = useState<'preview'|'download'|'print'|null>(null);
  const [configuring, setConfiguring] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const busy = working !== null;
  const id = equipmentFolio(equipmentId);
  const equipment = delivery.data?.equipment;
  const imei = equipment?.imeis.map(({value}) => value).join(' / ') ?? '';
  const manualImei = equipment?.type === 'TELEFONO' && !imei;

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const button = (event.nativeEvent as SubmitEvent).submitter;
    const action = button instanceof HTMLButtonElement && (button.value==='download' || button.value==='print')
      ? button.value : 'preview';
    const settings = action==='print' ? readZebraSettings() : null;
    setNotice('');
    setError('');
    if (action==='print' && !settings) { setConfiguring(true); return; }
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    const serial = value('serial');
    setWorking(action);
    try {
      if (!/^[\x21-\x7E]{1,100}$/.test(serial) || /^(?:NA|N\/A|NULL)$/i.test(serial)) {
        throw new Error('Escribe el número de serie real del equipo, sin espacios.');
      }
      const deliveredBy = value('deliveredBy'), receivedBy = value('receivedBy'), area = value('area'), name = value('name');
      if (!deliveredBy || !receivedBy || !area || !name) throw new Error('Completa el equipo, las personas y el área.');
      const labelImei = imei || value('imei');
      if (manualImei && !/^\d{15}$/.test(labelImei)) throw new Error('Captura los 15 dígitos del IMEI.');
      const { renderDeliveryLabel } = await import('../../shared/deliveryLabel');
      const canvas = await renderDeliveryLabel({ id,serial,imei:labelImei,name,deliveredBy,receivedBy,area,
        password:String(form.get('password') ?? '') });
      const image = canvas.toDataURL('image/png');
      setPreview(image);
      if (settings) {
        await sendZebraImage(settings,canvas);
        setNotice('Etiqueta enviada a '+settings.printer.name+'.');
      } else if (action==='download') {
        const link = document.createElement('a');
        link.href = image;
        link.download = 'etiqueta-entrega-'+id+'.png';
        document.body.append(link);
        link.click();
        link.remove();
      }
    } catch (failure: unknown) { setError(errorMessage(failure)); }
    finally { setWorking(null); }
  }

  return <><RecordDialog title="Etiqueta digital de entrega" subtitle={equipment ? equipment.model + ' · ID ' + id : 'ID ' + id}
    onClose={onClose} busy={busy} wide>
    {delivery.loading ? <EmptyState loading /> : delivery.error ? <p className="message error" role="alert">{delivery.error}
      <button type="button" className="text-button" onClick={delivery.reload}>Reintentar</button></p> : equipment &&
    <form onSubmit={(event) => void prepare(event)} autoComplete="off"
      onChange={() => { setPreview(''); setNotice(''); setError(''); }}>
      <fieldset className="form-grid" disabled={busy}>
        <label className="field"><span>Nombre del equipo</span>
          <input className="form-input" name="name" defaultValue={equipment.hostname || equipment.model} maxLength={150} required />
        </label>
        <label className="field"><span>IMEI</span>
          {manualImei ? <input className="form-input" name="imei" inputMode="numeric" pattern="[0-9]{15}" maxLength={15} required />
            : <input className="form-input" value={imei || 'No aplica'} readOnly />}
        </label>
        <label className="field"><span>Entregado por</span>
          <input className="form-input" name="deliveredBy" autoComplete="off"
            defaultValue={delivery.data?.deliveredBy ?? ''}
            maxLength={180} required />
        </label>
        <label className="field"><span>Recibido por</span>
          <input className="form-input" name="receivedBy" defaultValue={delivery.data?.receivedBy ?? ''} maxLength={180} required />
        </label>
        <label className="field"><span>Área</span>
          <input className="form-input" name="area" defaultValue={delivery.data?.area ?? equipment.area ?? ''} maxLength={120} required />
        </label>
        <label className="field"><span>Número de serie para el QR</span>
          <input className="form-input" name="serial" defaultValue={equipment.serial ?? ''} readOnly={!!equipment.serial}
            maxLength={100} required />
        </label>
        <label className="field form-span"><span>Contraseña de desbloqueo</span>
          <input className="form-input" name="password" type="password" autoComplete="new-password" maxLength={64} />
          <small className="field-hint">Se muestra en la etiqueta. El QR contiene el número de serie.</small>
        </label>
      </fieldset>
      {error && <p className="message error" role="alert">{error}</p>}
      {notice && <p className="message success" role="status">{notice}</p>}
      {preview && <figure className="delivery-label-preview">
        <img src={preview} alt={'Etiqueta de entrega del equipo ' + id + ' con código QR de serie'} />
      </figure>}
      <div className="dialog-actions">
        <button type="submit" value="preview" className="secondary-button" disabled={busy}>
          <ImageIcon size={16} aria-hidden="true" /> {working==='preview' ? 'Preparando…' : 'Ver etiqueta'}
        </button>
        <button type="submit" value="download" className="primary-button" disabled={busy}>
          <Download size={16} aria-hidden="true" /> {working==='download' ? 'Preparando…' : 'Descargar etiqueta digital'}
        </button>
        <button type="submit" value="print" className="secondary-button" disabled={busy}>
          <Printer size={16} aria-hidden="true" /> {working==='print' ? 'Enviando…' : 'Imprimir en Zebra'}
        </button>
      </div>
    </form>}
  </RecordDialog>
  {configuring && <LabelSettingsDialog onClose={() => setConfiguring(false)} />}
  </>;
}
