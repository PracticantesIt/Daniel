import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Copy, Download, Link2, RefreshCw } from 'lucide-react';
import { ApiError } from '../../shared/api';
import { formatDate } from '../../shared/records';
import { useResource } from '../../shared/RecordsUI';
import { errorMessage } from '../../shared/types';
import type { EntityId } from '../../shared/types';
import { parseReturnSignature, returnSignaturePath } from './returnSignature';
import type { IssuedReturnSignature, ReturnSignature } from './returnSignature';

export function ReturnSignaturePanel({ assignment, issued, busy, onGenerate, onExpired }: {
  assignment: EntityId;
  issued: IssuedReturnSignature | null;
  busy: boolean;
  onGenerate?: () => void;
  onExpired: () => void;
}) {
  const result = useResource(returnSignaturePath(assignment),parseReturnSignature,onExpired);
  const { data:signature, reload } = result;
  const [notice,setNotice] = useState('');
  const [error,setError] = useState('');
  const [downloading,setDownloading] = useState(false);
  const link = useRef<HTMLInputElement>(null);
  const confirmedAt = signature?.confirmedAt;
  const pending = !!signature && !signature.expired && !confirmedAt;
  const issuedUrl = issued?.url;
  useEffect(() => {
    if (issuedUrl) reload();
  },[issuedUrl,reload]);
  useEffect(() => {
    if (!pending) return;
    const update = () => { if (document.visibilityState==='visible') reload(); };
    window.addEventListener('focus',update);
    const timer = window.setInterval(update,20000);
    return () => { window.removeEventListener('focus',update); window.clearInterval(timer); };
  },[pending,reload]);
  const canShare = issued && !confirmedAt && !signature?.expired
    && (result.loading || (signature?.id === issued.id && signature.expiresAt === issued.expiresAt));

  async function copy() {
    if (!issued) return;
    try { await navigator.clipboard.writeText(issued.url); setNotice('Enlace copiado.'); }
    catch { link.current?.select(); setNotice('El enlace está seleccionado para copiarlo.'); }
  }

  async function download(record: ReturnSignature) {
    if (downloading) return;
    setDownloading(true);
    setError('');
    try {
      const { downloadReturnConfirmation } = await import('./custodyConfirmationPdf');
      await downloadReturnConfirmation(record);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status===401) onExpired();
      else setError(errorMessage(failure));
    } finally { setDownloading(false); }
  }

  if (!onGenerate && !signature && !issued && !result.error) return null;

  return <section className="return-signature-panel" aria-label="Firma por enlace">
    <div className="registry-section-heading">
      <h3>Firma por enlace</h3>
      <div className="registry-actions">
        {onGenerate && !confirmedAt && <button type="button" className="secondary-button return-signature-button"
          onClick={() => { setNotice(''); setError(''); onGenerate(); }} disabled={busy || result.loading}>
          <Link2 size={16} aria-hidden="true" /> {signature ? 'Generar enlace nuevo' : 'Generar enlace para firma'}
        </button>}
        {pending && <button type="button" className="secondary-button" disabled={busy || result.loading} onClick={reload}>
          <RefreshCw size={15} aria-hidden="true" /> Actualizar firma
        </button>}
        {signature && confirmedAt && <button type="button" className="secondary-button return-signature-button"
          disabled={downloading || busy} onClick={() => void download(signature)}>
          <Download size={16} aria-hidden="true" /> {downloading ? 'Preparando…' : 'Descargar acta con constancia'}
        </button>}
      </div>
    </div>
    {signature && <p className={confirmedAt ? 'message success' : 'field-hint'} role={confirmedAt ? 'status' : undefined}>
      {confirmedAt ? <><CheckCircle2 size={16} aria-hidden="true" /> {signature.name} firmó el {formatDate(confirmedAt)}.</>
        : signature.expired ? 'El enlace venció.' : 'Firma pendiente de '+signature.name+'. Vence el '+formatDate(signature.expiresAt)+'.'}
    </p>}
    {canShare && <div className="custody-link-copy">
      <label className="field"><span>Enlace personal del acta</span>
        <input className="form-input" ref={link} value={issued.url} readOnly onFocus={(event) => event.target.select()} />
      </label>
      <div className="registry-actions">
        <button type="button" className="primary-button return-signature-button" disabled={busy} onClick={() => void copy()}>
          <Copy size={16} aria-hidden="true" /> Copiar enlace
        </button>
      </div>
      <p className="field-hint">Envía el enlace a la persona que entrega los equipos.</p>
    </div>}
    {notice && canShare && <p role="status" className="message success">{notice}</p>}
    {(error || result.error) && <p role="alert" className="message error">{error || result.error}</p>}
  </section>;
}
