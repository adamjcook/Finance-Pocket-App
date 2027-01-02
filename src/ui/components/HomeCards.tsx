import { useEffect, useRef, useState } from 'preact/hooks';
import { wholeChanges, type CheckIn } from '../../logic/checkin';
import { paydaySummary, windowMonthName } from '../../logic/payday';
import type { PaydayWindow } from '../../../worker/src/payday';
import type { DeviceState, SyncedState } from '../../model/types';
import {
  cardForecast,
  EMPTY_NEWS_MEMORY,
  homeNews,
  rememberDismissed,
  rememberForecast,
  rememberShown,
} from '../../logic/news';
import { formatMoneyWhole } from '../../logic/money';
import { daysBetween, formatDay } from '../../logic/progress';
import { getStore, mutate, patchDevice } from '../../model/store';
import { addSnapshots, voidSnapshot } from '../../model/repo';
import { navigate } from '../../router';
import { CountUp } from './CountUp';
import { Gilt } from './Gilt';
import { Icon } from './Icon';
import { showUndo } from './UndoToast';

const MOST_MILESTONES = 3;

/**
 * The payday summary: how the two of you did this payday, every update
 * either of you saved added together (see logic/payday.ts), with any
 * milestones worth naming. Worked out from the shared history, so both
 * phones show the same one, and it never says who updated. While payday is
 * still on, more updates can be added (and the phone that saved the latest
 * can take it back); after that it goes, leaving its total beside net worth.
 * Changes that went the wrong way are stated plainly, never as a
 * telling-off, with one line of what's still true.
 */
