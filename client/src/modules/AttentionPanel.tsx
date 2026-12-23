import { ArrowRight, CircleAlert, CircleCheck } from 'lucide-react';
import type { Dashboard } from '../shared/records';

const number = new Intl.NumberFormat('es-MX');
const agingYears = 4;

/** Pendientes que requieren una decisión o una acción, con enlace directo a donde se resuelven. */
export function AttentionPanel({ attention, loading }: { attention?: Dashboard['attention']; loading: boolean }) {
  const items = attention ? [
    { key: 'unsigned', count: attention.unsignedCustodies, href: '#activos?tab=signed', title: 'Resguardos sin firmar',
      detail: attention.unsignedOverWeek ? number.format(attention.unsignedOverWeek) + ' con más de 7 días' : 'Ninguno con más de 7 días' },
    { key: 'departures', count: attention.openDepartures, href: '#activos?tab=departures', title: 'Bajas de personal abiertas',
      detail: 'Equipos y accesos por recuperar' },
    { key: 'expired', count: attention.licensesExpired, href: '#licencias', title: 'Licencias vencidas', detail: 'Sin renovación registrada' },
    { key: 'due', count: attention.licensesDue, href: '#licencias', title: 'Licencias por vencer', detail: 'Vencen en los próximos 90 días' },
    { key: 'payroll', count: attention.withoutPayroll, href: '#activos?tab=reports&report=payroll', title: 'Responsables sin nómina',
      detail: 'Tienen equipo vigente' },
    { key: 'aging', count: attention.agingEquipment, href: '#activos?tab=reports&report=purchases', title: 'Equipos para renovar',
      detail: agingYears + ' años o más desde la compra' },
  ] : [];
  return <section className="control-attention" aria-labelledby="control-attention-title" aria-busy={loading}>
    <div className="control-heading"><h2 id="control-attention-title">Requiere atención</h2><p>Pendientes que conviene resolver esta semana.</p></div>
    <div className="control-attention-grid">
      {items.map((item) => {
        const pending = (item.count ?? 0) > 0;
        const Icon = pending ? CircleAlert : CircleCheck;
        return <a key={item.key} href={item.href} className="control-attention-item" data-pending={pending}>
          <Icon size={18} aria-hidden="true" />
          <span><strong>{item.title}</strong><small>{item.count === null ? 'Sin datos todavía' : item.detail}</small></span>
          <b>{loading || item.count === null ? '—' : number.format(item.count)}</b>
          <ArrowRight size={15} aria-hidden="true" />
        </a>;
      })}
    </div>
  </section>;
}
