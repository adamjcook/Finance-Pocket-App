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
import { latestBalances } from '../../model/repo';
import { GROWTH_KINDS, OWED_KINDS, POT_KINDS, type Account, type DeviceState, type SyncedState } from '../../model/types';
import { Chart } from './Chart';
import { Icon } from './Icon';
import { ProgressRing } from './ProgressRing';

/**
 * Home's three money cards (credit card debt, loans, savings & investments)
 * and the per-account goals shown inside them. Dashboard.tsx lays them out.
 */

interface Pot {
  account: Account;
  current: number;
  goal: number;
  pct: number;
  monthly: number | null;
}

interface Payoff {
  account: Account;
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
      // Progress is measured from the most this account has owed.
      const peak = effective.reduce((m, s) => (s.accountId === a.id ? Math.max(m, s.balance) : m), current);
      return {
        account: a,
        current,
        peak,
        pct: peak > 0 ? Math.max(0, Math.min(100, ((peak - current) / peak) * 100)) : 100,
        monthly: monthlyToTarget(current, 0, 'down', a.goalDate, today),
      };
    })
    .sort((x, y) => x.account.goalDate!.localeCompare(y.account.goalDate!));
  return { pots, payoffs };
}

/** Each card's or loan's own pay-off goal, shown inside its card rather than in a separate Goals card. */
function PayoffList({ payoffs, currency, today }: { payoffs: Payoff[]; currency: string; today: string }) {
  if (payoffs.length === 0) return null;
  return (
    <div class="pots payoffs">
      {payoffs.map((p) => (
        <div class="pot" key={p.account.id}>
          <div class="pot-head">
            <span class="pot-name">{p.account.name}</span>
            <span class="pot-figures num">
              <strong>{formatMoneyWhole(p.current, currency)}</strong> left
            </span>
          </div>
          <div class="goal-bar" role="img" aria-label={`${p.account.name}: ${p.pct.toFixed(0)}% paid off`}>
            <span style={`width:${p.pct}%`} />
          </div>
          <div class="pot-note">
            {p.current <= 0 ? (
              <span class="positive done-note">
                <Icon name="check" size={14} /> Paid off, well done
              </span>
            ) : p.monthly !== null && dueWithinMonth(today, p.account.goalDate!) ? (
              <>Pay off by {formatDay(p.account.goalDate!)}, this month</>
            ) : p.monthly !== null ? (
              <>
                Pay off by {formatDay(p.account.goalDate!)} · about{' '}
                <strong class="num">{formatMoneyWhole(p.monthly, currency)}/month</strong>
              </>
            ) : (
              <>The pay-off date ({formatDay(p.account.goalDate!)}) has been and gone. Set a new one on the account when you’re ready</>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Savings-style goals ("£X of £Y"). */
function PotList({ pots, currency, today }: { pots: Pot[]; currency: string; today: string }) {
  if (pots.length === 0) return null;
  return (
    <div class="pots payoffs">
      {pots.map((p) => (
        <div class="pot" key={p.account.id}>
          <div class="pot-head">
            <span class="pot-name">{p.account.name}</span>
            <span class="pot-figures num">
              <strong>{formatMoneyWhole(p.current, currency)}</strong> of {formatMoneyWhole(p.goal, currency)}
            </span>
          </div>
          <div class="goal-bar" role="img" aria-label={`${p.account.name}: ${p.pct.toFixed(0)}% of goal`}>
            <span style={`width:${p.pct}%`} />
          </div>
          <div class="pot-note">
            {p.current >= p.goal ? (
              <span class="positive done-note">
                <Icon name="check" size={14} /> Goal reached, well done
              </span>
            ) : (
              <>
                {formatMoneyWhole(p.goal - p.current, currency)} to go
                {p.account.goalDate &&
                  (p.monthly !== null && dueWithinMonth(today, p.account.goalDate) ? (
                    <> · due by {formatDay(p.account.goalDate)}</>
                  ) : p.monthly !== null ? (
                    <>
                      {' '}
                      · about <strong class="num">{formatMoneyWhole(p.monthly, currency)}/month</strong> to
                      reach it by {formatDay(p.account.goalDate)}
                    </>
                  ) : (
                    <> · the goal date ({formatDay(p.account.goalDate)}) has been and gone</>
                  ))}
              </>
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
      <Chart series={debt.series} currency={currency} color="var(--debt)" />
      {forecast && (
        <p class="forecast-note">
          At this pace, the cards are clear by <strong>{monthName(forecast)}</strong>
        </p>
      )}
      <PayoffList payoffs={payoffs.filter((p) => p.account.kind === 'credit_card')} currency={currency} today={today} />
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
      {loans.series.length > 1 && <Chart series={loans.series} currency={currency} color="var(--debt)" />}
      <PayoffList payoffs={payoffs.filter((p) => p.account.kind === 'loan')} currency={currency} today={today} />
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
      {t212Account && (t212Day || t212Latest) && (
        <div class="mini-stats">
          <span class="mini-label">{t212Account.name}</span>
          {t212Day && (
            <span>
              <strong class={t212Day.change >= 0 ? 'positive' : 'owed'}>{signed(t212Day.change)}</strong>{' '}
              {t212Day.day === today ? 'today' : `on ${formatDay(t212Day.day)}`}
            </span>
          )}
          {t212Latest && t212Latest.costMinor > 0 && (
            <span>
              <strong class={t212Latest.unrealisedMinor >= 0 ? 'positive' : 'owed'}>
                {signed(t212Latest.unrealisedMinor)} (
                {((t212Latest.unrealisedMinor / t212Latest.costMinor) * 100).toFixed(1)}%)
              </strong>{' '}
              overall
            </span>
          )}
        </div>
      )}
      <Chart series={growth.series} currency={currency} color="var(--accent)" />
      <PotList pots={savingsPots} currency={currency} today={today} />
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
