import { useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { equipmentFolio } from '../../shared/inventoryDatabase';
import { displayPhoneNumber } from '../../shared/phoneNumber';
import { EmptyState, PageFooter, useResource } from '../../shared/RecordsUI';
import { deviceType, downloadCsv, parsePage, typeLabels } from '../../shared/records';
import { entityId, errorMessage, nullableText, object, text } from '../../shared/types';
import { calendarDate } from './assetModel';
import { ParkValueReport } from './ParkValueReport';

const reports = { purchases: 'Compras de equipos', phones: 'Directorio de celulares', payroll: 'Responsables sin nómina', value: 'Valor del parque' } as const;
type Report = keyof typeof reports;
const purchaseColumns = ['Responsable', 'Nómina', 'Área', 'Equipo', 'Tipo', 'ID', 'Serie', 'Fecha de compra'];
const phoneColumns = ['Usuario', 'Nómina', 'Área', 'Número de teléfono', 'Equipo', 'ID'];
const payrollColumns = ['Responsable', 'Área', 'Equipo', 'Tipo', 'ID', 'Serie'];

function parseReport(value: unknown) {
  return parsePage(value, (item) => {
    const row = object(item);
    return {
      id: entityId(row.id), type: deviceType(row.type), model: text(row.model), serial: nullableText(row.serial),
      personId: nullableText(row.personId), person: nullableText(row.person), payroll: nullableText(row.payroll),
      area: nullableText(row.area), purchaseDate: nullableText(row.purchaseDate), phone: nullableText(row.phone),
    };
  });
}

export function EquipmentReports({ onExpired }: { onExpired: () => void }) {
  const [report, setReport] = useState<Report>(() => {
    const requested = new URLSearchParams(window.location.hash.split('?')[1]).get('report');
    return requested === 'phones' || requested === 'payroll' || requested === 'value' ? requested : 'purchases';
  });
  return <section aria-label="Reportes de inventario">
    <div className="registry-tabs" aria-label="Tipo de reporte">
      {Object.entries(reports).map(([key, label]) =>
        <button key={key} type="button" aria-pressed={key === report} onClick={() => setReport(key as Report)}>{label}</button>)}
    </div>
    {report === 'value' ? <ParkValueReport onExpired={onExpired} /> : <ReportTable key={report} report={report as Exclude<Report, 'value'>} onExpired={onExpired} />}
  </section>;
}

function ReportTable({ report, onExpired }: { report: Exclude<Report, 'value'>; onExpired: () => void }) {
  const purchases = report === 'purchases';
  const [query, setQuery] = useState('');
  const [{search, type, from, to, page}, setFilters] = useState({search:'',type:'all',from:'',to:'',page:1});
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const term = query.trim();
    if (term === search) return;
    const timer = window.setTimeout(() => setFilters((current) => ({ ...current, search: term, page:1 })), 250);
    return () => window.clearTimeout(timer);
  }, [query,search]);
  const invalidRange = from && to && from > to;
  const params = new URLSearchParams({ q:search, ...(purchases ? { type,from,to } : {}) });
  const endpoint = '/equipment/reports/' + report + '?' + params;
  const result = useResource(invalidRange ? null : endpoint + '&page=' + page,parseReport,onExpired);
  const headers = purchases ? purchaseColumns : report === 'payroll' ? payrollColumns : phoneColumns;
  const values = (row: ReturnType<typeof parseReport>['items'][number], exporting = false) => purchases
    ? [row.person ?? 'Sin responsable',row.payroll,row.area,row.model,typeLabels[row.type],equipmentFolio(row.id),row.serial,
        exporting ? row.purchaseDate : calendarDate(row.purchaseDate)]
    : report === 'payroll' ? [row.person,row.area,row.model,typeLabels[row.type],equipmentFolio(row.id),row.serial]
    : [row.person,row.payroll,row.area,displayPhoneNumber(row.phone ?? ''),row.model,equipmentFolio(row.id)];
  async function exportReport() {
    setExporting(true);
    setError('');
    try {
      const exported = parseReport(await api(endpoint+'&export=1'));
      downloadCsv(headers,exported.items.map((row) => values(row,true)),
        purchases ? 'compras-equipos.csv' : report === 'payroll' ? 'responsables-sin-nomina.csv' : 'directorio-celulares.csv');
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally { setExporting(false); }
  }
  return <section className="data-panel" aria-label={reports[report]} aria-busy={result.loading}>
    <div className="list-toolbar">
      <label className="registry-search"><Search size={17} aria-hidden="true" />
        <input className="form-input" type="search" aria-label="Buscar en el reporte" value={query} maxLength={100}
          placeholder={purchases ? 'Usuario, nómina, modelo o serie' : report === 'payroll' ? 'Responsable, área, modelo o serie' : 'Usuario, nómina o número de teléfono'}
          onChange={(event) => setQuery(event.target.value)} />
      </label>
      {purchases && <>
        <label className="state-filter"><span>Tipo de equipo</span>
          <select value={type} onChange={(event) => setFilters({search,type:event.target.value,from,to,page:1})}>
            <option value="all">Todos los tipos</option>
            {Object.entries(typeLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </select>
        </label>
        <label className="field"><span>Compra desde</span>
          <input className="form-input" type="date" value={from} max={to || undefined}
            onChange={(event) => setFilters({search,type,from:event.target.value,to,page:1})} />
        </label>
        <label className="field"><span>Compra hasta</span>
          <input className="form-input" type="date" value={to} min={from || undefined}
            onChange={(event) => setFilters({search,type,from,to:event.target.value,page:1})} />
        </label>
      </>}
      <button className="secondary-button" type="button" onClick={() => void exportReport()}
        disabled={exporting || !!invalidRange || result.loading || search !== query.trim() || !result.data?.total}>
        <Download size={16} aria-hidden="true" /> {exporting ? 'Exportando…' : 'Exportar CSV'}
      </button>
    </div>
    {(error || result.error || invalidRange) && <p className="message error table-error" role="alert">
      {invalidRange ? 'La fecha inicial debe ser anterior o igual a la final.' : error || result.error}
    </p>}
    {!invalidRange && !result.error && (result.loading || !result.data?.items.length
      ? <EmptyState loading={result.loading} title="Sin resultados"
        hint={purchases ? 'El reporte incluye equipos con fecha de compra registrada.' : report === 'payroll' ? 'Todas las personas con equipo vigente ya tienen nómina.' : 'El directorio incluye teléfonos con usuario y línea vigentes.'} />
      : <div className="table-scroll">
        <table className="records-table registry-table">
          <thead><tr>{headers.map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{result.data.items.map((row) => <tr key={[row.id,row.personId,row.phone].join('/')}>
            {values(row).map((value,index) => <td key={headers[index]}>{value || '—'}</td>)}
          </tr>)}</tbody>
        </table>
      </div>)}
    {result.data && !invalidRange && <PageFooter {...result.data} loading={result.loading}
      onPage={(next) => setFilters((current) => ({...current,page:next}))} />}
  </section>;
}
