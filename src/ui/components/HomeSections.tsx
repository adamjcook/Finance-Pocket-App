import type { CheckIn } from '../../logic/checkin';
import { formatMoneyWhole } from '../../logic/money';
import {
  dueWithinMonth,
  effectiveSnapshots,
  formatDay,
  monthlyToTarget,
  toDay,
  type DebtProgress,
  type GrowthProgress,
} from '../../logic/progress';
import { latestBalances, lineage, roleName } from '../../model/repo';
import { GROWTH_KINDS, OWED_KINDS, POT_KINDS, type Account, type DeviceState, type SyncedState } from '../../model/types';
import { Avatar } from './Avatar';
import { Chart } from './Chart';
import { Icon } from './Icon';
import { ProgressRing } from './ProgressRing';

/**
 * Home's three money cards (credit card debt, loans, savings & investments)
 * and the per-account goals shown inside them. Dashboard.tsx lays them out.
 */

interface Pot {
  account: Account;
  name: string;
  current: number;
  goal: number;
  pct: number;
  monthly: number | null;
}

interface Payoff {
  account: Account;
  name: string;
  current: number;
  peak: number;
  pct: number;
  monthly: number | null;
}

/**
 * Per-account goals (set on each account's form): savings pots have a target
 * to save up to; cards and loans have a date to pay them off by.
 */
export function accountGoals(state: SyncedState, today: string): { pots: Pot[]; payoffs: Payoff[] } {
  const balances = latestBalances(state);
  const pots = state.accounts
    .filter((a) => !a.archived && POT_KINDS.includes(a.kind) && (a.goalMinor ?? 0) > 0)
    .map((a) => {
      const current = balances.get(a.id)?.balance ?? 0;
      const goal = a.goalMinor!;
      return {
        account: a,
        name: roleName(state, a),
        current,
        goal,
        pct: Math.max(0, Math.min(100, (current / goal) * 100)),
        monthly: monthlyToTarget(current, goal, 'up', a.goalDate ?? null, today),
      };
    })
    .sort((x, y) => y.pct - x.pct);
  const effective = effectiveSnapshots(state.snapshots, state.voids);
  const payoffs = state.accounts
    .filter((a) => !a.archived && OWED_KINDS.includes(a.kind) && a.goalDate)
    .map((a) => {
      const current = balances.get(a.id)?.balance ?? 0;
      // Progress is measured from the most this account has owed, counting
      // the cards it moved from: a balance transfer doesn't reset it.
      const ids = new Set(lineage(state, a.id));
      const peak = effective.reduce((m, s) => (ids.has(s.accountId) ? Math.max(m, s.balance) : m), current);
      return {
        account: a,
        name: roleName(state, a),
        current,
        peak,
        pct: peak > 0 ? Math.max(0, Math.min(100, ((peak - current) / peak) * 100)) : 100,
        monthly: monthlyToTarget(current, 0, 'down', a.goalDate, today),
      };
    })
    .sort((x, y) => x.account.goalDate!.localeCompare(y.account.goalDate!));
  return { pots, payoffs };
}

/** "Sept 2027": a goal row has room for the month, not the full date. */
const monthYear = (day: string) =>
  new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** "30 Dec": a recent day, short enough to keep the Trading 212 line to one line. */
const shortDay = (day: string) =>
  new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * A goal row's one line under its bar: what it takes each month and by when.
 * Kept to one line so several goals stay calm; the figures above already say
 * how far there is to go.
 */
function MonthlyNote({ monthly, date, verb, currency, today }: { monthly: number | null; date: string; verb: string; currency: string; today: string }) {
  if (monthly === null) return <>The date ({formatDay(date)}) has passed. Set a new one on the account</>;
  if (dueWithinMonth(today, date)) return <>Due this month, {formatDay(date)}</>;
  return (
    <>
      <span class="num pot-monthly">{formatMoneyWhole(monthly, currency)} a month</span> to {verb} by {monthYear(date)}
    </>
  );
}

