import { useEffect } from 'preact/hooks';
import type { Account, SyncedState } from '../model/types';
import { ACCOUNT_KIND_LABELS, JUNIOR_KINDS, PENSION_KINDS } from '../model/types';
import { useApp } from '../model/store';
import { bankLabel, lineage, roleName, withPerson } from '../model/repo';
import { heldProgress, monthlyToTarget, dueWithinMonth, formatDay, toDay, todayISO, type SeriesPoint } from '../logic/progress';
import { formatMoneyCompact, formatMoneyWhole } from '../logic/money';
import { INFLATION_PCT, projectAccount, RANGE_PCT, roughly } from '../logic/projection';
import { navigate } from '../router';
import { Avatar } from './components/Avatar';
import { Chart } from './components/Chart';
import { Icon } from './components/Icon';
import { PensionPotTotal, PensionPotSection, POT_ID, type PotAccount } from './components/PensionPot';

/**
 * Money held apart from net worth: pensions (can't be used yet) and
 * children's Junior ISAs (their money). Home shows them as one compact card
 * of rows, a row per account, so another child's ISA adds a line rather than
 * a whole card; each row opens this page, where the charts and goals live.
 */

/** Pensions first, then children's accounts, each in the order they were added, ready to predict from. */
export function heldAccounts(state: SyncedState): Account[] {
  const active = state.accounts.filter((a) => !a.archived).map((a) => withPerson(state, a));
  return [
    ...active.filter((a) => PENSION_KINDS.includes(a.kind)),
    ...active.filter((a) => JUNIOR_KINDS.includes(a.kind)),
  ];
}

/** The pensions to show as one pot, once there are at least two; otherwise none. */
function potAccounts(state: SyncedState, today: string): PotAccount[] {
  const pensions = heldAccounts(state).filter((a) => PENSION_KINDS.includes(a.kind));
  if (pensions.length < 2) return [];
  return pensions.map((account) => {
    const { current, delta30 } = accountProgress(state, account, today);
    return { account, current, delta30 };
  });
}

/**
 * One account's total, 30-day change and history, carried on through any
 * providers it moved from (each counts until it was archived at the switch).
 */
export function accountProgress(state: SyncedState, account: Account, today: string) {
  const ids = new Set(lineage(state, account.id));
  const accounts = state.accounts.filter((a) => ids.has(a.id));
  return heldProgress({ ...state, accounts }, [...new Set(accounts.map((a) => a.kind))], today);
}

