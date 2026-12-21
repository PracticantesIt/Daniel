import { useState } from 'react';
import { ArrowRight, ArrowUpRight, ClipboardCheck, PackageCheck, UserRound } from 'lucide-react';
import { useCountUp } from '../shared/useCountUp';
import { lifecycleStages } from './lifecycleStages';
import type { LifecycleTotals } from './lifecycleStages';

export type { LifecycleTotals };
type StageKey = 'almacen' | 'asignado' | 'mantenimiento';

const number = new Intl.NumberFormat('es-MX');

/**
 * Dónde están hoy los equipos. Solo usa datos reales del resumen y reparte cada equipo en una sola etapa
 * (ver `lifecycleStages`). Lo que queda fuera de las tres etapas se informa aparte.
 */
export function LifecycleBoard(props: {
  totals: LifecycleTotals | undefined;
  loading: boolean;
  availableHref: string;
  maintenanceHref: string;
}) {
  const [selected, setSelected] = useState<StageKey>('almacen');
  const ready = props.totals !== undefined && !props.loading;
  const split = props.totals ? lifecycleStages(props.totals) : undefined;
  const available = useCountUp(ready ? split?.available : undefined);
  const assigned = useCountUp(ready ? split?.assigned : undefined);
  const review = useCountUp(ready ? split?.review : undefined);
  const outside = split?.outside ?? 0;
  const stages = [
    { key: 'almacen', label: 'En almacén', icon: PackageCheck, count: available, href: props.availableHref, newTab: true,
      text: 'Equipos sin custodio y listos para asignar a una persona.', action: 'Ver los disponibles' },
    { key: 'asignado', label: 'Asignados', icon: UserRound, count: assigned, href: '#telefonos', newTab: false,
      text: 'Equipos con un responsable vigente y sin mantenimiento. Cada asignación queda en el historial del equipo.', action: 'Ver los dispositivos' },
    { key: 'mantenimiento', label: 'En mantenimiento', icon: ClipboardCheck, count: review, href: props.maintenanceHref, newTab: true,
      text: 'Equipos en revisión o reparación. Algunos conservan a su responsable, pero no se pueden asignar todavía.', action: 'Ver los de mantenimiento' },
  ] as const;
  const active = stages.find((stage) => stage.key === selected) ?? stages[0];
  const total = props.totals?.total ?? 0;
  const share = (value: number | undefined) => (ready && total > 0 && value !== undefined ? (100 * value / total).toFixed(2) + '%' : '0%');
  return (
    <section className="lifecycle-board" aria-labelledby="lifecycle-title" aria-busy={props.loading}>
      <div className="control-heading">
        <h2 id="lifecycle-title">Dónde están los equipos</h2>
        <p>Elige una etapa para ver qué significa y abrir su lista.</p>
      </div>
      <div className="lb-bar" role="img" aria-label="Proporción de equipos por etapa">
        <span className="lb-seg lb-seg-almacen" style={{ width: share(split?.available) }} />
        <span className="lb-seg lb-seg-asignado" style={{ width: share(split?.assigned) }} />
        <span className="lb-seg lb-seg-mantenimiento" style={{ width: share(split?.review) }} />
      </div>
      {ready && outside > 0 && (
        <p className="lb-note">
          {number.format(outside)} {outside === 1 ? 'equipo más no está' : 'equipos más no están'} en estas etapas (baja, dañados o extraviados).
        </p>
      )}
      <div className="lb-stages" role="group" aria-label="Etapas">
        {stages.map((stage) => (
          <button type="button" key={stage.key} className={'lb-stage lb-stage-' + stage.key}
            aria-pressed={stage.key === selected} onClick={() => setSelected(stage.key)}>
            <stage.icon size={20} aria-hidden="true" />
            <span className="lb-stage-label">{stage.label}</span>
            <strong>{ready && stage.count !== undefined ? number.format(stage.count) : '—'}</strong>
          </button>
        ))}
      </div>
      <div className={'lb-detail lb-detail-' + active.key} key={active.key}>
        <p>{active.text}</p>
        <a className="control-action" href={active.href}
          target={active.newTab ? '_blank' : undefined} rel={active.newTab ? 'noopener' : undefined}>
          {active.action}
          {active.newTab ? <ArrowUpRight size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
          {active.newTab && <span className="sr-only">Abre en una pestaña nueva</span>}
        </a>
      </div>
    </section>
  );
}
