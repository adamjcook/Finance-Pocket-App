import { useEffect, useRef, useState } from 'preact/hooks';

/** Where the sparkles sit on the edge, in percent of the card, clockwise from the top left. */
const SPARKLES = [
  { x: 16, y: 0, size: 16 },
  { x: 71, y: 0, size: 11 },
  { x: 100, y: 21, size: 17 },
  { x: 100, y: 68, size: 11 },
  { x: 76, y: 100, size: 16 },
  { x: 27, y: 100, size: 11 },
  { x: 0, y: 77, size: 17 },
  { x: 0, y: 45, size: 11 },
];

/** Where the glint sets off from, in degrees clockwise from 12 o'clock; matches `gilt-turn` in motion.css. */
const START = 300;

/**
 * A fine gold edge for the payday card. Each time the card comes into view a
 * glint travels round it twice, setting off a sparkle as it passes each point,
 * and then it rests as plain gold. Put it directly inside the card.
 */
export function Gilt({ delay = 0 }: { delay?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [lit, setLit] = useState(false);
  // How far round its lap the glint is (0–1) as it passes each sparkle; it
  // turns at a steady angle, so this depends on the card's shape.
  const [passes, setPasses] = useState<number[]>([]);

  useEffect(() => {
    const edge = ref.current;
    if (!edge || typeof IntersectionObserver === 'undefined') return;
    const watcher = new IntersectionObserver(
      ([entry]) => {
        const { width, height } = entry.boundingClientRect;
        if (entry.isIntersecting) {
          setPasses(
            SPARKLES.map(({ x, y }) => {
              const angle = (Math.atan2((x - 50) * width, (50 - y) * height) * 180) / Math.PI;
              return ((angle - START + 720) % 360) / 360;
            }),
          );
        }
        setLit(entry.isIntersecting);
      },
      { threshold: 0.3 },
    );
    watcher.observe(edge);
    return () => watcher.disconnect();
  }, []);

  return (
    <span class={`gilt ${lit ? 'lit' : ''}`} ref={ref} aria-hidden="true" style={`--gilt-delay:${delay}ms`}>
      <span class="gilt-edge">
        <span class="gilt-glint" />
      </span>
      {SPARKLES.map((s, i) => (
        <span key={i} class="gilt-sparkle" style={`left:${s.x}%;top:${s.y}%;--size:${s.size}px;--pass:${passes[i] ?? 0}`} />
      ))}
    </span>
  );
}
