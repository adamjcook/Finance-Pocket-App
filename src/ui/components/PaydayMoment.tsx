import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { localDay, paydayMomentDue, paydaySummary } from '../../logic/payday';
import { daysBetween, formatDay, lastManualUpdate } from '../../logic/progress';
import { patchDevice, useApp } from '../../model/store';
import { navigate, useRoute } from '../../router';
import { paydayName } from './HomeCards';
import { whenSplashGone } from './Splash';

/** Dev build only: plays the payday screen on demand (the button in the dev banner). */
export const PREVIEW_PAYDAY = 'finpair-preview-payday';

const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';

/**
 * Payday takes over the screen: the first time Home opens in a payday nobody
 * has updated yet, once per phone. A gold calendar fills like one of Pot
 * Filler's pots, rings go out across the screen, and the update is one tap
 * away. "Not now" puts the calendar where the reminder stays: on Home's
 * payday card.
 *
 * It's there before the welcome splash lifts, so the one leads into the other
 * without a flash of Home between them.
 */
export function PaydayMoment() {
  const app = useApp();
  const route = useRoute();
  const [open, setOpen] = useState<'due' | 'preview' | null>(null);
  const [playing, setPlaying] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const leaving = useRef(false);

  const month = app ? paydayMomentDue(app.state, app.device.paydaySeen, new Date()) : null;
  const latest = useRef({ month, route });
  latest.current = { month, route };

  // Looked at as the app opens, and when it comes back to the front (an
  // installed app can stay open from one day to the next). Not on finishing
  // setup, when the couple have only just typed everything in.
  useLayoutEffect(() => {
    if (!app) return;
    const look = () => {
      if (document.visibilityState === 'visible' && latest.current.month && latest.current.route === '/') setOpen('due');
    };
    look();
    const preview = () => setOpen('preview');
    document.addEventListener('visibilitychange', look);
    window.addEventListener(PREVIEW_PAYDAY, preview);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener(PREVIEW_PAYDAY, preview);
    };
  }, [!!app]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    let buzz = 0;
    leaving.current = false;
    // Nothing behind it can be tapped, tabbed to or scrolled.
    const shell = document.querySelector<HTMLElement>('.shell');
    if (shell) shell.inert = true;
    document.documentElement.style.overflow = 'hidden';
    whenSplashGone(() => {
      if (!live) return;
      setPlaying(true);
      // The rings go out from the middle of the calendar.
      const spot = mark.current?.getBoundingClientRect();
      if (spot) root.current?.style.setProperty('--mark-y', `${spot.top + spot.height / 2}px`);
      root.current?.focus({ preventScroll: true });
      if (open === 'due' && latest.current.month) void patchDevice({ paydaySeen: latest.current.month });
      // As the rings go out.
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) buzz = window.setTimeout(() => navigator.vibrate?.([14, 70, 26]), 860);
    });
    return () => {
      live = false;
      clearTimeout(buzz);
      if (shell) shell.inert = false;
      document.documentElement.style.overflow = '';
    };
  }, [open]);

  // The other phone's update arrived, or a notification opened another page.
  const overtaken = open === 'due' && !!app && paydaySummary(app.state, new Date()).status !== 'waiting';
  useEffect(() => {
    if (open && !leaving.current && (overtaken || route !== '/')) close();
  }, [open, overtaken, route]);

  function close() {
    setOpen(null);
    setPlaying(false);
  }

  function leave(to: 'update' | 'later') {
    const el = root.current;
    const tile = mark.current;
    if (leaving.current || !el || !tile) return;
    leaving.current = true;
    if (to === 'update') navigate('/update');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const seat = to === 'later' && !reduce ? document.querySelector<HTMLElement>('.home-card .payday-mark') : null;
    const spot = seat?.getBoundingClientRect();
    if (!seat || !spot || spot.top < 0 || spot.bottom > innerHeight) {
      const fade = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: 'ease-out', fill: 'forwards' });
      fade.finished.then(close, close);
      return;
    }
    // The words go first, then the calendar flies to its place on the card as
    // Home comes up behind it.
    el.classList.add('leaving');
    const from = tile.getBoundingClientRect();
    const dx = spot.left + spot.width / 2 - (from.left + from.width / 2);
    const dy = spot.top + spot.height / 2 - (from.top + from.height / 2);
    const look = getComputedStyle(seat);
    seat.style.visibility = 'hidden';
    const timing = { duration: 520, delay: 80, easing: EASE_OUT, fill: 'forwards' as const };
    const flight = [
      tile.animate([{ transform: 'none' }, { transform: `translate(${dx}px, ${dy}px) scale(${spot.width / from.width})` }], timing),
      tile.animate([{}, { backgroundColor: look.backgroundColor, color: look.color }], timing),
      el.animate([{ backgroundColor: getComputedStyle(el).backgroundColor }, { backgroundColor: 'transparent' }], {
        ...timing,
        // Once the words have gone, so they're never seen over Home.
        delay: 130,
        duration: 360,
      }),
    ];
    const land = () => {
      seat.style.visibility = '';
      close();
      document.querySelector<HTMLElement>('.home-card.payday button')?.focus({ preventScroll: true });
    };
    Promise.all(flight.map((a) => a.finished)).then(land, land);
  }

  if (!open || !app) return null;

  const today = localDay(new Date());
  const { window: days } = paydaySummary(app.state, new Date());
  const last = lastManualUpdate(app.state);
  const ago = last ? daysBetween(last, today) : 0;
  return (
    <div
      ref={root}
      class={`payday-moment ${playing ? 'playing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="payday-moment-title"
      aria-describedby="payday-moment-text"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') leave('later');
      }}
    >
      <div class="payday-moment-light" aria-hidden="true">
        <span class="payday-moment-wash" />
        <span class="payday-moment-ring" />
        <span class="payday-moment-ring second" />
      </div>
      <div class="payday-moment-hero">
        <div class="payday-moment-stage">
          <span class="payday-moment-mark" ref={mark} aria-hidden="true">
            <span class="payday-moment-fill" />
            {/* The card's calendar (Icon.tsx), drawn in, with the day then marked on it. */}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path
                class="payday-moment-page"
                pathLength={1}
                d="M5.5 5.5h13A1.5 1.5 0 0 1 20 7v11.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5V7a1.5 1.5 0 0 1 1.5-1.5z"
              />
              <path class="payday-moment-rule" d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
              <path class="payday-moment-day" d="M12 14.5h.01" />
            </svg>
          </span>
        </div>
        <h1 id="payday-moment-title">{today === days.opens ? 'It’s payday' : paydayName(days)}</h1>
        <p id="payday-moment-text">
          Put in your latest balances and see how you both did this month.
          {last && ago > 0 && (
            <span class="payday-moment-last">
              Last updated {formatDay(last)}, {ago} day{ago === 1 ? '' : 's'} ago.
            </span>
          )}
        </p>
      </div>
      <div class="payday-moment-actions">
        <button class="btn-primary btn-big" onClick={() => leave('update')}>
          Update balances
        </button>
        <button class="btn-quiet btn-big" onClick={() => leave('later')}>
          Not now
        </button>
      </div>
    </div>
  );
}
