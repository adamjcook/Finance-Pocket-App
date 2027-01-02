import type { Account, SyncedState } from '../model/types';
import { ACCOUNT_KIND_LABELS, JUNIOR_KINDS, PENSION_KINDS } from '../model/types';
import { useApp } from '../model/store';
import { bankLabel, lineage, roleName, withPerson } from '../model/repo';
import { heldProgress, monthlyToTarget, dueWithinMonth, formatDay, toDay, todayISO, type SeriesPoint } from '../logic/progress';
import { formatMoneyCompact, formatMoneyWhole } from '../logic/money';
import { INFLATION_PCT, projectAccount, RANGE_PCT, roughly } from '../logic/projection';
import { goBack, navigate } from '../router';
import { Avatar } from './components/Avatar';
import { Chart } from './components/Chart';
import { HeldFigure, HeldHeader, HeldViewSwitch, useHeldView } from './components/HeldParts';
import { Icon } from './components/Icon';
import { PensionPotPage, PensionPotTotal, POT_ID, type PotAccount } from './components/PensionPot';

/**
 * Money held apart from net worth: pensions (can't be used yet) and
 * children's Junior ISAs (their money). Home shows two or more pensions as
 * the pension pot's card, and anything else as one compact card of rows, a row per account, so another child's ISA adds a line rather than
 * a whole card; each row opens that account's own page, with its chart,
 * prediction and goal.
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
export function potAccounts(state: SyncedState, today: string): PotAccount[] {
  const pensions = heldAccounts(state).filter((a) => PENSION_KINDS.includes(a.kind));
  if (pensions.length < 2) return [];
  return pensions.map((account) => {
    const { current, delta30, series } = accountProgress(state, account, today);
    return { account, current, delta30, since: series[0]?.day ?? today };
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
  from,
}: {
  account: Account;
  balance: number;
  /** The account's real history, drawn solid before "Today" on the prediction. */
  history: SeriesPoint[];
  currency: string;
  today: string;
  /** Where the account form should come back to. */
  from: string;
}) {
  if (!account.birthDate) {
    return (
      <div class="ahead ahead-empty">
        <p>
          See where this could get to{account.kind === 'junior_isa' ? ' by their 18th birthday' : ''}. All it needs is a
          date of birth.
        </p>
        <button class="btn-sm" onClick={() => navigate(`/accounts/${account.id}?from=${from}&focus=prediction`)}>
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

/** One account on Home. `named` is its type, where the card doesn't say; as part of the pension pot it's smaller. */
function HeldRow({
  state,
  account: a,
  today,
  change,
  window,
  part = false,
  named = false,
}: {
  state: SyncedState;
  account: Account;
  today: string;
  change: Change;
  window: string;
  part?: boolean;
  named?: boolean;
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
        <span class="held-row-figure num">{formatMoneyWhole(p.current, currency)}</span>
        {(named || moved !== 0) && (
          <span class="held-row-sub">
            {named && ACCOUNT_KIND_LABELS[a.kind]}
            {moved !== 0 && (
              <>
                {named && ' · '}
                <span class={moved > 0 ? 'positive' : ''}>
                  {named ? (moved > 0 ? 'up' : 'down') : moved > 0 ? 'Up' : 'Down'} {formatMoneyWhole(Math.abs(moved), currency)}
                </span>{' '}
                {window}
              </>
            )}
          </span>
        )}
        {ahead && (
          <span class="held-row-ahead">
            About <span class="num">{formatMoneyCompact(roughly(ahead.final.value), currency)}</span> at {ahead.age}
          </span>
        )}
      </span>
      <Icon name="chevron" size={18} class="row-chevron" />
    </a>
  );
}

interface CardProps {
  state: SyncedState;
  today: string;
  /** The change to show for an account, in the same window as Home's other cards. */
  change: Change;
  window: string;
}

/** What to know about the card's figures, at its foot rather than in its title, which is also its name when reordering. */
function CardNote({ accounts, today }: { accounts: Account[]; today: string }) {
  const predicted = accounts.some((a) => projectAccount(a, 0, today));
  return <p class="held-rows-note">Not in net worth.{predicted && ' Predictions are in today’s money.'}</p>;
}

/** Home's pension pot card: the total, and the pensions that make it up. */
export function PotCard({ pots, ...row }: CardProps & { pots: PotAccount[] }) {
  const { state, today, change, window } = row;
  return (
    <div class="dash-body held-rows">
      <PensionPotTotal
        state={state}
        pots={pots}
        moved={pots.reduce((sum, p) => sum + change(p.account, accountProgress(state, p.account, today)), 0)}
        window={window}
        today={today}
      />
      <div class="pot-members" role="group" aria-label="In our pension pot">
        {pots.map((p) => (
          <HeldRow key={p.account.id} {...row} account={p.account} part />
        ))}
      </div>
      <CardNote accounts={pots.map((p) => p.account)} today={today} />
    </div>
  );
}

/** What the Held apart card shows: everything held apart, less any pensions in the pot, which has its own card. */
export function heldCardAccounts(state: SyncedState, pots: PotAccount[]): Account[] {
  return heldAccounts(state).filter((a) => !pots.some((p) => p.account.id === a.id));
}

/** The Held apart card's name: by type once it holds only Junior ISAs. */
export function heldCardName(accounts: Account[]): string {
  if (accounts.some((a) => !JUNIOR_KINDS.includes(a.kind))) return 'Held apart';
  return accounts.length === 1 ? 'Junior ISA' : 'Junior ISAs';
}

/** Home's Held apart card: a row per account, each opening that account's page. */
export function HeldRows({ accounts, ...row }: CardProps & { accounts: Account[] }) {
  const mixed = accounts.some((a) => !JUNIOR_KINDS.includes(a.kind));
  return (
    <div class="dash-body held-rows">
      {accounts.map((a) => (
        <HeldRow key={a.id} {...row} account={a} named={mixed} />
      ))}
      <CardNote accounts={accounts} today={row.today} />
    </div>
  );
}

/** One held account's page: its history and goal so far, or where it could get to. */
function HeldAccountPage({
  state,
  account: a,
  today,
  fromPot,
  opensAhead,
}: {
  state: SyncedState;
  account: Account;
  today: string;
  /** Opened from the pension pot's page rather than Home. */
  fromPot: boolean;
  opensAhead: boolean;
}) {
  const currency = state.settings.currency;
  const [view, setView] = useHeldView(opensAhead);
  const p = accountProgress(state, a, today);
  const name = roleName(state, a);
  const bank = bankLabel(state, a);
  // Nothing to predict, and nothing to fill in, once the birthday has passed.
  const canLookAhead = !a.birthDate || projectAccount(a, p.current, today) !== null;
  const looking = canLookAhead && view === 'ahead';
  return (
    <div>
      <HeldHeader
        back={fromPot ? { route: `/held/${POT_ID}`, label: 'Our pension pot' } : { route: '/', label: 'Home' }}
        picture={<Avatar state={state} account={a} size={48} />}
        name={name}
      >
        {a.kind === 'junior_isa'
          ? 'Kept out of net worth, as it’s your child’s money.'
          : 'Kept out of net worth, as it can’t be used until you retire.'}
      </HeldHeader>
      <section class="dash-section" aria-label={name}>
        <div class="dash-body held-body">
          <HeldFigure
            current={p.current}
            delta={p.delta30}
            caption={`${ACCOUNT_KIND_LABELS[a.kind]}${bank ? ` · ${bank}` : ''}`}
            currency={currency}
          />
          {canLookAhead && <HeldViewSwitch view={view} onChange={setView} />}
          {looking ? (
            <LookingAhead
              account={a}
              balance={p.current}
              history={p.series}
              currency={currency}
              today={today}
              from={fromPot ? 'held-pot' : 'held'}
            />
          ) : (
            <>
              <Chart series={p.series} currency={currency} color="var(--accent)" />
              <Goal account={a} name={name} current={p.current} currency={currency} today={today} />
            </>
          )}
          <button
            class="btn-sm btn-quiet held-edit"
            onClick={() => navigate(`/accounts/${a.id}?from=${fromPot ? 'held-pot' : 'held'}${looking ? '&focus=prediction' : ''}`)}
          >
            Edit account
          </button>
        </div>
      </section>
    </div>
  );
}

/**
 * #/held/pensions (the pot) or #/held/<accountId>, each a page of its own.
 * "?from=pot" goes back to the pot; "?view=ahead" opens at the prediction.
 */
export function HeldPage({ id, fromPot = false, opensAhead = false }: { id: string | null; fromPot?: boolean; opensAhead?: boolean }) {
  const app = useApp();
  if (!app) return null;
  const { state } = app;
  const today = toDay(todayISO());
  const accounts = heldAccounts(state);
  const pots = potAccounts(state, today);

  if (pots.length > 0 && (id === POT_ID || id === null)) {
    return <PensionPotPage state={state} pots={pots} today={today} opensAhead={opensAhead} />;
  }
  // No pot (any more): its page shows the one pension that's left.
  const account = id === POT_ID || id === null ? accounts[0] : accounts.find((a) => a.id === id);
  if (account) {
    return (
      <HeldAccountPage state={state} account={account} today={today} fromPot={fromPot && pots.length > 0} opensAhead={opensAhead} />
    );
  }
  return (
    <div>
      <button class="back-link" onClick={() => goBack('/')}>
        <Icon name="back" size={20} />
        Home
      </button>
      <p class="empty">{accounts.length === 0 ? 'No pensions or Junior ISAs yet. Add one from Accounts.' : 'Account not found.'}</p>
    </div>
  );
}
