import { Boxes, Laptop, PenLine, ShoppingCart, UserRound } from 'lucide-react';

const stages = [
  { label: 'Compra', text: 'Modelo, serie y fecha.', icon: ShoppingCart },
  { label: 'Almacén', text: 'Disponible para asignar.', icon: Boxes },
  { label: 'Asignado', text: 'Responsable, nómina y área.', icon: UserRound },
  { label: 'Firmado', text: 'Resguardo firmado por enlace.', icon: PenLine },
] as const;

/** Recorrido de un equipo por el sistema. La animación es decorativa; el texto describe cada etapa. */
export function LifecycleTrack() {
  return <div className="lifecycle-track">
    <div className="lt-rail" aria-hidden="true">
      <span className="lt-line" />
      <span className="lt-chip"><Laptop size={16} strokeWidth={2.4} /></span>
      {stages.map((stage, index) =>
        <span key={stage.label} className="lt-node" style={{ animationDelay: index * 3 + 's' }}>
          <stage.icon size={24} />
        </span>)}
    </div>
    <ol className="lt-steps" aria-label="Recorrido de un equipo">
      {stages.map((stage) =>
        <li key={stage.label}><strong>{stage.label}</strong><span>{stage.text}</span></li>)}
    </ol>
  </div>;
}
