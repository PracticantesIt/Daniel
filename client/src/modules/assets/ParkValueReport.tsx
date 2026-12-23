import { Download } from 'lucide-react';
import { EmptyState, useResource } from '../../shared/RecordsUI';
import { downloadCsv } from '../../shared/records';
import { integer, object, text } from '../../shared/types';

interface ValueRow { area: string; equipment: number; valued: number; mxn: string; usd: string }
function row(value: unknown): ValueRow {
  const r = object(value);
  return { area: text(r.area), equipment: integer(r.equipment), valued: integer(r.valued), mxn: text(r.mxn), usd: text(r.usd) };
}
function parse(value: unknown) {
  const r = object(value);
  if (!Array.isArray(r.items)) throw new Error('Respuesta de valor del parque inválida.');
  return { items: r.items.map(row), totals: row({ ...object(r.totals), area: 'Total' }) };
}
const money = (amount: string, currency: string) => Number(amount) === 0 ? '—'
  : new Intl.NumberFormat('es-MX', { style: 'currency', currency }).format(Number(amount));
const headers = ['Área', 'Equipos', 'Con importe', 'Sin importe', 'Valor en MXN', 'Valor en USD'];

/** Suma el importe de resguardo de cada equipo vigente por área, sin convertir monedas. */
export function ParkValueReport({ onExpired }: { onExpired: () => void }) {
  const result = useResource('/equipment/reports/value', parse, onExpired);
  const data = result.data;
  const lines = data ? [...data.items, data.totals] : [];
  const cells = (item: ValueRow) => [item.area, item.equipment, item.valued, item.equipment - item.valued, money(item.mxn, 'MXN'), money(item.usd, 'USD')];
  return <section className="data-panel" aria-label="Valor del parque" aria-busy={result.loading}>
    <div className="list-toolbar">
      <p className="field-hint">Importe del resguardo más reciente de cada equipo que no está dado de baja. MXN y USD se muestran por separado, sin conversión. Un equipo sin resguardo con importe aparece en «Sin importe».</p>
      <button className="secondary-button" type="button" disabled={!data}
        onClick={() => downloadCsv(headers, lines.map((item) => [item.area, item.equipment, item.valued, item.equipment - item.valued, item.mxn, item.usd]), 'valor-del-parque.csv')}>
        <Download size={16} aria-hidden="true" /> Exportar CSV</button>
    </div>
    {result.error && <p className="message error table-error" role="alert">{result.error}</p>}
    {!result.error && (result.loading || !data?.items.length
      ? <EmptyState loading={result.loading} title="Sin equipos" hint="Aquí aparece el valor cuando haya equipos con resguardo." />
      : <div className="table-scroll"><table className="records-table registry-table">
        <thead><tr>{headers.map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{lines.map((item, index) => <tr key={item.area + index} className={index === lines.length - 1 ? 'total-row' : undefined}>
          {cells(item).map((value, cell) => <td key={headers[cell]}>{index === lines.length - 1 && cell === 0 ? <strong>{value}</strong> : value}</td>)}
        </tr>)}</tbody></table></div>)}
  </section>;
}
