import { useEffect, useRef, useState } from 'preact/hooks';

/**
 * A fine gold edge for the payday card, with a soft light drifting round it for
 * as long as the card is on screen. Put it directly inside the card.
 */
export function Gilt({ delay = 0 }: { delay?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [lit, setLit] = useState(false);

  // Nothing runs while the card is scrolled out of sight.
  useEffect(() => {
    const edge = ref.current;
    if (!edge || typeof IntersectionObserver === 'undefined') return;
    const watcher = new IntersectionObserver(([entry]) => setLit(entry.isIntersecting));
    watcher.observe(edge);
    return () => watcher.disconnect();
  }, []);

  return (
    <span class={`gilt ${lit ? 'lit' : ''}`} ref={ref} aria-hidden="true" style={`--gilt-delay:${delay}ms`}>
      <span class="gilt-light">
        <span class="gilt-glow" />
      </span>
    </span>
  );
}
