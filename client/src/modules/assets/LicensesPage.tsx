import { useEffect, useState } from 'react';
import { ArrowUpRight, Plus, Search } from 'lucide-react';
import { EmptyState, PageFooter, RecordDialog, useResource } from '../../shared/RecordsUI';
import { canEdit, formatDate } from '../../shared/records';
import { entityId } from '../../shared/types';
import type { EntityId, Session } from '../../shared/types';
import { assetHref, calendarDate } from './assetModel';
import { LinkButton } from '../../shared/LinkButton';
import { EvidenceReference } from './AssetEvidence';
import { LicenseEditor, LicenseOperation } from './LicenseForms';
import type { LicenseAction } from './LicenseForms';
import { licenseModes, licenseStatuses, licenseTerms, parseLicenseAssignments, parseLicenseDetail, parseLicensePage } from './licenseModel';
import type { License, LicenseAssignment, LicenseDetail, LicensePeriodFilter, LicenseStatusFilter } from './licenseModel';
import { parseTrace } from './operationalModel';
import './licenses.css';

const periods = { all: 'Todos los registros', actual: 'Seguimiento actual', nuevo: 'Nuevos', anterior: 'Anteriores' } as const;
const statusFilters = { all: 'Todas las vigencias', review: 'Por vencer o vencidas', ...licenseStatuses } as const;

function licenseRoute() {
  const params = new URLSearchParams(window.location.hash.split('?')[1]);
  const status = params.get('estado') ?? (params.has('porVencer') ? 'review' : 'all');
  const period = params.get('period') ?? 'all';
  let id: EntityId | null = null;
  try { if (params.has('licencia')) id = entityId(params.get('licencia')); } catch { /* An invalid bookmark opens the list. */ }
  return {
    id,
    status: Object.hasOwn(statusFilters,status) ? status as LicenseStatusFilter : 'all' as const,
    period: Object.hasOwn(periods,period) ? period as LicensePeriodFilter : 'all' as const,
  };
}

function updateRoute(status: LicenseStatusFilter, period: LicensePeriodFilter, id: EntityId | null) {
  const params = new URLSearchParams();
  if (status !== 'all') params.set('estado', status);
  if (period !== 'all') params.set('period', period);
  if (id) params.set('licencia', id);
  window.history.replaceState(window.history.state, '', '#licencias' + (params.size ? '?' + params : ''));
}

function Status({ license }: { license: License }) {
  return <span className="license-status" data-status={license.status}>{licenseStatuses[license.status]}</span>;
}