function Goal({ account, name, current, currency, today }: { account: Account; name: string; current: number; currency: string; today: string }) {
  const goal = account.goalMinor ?? 0;
  if (goal <= 0) return null;
  const pct = Math.max(0, Math.min(100, (current / goal) * 100));
  const monthly = monthlyToTarget(current, goal, 'up', account.goalDate ?? null, today);
  return (
    <div class="held-goal">
      <div class="goal-bar" role="img" aria-label={`${name}: ${pct.toFixed(0)}% of goal`}>
        <span style={`width:${pct}%`} />
      </div>
      <div class="pot-note num">
        {current >= goal ? (
          <span class="positive done-note">
            <Icon name="check" size={14} /> Goal of {formatMoneyWhole(goal, currency)} reached
          </span>
        ) : (
          <>
            {formatMoneyWhole(current, currency)} of {formatMoneyWhole(goal, currency)}
            {account.goalDate && monthly !== null && dueWithinMonth(today, account.goalDate) && (
              <> · due by {formatDay(account.goalDate)}</>
            )}
            {account.goalDate && monthly !== null && !dueWithinMonth(today, account.goalDate) && (
              <>
                {' '}
                · about <strong>{formatMoneyWhole(monthly, currency)}/month</strong> by {formatDay(account.goalDate)}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** "£25 paid in a week plus tax relief (about £135 a month)", as the account was set up. */
function paidInText(account: Account, monthlyIn: number, currency: string): string {
  if (monthlyIn <= 0) return 'With nothing more paid in';
  const amount = account.paidInMinor;
  if (amount == null) return `${formatMoneyWhole(monthlyIn, currency)} paid in each month`;
  const weekly = account.paidInPer === 'week';
  const relief = account.kind === 'pension' && !!account.taxRelief;
  const base = `${formatMoneyWhole(amount, currency)} paid in a ${weekly ? 'week' : 'month'}${relief ? ' plus tax relief' : ''}`;
  return weekly || relief ? `${base} (about ${formatMoneyWhole(monthlyIn, currency)} a month)` : base;
}

/**
 * Where it could get to by the birthday it runs to, in today's money, with a
 * shaded range. Without a date of birth it offers to set one up.
 */
function LookingAhead({
  account,
  balance,
  history,
  currency,
  today,
}: {
  account: Account;
  balance: number;
  /** The account's real history, drawn solid before "Today" on the prediction. */
  history: SeriesPoint[];
  currency: string;
  today: string;
}) {
  if (!account.birthDate) {
    return (
      <div class="ahead ahead-empty">
        <p>
          See where this could get to{account.kind === 'junior_isa' ? ' by their 18th birthday' : ''}. All it needs is a
          date of birth.
        </p>
        <button class="btn-sm" onClick={() => navigate(`/accounts/${account.id}?from=held&focus=prediction`)}>
          Set up a prediction
        </button>
      </div>
    );
  }
  const p = projectAccount(account, balance, today);
  if (!p) return null;
  const { final, growthPct, monthlyIn } = p;
  const low = Math.max(0, growthPct - RANGE_PCT);
  return (
    <div class="ahead">
      <h3>Looking ahead</h3>
      <p class="ahead-figure">
        <span class="num">About {formatMoneyWhole(roughly(final.value), currency)}</span> at {p.age}
      </p>
      <p class="ahead-sub">
        In today’s money, on {formatDay(p.end)}. Could be{' '}
        <span class="num">
          {formatMoneyCompact(final.low, currency)} to {formatMoneyCompact(final.high, currency)}
        </span>
        .
      </p>
      <Chart
        series={p.points}
        band={p.points}
        lead={history}
        currency={currency}
        color="var(--accent)"
        endLabel={`${formatDay(p.end)} · age ${p.age}`}
      />
      <p class="ahead-note">
        {paidInText(account, monthlyIn, currency)},
        growing {growthPct}% a year (shaded: {low}% to {growthPct + RANGE_PCT}%), less {INFLATION_PCT}% for inflation.
        An estimate, not a promise.
      </p>
    </div>
  );
}

type Change = (account: Account, progress: ReturnType<typeof accountProgress>) => number;

/** One account on Home's card. As part of the pension pot it's smaller and drops what the pot already says. */
function HeldRow({
  state,
  account: a,
  today,
  change,
  window,
  part = false,
}: {
  state: SyncedState;
  account: Account;
  today: string;
  change: Change;
  window: string;
  part?: boolean;
}) {
  const currency = state.settings.currency;
  const p = accountProgress(state, a, today);
  const moved = change(a, p);
  const ahead = projectAccount(a, p.current, today);
  return (
    <a class="held-row" href={`#/held/${a.id}`}>
      <Avatar state={state} account={a} size={part ? 32 : 40} />
      <span class="held-row-main">
        <span class="held-row-name">{roleName(state, a)}</span>
        {(!part || moved !== 0) && (
          <span class="held-row-sub">
            {!part && ACCOUNT_KIND_LABELS[a.kind]}
            {moved !== 0 && (
              <>
                {!part && ' · '}
                <span class={moved > 0 ? 'positive' : ''}>
                  {part ? (moved > 0 ? 'Up' : 'Down') : moved > 0 ? 'up' : 'down'} {formatMoneyWhole(Math.abs(moved), currency)}
                </span>{' '}
                {window}
              </>
            )}
          </span>
        )}
        {ahead && (
          <span class="held-row-ahead">
            Heading for about <span class="num">{formatMoneyCompact(roughly(ahead.final.value), currency)}</span> at{' '}
            {ahead.age}
          </span>
        )}
      </span>
      <span class="held-row-figure num">{formatMoneyWhole(p.current, currency)}</span>
      <Icon name="chevron" size={18} class="row-chevron" />
    </a>
  );
}

/**
 * Home's card body: a row per account, each opening its place on the Held
 * apart page. Two or more pensions are gathered under their total, as its
 * parts; anything else follows on its own.
 */
export function HeldRows({
  state,
  today,
  change,
  window,
}: {
  state: SyncedState;
  today: string;
  /** The change to show for an account, in the same window as Home's other cards. */
  change: Change;
  window: string;
}) {
  const pots = potAccounts(state, today);
  const inPot = new Set(pots.map((p) => p.account.id));
  const row = { state, today, change, window };
  return (
    <div class="dash-body held-rows">
      {pots.length > 0 && (
        <div class="pot-group">
          <PensionPotTotal
            state={state}
            pots={pots}
            moved={pots.reduce((sum, p) => sum + change(p.account, accountProgress(state, p.account, today)), 0)}
            window={window}
            today={today}
          />
          <div class="pot-members">
            {pots.map((p) => (
              <HeldRow key={p.account.id} {...row} account={p.account} part />
            ))}
          </div>
        </div>
      )}
      {heldAccounts(state)
        .filter((a) => !inPot.has(a.id))
        .map((a) => (
          <HeldRow key={a.id} {...row} account={a} />
        ))}
    </div>
  );
}

/** #/held and #/held/<accountId or 'pensions'>: the pension pot, then every held account with its chart and goal. */
export function HeldPage({ focus }: { focus: string | null }) {
  const app = useApp();
  useEffect(() => {
    if (!focus) return;
    document.getElementById(`held-${focus}`)?.scrollIntoView({ block: 'start' });
  }, [focus]);
  if (!app) return null;
  const { state } = app;
  const today = toDay(todayISO());
  const currency = state.settings.currency;
  const accounts = heldAccounts(state);
  const pots = potAccounts(state, today);

  return (
    <div>
      <button class="back-link" onClick={() => navigate('/')}>
        <Icon name="back" size={20} />
        Home
      </button>
      <header class="page-header" style="display:block;padding-top:6px">
        <h1>Held apart</h1>
        <p class="lede">
          Pensions and your children's savings. They're kept out of net worth: a pension can't be
          used until you retire, and a Junior ISA is your child's money.
        </p>
      </header>
      {accounts.length === 0 && <p class="empty-note">No pensions or Junior ISAs yet. Add one from Accounts.</p>}
      {pots.length > 0 && <PensionPotSection state={state} pots={pots} today={today} focused={focus === POT_ID} />}
      {accounts.map((a) => {
        const p = accountProgress(state, a, today);
        return (
          <section class={`dash-section held-section ${focus === a.id ? 'focused' : ''}`} id={`held-${a.id}`} key={a.id}>
            <div class="held-head">
              <Avatar state={state} account={a} size={48} />
              <h2>{roleName(state, a)}</h2>
            </div>
            <div class="dash-body">
              <div class="figure-row">
                <div class="grow">
                  <div class="big-number">{formatMoneyWhole(p.current, currency)}</div>
                  <div class="figure-caption">
                    {ACCOUNT_KIND_LABELS[a.kind]}
                    {bankLabel(state, a) ? ` · ${bankLabel(state, a)}` : ''}
                  </div>
                </div>
                {p.delta30 !== 0 && (
                  <div>
                    <span class={`delta ${p.delta30 > 0 ? 'delta-up' : 'delta-flat'}`}>
                      <Icon name={p.delta30 > 0 ? 'up' : 'down'} />
                      <span class="visually-hidden">{p.delta30 > 0 ? 'up ' : 'down '}</span>
                      {formatMoneyWhole(Math.abs(p.delta30), currency)}
                    </span>
                    <div class="delta-note">last 30 days</div>
                  </div>
                )}
              </div>
              {p.series.length > 1 && <Chart series={p.series} currency={currency} color="var(--accent)" />}
              <Goal account={a} name={roleName(state, a)} current={p.current} currency={currency} today={today} />
              <LookingAhead account={a} balance={p.current} history={p.series} currency={currency} today={today} />
              <button class="btn-sm btn-quiet held-edit" onClick={() => navigate(`/accounts/${a.id}?from=held`)}>
                Edit account
              </button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
