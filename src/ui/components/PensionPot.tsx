import type { Account, SyncedState } from '../../model/types';
import { lineage, roleName } from '../../model/repo';
import { PENSION_KINDS } from '../../model/types';
import { formatDay, heldProgress } from '../../logic/progress';
import { formatMoneyCompact, formatMoneyWhole } from '../../logic/money';
import { projectAccount, projectionAge, projectPot } from '../../logic/projection';
import { navigate } from '../../router';
import { Avatar } from './Avatar';
import { Chart } from './Chart';
import { HeldFigure, HeldHeader, HeldViewSwitch, useHeldView } from './HeldParts';
import { Icon } from './Icon';

/**
 * Both partners' pensions as one pot: what's in it now and what the two of
 * them could have for retirement. Shown once there are two or more pensions,
 * as the headline of Home's Held apart card, with each pension under it, and
 * on a page of its own (#/held/pensions) that leads on to each pension's.
 */

export const POT_ID = 'pensions';

export interface PotAccount {
  account: Account;
  current: number;
  delta30: number;
  /** The day of its first balance. */
  since: string;
}

/** The pot's history (through any past providers) and where it's heading. */
function pensionPot(state: SyncedState, pots: PotAccount[], today: string) {
  const ids = new Set(pots.flatMap((p) => [...lineage(state, p.account.id)]));
  const { series } = heldProgress({ ...state, accounts: state.accounts.filter((a) => ids.has(a.id)) }, PENSION_KINDS, today);
  return { series, current: pots.reduce((sum, p) => sum + p.current, 0), ...potAhead(pots, today) };
}

/** The prediction needs a date of birth for every pension, or the total would quietly leave one out. */
function potAhead(pots: PotAccount[], today: string) {
  const missing = pots.filter((p) => !p.account.birthDate).map((p) => p.account);
  const ahead = missing.length
    ? null
    : projectPot(pots.map((p) => ({ projection: projectAccount(p.account, p.current, today), balance: p.current })));
  return { missing, ahead };
}

/** "Sam's date of birth", or "a date of birth" for a pension that isn't marked as either partner's. */
function dateNeeded(state: SyncedState, account: Account): string {
  const { partnerAName, partnerBName } = state.settings;
  return account.owner === 'joint' ? 'a date of birth' : `${account.owner === 'A' ? partnerAName : partnerBName}’s date of birth`;
}

/** Two of the pot's pictures, overlapping, in the space of one. */
function PotAvatars({ state, pots, size = 40 }: { state: SyncedState; pots: PotAccount[]; size?: number }) {
  return (
    <span class="avatar-pair" style={`width:${size}px;height:${size}px`}>
      {pots.slice(0, 2).map((p) => (
        <Avatar key={p.account.id} state={state} account={p.account} size={Math.round(size * 0.65)} />
      ))}
    </span>
  );
}

/** Home's headline for the pot: a total, set apart from the pensions listed under it as its parts. */
export function PensionPotTotal({
  state,
  pots,
  moved,
  window,
  today,
}: {
  state: SyncedState;
  pots: PotAccount[];
  moved: number;
  window: string;
  today: string;
}) {
  const currency = state.settings.currency;
  const { ahead, missing } = potAhead(pots, today);
  const partly = missing.length > 0 && missing.length < pots.length;
  return (
    <a class="pot-total" href={`#/held/${POT_ID}${partly ? '?view=ahead' : ''}`}>
      <span class="grow">
        <span class="pot-total-name">Our pension pot</span>
        <span class="big-number">{formatMoneyWhole(pots.reduce((s, p) => s + p.current, 0), currency)}</span>
        {moved !== 0 && (
          <span class="held-row-sub">
            <span class={moved > 0 ? 'positive' : ''}>
              {moved > 0 ? 'Up' : 'Down'} {formatMoneyWhole(Math.abs(moved), currency)}
            </span>{' '}
            {window}
          </span>
        )}
        {ahead && (
          <span class="held-row-ahead">
            About <span class="num">{formatMoneyCompact(ahead.about, currency)}</span> at retirement
          </span>
        )}
        {/* Some of the pensions have a prediction below but the total can't: say why. */}
        {partly && (
          <span class="held-row-ahead">Add {dateNeeded(state, missing[0])} to see where it’s heading</span>
        )}
      </span>
      <Icon name="chevron" size={18} class="row-chevron" />
    </a>
  );
}

