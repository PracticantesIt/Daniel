import { useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { EmptyState, PageFooter, RecordDialog, useResource } from '../../shared/RecordsUI';
import { canEdit } from '../../shared/records';
import type { Session } from '../../shared/types';
import { AssetProfileForm } from './AssetForms';
import { calendarDate, parseAssets } from './assetModel';
import type { AssetRecord } from './assetModel';

export function LicensesPage({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const writer = canEdit(session.user.roles);
  const [q,setQ] = useState('');
  const [search,setSearch] = useState('');
  const [page,setPage] = useState(1);
  const [pending,setPending] = useState(new URLSearchParams(window.location.hash.split('?')[1]).has('porVencer') ? 'licenseReview' : 'all');
  const [editing,setEditing] = useState<AssetRecord | 'new' | null>(null);
  const result = useResource('/assets?' + new URLSearchParams({scope:'licenses',pending,q:search,page:String(page)}),parseAssets,onExpired);
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(q.trim()); setPage(1); },250);
    return () => window.clearTimeout(timer);
  },[q]);
  return (
    <section className="module-page registry-page">
      <header className="module-heading">
        <div><h1>Licencias</h1><p>Consulta responsables, proveedores y fechas de vigencia.</p></div>
        {writer && <button type="button" className="primary-button" onClick={() => setEditing('new')}><Plus size={17} /> Agregar licencia</button>}
      </header>
      <section className="data-panel" aria-busy={result.loading}>
        <div className="list-toolbar">
          <label className="registry-search"><Search size={17} aria-hidden="true" />
            <input type="search" className="form-input" aria-label="Buscar licencias" placeholder="Nombre, código o responsable"
              value={q} maxLength={100} onChange={(event) => setQ(event.target.value)} />
          </label>
          <select className="form-input" aria-label="Vigencia de las licencias" value={pending} onChange={(event) => {
            setPending(event.target.value); setPage(1);
          }}>
            <option value="all">Todas las licencias</option><option value="licenseReview">Vencidas o por vencer en 90 días</option>
          </select>
        </div>
        {result.error ? <p className="message error" role="alert">{result.error}</p> : result.loading || !result.data?.items.length
          ? <EmptyState loading={result.loading} title="No se encontraron licencias" hint="Agrega una licencia o modifica la búsqueda." />
          : <div className="table-scroll"><table className="records-table registry-table">
            <thead><tr>{['Licencia','Responsable','Proveedor','Inicio','Vencimiento','Estado'].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{result.data.items.map((item) => <tr key={item.id}>
              <td><button type="button" className="text-button registry-item-link" onClick={() => setEditing(item)}>
                <span><strong>{item.name}</strong><small>{item.code}</small></span>
              </button></td>
              <td>{item.custodian ?? '—'}</td><td>{item.provider ?? '—'}</td>
              <td>{calendarDate(item.licenseStart)}</td><td>{calendarDate(item.licenseEnd)}</td><td>{item.status==='BAJA' ? 'Baja' : 'Activa'}</td>
            </tr>)}</tbody>
          </table></div>}
        {result.data && <PageFooter {...result.data} loading={result.loading} onPage={setPage} />}
      </section>
      {editing && writer && <AssetProfileForm asset={editing==='new' ? null : editing} license session={session} onExpired={onExpired}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); result.reload(); }} />}
      {editing && editing!=='new' && !writer && <RecordDialog title={editing.name} subtitle={editing.code} onClose={() => setEditing(null)}>
        <div className="record-body"><dl className="registry-facts">
          <div><dt>Responsable</dt><dd>{editing.custodian ?? '—'}</dd></div>
          <div><dt>Proveedor</dt><dd>{editing.provider ?? '—'}</dd></div>
          <div><dt>Vigencia</dt><dd>{calendarDate(editing.licenseStart)} · {calendarDate(editing.licenseEnd)}</dd></div>
          <div><dt>Referencia de contrato</dt><dd>{editing.contractReference ?? '—'}</dd></div>
          {editing.notes && <div><dt>Notas</dt><dd>{editing.notes}</dd></div>}
        </dl></div>
      </RecordDialog>}
    </section>
  );
}
