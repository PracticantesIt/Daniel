import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, CircleCheck, FileCheck2, FileText, LockKeyhole } from 'lucide-react';
import { api, ApiError, base } from '../../shared/api';
import { custodyConfirmationPrefix, fetchConfirmationPdf, parseConfirmationPreview, returnConfirmationPrefix } from '../../shared/custodyConfirmation';
import { LinkButton } from '../../shared/LinkButton';
import { errorMessage, object } from '../../shared/types';
import { calendarDate } from './assetModel';

const steps = ['Identificar','Revisar PDF','Firmar'];

export function ConfirmCustodyPage({ hash }: { hash:string }) {
  const returnAct = hash.startsWith(returnConfirmationPrefix);
  const prefix = returnAct ? returnConfirmationPrefix : custodyConfirmationPrefix;
  const endpoint = returnAct ? '/confirmaciones-acta' : '/confirmaciones';
  const fileType = returnAct ? 'acta' : 'resguardo';
  const params = new URLSearchParams(hash.slice(prefix.length));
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
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const pageHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf); },[pdf]);
  useEffect(() => {
    if (complete) pageHeading.current?.focus();
    else if (document) reviewHeading.current?.focus();
  },[document,complete]);
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);
  const step = document ? reviewed ? 2 : 1 : 0;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || busy) return;
    const credentials = {token,payroll:payroll.trim() || null};
    setError('');
    setBusy(true);
    try {
      if (document) {
        if (!reviewed || !accepted) return;
        const response = object(await api(endpoint+'/aceptar',{method:'POST',body:{...credentials,hash:document.hash,accepted:true}}));
        if (response.confirmed !== true) throw new Error('No se pudo registrar la confirmación.');
        setComplete(true);
        setPdf('');
      } else {
        const preview = parseConfirmationPreview(await api(endpoint+'/revisar',{method:'POST',body:credentials}));
        if (preview === null) { setComplete(true); return; }
        setPdf(URL.createObjectURL(await fetchConfirmationPdf(credentials,returnAct)));
        setDocument(preview);
      }
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status===403 && !credentials.payroll && !document) setNeedsPayroll(true);
      setError(errorMessage(failure));
    } finally { setBusy(false); }
  }

  return <main className="custody-confirmation-page">
    <section className="data-panel custody-confirmation-card" aria-labelledby="confirmation-title" aria-busy={busy}>
      <header className="custody-confirmation-header">
        <img className="custody-confirmation-logo" src={base+'grammer-logo.png'} alt="Grammer" />
        <span>IT Querétaro</span>
      </header>
      <h1 id="confirmation-title" ref={pageHeading} tabIndex={-1}>
        {complete ? 'Firma registrada' : returnAct ? 'Firmar acta de devolución' : 'Firmar resguardo'}
      </h1>
      {complete ? <div className="custody-confirmation-success" role="status">
        <CircleCheck size={36} aria-hidden="true" />
        <p>Tu firma quedó guardada. TI puede consultarla en el {fileType}. Puedes cerrar esta página.</p>
      </div> : !valid ? <p role="alert" className="message error">El enlace está incompleto. Solicita a TI un enlace vigente.</p> :
        <form onSubmit={(event) => void submit(event)}>
          <ol className="custody-confirmation-steps" aria-label="Pasos para firmar el documento">
            {steps.map((label,index) => <li key={label} aria-current={index===step ? 'step' : undefined}
              className={index<step ? 'step-done' : undefined}>
              <span className="step-number" aria-hidden="true">{index<step ? <Check size={16} /> : index+1}</span>
              {label}{index<step && <span className="sr-only"> completado</span>}
            </li>)}
          </ol>
          {error && <p className="message error" role="alert">{error}</p>}
          {document ? <>
            <h2 ref={reviewHeading} tabIndex={-1}>{returnAct ? 'Revisa tu acta de devolución' : 'Revisa los datos de tu equipo'}</h2>
            <dl className="registry-facts">
              <div><dt>Responsable</dt><dd>{document.name}</dd></div>
              <div><dt>{returnAct ? 'Equipo o equipos' : 'Equipo'}</dt><dd>{document.model}</dd></div>
              <div><dt>Fecha del {fileType}</dt><dd>{calendarDate(document.date)}</dd></div>
            </dl>
            <LinkButton className="custody-step-button custody-pdf-button" href={pdf} target="_blank"
              aria-describedby="custody-pdf-help" onClick={() => setReviewed(true)}>
              <FileText size={20} aria-hidden="true" /> {returnAct ? 'Abrir PDF del acta' : 'Abrir PDF del resguardo'}
            </LinkButton>
            <p id="custody-pdf-help" className="custody-step-help">El PDF se abre en otra pestaña. Léelo y vuelve aquí para firmar.</p>
            <h2>{returnAct ? 'Confirma la devolución del equipo' : 'Confirma que recibiste el equipo'}</h2>
            <label className="checkbox-field custody-confirmation-acceptance">
              <input type="checkbox" required checked={accepted} disabled={!reviewed || busy}
                onChange={(event) => setAccepted(event.target.checked)} /> {document.acceptance}
            </label>
          </> : <>
            <h2>{(needsPayroll ? 'Identifica tu ' : 'Abre tu ')+fileType}</h2>
            {needsPayroll ? <label className="field custody-payroll">
              <span>Número de nómina</span>
              <input type="text" inputMode="numeric" className="form-input" value={payroll}
                onChange={(event) => setPayroll(event.target.value)} aria-describedby="custody-payroll-help"
                required maxLength={24} autoComplete="off" disabled={busy} />
              <small id="custody-payroll-help">Escribe todos los dígitos de tu nómina, incluidos los ceros al inicio.</small>
            </label> : <p className="custody-step-help">{returnAct ? 'Abre el acta y revisa los equipos y accesorios de la devolución.'
              : 'Abre el documento para revisar qué equipo y accesorios te entregaron.'}</p>}
          </>}
          <button type="submit" className="primary-button custody-step-button" disabled={busy || (!!document && !accepted)}>
            {document ? <FileCheck2 size={20} aria-hidden="true" /> : <LockKeyhole size={20} aria-hidden="true" />}
            {busy ? (document ? 'Guardando tu firma…' : 'Cargando documento…')
              : document ? (returnAct ? 'Firmar devolución' : 'Firmar recepción') : 'Abrir mi '+fileType}
          </button>
        </form>}
    </section>
  </main>;
}
