import { useId, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { ModuleKey } from './modules';
import { getSectionGuide } from './sectionGuides';

function SectionGuideContent({ moduleKey }: { moduleKey: ModuleKey }) {
  const guide = getSectionGuide(moduleKey);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const toggle = useRef<HTMLButtonElement>(null);
  const id = useId();
  const contentId = id + '-content';
  const titleId = id + '-title';
  const current = guide.steps[step] ?? guide.steps[0];

  function close() {
    setOpen(false);
    setStep(0);
    toggle.current?.focus();
  }

  return (
    <div className="section-guide">
      <button
        ref={toggle}
        type="button"
        className="section-guide-toggle"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => {
          if (open) close();
          else setOpen(true);
        }}
      >
        <BookOpen size={17} aria-hidden="true" />
        Cómo usar esta sección
      </button>
      {open && (
        <section className="section-guide-content" id={contentId} role="region" aria-labelledby={titleId}>
          <h2 id={titleId}>{guide.title}</h2>
          <div className="section-guide-progress">
            <span>{'Paso ' + (step + 1) + ' de ' + guide.steps.length}</span>
            <progress value={step + 1} max={guide.steps.length} aria-label="Progreso de la guía" />
          </div>
          <div className="section-guide-step" aria-live="polite" aria-atomic="true">
            <h3>{current.title}</h3>
            <p>{current.description}</p>
          </div>
          <div className="section-guide-actions">
            <button className="secondary-button" type="button" onClick={close}>
              <X size={15} aria-hidden="true" />
              Cerrar
            </button>
            <button
              className="secondary-button"
              type="button"
              disabled={step === 0}
              onClick={() => setStep((value) => Math.max(0, value - 1))}
            >
              <ChevronLeft size={15} aria-hidden="true" />
              Anterior
            </button>
            <button
              className="primary-button compact-button"
              type="button"
              disabled={step === guide.steps.length - 1}
              onClick={() => setStep((value) => Math.min(guide.steps.length - 1, value + 1))}
            >
              Siguiente
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

export function SectionGuide({
  moduleKey,
  onOpenAssistant,
}: {
  moduleKey: ModuleKey;
  onOpenAssistant?: () => void;
}) {
  if (onOpenAssistant)
    return (
      <div className="section-guide">
        <button type="button" className="section-guide-toggle" onClick={onOpenAssistant}>
          <BookOpen size={17} aria-hidden="true" />
          Cómo usar esta sección
          <span className="section-guide-clippy">con GRAMMER</span>
        </button>
      </div>
    );
  return <SectionGuideContent key={moduleKey} moduleKey={moduleKey} />;
}
