import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { ApiError, api } from '../../shared/api';
import { EmptyState, PageFooter, useOptionSearch, useResource } from '../../shared/RecordsUI';
import { downloadCsv } from '../../shared/records';
import { errorMessage } from '../../shared/types';
import type { EntityId } from '../../shared/types';
import { EvidenceReference } from './AssetEvidence';
import { calendarDate, outcomeLabel, movementTypes } from './assetModel';
import type { AssetRef, MovementType } from './assetModel';
import { movementPeriods, parseTrace, parseTraceChoices, traceTypes } from './operationalModel';
import type { MovementPeriod, TraceEntryRef } from './operationalModel';

function TraceChoices({ group, label, selected, onChange, onExpired }: {
  group: 'users' | 'serials' | 'areas'; label: string; selected: string[];
  onChange: (selected: string[]) => void; onExpired: () => void;
}) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState({ above: false, maxHeight: 320 });
  const field = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popupId = useId();
  const options = useOptionSearch('/assets/trace/options?group=' + group, open ? search : null, parseTraceChoices, onExpired);
  const visible = options.data?.items ?? [];
  useEffect(() => {
    if (!open) return;
    function position() {
      const bounds = trigger.current?.getBoundingClientRect();
      if (!bounds) return;
      const below = window.innerHeight - bounds.bottom;
      const above = bounds.top;
      const opensAbove = below < 240 && above > below;
      const height = Math.max(80, Math.min(320, Math.floor((opensAbove ? above : below) - 12)));
      setPlacement((current) => current.above === opensAbove && current.maxHeight === height
        ? current : { above: opensAbove, maxHeight: height });
    }
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !field.current?.contains(event.target)) setOpen(false);
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }
    position();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open]);
  return <div ref={field} className={'trace-choice' + (open ? ' is-open' : '') + (placement.above ? ' opens-up' : '')}
    onBlur={(event) => { if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button ref={trigger} type="button" className="trace-choice-trigger" aria-expanded={open} aria-controls={popupId}
      onClick={() => setOpen((current) => !current)}>
      <span><strong>{label}</strong><small>{selected.length ? selected.length + (selected.length === 1 ? ' seleccionado' : ' seleccionados') : 'Todos'}</small></span>
      <ChevronDown size={17} aria-hidden="true" />
    </button>
    {open && <div id={popupId} className="trace-choice-body" role="group" aria-label={'Opciones de ' + label}
      style={{ maxHeight: placement.maxHeight }}>
      <input className="form-input" type="search" aria-label={'Buscar opciones de ' + label} value={search}
        placeholder={group === 'users' ? 'Buscar nombre o nómina' : 'Buscar opciones'}
        maxLength={120} onChange={(event) => setSearch(event.target.value)} />
      <div className="trace-choice-list">
        {visible.map(({ value, label }) => <label key={value}>
          <input type="checkbox" checked={selected.includes(value)} disabled={!selected.includes(value) && selected.length >= 10}
            onChange={(event) => onChange(event.target.checked ? [...selected, value] : selected.filter((item) => item !== value))} />
          <span>{label}</span>
        </label>)}
        {!visible.length && <span role="status">{options.loading ? 'Buscando opciones…'
          : options.error ? 'No se pudo cargar la lista. Vuelve a abrirla para reintentar.'
          : 'Sin opciones coincidentes.'}</span>}
      </div>
      {selected.length > 0 && <button className="text-button" type="button" onClick={() => onChange([])}>Limpiar selección</button>}
      <small>Hasta 10 valores por filtro.{options.data?.truncated ? ' Escribe para encontrar más opciones.' : ''}</small>
    </div>}
  </div>;
}

export function AssetTraceView({ onExpired, onOpen, onDetails, equipment,
  missingEvidence = false, revision = 0 }: {
  onExpired: () => void; onOpen: (ref: AssetRef) => void;
  onDetails?: (entry: TraceEntryRef) => void;
  equipment?: EntityId | null; missingEvidence?: boolean; revision?: number;
}) {
  const emptyFilters = { q: '', user: '', serial: '', area: '' };
  const [draft, setDraft] = useState(emptyFilters);
  const [filters, setFilters] = useState(emptyFilters);
  const [type, setType] = useState('all');
  const [order, setOrder] = useState('newest');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [period, setPeriod] = useState<MovementPeriod>('actual');
  const [evidence, setEvidence] = useState(missingEvidence ? 'missing' : 'all');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<{ users: string[]; serials: string[]; areas: string[] }>({ users: [], serials: [], areas: [] });
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters(Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()])) as typeof draft);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft]);
  const invalidDates = from !== '' && to !== '' && from > to;
  const traceQuery = (extra: Record<string, string>) => '/assets/trace?' + new URLSearchParams({
    ...filters, type, order, from, to, period, evidence, ...extra,
    ...(equipment ? { equipmentId: equipment } : {}),
    users: JSON.stringify(selected.users), serials: JSON.stringify(selected.serials), areas: JSON.stringify(selected.areas),
  });
  const result = useResource(invalidDates ? null : traceQuery({ page: String(page) }), parseTrace, onExpired);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const reload = result.reload;
  useEffect(() => { if (revision > 0) reload(); }, [revision, reload]);
  const items = result.data?.items ?? [];
  async function exportAll() {
    setExporting(true);
    setExportError('');
    try {
      const exported = parseTrace(await api(traceQuery({ export: '1' })));
      downloadCsv(['Fecha','Cambio','Activo','Serial','IMEI','Registró','Custodio anterior','Custodio nuevo','Área anterior','Área nueva','Evidencia'],
        exported.items.map((item) => [item.date,item.label,item.name,item.serial,item.imeis,item.actor,item.from,item.to,item.oldArea,item.newArea,item.evidence]),
        'historico-activos.csv');
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setExportError(errorMessage(failure));
    } finally { setExporting(false); }
  }
  return (
    <section className="data-panel trace-panel" aria-label="Trazabilidad" aria-busy={result.loading}>
      <form className="trace-filters" onSubmit={(event) => {
        event.preventDefault();
        setFilters(Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()])) as typeof draft);
        setPage(1);
      }}>
        <div className="trace-filter-heading"><span className="trace-filter-icon"><SlidersHorizontal size={18} aria-hidden="true" /></span>
          <div><h2>Filtros de trazabilidad</h2><p>Encuentra movimientos por persona, equipo o área.</p></div>
        </div>
        <div className="trace-fields">
          {([
            ['q', 'Búsqueda general', 'Modelo, nombre, nómina o referencia'],
            ['user', 'Usuario o responsable', 'Nombre o nómina'],
            ['serial', 'Serial o IMEI', 'Escribe el identificador'],
            ['area', 'Área', 'Área registrada o actual'],
          ] as const).map(([key, label, placeholder]) => (
            <label className="field" key={key}>
              <span>{label}</span>
              <input className="form-input" type="search" value={draft[key]} maxLength={100}
                placeholder={placeholder} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
            </label>
          ))}
          <label className="field"><span>Tipo de cambio</span>
            <select className="form-input" value={type} onChange={(event) => { setType(event.target.value); setPage(1); }}>
              <option value="all">Todos los movimientos</option>
              {Object.entries(traceTypes).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </label>
          <label className="field"><span>Orden por fecha</span>
            <select className="form-input" value={order} onChange={(event) => { setOrder(event.target.value); setPage(1); }}>
              <option value="newest">Más recientes primero</option>
              <option value="oldest">Más antiguos primero</option>
            </select>
          </label>
          <label className="field"><span>Desde</span>
            <input className="form-input" type="date" value={from} max={to || undefined}
              onChange={(event) => { setFrom(event.target.value); setPage(1); }} />
          </label>
          <label className="field"><span>Hasta</span>
            <input className="form-input" type="date" value={to} min={from || undefined}
              onChange={(event) => { setTo(event.target.value); setPage(1); }} />
          </label>
          <label className="field"><span>Periodo de movimientos</span>
            <select className="form-input" value={period}
              onChange={(event) => { setPeriod(event.target.value as MovementPeriod); setPage(1); }}>
              {Object.entries(movementPeriods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="field"><span>Evidencia</span>
            <select className="form-input" value={evidence} onChange={(event) => { setEvidence(event.target.value); setPage(1); }}>
              <option value="all">Todos los registros</option><option value="missing">Movimientos sin referencia</option>
            </select>
          </label>
        </div>
        <p className="trace-choice-heading">Selecciona varias opciones</p><div className="trace-choices">
          {([['users', 'Usuarios'], ['serials', 'Seriales o IMEI'], ['areas', 'Áreas']] as const).map(([key, label]) =>
            <TraceChoices key={key} group={key} label={label} selected={selected[key]} onExpired={onExpired}
              onChange={(values) => { setSelected({ ...selected, [key]: values }); setPage(1); }} />)}
        </div>
        <div className="trace-actions">
          <button className="primary-button" type="submit">Aplicar filtros</button>
          <button className="secondary-button" type="button" onClick={() => {
            setDraft(emptyFilters); setFilters(emptyFilters); setSelected({ users: [], serials: [], areas: [] }); setType('all'); setOrder('newest');
            setFrom(''); setTo(''); setPeriod('actual'); setEvidence('all'); setPage(1);
          }}>Limpiar filtros</button>
          <button className="secondary-button" type="button" disabled={result.loading || exporting || invalidDates || !items.length} onClick={exportAll}>{exporting ? 'Exportando…' : 'Exportar CSV'}</button>
        </div>
        {exportError && <div className="message error" role="alert">{exportError}</div>}
        <p className="field-hint">Combina búsquedas y selecciona varios valores por columna. Se consultan todas las páginas del historial. El serial y el área actual corresponden a los datos vigentes del activo.</p>
      </form>
      {invalidDates ? <div className="message error" role="alert">La fecha inicial debe ser anterior o igual a la final.</div> :
        result.error ? <div className="message error" role="alert">{result.error}<button className="text-button" onClick={reload}>Reintentar</button></div> :
        result.loading || !items.length ? <EmptyState loading={result.loading}
          title={period === 'actual' ? 'No se encontraron movimientos desde el reinicio' : 'No se encontraron movimientos'}
          hint="Revisa los filtros o elige Todos los movimientos para consultar el historial anterior." /> :
        <ul className="registry-events">
          {items.map((item) => (
            <li key={item.source + '-' + item.id}>
              <div className="registry-event-heading"><strong>{item.label}</strong><span>{calendarDate(item.date)}</span></div>
              <button className="text-button" onClick={() => onOpen({ kind: item.kind, id: item.assetId })}>
                {item.name}
              </button>
              {item.actor && <p>Registró {item.actor}</p>}
              {item.outcome && <p>{Object.hasOwn(movementTypes,item.type)
                ? outcomeLabel(item.type as MovementType,item.outcome) : item.outcome}</p>}
              {item.source === 'auditoria' && (item.from || item.to) && (
                <p>Custodia · {item.from ?? 'Sin responsable'} → {item.to ?? 'Sin responsable'}</p>
              )}
              {item.source === 'movimiento' && item.from && <p>Custodio · {item.from}</p>}
              {(item.serial || item.imeis) && <p>{item.serial ? 'Serial · ' + item.serial : 'IMEI · ' + item.imeis}</p>}
              {(item.oldArea || item.newArea) && <p>Área registrada · {item.oldArea ?? '—'} → {item.newArea ?? '—'}</p>}
              {item.currentArea && <p>Área actual · {item.currentArea}</p>}
              {(item.oldLocation || item.newLocation) && <p>Ubicación · {item.oldLocation ?? '—'} → {item.newLocation ?? '—'}</p>}
              {item.detail && <p>{item.detail}</p>}
              {item.evidence && <p><strong>Evidencia</strong> <EvidenceReference value={item.evidence} /></p>}
              {onDetails && <button className="text-button" onClick={() => onDetails(item)}>
                {item.source === 'movimiento' ? 'Ver movimiento' : 'Ver cambio'}
              </button>}
            </li>
          ))}
        </ul>}
      {!invalidDates && result.data && <PageFooter {...result.data} loading={result.loading} onPage={setPage} />}
    </section>
  );
}
