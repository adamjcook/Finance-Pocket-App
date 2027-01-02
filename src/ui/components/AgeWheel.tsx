import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

/** Each age's width in px; matches .age-wheel in settings.css. */
const STEP = 56;
const MIN = 50;
const MAX = 80;
/** Quiet time after the last movement before the wheel counts as settled. */
const SETTLE_MS = 140;

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Picks an age on a wheel that turns sideways, so it never competes with the
 * page's own scrolling. It's a native scroll strip that snaps to each age,
 * with the phone's own momentum and a light tick as each one passes. Saves
 * once it settles. Tapping an age turns to it, and as a slider it takes the
 * arrow keys.
 */
export function AgeWheel({
  value,
  label,
  yearAt,
  onSave,
}: {
  value: number;
  label: string;
  /** The year an age falls in, once there's a date of birth. */
  yearAt?: (age: number) => number;
  onSave: (age: number) => void;
}) {
  // An age saved outside the usual run still gets its place.
  const min = Math.min(MIN, value);
  const max = Math.max(MAX, value);
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(value);
  const live = useRef({ at: value, value, onSave, touched: false });
  live.current.value = value;
  live.current.onSave = onSave;
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const settle = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const l = live.current;
    if (l.touched && l.at !== l.value) l.onSave(l.at);
  };

  /** Turn to an age: smoothly for a tap or a key, at once otherwise. */
  const turnTo = (age: number, smooth = false) =>
    strip.current?.scrollTo({
      left: (Math.max(min, Math.min(max, age)) - min) * STEP,
      behavior: smooth && !reducedMotion() ? 'smooth' : 'instant',
    });

  // Start on the saved age, and follow a change from the other phone.
  useLayoutEffect(() => {
    if (live.current.at !== value || !live.current.touched) {
      live.current.at = value;
      live.current.touched = false;
      setAt(value);
      turnTo(value);
    }
  }, [value, min]);

  // Leaving the page before it settles still keeps the age it was on.
  useEffect(
    () => () => {
      if (timer.current !== undefined) settle();
    },
    [],
  );

  const onScroll = () => {
    const l = live.current;
    const age = Math.max(min, Math.min(max, min + Math.round(strip.current!.scrollLeft / STEP)));
    if (age !== l.at) {
      l.at = age;
      setAt(age);
      if (l.touched) navigator.vibrate?.(6);
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(settle, SETTLE_MS);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const from = live.current.at;
    const to = {
      ArrowRight: from + 1,
      ArrowUp: from + 1,
      ArrowLeft: from - 1,
      ArrowDown: from - 1,
      PageUp: from + 5,
      PageDown: from - 5,
      Home: min,
      End: max,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    live.current.touched = true;
    turnTo(to); // at once, so quick presses each count
  };

  const year = yearAt?.(at);
  return (
    <div class="age-field">
      <div class="age-field-head">
        <span class="field-label">Retiring at {at}</span>
        {year !== undefined && <span class="age-year num">in {year}</span>}
      </div>
      <div class="age-wheel">
        <div
          ref={strip}
          class="age-strip"
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-orientation="horizontal"
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={at}
          aria-valuetext={year !== undefined ? `${at}, in ${year}` : String(at)}
          onScroll={onScroll}
          onPointerDown={() => (live.current.touched = true)}
          onWheel={() => (live.current.touched = true)}
          onKeyDown={onKeyDown}
          onClick={(e) => {
            const age = (e.target as HTMLElement).dataset.age;
            if (age) turnTo(Number(age), true);
          }}
        >
          {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((age) => (
            <span key={age} data-age={age} class={age === at ? 'on' : ''} aria-hidden="true">
              {age}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
