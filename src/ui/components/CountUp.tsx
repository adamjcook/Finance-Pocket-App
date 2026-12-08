import { useEffect, useState } from 'preact/hooks';
import { formatMoneyWhole } from '../../logic/money';

/**
 * Net worth rolling from where it was to where it is now. Decelerates into
 * the new figure; with reduced motion it simply shows the new figure.
 */
export function CountUp({ from, to, currency }: { from: number; to: number; currency: string }) {
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [value, setValue] = useState(reduce ? to : from);
  const [done, setDone] = useState(reduce);
  useEffect(() => {
    if (reduce) return;
    const delay = 150;
    const duration = 900;
    let raf = 0;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t); // ease-out expo
      setValue(Math.round(from + (to - from) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
      else setDone(true);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <>
      {/* Screen readers get the final figure, not every frame of the count. */}
      {/* Once landed it always shows the live figure, so nothing can go stale. */}
      <span aria-hidden="true">{formatMoneyWhole(done ? to : value, currency)}</span>
      <span class="visually-hidden">{formatMoneyWhole(to, currency)}</span>
    </>
  );
}