export function LicensesPage({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const writer = canEdit(session.user.roles);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [route, setRoute] = useState(licenseRoute);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState('');
  const result = useResource('/assets/licenses?' + new URLSearchParams({
    status: route.status, period: route.period, q: search, page: String(page),
  }), parseLicensePage, onExpired);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const value = query.trim();
      if (value !== search) { setPage(1); setSearch(value); }
    },250);
    return () => window.clearTimeout(timer);
  }, [query, search]);
  useEffect(() => {
    const handleHash = () => { setRoute(licenseRoute()); setPage(1); };
    window.addEventListener('hashchange',handleHash);
    return () => window.removeEventListener('hashchange',handleHash);
  }, []);
  useEffect(() => {
    if (result.data && !result.loading) {
      const lastPage = Math.max(1,Math.ceil(result.data.total / result.data.pageSize));
      if (page > lastPage) setPage(lastPage);
    }
  }, [page,result.data,result.loading]);
  function navigate(next: typeof route) {
    updateRoute(next.status,next.period,next.id);
    if (next.status !== route.status || next.period !== route.period) setPage(1);
    setRoute(next);
  }
  return (
    <section className="module-page registry-page license-page">
      <header className="module-heading">
        <div><h1>Licencias</h1><p>Controla vigencias, cupos y renovaciones de software.</p></div>
        {writer && <button type="button" className="primary-button" onClick={() => { setMessage(''); setCreating(true); }}>
          <Plus size={17} /> Agregar licencia
        </button>}
      </header>
      {message && <p className="message success" role="status">{message}</p>}
      {result.data && <div className="license-summary" aria-label="Resumen de vigencias">
        {(['VIGENTE','POR_VENCER','VENCIDA','PENDIENTE'] as const).map((status) => (
          <button key={status} className="data-panel license-summary-card" data-status={status} type="button"
            aria-pressed={route.status === status} onClick={() => navigate({ ...route, status:route.status === status ? 'all' : status })}>
            <span>{licenseStatuses[status]}</span><strong>{result.data?.counts[status]}</strong>
          </button>
        ))}
      </div>}
      <section className="data-panel" aria-busy={result.loading}>
        <div className="list-toolbar">
          <label className="registry-search"><Search size={17} aria-hidden="true" />
            <input type="search" className="form-input" aria-label="Buscar licencias" placeholder="Producto, cuenta, responsable o nómina"
              value={query} maxLength={100} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <select className="form-input" aria-label="Vigencia de las licencias" value={route.status}
            onChange={(event) => navigate({ ...route, status: event.target.value as LicenseStatusFilter })}>
            {Object.entries(statusFilters).map(([value,label]) => <option value={value} key={value}>{label}</option>)}
          </select>
          <select className="form-input" aria-label="Etapa de seguimiento" value={route.period}
            onChange={(event) => navigate({ ...route, period: event.target.value as LicensePeriodFilter })}>
            {Object.entries(periods).map(([value,label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </div>
        {result.error ? <p className="message error" role="alert">{result.error}
          <button type="button" className="text-button" onClick={result.reload}>Reintentar</button>
        </p> : result.loading || !result.data?.items.length
          ? <EmptyState loading={result.loading} title="No se encontraron licencias" hint="Agrega una licencia o ajusta la búsqueda." />
          : <div className="table-scroll"><table className="records-table registry-table">
            <thead><tr>{['Licencia','Gestor','Modalidad','Titulares','Cupos','Fecha para renovar','Vigencia'].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{result.data.items.map((license) => <tr key={license.id}>
              <td><button type="button" className="text-button registry-item-link" onClick={() => navigate({ ...route, id:license.id })}>
                <span><strong>{license.name}</strong>{license.edition && <small>{license.edition}</small>}</span>
                <ArrowUpRight size={15} aria-hidden="true" />
              </button></td>
              <td>{license.manager ?? 'Por confirmar'}{license.area && <small className="license-secondary">{license.area}</small>}</td>
              <td>{license.mode ? licenseModes[license.mode] : 'Por confirmar'}</td>
              <td>{license.holders.length ? license.holders.map((name,index) => <div key={index}>{name}</div>)
                : license.mode === 'SITIO' ? 'Por cobertura' : '—'}
                {license.holders.length > 0 && license.assigned > license.holders.length
                  && <small className="license-secondary">+{license.assigned-license.holders.length} en Asignaciones</small>}
              </td>
              <td>{license.mode === 'SITIO' ? 'Por cobertura' : license.seats === null ? '—' : <>{license.assigned} de {license.seats}
                <small className="license-secondary">{license.available} disponibles</small></>}</td>
              <td>{license.term === 'PERPETUA' ? 'Perpetua' : calendarDate(license.end)}
                {license.scheduledRenewal && <small className="license-secondary">Programada para {calendarDate(license.scheduledRenewal)}</small>}
              </td>
              <td><Status license={license} /></td>
            </tr>)}</tbody>
          </table></div>}
        {result.data && <PageFooter {...result.data} loading={result.loading} onPage={setPage} />}
      </section>
      {creating && <LicenseEditor session={session} onExpired={onExpired} onClose={() => setCreating(false)} onSaved={(id) => {
        setCreating(false); setMessage('Licencia registrada.'); result.reload(); navigate({ ...route, id });
      }} />}
      {route.id && <LicenseDetails key={route.id} id={route.id} session={session} onExpired={onExpired}
        onClose={() => navigate({ ...route, id:null })} onChanged={result.reload} />}
    </section>
  );
}

function LicenseDetails({ id, session, onExpired, onClose, onChanged }: {
  id: EntityId; session: Session; onExpired: () => void; onClose: () => void; onChanged: () => void;
}) {
  const result = useResource('/assets/licenses/' + id,parseLicenseDetail,onExpired);
  const [section, setSection] = useState<'summary' | 'assignments' | 'history'>('summary');
  const [editing, setEditing] = useState(false);
  const [operation, setOperation] = useState<LicenseAction | null>(null);
  const writer = canEdit(session.user.roles);
  const license = result.data;
  const last = license?.periods[0];
  function changed() {
    setOperation(null); setEditing(false); result.reload(); onChanged();
    if (operation?.action === 'assign' || operation?.action === 'release' || operation?.action === 'installations') setSection('assignments');
  }
  return <>
    <RecordDialog title={license?.name ?? 'Detalle de licencia'} subtitle={license?.edition ?? undefined} onClose={onClose} wide>
      <div className="record-body">
        {result.error && <p className="message error" role="alert">{result.error}
          <button className="text-button" type="button" onClick={result.reload}>Reintentar</button></p>}
        {!license && result.loading && <EmptyState loading />}
        {license && <>
          <div className="registry-detail-tools">
            <div className="registry-tabs" aria-label="Detalle de la licencia">
              {([['summary','Resumen'],['assignments','Asignaciones'],['history','Histórico']] as const).map(([key,label]) => (
                <button key={key} type="button" aria-pressed={section === key} onClick={() => setSection(key)}>{label}</button>
              ))}
            </div>
            <Status license={license} />
          </div>
          {writer && license.status !== 'CERRADA' && <div className="registry-actions license-actions">
            <button type="button" className="secondary-button" disabled={result.loading} onClick={() => setEditing(true)}>Editar ficha</button>
            {(license.available ?? 0) > 0 && <button type="button" className="primary-button" disabled={result.loading}
              onClick={() => setOperation({action:'assign'})}>Asignar cupo</button>}
            {last?.term === 'TEMPORAL' && last.end && <button type="button" className="secondary-button" disabled={result.loading}
              onClick={() => setOperation({action:'renew'})}>Renovar</button>}
            <button type="button" className="secondary-button" disabled={result.loading || license.assigned > 0}
              title={license.assigned ? 'Libera las asignaciones activas para cerrar la licencia.' : undefined}
              onClick={() => setOperation({action:'close'})}>Cerrar licencia</button>
          </div>}
          {section === 'summary' && <LicenseSummary license={license} />}
          {section === 'assignments' && <Assignments key={license.version} license={license} onExpired={onExpired}
            onInstallations={writer && license.supportsInstallations && license.status !== 'CERRADA'
              ? (assignment) => setOperation({action:'installations',assignment}) : undefined}
            onRelease={writer && license.status !== 'CERRADA' ? (assignment) => setOperation({action:'release',assignment}) : undefined} />}
          {section === 'history' && <LicenseHistory key={license.version} id={id} onExpired={onExpired} />}
        </>}
      </div>
    </RecordDialog>
    {editing && license && <LicenseEditor license={license} session={session} onExpired={onExpired} onClose={() => setEditing(false)} onSaved={changed} />}
    {operation && license && <LicenseOperation license={license} operation={operation} session={session} onExpired={onExpired}
      onClose={() => setOperation(null)} onSaved={changed} />}
  </>;
}

function LicenseSummary({ license }: { license: LicenseDetail }) {
  const facts = [
    ['Gestor',license.manager],['Área',license.area],['Propietario',license.owner],
    ['Modalidad',license.mode && licenseModes[license.mode]],['Proveedor',license.provider],['Cobertura',license.coverage],
    ['Cupos adquiridos',license.seats],['Asignados',license.mode === 'SITIO' ? null : license.assigned],['Disponibles',license.available],
    ['Fecha para renovar',license.end ? calendarDate(license.end) : null],
    ['Renovación programada',license.scheduledRenewal ? calendarDate(license.scheduledRenewal) : null],
  ] as const;
  return <div className="license-detail">
    <dl className="registry-facts">{facts.filter(([,value]) => value !== null).map(([label,value]) => (
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
    ))}</dl>
    {license.notes && <p className="registry-note">{license.notes}</p>}
    {license.status === 'PENDIENTE' && <p className="field-hint">
      Completa la modalidad, la vigencia, la referencia de compra y los cupos o la cobertura.
    </p>}
    {license.scheduledSeats !== null && license.seats !== null && license.scheduledSeats < license.seats
      && license.periods[0]?.id !== license.periodId && <p className="field-hint">La renovación programada limita las asignaciones a {license.scheduledSeats} cupos.</p>}
    <h3>Periodos de vigencia</h3>
    <ul className="registry-events">{license.periods.map((period) => <li key={period.id}>
      <div className="registry-event-heading">
        <strong>{period.term ? licenseTerms[period.term] : 'Vigencia por confirmar'}</strong>
        {period.id === license.periodId && <span className="registry-badge">Periodo de referencia</span>}
      </div>
      <p>{calendarDate(period.start)} · {period.term === 'PERPETUA' ? 'Perpetua' : calendarDate(period.end)}
        {period.seats !== null && ' · ' + period.seats + ' cupos'}</p>
      {period.provider && <p>{period.provider}</p>}
      {period.reference && <p><EvidenceReference value={period.reference} /></p>}
    </li>)}</ul>
  </div>;
}

function Assignments({ license, onExpired, onRelease, onInstallations }: {
  license: License; onExpired: () => void; onRelease?: (assignment: LicenseAssignment) => void;
  onInstallations?: (assignment: LicenseAssignment) => void;
}) {
  const [state,setState] = useState('active');
  const [page,setPage] = useState(1);
  const result = useResource(license.mode === 'SITIO' ? null
    : '/assets/licenses/' + license.id + '/assignments?' + new URLSearchParams({ state, page:String(page) }),
    parseLicenseAssignments,onExpired);
  if (license.mode === 'SITIO') return <p className="license-detail">{license.coverage ?? 'Captura la cobertura autorizada en la ficha.'}</p>;
  return <div className="license-detail">
    <label className="field license-assignment-filter"><span>Mostrar asignaciones</span>
      <select className="form-input" value={state} onChange={(event) => { setState(event.target.value); setPage(1); }}>
        <option value="active">Sin liberar</option><option value="released">Liberadas</option><option value="all">Todas</option>
      </select>
    </label>
    {result.error ? <p className="message error" role="alert">{result.error}</p>
      : result.loading || !result.data?.items.length
        ? <EmptyState loading={result.loading} title="Sin asignaciones para mostrar" hint="Las asignaciones se registran al confirmar la entrega del cupo." />
        : <ul className="registry-events">{result.data.items.map((assignment) => <li key={assignment.id}>
          <div className="registry-event-heading">
            <strong>{assignment.target}</strong>
            {!assignment.releasedAt && !assignment.targetActive && <span className="license-status" data-status="VENCIDA">Revisar destino</span>}
            {!assignment.releasedAt && <div className="registry-actions">
              {assignment.mode === 'PERSONA' && onInstallations && <button type="button" className="text-button"
                onClick={() => onInstallations(assignment)}>Cuenta e instalaciones</button>}
              {onRelease && <button type="button" className="text-button" onClick={() => onRelease(assignment)}>Liberar cupo</button>}
            </div>}
          </div>
          {assignment.mode === 'PERSONA' && license.supportsInstallations && <>
            <p>{assignment.account ?? 'Cuenta por registrar'} · {assignment.installations.length} de 3 equipos instalados</p>
            {assignment.installations.length > 0 && <div className="registry-actions">
              {assignment.installations.map((device) => <LinkButton key={device.id} href={assetHref({kind:'equipo',id:device.id})}>
                {device.name}{device.detail && ' · ' + device.detail}
              </LinkButton>)}
            </div>}
          </>}
          <p>{formatDate(assignment.assignedAt)} · {assignment.assignedBy} · <EvidenceReference value={assignment.assignReference} /></p>
          {assignment.releasedAt && <p>Liberada el {formatDate(assignment.releasedAt)} · {assignment.releasedBy}
            {assignment.releaseReference && <> · <EvidenceReference value={assignment.releaseReference} /></>}</p>}
        </li>)}</ul>}
    {result.data && <PageFooter {...result.data} loading={result.loading} onPage={setPage} />}
  </div>;
}

function LicenseHistory({ id,onExpired }: { id: EntityId; onExpired: () => void }) {
  const [page, setPage] = useState(1);
  const history = useResource('/assets/trace?' + new URLSearchParams({ catalogId:id, page:String(page) }),parseTrace,onExpired);
  return <div className="license-detail">
    {history.error ? <p className="message error" role="alert">{history.error}</p>
      : history.data?.items.length && !history.loading ? <ul className="registry-events">
        {history.data.items.map((row) => <li key={row.source+'-'+row.id}>
          <div className="registry-event-heading"><strong>{row.label}</strong><span>{calendarDate(row.date)}</span></div>
          <p>{[row.actor,row.to ?? row.from,row.detail].filter(Boolean).join(' · ')}</p>
          {row.evidence && <p><EvidenceReference value={row.evidence} /></p>}
        </li>)}
      </ul> : <EmptyState loading={history.loading} title="Sin movimientos registrados" hint="Aquí aparecen las altas, asignaciones, liberaciones y renovaciones." />}
    {history.data && <PageFooter {...history.data} loading={history.loading} onPage={setPage} />}
  </div>;
}
