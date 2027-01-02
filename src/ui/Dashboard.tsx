import { useEffect, useState } from 'preact/hooks';
import { useApp, patchDevice } from '../model/store';
import {
  debtProgress,
  changeSince,
  formatDay,
  growthProgress,
  lastManualUpdate,
  loanProgress,
  netWorthSeries,
  toDay,
  todayISO,
} from '../logic/progress';
import { formatMoneyWhole } from '../logic/money';
import { dayRange, localDay, paydaySummary, windowMonthName } from '../logic/payday';
import { checkInFor, latestUpdateBatch } from '../logic/checkin';
import { cardForecast } from '../logic/news';
import { ourStory } from '../logic/story';
import { storyTeaser } from './Story';
import { heldCardAccounts, heldCardName, HeldRows, potAccounts, PotCard } from './Held';
import { whenSplashGone } from './components/Splash';
import { LogoMark } from './components/LogoMark';
import { Confetti } from './components/Confetti';
import { navigate } from '../router';
import { CheckInCard, NewsLine, PaydayCard } from './components/HomeCards';
import { DebtCard, LoansCard, SavingsCard } from './components/HomeSections';
import { useCardReorder } from './useCardReorder';
import type { Account, DashboardSectionKey, DeviceState, SyncedState } from '../model/types';
import { latestBalances } from '../model/repo';
import { Icon } from './components/Icon';
import { Chart } from './components/Chart';
import { APP_NAME } from '../appName';

const SECTION_META: Record<DashboardSectionKey, { heading: string }> = {
  growth: { heading: 'Savings & investments' },
  debt: { heading: 'Credit card debt' },
  loans: { heading: 'Loans' },
  pot: { heading: 'Our pension pot' },
  held: { heading: 'Held apart' },
};

/** Home. Waits for the stored data, then shows it. */
export function Dashboard() {
  const app = useApp();
  return app ? <Home state={app.state} device={app.device} /> : null;
}