export function CheckInCard({
  checkIn,
  payday,
  open = false,
  perspective,
  currency,
  undoIds = null,
  undoneIds = null,
  celebrate = false,
  countFrom = 0,
  onDismiss,
}: {
  /** Null once the payday's only update has been undone. */
  checkIn: CheckIn | null;
  /** "Our November payday" and its days ("24 Nov – 2 Dec"), or for a late update the day it was made. */
  payday: { name: string; days: string; late: boolean } | null;
  /** Payday is still on: more updates count. */
  open?: boolean;
  /** For a month that went the wrong way: what's still true. */
  perspective: string | null;
  currency: string;
  /** The latest update's balances, on the phone that saved it, to undo. */
  undoIds?: string[] | null;
  /** With no check-in: the undone update's balances, to put back. */
  undoneIds?: string[] | null;
  /** Net worth went up: the card arrives with a little more ceremony, and its total counts up. */
  celebrate?: boolean;
  /** Where that count starts: the payday's total before the latest update. */
  countFrom?: number;
  onDismiss?: () => void;
}) {
  const card = useRef<HTMLElement>(null);
  const undo = async () => {
    const { device, state } = getStore();
    const gone = new Set(state.voids.map((v) => v.snapshotId));
    const ids = (undoIds ?? []).filter((id) => !gone.has(id));
    await mutate((s) => ids.reduce((acc, id) => voidSnapshot(acc, { deviceId: device.deviceId }, id), s));
    // The card now says so itself if that was payday's only update. If not it
    // just shows smaller figures, so say it over the top.
    if (paydaySummary(getStore().state, new Date()).status === 'open') {
      showUndo('Update undone.', () => putBack(ids), 'Put it back');
    }
    card.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  };

  if (!checkIn) {
    return (
      <section class="home-card checkin" ref={card} tabIndex={-1} aria-label="Update undone">
        <div class="home-card-head">
          <PaydayMark />
          <h2 class="grow">Update undone</h2>
          {onDismiss && (
            <button class="btn-icon btn-quiet" aria-label="Dismiss" onClick={onDismiss}>
              <Icon name="x" size={18} />
            </button>
          )}
        </div>
        <p class="home-card-text">Your balances are back as they were before it.</p>
        <div class="checkin-actions after-undo">
          {undoneIds && (
            <button class="btn-sm" onClick={() => void putBack(undoneIds)}>
              Put it back
            </button>
          )}
          <button class="btn-sm btn-quiet" onClick={() => navigate('/update')}>
            Update again
          </button>
        </div>
      </section>
    );
  }

  const change = (minor: number) => `${minor > 0 ? 'up' : 'down'} ${formatMoneyWhole(Math.abs(minor), currency)}`;
  // What moved of the couple's own money, and what it comes to. Debts count
  // the other way round in the sum, so each is added as its effect on net worth.
  const own = [
    { label: 'Card debt', effect: -checkIn.cardChange, sign: -1, has: checkIn.has.cards },
    { label: 'Loans', effect: -checkIn.loanChange, sign: -1, has: checkIn.has.loans },
    { label: 'Savings', effect: checkIn.savingsChange, sign: 1, has: checkIn.has.savings },
  ].filter((l) => l.has && l.effect !== 0);
  const whole = wholeChanges(own.map((l) => l.effect));
  const ownLines = own.map((l, i) => ({ label: l.label, change: whole.parts[i] * l.sign })).filter((l) => l.change !== 0);
  const net = whole.total;
  // The pension and a child's ISA get their own lines, under the total: they
  // aren't part of it, or of the "how did we do" judgement below.
  const heldLines = [
    { label: checkIn.labels.pension, change: checkIn.has.pension ? checkIn.pensionChange : 0 },
    { label: checkIn.labels.junior, change: checkIn.has.junior ? checkIn.juniorChange : 0 },
  ].filter((l) => Math.round(l.change / 100) !== 0);
  // Judged on the whole picture: a new low for the cards doesn't make a month
  // where savings fell by much more a "nicely done" one.
  const anyGood = net > 0 || (net === 0 && checkIn.netChange >= 0 && checkIn.milestones.length > 0);
  const verdict = anyGood ? 'Nicely done' : 'Updated';
  // Pension / Junior ISA milestones are shown too, after the couple's own; a
  // few at most, as they're all in "Our story so far".
  const milestones = [...checkIn.milestones, ...checkIn.heldMilestones].slice(0, MOST_MILESTONES);

  return (
    <section class={`home-card checkin ${celebrate ? 'celebrate' : ''}`} ref={card} tabIndex={-1} aria-label={payday?.name}>
      {/* Gold is for a payday to be pleased with; its light waits for the confetti to clear. */}
      {anyGood && <Gilt key={checkIn.at} delay={celebrate ? 2300 : 400} />}
      <JustSaved at={checkIn.at} text={`${anyGood ? 'Nicely done' : 'Balances updated'}.${net !== 0 ? ` Net worth ${change(net)}.` : ''}`} />
      <div class="home-card-head">
        <PaydayMark />
        <div class="grow">
          <h2>{payday?.name}</h2>
          {payday && <PaydayLine status={payday.late ? verdict : `${verdict} so far`} days={payday.days} />}
        </div>
      </div>
      {ownLines.length + heldLines.length > 0 ? (
        <ul class="checkin-lines">
          {ownLines.map((l) => (
            <li key={l.label}>
              <span>{l.label}</span>
              <strong class="num">{change(l.change)}</strong>
            </li>
          ))}
          {ownLines.length > 0 && (
            <li class="checkin-total" key="total">
              <span>
                Net worth<span class="visually-hidden"> in total</span>
              </span>
              {net === 0 ? (
                <strong class="level">no change</strong>
              ) : (
                <strong class={`num ${net > 0 ? 'positive' : ''}`}>
                  <span class="checkin-way">{net > 0 ? 'up' : 'down'}</span>{' '}
                  <span class="checkin-sum">
                    {celebrate ? (
                      <CountUp from={Math.max(0, countFrom)} to={net} currency={currency} />
                    ) : (
                      formatMoneyWhole(Math.abs(net), currency)
                    )}
                  </span>
                </strong>
              )}
            </li>
          )}
          {heldLines.map((l) => (
            <li key={l.label}>
              <span>{l.label}</span>
              <strong class="num">{change(l.change)}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p class="home-card-text">
          {open ? 'Balances saved. Nothing in your totals has moved yet.' : 'Nothing in your totals moved this payday.'}
        </p>
      )}
      {net < 0 && perspective && <p class="checkin-perspective">{perspective}</p>}
      {milestones.length > 0 && (
        <ul class="milestones">
          {milestones.map((m, i) => (
            <li key={m} style={`--i:${i}`}>
              <span class="milestone-mark" aria-hidden="true">
                <Icon name="check" size={14} />
              </span>
              {m}
            </li>
          ))}
        </ul>
      )}
      {(open || undoIds) && (
        <div class="checkin-actions">
          {open && (
            <button class="btn-sm" onClick={() => navigate('/update')}>
              <Icon name="update" size={16} />
              Add more
            </button>
          )}
          {undoIds && (
            <button class="btn-sm btn-quiet checkin-undo" onClick={() => void undo()}>
              Undo the last update
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** "Our November payday": the card's heading, and what its result is called afterwards. */
export function paydayName(window: PaydayWindow): string {
  return `Our ${windowMonthName(window)} payday`;
}

/** Save an undone update's balances again. An undo can't itself be undone, as phones only ever add to the history. */
async function putBack(ids: string[]): Promise<void> {
  const { device, state } = getStore();
  const now = new Date().toISOString();
  const entries = state.snapshots
    .filter((s) => ids.includes(s.id))
    .map((s) => ({ accountId: s.accountId, balance: s.balance, at: now }));
  // It has had its moment already.
  await patchDevice({ checkIn: { key: `${device.deviceId}:${now}`, celebrated: true, dismissed: false } });
  await mutate((s) => addSnapshots(s, { deviceId: device.deviceId, now }, entries, device.me ?? null));
}

/**
 * Tells a screen reader the outcome of the update just saved. Filled in a
 * moment after the card arrives, as text already there on arrival isn't read.
 */
function JustSaved({ at, text }: { at: string; text: string }) {
  const [said, setSaid] = useState('');
  useEffect(() => {
    if (Date.now() - Date.parse(at) > 60_000) return;
    const timer = setTimeout(() => setSaid(text), 300);
    return () => clearTimeout(timer);
  }, [at]);
  return (
    <span class="visually-hidden" role="status">
      {said}
    </span>
  );
}

/**
 * The payday card and the payday summary it turns into share a calendar
 * mark and a "Our payday" line, so the two read as one thing: payday's own
 * card, apart from the news line under it.
 */
function PaydayMark() {
  return (
    <span class="payday-mark" aria-hidden="true">
      <Icon name="calendar" size={18} />
    </span>
  );
}

function PaydayLine({ status, days }: { status: string; days: string }) {
  return (
    <p class="payday-line">
      <strong>{status}</strong> · <span class="payday-days">{days}</span>
    </p>
  );
}

/**
 * Shown on Home from the start of payday until the first update of it, so
 * the monthly update is one tap from where the app opens.
 */
export function PaydayCard({
  window,
  today,
  lastUpdate,
  days,
}: {
  window: PaydayWindow;
  today: string;
  lastUpdate: string | null;
  /** The payday's days, as its summary will show them. */
  days: string;
}) {
  const isToday = today === window.opens;
  const name = paydayName(window);
  const since = lastUpdate ? daysBetween(lastUpdate, today) : null;
  return (
    <section class="home-card payday">
      <Gilt delay={400} />
      <div class="home-card-head">
        <PaydayMark />
        <div class="grow">
          <h2>{isToday ? 'It’s payday' : name}</h2>
          <PaydayLine status={isToday ? name : 'Time to update'} days={days} />
        </div>
      </div>
      <p class="home-card-text">
        {lastUpdate
          ? `Last updated ${formatDay(lastUpdate)}${since !== null && since > 0 ? `, ${since} day${since === 1 ? '' : 's'} ago` : ''}.`
          : 'No balances typed in yet. A minute now starts the picture.'}
      </p>
      <button class="btn-primary btn-big" onClick={() => navigate('/update')}>
        <Icon name="update" size={18} />
        Update balances
      </button>
    </section>
  );
}

/**
 * One line of news, only on days there is some (see logic/news.ts). Always
 * mounted so this phone keeps noticing forecast changes; renders nothing when
 * quiet. It has its own place under the payday card or summary rather than
 * waiting for payday to pass; beside the summary it leaves out the
 * milestones the summary already names.
 */
export function NewsLine({
  state,
  device,
  today,
  besideSummary,
}: {
  state: SyncedState;
  device: DeviceState;
  today: string;
  besideSummary: boolean;
}) {
  const memory = device.news ?? EMPTY_NEWS_MEMORY;
  const forecast = cardForecast(state, today);
  useEffect(() => {
    const next = rememberForecast(memory, forecast, today);
    if (next !== memory) void patchDevice({ news: next });
  }, [forecast]);

  const news = homeNews(state, today, memory, { besideSummary });
  useEffect(() => {
    if (!news) return;
    const next = rememberShown(memory, news.key, today);
    if (next !== memory) void patchDevice({ news: next });
  }, [news?.key]);

  if (!news) return null;
  return (
    <section class="home-card news" aria-live="polite">
      <p>
        {news.text}
        {news.action && (
          <>
            {' '}
            <a class="news-action" href={news.action.href}>
              {news.action.label}
            </a>
          </>
        )}
      </p>
      <button
        class="btn-icon btn-quiet"
        aria-label="Dismiss"
        onClick={() => void patchDevice({ news: rememberDismissed(memory, news.key) })}
      >
        <Icon name="x" size={18} />
      </button>
    </section>
  );
}
