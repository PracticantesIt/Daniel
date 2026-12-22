import { useEffect, useState } from 'react';
import { Archive, FileText, Pause, PenLine, Play, RotateCcw, ShoppingCart, UserRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { LinkButton } from '../../shared/LinkButton';
import './help.css';

interface Step {
  readonly title: string;
  readonly short: string;
  readonly text: string;
  readonly where: string;
  readonly href: string;
  readonly icon: LucideIcon;
}

const steps: readonly Step[] = [
  { title: 'Registrar compra', short: 'Compra', icon: ShoppingCart, href: '#laptops', where: 'Laptops, PCs, Teléfonos u Otros dispositivos',
    text: 'Busca el equipo antes de darlo de alta y captura sus datos de compra. Al guardarlo queda en Almacén, disponible para asignar.' },
  { title: 'Asignar a una persona', short: 'Asignación', icon: UserRound, href: '#laptops', where: 'La fila de un equipo disponible',
    text: 'Elige el equipo disponible y registra responsable, nómina, área y lugar. La nómina es obligatoria y el sistema reutiliza la que ya tiene guardada.' },
  { title: 'Preparar el resguardo', short: 'Resguardo', icon: FileText, href: '#laptops', where: 'Botón Resguardo de la fila',
    text: 'Abre el resguardo del equipo, revisa fecha, modelo y precio, y genera la hoja. Para firmar por correo, usa Generar resguardo digital.' },
  { title: 'Enviar para firma', short: 'Firma', icon: PenLine, href: '#activos', where: 'Firmas del resguardo',
    text: 'Envía el enlace por correo. Cuando todos los responsables firmen, el documento aparece en Resguardos firmados.' },
  { title: 'Registrar la devolución', short: 'Devolución', icon: RotateCcw, href: '#activos', where: 'Activos e histórico',
    text: 'Abre la ficha del equipo para devolverlo. Puedes generar un acta con varias devoluciones de la misma persona e imprimir el comprobante para RH.' },
  { title: 'Consultar o dar de baja', short: 'Histórico', icon: Archive, href: '#activos', where: 'Activos e histórico',
    text: 'Filtra los movimientos por responsable, serie, área o fecha y revisa su evidencia. Si el equipo ya no se usa, la ficha permite registrar una baja segura.' },
];

const stepDuration = 6000;

export function HelpPage() {
  const [current, setCurrent] = useState(0);
  const [reduced] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [playing, setPlaying] = useState(!reduced);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setCurrent((value) => (value + 1) % steps.length), stepDuration);
    return () => window.clearTimeout(timer);
  }, [playing, current]);
  const step = steps[current] ?? steps[0]!;
  const choose = (index: number) => { setCurrent(index); setPlaying(false); };
  return (
    <section className="module-page help-page">
      <header className="help-hero">
        <p className="help-eyebrow">CÓMO FUNCIONA</p>
        <h1>El recorrido de un equipo, de la compra a la baja</h1>
        <p>Cada equipo pasa por las mismas etapas. Elige una para ver qué se hace, dónde y qué queda registrado.</p>
      </header>

      <section className="help-journey" aria-labelledby="help-journey-title">
        <div className="help-journey-bar">
          <h2 id="help-journey-title">Las seis etapas</h2>
          <button type="button" className="help-play" onClick={() => setPlaying((value) => !value)} aria-pressed={playing}>
            {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            {playing ? 'Pausar recorrido' : 'Reproducir recorrido'}
          </button>
        </div>
        <ol className="help-steps">
          {steps.map((item, index) => (
            <li key={item.title}>
              <button type="button" className="help-step" aria-current={index === current ? 'step' : undefined}
                data-done={index < current} onClick={() => choose(index)}>
                <span className="help-step-icon"><item.icon size={20} aria-hidden="true" /></span>
                <span className="help-step-number">{index + 1}</span>
                <span className="help-step-label">{item.short}</span>
              </button>
            </li>
          ))}
        </ol>
        {playing && <div className="help-progress" aria-hidden="true"><span key={current} style={{ animationDuration: stepDuration + 'ms' }} /></div>}
        <div className="help-detail" key={current} aria-live={playing ? 'off' : 'polite'}>
          <p className="help-detail-step">Etapa {current + 1} de {steps.length}</p>
          <h3>{step.title}</h3>
          <p>{step.text}</p>
          <p className="help-where"><span>Dónde</span> {step.where}</p>
          <LinkButton href={step.href}>Ir a esta sección</LinkButton>
        </div>
      </section>

      <div className="help-columns">
        <section className="help-card" aria-labelledby="help-access-title">
          <h2 id="help-access-title">Acceso</h2>
          <p>Lo que puedes hacer depende del acceso de tu cuenta: algunas cuentas consultan y otras también editan.</p>
          <p>La sección <strong>Admins</strong> es exclusiva para administradores, que crean cuentas y mantienen sus accesos.</p>
          <p className="help-note">¿Dudas dentro de una sección? Cada una trae su guía «Cómo usar esta sección» y el asistente flotante.</p>
        </section>
      </div>
    </section>
  );
}