function Home({ state, device }: { state: SyncedState; device: DeviceState }) {
  // The month's payday summary, from the shared history, so both phones show
  // the same one (see logic/payday.ts). Each save during it still gets its
  // own moment: the latest update's change, celebrated once per phone, which
  // the phone that saved it can undo. Each phone keeps its own note of
  // whether it has celebrated.
  const [celebrating, setCelebrating] = useState(false);
  const [confetti, setConfetti] = useState(false);
  // The net worth chart starts folded away; the chevron beside the line opens it.
  const [netChartOpen, setNetChartOpen] = useState(false);
  const day0 = toDay(todayISO());
  const summary = paydaySummary(state, new Date());
  const batch = latestUpdateBatch(state);
  const memo = batch && device.checkIn?.key === batch.key ? device.checkIn : null;
  const mine = !!batch && batch.deviceId === device.deviceId;
  const counted = !!batch && batch.ids.some((id) => summary.updateIds.includes(id));
  const lastUpdateIn = counted && summary.status === 'open' ? checkInFor(state, batch!, day0) : null;
  // While payday is on, everything on Home reports the whole of it, so net
  // worth and the cards never disagree with the summary above them.
  const checkIn = summary.status === 'open' ? summary.checkIn : null;
  // Undoing the payday's only update: say so, with a way to do it again.
  const undone =
    !!batch && batch.voided && mine && summary.status === 'waiting' && localDay(batch.at) >= summary.window.opens && !memo?.dismissed;
  // Each update that leaves you better off, unless payday as a whole is still down.
  const shouldCelebrate = !!lastUpdateIn && lastUpdateIn.netChange > 0 && checkIn!.netChange > 0 && !memo?.celebrated;

  // A better-off update plays its moment once per phone: on the saving phone
  // on arriving Home, on the other the first time Home opens after syncing —
  // after the welcome splash, so it isn't hidden behind it.
  useEffect(() => {
    if (!shouldCelebrate || !batch) return;
    let live = true;
    let buzz = 0;
    whenSplashGone(() => {
      if (!live) return;
      setCelebrating(true);
      setConfetti(true);
      void patchDevice({ checkIn: { key: batch.key, celebrated: true, dismissed: false } });
      // One light tap as the count lands, alongside the logo's pulse.
      buzz = window.setTimeout(() => navigator.vibrate?.(15), 1050);
    });
    return () => {
      live = false;
      clearTimeout(buzz);
    };
  }, [batch?.key, shouldCelebrate]);
  const dismissCheckIn = () => {
    if (batch) void patchDevice({ checkIn: { key: batch.key, celebrated: memo?.celebrated ?? true, dismissed: true } });
  };

  const { settings } = state;
  const currency = settings.currency;
  const today = toDay(todayISO());
  const debt = debtProgress(state, today);
  const growth = growthProgress(state, today);
  const loans = loanProgress(state, today);
  // Archived loans still count in the history, but once every loan is archived
  // (paid off / closed) the Loans card drops away.
  const showLoans =
    loans.series.length > 0 && state.accounts.some((a) => a.kind === 'loan' && !a.archived);
  const netWorth = growth.current - debt.current - loans.current;
  // The same total day by day: savings and investments less cards and loans.
  const netSeries = netWorthSeries(state, today);
  // Net worth's move, over the same window as the cards below it.
  const netChange = checkIn ? checkIn.netChange : growth.delta30 - debt.delta30 - loans.delta30;

  // Pensions and Junior ISAs, never in net worth: the pension pot once there
  // are two, and one compact card for the rest.
  const pots = potAccounts(state, today);
  const held = heldCardAccounts(state, pots);

  // Each held account's move this payday, so its row agrees with the card
  // above (balances now vs without the payday's updates).
  const heldNow = new Map<string, number>();
  const heldBefore = new Map<string, number>();
  if (checkIn) {
    const ids = new Set(summary.updateIds);
    for (const [id, snap] of latestBalances(state)) heldNow.set(id, snap.balance);
    for (const [id, snap] of latestBalances({ ...state, snapshots: state.snapshots.filter((s) => !ids.has(s.id)) })) {
      heldBefore.set(id, snap.balance);
    }
  }
  const names = `${settings.partnerAName} & ${settings.partnerBName}`;
  const changeWindow = checkIn ? 'this payday' : 'last 30 days';
  // For a check-in that went the wrong way: one line of what's still true.
  const perspective =
    debt.pct >= 1
      ? `Still ${Math.round(debt.pct)}% of your card debt cleared overall. One month doesn't undo that.`
      : loans.pct >= 1
        ? `Still ${Math.round(loans.pct)}% of your loans paid off overall. One month doesn't undo that.`
        : growth.current > 0
          ? `Your savings still stand at ${formatMoneyWhole(growth.current, currency)}.`
          : null;
  const hasAccounts = state.accounts.some((a) => !a.archived);
  // When the cards would be clear at the last three months' pace (as of the last update).
  const forecast = debt.current > 0 ? cardForecast(state, today) : null;
  const teaser = storyTeaser(ourStory(state, today));
  const lastUpdate = lastManualUpdate(state);
  const paydayDue = hasAccounts && summary.status === 'waiting' && !undone;
  const paydayOpen = !!summary.checkIn && summary.status === 'open';
  // What's moved since the payday summary closed, for mid-month glances. Not
  // shown while payday is still happening: the summary is telling that story.
  const since = summary.closes;
  const verdictParts = [
    { label: 'card debt', change: changeSince(debt.series, debt.current, since), goodWhen: 'down' },
    { label: 'loans', change: changeSince(loans.series, loans.current, since), goodWhen: 'down' },
    { label: 'savings', change: changeSince(growth.series, growth.current, since), goodWhen: 'up' },
  ]
    .filter((m) => m.change !== 0)
    .map((m) => ({ ...m, good: m.goodWhen === 'down' ? m.change < 0 : m.change > 0 }));
  // Once it's over, how it went stays beside net worth until the next one.
  const paydayResult = summary.status === 'closed' ? summary.checkIn!.netChange : 0;
  const paydayName = `Our ${windowMonthName(summary.window)} payday`;
  const monthVerdict = summary.status === 'closed' && verdictParts.length > 0 ? verdictParts : null;
  const visible = device.dashboardOrder.filter(
    (k) =>
      (k !== 'loans' || showLoans) &&
      (k !== 'pot' || pots.length > 0) &&
      (k !== 'held' || held.length > 0),
  );
  const { editing, setEditing, dragKey, dragOffset, reordering, startDrag, continueDrag, endDrag, moveBy, shiftFor, setRef } =
    useCardReorder(device.dashboardOrder, visible);

  const cardProps = { state, today, checkIn, window: changeWindow };
  const heldProps = {
    state,
    today,
    window: changeWindow,
    change: (a: Account, p: { delta30: number }) =>
      checkIn ? (heldNow.get(a.id) ?? 0) - (heldBefore.get(a.id) ?? 0) : p.delta30,
  };
  const sectionBody = (key: DashboardSectionKey) => {
    if (key === 'pot') return <PotCard {...heldProps} pots={pots} />;
    if (key === 'held') return <HeldRows {...heldProps} accounts={held} />;
    if (key === 'debt') return <DebtCard {...cardProps} progress={debt} forecast={forecast} />;
    if (key === 'loans') return <LoansCard {...cardProps} progress={loans} />;
    return <SavingsCard {...cardProps} device={device} progress={growth} />;
  };

  return (
    <div>
      <header class="dash-top">
        <LogoMark class="app-logo" celebrate={celebrating} />
        <h1>{APP_NAME}</h1>
        <p class="subtitle">
          {settings.partnerAName} &amp; {settings.partnerBName}
        </p>
      </header>

      {/* The payday summary shows only while payday is on; once its window
          has closed, a line beside net worth takes over. */}
      {paydayOpen ? (
        <CheckInCard
          checkIn={summary.checkIn!}
          names={names}
          payday={
            // A late update is that one day's, and there's no more of it to come.
            summary.closes === summary.window.closes
              ? { label: 'Our payday so far', days: dayRange(summary.window.opens, summary.closes) }
              : { label: paydayName, days: `updated ${dayRange(summary.closes, summary.closes)}` }
          }
          open
          perspective={perspective}
          currency={currency}
          undoIds={mine && lastUpdateIn && !batch!.voided ? batch!.ids : null}
          celebrate={celebrating}
          countFrom={checkIn!.netChange - (lastUpdateIn?.netChange ?? 0)}
        />
      ) : undone ? (
        <CheckInCard checkIn={null} names={names} payday={null} currency={currency} perspective={null} undoneIds={batch!.ids} onDismiss={dismissCheckIn} />
      ) : (
        paydayDue && <PaydayCard window={summary.window} today={localDay(new Date())} lastUpdate={lastUpdate}
            names={names}
            days={dayRange(summary.window.opens, summary.closes)}
          />
      )}
      <NewsLine state={state} device={device} today={today} besideSummary={paydayOpen} />

      <section class="hero">
        {/* One line: what matters is which way it's going, so the change
            leads and the total sits beside it at an ordinary size. */}
        <div class="net-head">
        <p class="net-line">
          <span class="hero-label">Net worth</span>
          <span class={`net-worth num ${netWorth < 0 ? 'negative' : ''}`}>{formatMoneyWhole(netWorth, currency)}</span>
          {netChange !== 0 && (
            <span class="net-change">
              <span class={`delta ${netChange > 0 ? 'delta-up' : 'delta-flat'}`}>
                <Icon name={netChange > 0 ? 'up' : 'down'} />
                <span class="visually-hidden">{netChange > 0 ? 'up ' : 'down '}</span>
                {formatMoneyWhole(Math.abs(netChange), currency)}
              </span>
              <span class="delta-note">{changeWindow}</span>
            </span>
          )}
        </p>
        {netSeries.length > 1 && (
          <button
            class="net-toggle"
            aria-expanded={netChartOpen}
            aria-controls="net-chart"
            aria-label={netChartOpen ? 'Hide the net worth chart' : 'Show the net worth chart'}
            onClick={() => setNetChartOpen(!netChartOpen)}
          >
            <Icon name="chevron" size={20} class={`row-chevron ${netChartOpen ? 'open' : ''}`} />
          </button>
        )}
        </div>
        {/* Always mounted so it can fold shut as smoothly as it opens; inert
            while closed so it's out of the tab order and the screen reader. */}
        {netSeries.length > 1 && (
          <div class={`net-chart ${netChartOpen ? 'open' : ''}`} id="net-chart" inert={!netChartOpen}>
            <div class="net-chart-clip">
              <div class="net-chart-body">
                <Chart series={netSeries} currency={currency} color="var(--accent)" />
              </div>
            </div>
          </div>
        )}
        {confetti && checkIn && (
          // Bursts from the summary's total as its count lands; more when there's a milestone.
          <Confetti
            originSelector=".checkin-sum"
            delay={1000}
            count={checkIn.milestones.length > 0 ? 64 : 40}
            onDone={() => setConfetti(false)}
          />
        )}
        {Math.round(paydayResult / 100) !== 0 && (
          <p class="month-verdict payday-result">
            {paydayName}: {paydayResult > 0 ? 'up' : 'down'}{' '}
            <strong class={`num ${paydayResult > 0 ? 'positive' : ''}`}>{formatMoneyWhole(Math.abs(paydayResult), currency)}</strong>
          </p>
        )}
        {monthVerdict && (
          <p class="month-verdict">
            {Math.round(paydayResult / 100) !== 0 ? 'Since then' : 'Since our payday'}:{' '}
            {monthVerdict.map((m, i) => (
              <span key={m.label}>
                {i > 0 && ' · '}
                {m.label} {m.change < 0 ? 'down' : 'up'}{' '}
                <strong class={`num ${m.good ? 'positive' : ''}`}>{formatMoneyWhole(Math.abs(m.change), currency)}</strong>
              </span>
            ))}
          </p>
        )}
        {lastUpdate && <div class="hero-note">Balances as of {formatDay(lastUpdate)}</div>}
      </section>

      {!hasAccounts && (
        <section class="home-card">
          <div class="home-card-head">
            <h2>Start with your accounts</h2>
          </div>
          <p class="home-card-text">
            Add your cards, loans and savings, and their balances. Home fills in from there.
          </p>
          <button class="btn-primary btn-big" onClick={() => navigate('/accounts/new')}>
            Add your first account
          </button>
        </section>
      )}

      {visible.map((key) => {
        const meta = { heading: key === 'held' ? heldCardName(held) : SECTION_META[key].heading };
        const dragging = dragKey === key;
        const shift = dragging ? 0 : shiftFor(key);
        return (
          <div
            key={key}
            ref={setRef(key)}
            class={`dash-section ${dragging ? 'dragging' : ''} ${shift ? 'shifting' : ''}`}
            style={
              dragging
                ? `transform:translateY(${dragOffset}px)`
                : shift
                  ? `transform:translateY(${shift}px)`
                  : undefined
            }
          >
            <h2>
              {meta.heading}
              {editing && (
                <span class="reorder-controls">
                  <button
                    type="button"
                    class="drag-handle"
                    aria-label={`Move ${meta.heading} up`}
                    disabled={visible.indexOf(key) === 0}
                    onClick={() => moveBy(key, -1)}
                  >
                    <Icon name="up" size={16} />
                  </button>
                  <button
                    type="button"
                    class="drag-handle"
                    aria-label={`Move ${meta.heading} down`}
                    disabled={visible.indexOf(key) === visible.length - 1}
                    onClick={() => moveBy(key, 1)}
                  >
                    <Icon name="down" size={16} />
                  </button>
                  <button
                    type="button"
                    class="drag-handle"
                    aria-label={`Drag to reorder ${meta.heading}`}
                    onPointerDown={(e) => startDrag(key, e)}
                    onPointerMove={continueDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                  >
                    <Icon name="grip" size={18} />
                  </button>
                </span>
              )}
            </h2>
            {!reordering && sectionBody(key)}
          </div>
        );
      })}

      {teaser && !reordering && (
        <a class="home-card story-link" href="#/story">
          <span class="moment-mark" aria-hidden="true">
            <Icon name="sparkle" size={15} />
          </span>
          <span class="story-link-text">
            <span class="story-link-title">Our story so far</span>
            <span class="story-link-sub">
              {teaser.count} moment{teaser.count === 1 ? '' : 's'} · latest: {teaser.latest.title}
            </span>
          </span>
          <Icon name="chevron" size={18} class="row-chevron" />
        </a>
      )}

      {visible.length > 1 && (
        <button class={`btn-sm ${editing ? 'btn-primary' : 'btn-quiet'} reorder-toggle`} onClick={() => setEditing(!editing)}>
          {editing ? 'Done' : 'Reorder cards'}
        </button>
      )}
    </div>
  );
}

