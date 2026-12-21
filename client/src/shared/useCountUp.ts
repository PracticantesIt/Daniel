import { useEffect, useRef, useState } from 'react';

/** Cuenta desde el valor anterior hasta `target`. Sin animación si la persona prefiere menos movimiento. */
export function useCountUp(target: number | undefined, duration = 900): number | undefined {
  const [value, setValue] = useState<number | undefined>(target);
  const shown = useRef(target ?? 0);
  useEffect(() => {
    if (target === undefined) {
      setValue(undefined);
      return;
    }
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || duration <= 0) {
      shown.current = target;
      setValue(target);
      return;
    }
    const from = shown.current;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      shown.current = Math.round(from + (target - from) * eased);
      setValue(shown.current);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return value;
}
