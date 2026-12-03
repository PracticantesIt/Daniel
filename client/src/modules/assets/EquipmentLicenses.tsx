import { useState } from 'react';
import { PageFooter, useResource } from '../../shared/RecordsUI';
import { LinkButton } from '../../shared/LinkButton';
import type { EntityId } from '../../shared/types';
import { licenseHref, licenseStatuses, parseLicensePage } from './licenseModel';

export function EquipmentLicenses({ equipment, onExpired }: { equipment: EntityId; onExpired: () => void }) {
  const [page, setPage] = useState(1);
  const result = useResource('/assets/licenses?' + new URLSearchParams({equipmentId:equipment,page:String(page)}),
    parseLicensePage,onExpired);
  return (
    <section className="registry-links">
      <h3>Licencias del equipo</h3>
      {result.loading ? <p role="status">Cargando licencias…</p> : result.error
        ? <p role="alert">{result.error} <button type="button" className="text-button" onClick={result.reload}>Reintentar</button></p>
        : result.data?.items.length ? <ul>{result.data.items.map((item) => (
            <li key={item.id}><LinkButton href={licenseHref(item.id)}>{item.name}{item.edition && ' · ' + item.edition}</LinkButton>
              <span>{licenseStatuses[item.status]}</span></li>
          ))}</ul> : <p>Sin licencias vinculadas.</p>}
      {result.data && result.data.total > result.data.pageSize && <PageFooter {...result.data} loading={result.loading} onPage={setPage} />}
    </section>
  );
}