/**
 * The pot's page: how it has really grown, or where it could get to, with
 * what each pension adds to whichever is showing. Pensions go by their own
 * names, not the partners', so the list never ranks one against the other.
 */
export function PensionPotPage({
  state,
  pots,
  today,
  opensAhead,
}: {
  state: SyncedState;
  pots: PotAccount[];
  today: string;
  opensAhead: boolean;
}) {
  const { currency } = state.settings;
  const [view, setView] = useHeldView(opensAhead);
  const { series, current, missing, ahead } = pensionPot(state, pots, today);
  const couple = pots.some((p) => p.account.owner === 'A') && pots.some((p) => p.account.owner === 'B');
  // Added up per pension, so one that's new to the app isn't counted as growth.
  const delta = pots.reduce((sum, p) => sum + p.delta30, 0);
  // A pension added after the others lifts the chart by all it already held.
  const joined = pots.filter((p) => series.length > 1 && p.since > series[0].day);
  // Nothing to predict, and nothing to fill in, once every age has passed.
  const canLookAhead = ahead !== null || missing.length > 0;
  const looking = canLookAhead && view === 'ahead';
  return (
    <div>
      <HeldHeader back={{ route: '/', label: 'Home' }} picture={<PotAvatars state={state} pots={pots} size={48} />} name="Our pension pot">
        Kept out of net worth, as it can’t be used until you retire.
      </HeldHeader>
      <section class="dash-section" aria-label="Our pension pot">
        <div class="dash-body held-body">
          <HeldFigure current={current} delta={delta} caption={`in ${pots.length} pensions today`} currency={currency} />
          {canLookAhead && <HeldViewSwitch view={view} onChange={setView} />}
          {!looking && (
            <>
              <Chart series={series} currency={currency} color="var(--accent)" />
              {joined.length > 0 && (
                <p class="ahead-note">
                  Not all of the rise is growth:{' '}
                  {joined.map((p) => `${roleName(state, p.account)} was added on ${formatDay(p.since)}`).join(', and ')}.
                </p>
              )}
            </>
          )}
          {looking && missing.length > 0 && (
            <div class="ahead ahead-empty">
              <p>To see what you could have together for retirement, add a date of birth to:</p>
              {missing.map((a) => (
                <button class="btn-sm" key={a.id} onClick={() => navigate(`/accounts/${a.id}?from=pot&focus=prediction`)}>
                  {roleName(state, a)}
                </button>
              ))}
            </div>
          )}
          {looking && ahead && (
            <div class="ahead">
              <p class="ahead-figure">
                <span class="num">About {formatMoneyWhole(ahead.about, currency)}</span> together
              </p>
              <p class="ahead-sub">
                In today’s money, by {formatDay(ahead.end)},{' '}
                {couple ? 'when you’ve both reached retirement' : 'when the last one reaches its age'}. Could be{' '}
                <span class="num">
                  {formatMoneyCompact(ahead.final.low, currency)} to {formatMoneyCompact(ahead.final.high, currency)}
                </span>
                .
              </p>
              <Chart
                series={ahead.points}
                band={ahead.points}
                lead={series}
                currency={currency}
                color="var(--accent)"
                endLabel={formatDay(ahead.end)}
              />
            </div>
          )}
          <ul class="pot-parts">
            {pots.map(({ account: a, current: now }, i) => {
              const age = projectionAge(a);
              return (
                <li key={a.id}>
                  <a href={`#/held/${a.id}?from=pot${looking ? '&view=ahead' : ''}`}>
                    <Avatar state={state} account={a} size={32} />
                    <span class="pot-part-name">{roleName(state, a)}</span>
                    <span class="num">{formatMoneyWhole(looking && ahead ? ahead.parts[i] : now, currency)}</span>
                    {looking && ahead && (
                      <span class="pot-part-when">
                        at {age}, in {Number(a.birthDate!.slice(0, 4)) + age}
                      </span>
                    )}
                    <Icon name="chevron" size={18} class="row-chevron" />
                  </a>
                </li>
              );
            })}
          </ul>
          {looking && ahead && (
            <p class="ahead-note">
              Adds up each pension’s own prediction. One that gets there first stays as it was then, with nothing taken
              out. The State Pension isn’t included. An estimate, not a promise.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
