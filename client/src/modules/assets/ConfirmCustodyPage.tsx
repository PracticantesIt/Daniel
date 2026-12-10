import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { CircleCheck, FileCheck2 } from 'lucide-react';
import { api, ApiError, base } from '../../shared/api';
import { custodyConfirmationPrefix, fetchConfirmationPdf, parseConfirmationPreview } from '../../shared/custodyConfirmation';
import { LinkButton } from '../../shared/LinkButton';
import { errorMessage, object } from '../../shared/types';
import { calendarDate } from './assetModel';

export function ConfirmCustodyPage({ hash }: { hash:string }) {
  const params = new URLSearchParams(hash.slice(custodyConfirmationPrefix.length));
  const token = params.get('t') ?? '';
  const [needsPayroll,setNeedsPayroll] = useState(params.get('n')==='1');
  const [payroll,setPayroll] = useState('');
  const [document,setDocument] = useState<ReturnType<typeof parseConfirmationPreview>>(null);
  const [pdf,setPdf] = useState('');
  const [reviewed,setReviewed] = useState(false);
  const [accepted,setAccepted] = useState(false);
  const [complete,setComplete] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf); },[pdf]);
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || busy) return;
    const credentials = {token,payroll:payroll.trim() || null};
    setError('');
    setBusy(true);
    try {
      if (document) {
        if (!reviewed || !accepted) return;
        const response = object(await api('/confirmaciones/aceptar',{method:'POST',body:{...credentials,hash:document.hash,accepted:true}}));
        if (response.confirmed !== true) throw new Error('No se pudo registrar la confirmación.');
        setComplete(true);
        setPdf('');
      } else {
        const preview = parseConfirmationPreview(await api('/confirmaciones/revisar',{method:'POST',body:credentials}));
        if (preview === null) { setComplete(true); return; }
        setPdf(URL.createObjectURL(await fetchConfirmationPdf(credentials)));
        setDocument(preview);
      }
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status===403 && !credentials.payroll && !document) setNeedsPayroll(true);
      setError(errorMessage(failure));
    } finally { setBusy(false); }
  }

  return <main className="custody-confirmation-page">
    <section className="data-panel custody-confirmation-card" aria-labelledby="confirmation-title" aria-busy={busy}>
      <img className="custody-confirmation-logo" src={base+'grammer-logo.png'} alt="Grammer" />
      <h1 id="confirmation-title">{complete ? 'Recepción confirmada' : 'Confirmar resguardo'}</h1>
      {complete ? <p className="message success" role="status">
        <CircleCheck size={18} aria-hidden="true" /> TI ya puede consultar tu confirmación.
      </p> : !valid ? <p role="alert" className="message error">El enlace está incompleto. Solicita a TI un enlace vigente.</p> :
        <form onSubmit={(event) => void submit(event)}>
          {error && <p className="message error" role="alert">{error}</p>}
          {document ? <>
            <dl className="registry-facts">
              <div><dt>Responsable</dt><dd>{document.name}</dd></div>
              <div><dt>Equipo</dt><dd>{document.model}</dd></div>
              <div><dt>Fecha del resguardo</dt><dd>{calendarDate(document.date)}</dd></div>
            </dl>
            <LinkButton href={pdf} target="_blank" onClick={() => setReviewed(true)}>Leer el resguardo</LinkButton>
            <label className="checkbox-field custody-confirmation-acceptance">
              <input type="checkbox" required checked={accepted} disabled={!reviewed || busy}
                onChange={(event) => setAccepted(event.target.checked)} /> {document.acceptance}
            </label>
          </> : needsPayroll && <label className="field">
            <span>Nómina</span>
            <input type="text" className="form-input" value={payroll} onChange={(event) => setPayroll(event.target.value)}
              required maxLength={24} autoComplete="off" disabled={busy} />
          </label>}
          <button type="submit" className="primary-button" disabled={busy || (!!document && !accepted)}>
            <FileCheck2 size={17} aria-hidden="true" /> {busy ? 'Procesando…' : document ? 'Confirmar recepción' : 'Abrir resguardo'}
          </button>
        </form>}
    </section>
  </main>;
}
