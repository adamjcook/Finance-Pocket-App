import { useEffect, useRef, useState } from 'preact/hooks';

/**
 * Where the sparkles sit on the edge, in percent of the card, clockwise from
 * the top left. Alternate ones take 6 and 8 seconds to swell and fade, and each
 * set of six starts evenly spread through its turn (`into`, in sixths). So the
 * number glowing stays steady, without an obvious repeat.
 */
const SPARKLES = [
  { x: 14, y: 0, size: 15, every: 6, into: 0 },
  { x: 43, y: 0, size: 10, every: 8, into: 2 },
  { x: 76, y: 0, size: 13, every: 6, into: 3 },
  { x: 100, y: 19, size: 16, every: 8, into: 5 },
  { x: 100, y: 48, size: 10, every: 6, into: 4 },
  { x: 100, y: 79, size: 13, every: 8, into: 0 },
  { x: 84, y: 100, size: 10, every: 6, into: 1 },
  { x: 55, y: 100, size: 15, every: 8, into: 3 },
  { x: 24, y: 100, size: 11, every: 6, into: 2 },
  { x: 0, y: 84, size: 13, every: 8, into: 4 },
  { x: 0, y: 55, size: 10, every: 6, into: 5 },
  { x: 0, y: 26, size: 16, every: 8, into: 1 },
];

/**
 * A fine gold edge for the payday card, with a soft light drifting round it
 * and sparkles that slowly come and go for as long as the card is on screen.
 * Put it directly inside the card.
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
      <span class="gilt-edge">
        <span class="gilt-light">
          <span class="gilt-glow" />
        </span>
      </span>
      <span class="gilt-light">
        {SPARKLES.map((s, i) => (
          <span
            key={i}
            class="gilt-sparkle"
            style={`left:${s.x}%;top:${s.y}%;--size:${s.size}px;--every:${s.every}s;--into:${s.into / 6}`}
          />
        ))}
      </span>
    </span>
  );
}
