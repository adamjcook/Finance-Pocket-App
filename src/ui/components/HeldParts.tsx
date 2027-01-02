import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatMoneyWhole } from '../../logic/money';
import { goBack, keepInEntry, keptInEntry } from '../../router';
import { Icon } from './Icon';

/** What the pension pot's page and a single held account's page share. */

export type HeldView = 'sofar' | 'ahead';

/** Which side of the switch is showing; kept when you come back to the page. */
export function useHeldView(opensAhead: boolean): [HeldView, (v: HeldView) => void] {
  const [view, setView] = useState<HeldView>(() => (keptInEntry('view') as HeldView | null) ?? (opensAhead ? 'ahead' : 'sofar'));
  return [
    view,
    (v) => {
      keepInEntry('view', v);
      setView(v);
    },
  ];
}

export function HeldViewSwitch({ view, onChange }: { view: HeldView; onChange: (v: HeldView) => void }) {
  const options: [HeldView, string][] = [
    ['sofar', 'So far'],
    ['ahead', 'Looking ahead'],
  ];
  return (
    <div class="segmented held-switch" role="group" aria-label="Show">
      {options.map(([v, label]) => (
        <button key={v} aria-pressed={view === v} onClick={() => onChange(v)}>
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

/** Back link, picture, name, and why this money is kept out of net worth. */
export function HeldHeader({
  back,
  picture,
  name,
  children,
}: {
  back: { route: string; label: string };
  picture: ComponentChildren;
  name: string;
  children: ComponentChildren;
}) {
  // Screen readers start at the new page's name, not wherever the last page left off.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  return (
    <>
      <button class="back-link" onClick={() => goBack(back.route)}>
        <Icon name="back" size={20} />
        {back.label}
      </button>
      <header class="held-header">
        {picture}
        <h1 ref={title} tabIndex={-1}>
          {name}
        </h1>
        <p class="lede">{children}</p>
      </header>
    </>
  );
}

/** The balance now, with its 30-day change. */
export function HeldFigure({ current, delta, caption, currency }: { current: number; delta: number; caption: string; currency: string }) {
  return (
    <div class="figure-row">
      <div class="grow">
        <div class="big-number">{formatMoneyWhole(current, currency)}</div>
        <div class="figure-caption">{caption}</div>
      </div>
      {delta !== 0 && (
        <div>
          <span class={`delta ${delta > 0 ? 'delta-up' : 'delta-flat'}`}>
            <Icon name={delta > 0 ? 'up' : 'down'} />
            <span class="visually-hidden">{delta > 0 ? 'up ' : 'down '}</span>
            {formatMoneyWhole(Math.abs(delta), currency)}
          </span>
          <div class="delta-note">last 30 days</div>
        </div>
      )}
    </div>
  );
}