/** Each card's or loan's own pay-off goal, shown inside its card rather than in a separate Goals card. */
function PayoffList({ state, payoffs, currency, today }: { state: SyncedState; payoffs: Payoff[]; currency: string; today: string }) {
  if (payoffs.length === 0) return null;
  return (
    <div class="pots payoffs">
      {payoffs.map((p) => (
        <div class="pot" key={p.account.id}>
          <div class="pot-head">
            <span class="pot-who">
              <Avatar state={state} account={p.account} size={28} />
              <span class="pot-name">{p.name}</span>
            </span>
            <span class="pot-figures num">
              <strong>{formatMoneyWhole(p.current, currency)}</strong> left
            </span>
          </div>
          <div class="goal-bar" role="img" aria-label={`${p.name}: ${p.pct.toFixed(0)}% paid off`}>
            <span style={`width:${p.pct}%`} />
          </div>
          <div class="pot-note">
            {p.current <= 0 ? (
              <span class="positive done-note">
                <Icon name="check" size={14} /> Paid off, well done
              </span>
            ) : (
              <MonthlyNote monthly={p.monthly} date={p.account.goalDate!} verb="clear it" currency={currency} today={today} />
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Savings-style goals ("£X of £Y"). */
function PotList({ state, pots, currency, today }: { state: SyncedState; pots: Pot[]; currency: string; today: string }) {
  if (pots.length === 0) return null;
  return (
    <div class="pots payoffs">
      {pots.map((p) => (
        <div class="pot" key={p.account.id}>
          <div class="pot-head">
            <span class="pot-who">
              <Avatar state={state} account={p.account} size={28} />
              <span class="pot-name">{p.name}</span>
            </span>
            <span class="pot-figures num">
              <strong>{formatMoneyWhole(p.current, currency)}</strong> of {formatMoneyWhole(p.goal, currency)}
            </span>
          </div>
          <div class="goal-bar" role="img" aria-label={`${p.name}: ${p.pct.toFixed(0)}% of goal`}>
            <span style={`width:${p.pct}%`} />
          </div>
          <div class="pot-note">
            {p.current >= p.goal ? (
              <span class="positive done-note">
                <Icon name="check" size={14} /> Goal reached, well done
              </span>
            ) : p.account.goalDate ? (
              <MonthlyNote monthly={p.monthly} date={p.account.goalDate} verb="reach it" currency={currency} today={today} />
            ) : (
              <>{formatMoneyWhole(p.goal - p.current, currency)} to go</>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

interface CardProps<P> {
  state: SyncedState;
  today: string;
  progress: P;
  /** The check-in on show, if any: the cards then show its change, not the last 30 days'. */
  checkIn: CheckIn | null;
  /** "since the last update" or "last 30 days", matching `checkIn`. */
  window: string;
}

export function DebtCard({ state, today, progress: debt, checkIn, window, forecast }: CardProps<DebtProgress> & { forecast: string | null }) {
  const currency = state.settings.currency;
  const { payoffs } = accountGoals(state, today);
  if (debt.baseline <= 0) {
    return (
      <div class="dash-body">
        <p class="empty-note">
          No credit-card accounts yet. Add your cards and their balances to start tracking the
          payoff together.
        </p>
      </div>
    );
  }
  return (
    <div class="dash-body">
      <div class="debt-hero">
        <ProgressRing pct={debt.pct} />
        <div class="grow">
          <div class="big-number">{formatMoneyWhole(debt.current, currency)}</div>
          <div class="figure-caption">left to clear</div>
          <Change change={checkIn ? checkIn.cardChange : debt.delta30} goodWhen="down" window={window} currency={currency} />
        </div>
      </div>
      <Chart series={debt.series} currency={currency} color="var(--debt-line)" />
      {forecast && (
        <p class="forecast-note">
          At this pace, the cards are clear by <strong>{monthName(forecast)}</strong>
        </p>
      )}
      <PayoffList state={state} payoffs={payoffs.filter((p) => p.account.kind === 'credit_card')} currency={currency} today={today} />
    </div>
  );
}

export function LoansCard({ state, today, progress: loans, checkIn, window }: CardProps<DebtProgress>) {
  const currency = state.settings.currency;
  const { payoffs } = accountGoals(state, today);
  return (
    <div class="dash-body">
      <div class="debt-hero">
        <ProgressRing pct={loans.pct} />
        <div class="grow">
          <div class="big-number">{formatMoneyWhole(loans.current, currency)}</div>
          <div class="figure-caption">still owed on loans</div>
          <Change change={checkIn ? checkIn.loanChange : loans.delta30} goodWhen="down" window={window} currency={currency} />
        </div>
      </div>
      {loans.series.length > 1 && <Chart series={loans.series} currency={currency} color="var(--debt-line)" />}
      <PayoffList state={state} payoffs={payoffs.filter((p) => p.account.kind === 'loan')} currency={currency} today={today} />
    </div>
  );
}

export function SavingsCard({ state, device, today, progress: growth, checkIn, window }: CardProps<GrowthProgress> & { device: DeviceState }) {
  const currency = state.settings.currency;
  if (growth.series.length === 0) {
    return (
      <div class="dash-body">
        <p class="empty-note">No savings or investments yet. Add a pot from Accounts and watch it grow here.</p>
      </div>
    );
  }
  // Savings pots' goals sit here, with the money they're saved from; pension
  // and Junior ISA goals are on the Held apart page.
  const savingsPots = accountGoals(state, today).pots.filter((p) => GROWTH_KINDS.includes(p.account.kind));

  // Trading 212 link: the linked account's move on its latest day, and its
  // overall gain from the Worker's latest reading.
  const t212Link = state.settings.t212;
  const t212Account = t212Link ? state.accounts.find((a) => a.id === t212Link.accountId && !a.archived) : undefined;
  let t212Day: { day: string; change: number } | null = null;
  if (t212Account) {
    const byDay = new Map<string, number>();
    for (const s of effectiveSnapshots(state.snapshots, state.voids)) {
      if (s.accountId === t212Account.id) byDay.set(toDay(s.at), s.balance);
    }
    const days = [...byDay.keys()].sort();
    if (days.length >= 2) {
      const [prev, last] = days.slice(-2);
      t212Day = { day: last, change: byDay.get(last)! - byDay.get(prev)! };
    }
  }
  const t212Latest = t212Account ? device.t212?.latest : null;
  const signed = (minor: number) => `${minor >= 0 ? '+' : '−'}${formatMoneyWhole(Math.abs(minor), currency)}`;

  return (
    <div class="dash-body">
      <div class="figure-row">
        <div class="grow">
          <div class="big-number">{formatMoneyWhole(growth.current, currency)}</div>
          <div class="figure-caption">saved and invested between you</div>
        </div>
        <Change
          change={checkIn ? checkIn.savingsChange : growth.delta30}
          goodWhen="up"
          window={window}
          currency={currency}
          stacked
        />
      </div>
      {/* The Trading 212 link's latest day and overall gain: one quiet
          line under the total, not a block of its own. */}
      {t212Account && (t212Day || t212Latest) && (
        <p class="t212-line">
          {roleName(state, t212Account)}
          {t212Day && (
            <>
              {' · '}
              <span class={`num ${t212Day.change >= 0 ? 'positive' : ''}`}>{signed(t212Day.change)}</span>{' '}
              {t212Day.day === today ? 'today' : `on ${shortDay(t212Day.day)}`}
            </>
          )}
          {t212Latest && t212Latest.costMinor > 0 && (
            <>
              {' · '}
              <span class={`num ${t212Latest.unrealisedMinor >= 0 ? 'positive' : ''}`}>
                {signed(t212Latest.unrealisedMinor)} ({((t212Latest.unrealisedMinor / t212Latest.costMinor) * 100).toFixed(1)}%)
              </span>{' '}
              overall
            </>
          )}
        </p>
      )}
      <Chart series={growth.series} currency={currency} color="var(--accent)" />
      <PotList state={state} pots={savingsPots} currency={currency} today={today} />
    </div>
  );
}

const monthName = (ym: string) =>
  new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * A total's recent move. Teal only for good news (debt down, savings up);
 * a move the wrong way is stated plainly in neutral grey, never dressed up.
 * The window is "since the last update" while a check-in is showing, so the
 * cards can't contradict the card above them; otherwise the last 30 days.
 */
function Change({
  change,
  goodWhen,
  window,
  currency,
  stacked = false,
}: {
  change: number;
  goodWhen: 'up' | 'down';
  window: string;
  currency: string;
  /** Pill above its note (beside a figure) rather than in a row with it. */
  stacked?: boolean;
}) {
  if (change === 0) return null;
  const up = change > 0;
  const good = goodWhen === 'up' ? up : !up;
  const pill = (
    <span class={`delta ${good ? 'delta-up' : 'delta-flat'}`}>
      <Icon name={up ? 'up' : 'down'} />
      <span class="visually-hidden">{up ? 'up ' : 'down '}</span>
      {formatMoneyWhole(Math.abs(change), currency)}
    </span>
  );
  return stacked ? (
    <div>
      {pill}
      <div class="delta-note">{window}</div>
    </div>
  ) : (
    <div class="debt-change">
      {pill}
      <span class="delta-note">{window}</span>
    </div>
  );
}
