import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Camera, Download, ScanLine, X } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { equipmentFolio } from '../../shared/inventoryDatabase';
import { EmptyState, useResource } from '../../shared/RecordsUI';
import { downloadCsv } from '../../shared/records';
import { errorMessage, parseCatalogs } from '../../shared/types';
import type { Session } from '../../shared/types';
import { parseCountDetail, parseCountList, parseCountSummary, parseScanOutcome, scanPayload } from './physicalCountModel';
import type { CountItem, ScanOutcome } from './physicalCountModel';

const calendar = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
const when = (value: string) => calendar.format(new Date(value.replace(' ', 'T') + 'Z'));
const feedback = {
  ENCONTRADO: ['success', 'Encontrado'],
  REPETIDO: ['info', 'Ya estaba contado'],
  FUERA_DE_ALCANCE: ['warning', 'Fuera de este conteo'],
} as const;

export function PhysicalCountSection({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  return openId === null
    ? <CountList session={session} onExpired={onExpired} onOpen={setOpenId} />
    : <CountWork key={openId} id={openId} session={session} onExpired={onExpired} onBack={() => setOpenId(null)} />;
}

function CountList({ session, onExpired, onOpen }: { session: Session; onExpired: () => void; onOpen: (id: string) => void }) {
  const counts = useResource('/counts', parseCountList, onExpired);
  const catalogs = useResource('/catalogs', parseCatalogs, onExpired);
  const [name, setName] = useState('');
  const [areaId, setAreaId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function start(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = parseCountSummary(await api('/counts', { method: 'POST', csrf: session.csrfToken, body: { name: name.trim(), areaId: areaId || null } }));
      onOpen(created.id);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired(); else setError(errorMessage(failure));
    } finally { setBusy(false); }
  }
  return <section className="data-panel" aria-label="Conteo físico">
    <form className="list-toolbar" onSubmit={(event) => void start(event)}>
      <label className="field"><span>Nombre del conteo</span>
        <input className="form-input" value={name} maxLength={120} required placeholder="Ej. Conteo de diciembre" onChange={(event) => setName(event.target.value)} disabled={busy} /></label>
      <label className="field"><span>Área</span>
        <select className="form-input" value={areaId} onChange={(event) => setAreaId(event.target.value)} disabled={busy}>
          <option value="">Todas las áreas</option>
          {catalogs.data?.areas.filter((area) => area.active).map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}
        </select></label>
      <button className="primary-button" type="submit" disabled={busy || !name.trim()}><ScanLine size={16} aria-hidden="true" /> {busy ? 'Creando…' : 'Iniciar conteo'}</button>
    </form>
    {(error || counts.error) && <p className="message error table-error" role="alert">{error || counts.error}</p>}
    {!counts.error && (counts.loading || !counts.data?.length
      ? <EmptyState loading={counts.loading} title="Sin conteos" hint="Inicia un conteo y escanea la etiqueta QR de cada equipo. Lo que no aparezca quedará como faltante." />
      : <div className="table-scroll"><table className="records-table registry-table">
        <thead><tr><th scope="col">Conteo</th><th scope="col">Área</th><th scope="col">Avance</th><th scope="col">Estado</th><th scope="col"><span className="sr-only">Abrir</span></th></tr></thead>
        <tbody>{counts.data.map((count) => <tr key={count.id}>
          <td>{count.name}<br /><small>{when(count.createdAt)} · {count.createdBy}</small></td>
          <td>{count.area ?? 'Todas'}</td>
          <td>{count.found} de {count.expected}{count.unexpected ? ' · ' + count.unexpected + ' fuera del conteo' : ''}</td>
          <td>{count.closedAt ? 'Cerrado ' + when(count.closedAt) : 'En curso'}</td>
          <td><button className="secondary-button" type="button" onClick={() => onOpen(count.id)}>{count.closedAt ? 'Ver resultado' : 'Continuar'}</button></td>
        </tr>)}</tbody></table></div>)}
  </section>;
}

function CountWork({ id, session, onExpired, onBack }: { id: string; session: Session; onExpired: () => void; onBack: () => void }) {
  const detail = useResource('/counts/' + id, parseCountDetail, onExpired);
  const [code, setCode] = useState('');
  const [last, setLast] = useState<ScanOutcome | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const closed = detail.data?.closedAt != null;
  async function submit(raw: string) {
    const payload = scanPayload(raw);
    if (!payload) { setError('No reconozco ese código. Escanea la etiqueta o escribe el serial.'); return; }
    setBusy(true);
    setError('');
    try {
      const outcome = parseScanOutcome(await api('/counts/' + id + '/scans', { method: 'POST', csrf: session.csrfToken, body: payload }));
      setLast(outcome);
      detail.reload();
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired(); else { setLast(null); setError(errorMessage(failure)); }
    } finally { setBusy(false); setCode(''); input.current?.focus(); }
  }
  async function close() {
    if (!window.confirm('Al cerrar el conteo ya no se podrán registrar más lecturas. Los equipos que no se encontraron quedarán como faltantes. ¿Cerrar el conteo?')) return;
    setBusy(true);
    setError('');
    try { await api('/counts/' + id + '/close', { method: 'POST', csrf: session.csrfToken, body: {} }); detail.reload(); }
    catch (failure: unknown) { if (failure instanceof ApiError && failure.status === 401) onExpired(); else setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  const data = detail.data;
  return <section className="data-panel" aria-label="Conteo físico en curso" aria-busy={detail.loading}>
    <div className="list-toolbar">
      <button className="secondary-button" type="button" onClick={onBack}>Volver a los conteos</button>
      {data && <strong>{data.name} · {data.area ?? 'Todas las áreas'}</strong>}
    </div>
    {(detail.error || error) && <p className="message error table-error" role="alert">{error || detail.error}</p>}
    {data && <>
      <p className="count-progress" role="status">
        <strong>{data.found} de {data.expected}</strong> equipos encontrados · {data.missing} faltan
        {data.unexpected > 0 && ' · ' + data.unexpected + ' fuera del conteo'}
        {closed && ' · Cerrado ' + when(data.closedAt!)}
      </p>
      {!closed && <>
        <form className="list-toolbar" onSubmit={(event) => { event.preventDefault(); void submit(code); }}>
          <label className="field"><span>Escanea la etiqueta o escribe el serial</span>
            <input ref={input} className="form-input" value={code} autoFocus autoComplete="off" maxLength={600} disabled={busy}
              onChange={(event) => setCode(event.target.value)} placeholder="QR, folio 2-42 o número de serie" /></label>
          <button className="primary-button" type="submit" disabled={busy || !code.trim()}>Contar</button>
          {'BarcodeDetector' in window && <button className="secondary-button" type="button" onClick={() => setCamera(true)}><Camera size={16} aria-hidden="true" /> Usar cámara</button>}
          <button className="secondary-button" type="button" onClick={() => void close()} disabled={busy}>Cerrar conteo</button>
        </form>
        {last && <p className={'message ' + (last.result === 'FUERA_DE_ALCANCE' ? 'error' : 'success')} role="status">
          <strong>{feedback[last.result][1]}:</strong> {equipmentFolio(last.equipment.id)} · {last.equipment.model}
          {last.equipment.person ? ' · ' + last.equipment.person : ''}
        </p>}
        {camera && <CameraScanner onClose={() => setCamera(false)} onCode={(value) => void submit(value)} />}
      </>}
      <CountTable title="Faltan por encontrar" items={data.missingItems} total={data.missing} name={data.name} />
      {data.unexpectedItems.length > 0 && <CountTable title="Encontrados fuera del conteo (baja o de otra área)" items={data.unexpectedItems} total={data.unexpected} name={data.name + '-inesperados'} />}
    </>}
  </section>;
}

function CountTable({ title, items, total, name }: { title: string; items: CountItem[]; total: number; name: string }) {
  const headers = ['ID', 'Equipo', 'Serie', 'Responsable', 'Área'];
  const rows = items.map((item) => [equipmentFolio(item.id), item.model, item.serial, item.person, item.area]);
  return <div>
    <div className="list-toolbar">
      <h3>{title} ({total})</h3>
      <button className="secondary-button" type="button" disabled={!items.length}
        onClick={() => downloadCsv(headers, rows, name.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase() + '.csv')}>
        <Download size={16} aria-hidden="true" /> Exportar CSV</button>
    </div>
    {items.length === 0 ? <p className="field-hint">Nada pendiente en esta lista.</p>
      : <div className="table-scroll"><table className="records-table registry-table">
        <thead><tr>{headers.map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={items[index]!.id}>{row.map((value, cell) => <td key={headers[cell]}>{value || '—'}</td>)}</tr>)}</tbody>
      </table></div>}
    {total > items.length && <p className="field-hint">Se muestran los primeros {items.length}. Exporta o cierra el conteo para ver el resultado.</p>}
  </div>;
}

type Detector = { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> };

function CameraScanner({ onCode, onClose }: { onCode: (value: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState('');
  const callback = useRef(onCode);
  callback.current = onCode;
  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer = 0;
    let recent = '';
    let stopped = false;
    (async () => {
      try {
        const Detection = (window as unknown as { BarcodeDetector: new (options: { formats: string[] }) => Detector }).BarcodeDetector;
        const detector = new Detection({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        timer = window.setInterval(async () => {
          if (!video.current) return;
          const [hit] = await detector.detect(video.current).catch(() => []);
          if (hit && hit.rawValue !== recent) {
            recent = hit.rawValue;
            callback.current(hit.rawValue);
            window.setTimeout(() => { recent = ''; }, 3000);
          }
        }, 400);
      } catch { setProblem('No se pudo abrir la cámara. Revisa el permiso del navegador o escribe el código.'); }
    })();
    return () => { stopped = true; window.clearInterval(timer); stream?.getTracks().forEach((track) => track.stop()); };
  }, []);
  return <div className="count-camera">
    <video ref={video} muted playsInline aria-label="Vista de la cámara" />
    {problem && <p className="message error" role="alert">{problem}</p>}
    <button className="secondary-button" type="button" onClick={onClose}><X size={16} aria-hidden="true" /> Cerrar cámara</button>
  </div>;
}
