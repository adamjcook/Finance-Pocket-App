import type { Account, SyncedState } from '../../model/types';
import { lineage, roleName } from '../../model/repo';
import { PENSION_KINDS } from '../../model/types';
import { formatDay, heldProgress } from '../../logic/progress';
import { formatMoneyCompact, formatMoneyWhole } from '../../logic/money';
import { projectAccount, projectionAge, projectPot } from '../../logic/projection';
import { navigate } from '../../router';
import { Avatar } from './Avatar';
import { Chart } from './Chart';
import { Icon } from './Icon';

/**
 * Both partners' pensions as one pot: what's in it now and what the two of
 * them could have for retirement. Shown once there are two or more pensions,
 * as the first row of Home's Held apart card and the first section of the
 * Held apart page (#/held/pensions).
 */

export const POT_ID = 'pensions';

export interface PotAccount {
  account: Account;
  current: number;
  delta30: number;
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

/** Home's row for the pot, above the pensions that make it up. */
export function PensionPotRow({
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
  const { ahead } = potAhead(pots, today);
  return (
    <a class="held-row" href={`#/held/${POT_ID}`}>
      <PotAvatars state={state} pots={pots} />
      <span class="held-row-main">
        <span class="held-row-name">Our pension pot</span>
        <span class="held-row-sub">
          {pots.length} pensions
          {moved !== 0 && (
            <>
              {' · '}
              <span class={moved > 0 ? 'positive' : ''}>
                {moved > 0 ? 'up' : 'down'} {formatMoneyWhole(Math.abs(moved), currency)}
              </span>{' '}
              {window}
            </>
          )}
        </span>
        {ahead && (
          <span class="held-row-ahead">
            Heading for about <span class="num">{formatMoneyCompact(ahead.about, currency)}</span> together
          </span>
        )}
      </span>
      <span class="held-row-figure num">{formatMoneyWhole(pots.reduce((s, p) => s + p.current, 0), currency)}</span>
      <Icon name="chevron" size={18} class="row-chevron" />
    </a>
  );
}

/** The Held apart page's section for the pot. */
export function PensionPotSection({
  state,
  pots,
  today,
  focused,
}: {
  state: SyncedState;
  pots: PotAccount[];
  today: string;
  focused: boolean;
}) {
  const { currency, partnerAName, partnerBName } = state.settings;
  const { series, current, missing, ahead } = pensionPot(state, pots, today);
  const who = { A: partnerAName, B: partnerBName, joint: 'Joint' };
  const couple = pots.some((p) => p.account.owner === 'A') && pots.some((p) => p.account.owner === 'B');
  // Added up per pension, so one that's new to the app isn't counted as growth.
  const delta = pots.reduce((sum, p) => sum + p.delta30, 0);
  return (
    <section class={`dash-section held-section pension-pot ${focused ? 'focused' : ''}`} id={`held-${POT_ID}`}>
      <div class="held-head">
        <PotAvatars state={state} pots={pots} size={48} />
        <h2>Our pension pot</h2>
      </div>
      <div class="dash-body">
        <div class="figure-row">
          <div class="grow">
            <div class="big-number">{formatMoneyWhole(current, currency)}</div>
            <div class="figure-caption">in {pots.length} pensions today</div>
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
        {!ahead && series.length > 1 && <Chart series={series} currency={currency} color="var(--accent)" />}
        {missing.length > 0 && (
          <div class="ahead ahead-empty">
            <p>To see what you could have together for retirement, add a date of birth to:</p>
            {missing.map((a) => (
              <button class="btn-sm" key={a.id} onClick={() => navigate(`/accounts/${a.id}?from=held&focus=prediction`)}>
                {roleName(state, a)}
              </button>
            ))}
          </div>
        )}
        {ahead && (
          <div class="ahead">
            <h3>For our retirement</h3>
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
            <ul class="pot-parts">
              {pots.map(({ account: a }, i) => {
                const age = projectionAge(a);
                const year = Number(a.birthDate!.slice(0, 4)) + age;
                return (
                  <li key={a.id}>
                    <span class="grow">
                      <span class="pot-part-name">{roleName(state, a)}</span>
                      <span class="pot-part-when">
                        {who[a.owner]}, at {age} in {year}
                      </span>
                    </span>
                    <span class="num">{formatMoneyWhole(ahead.parts[i], currency)}</span>
                  </li>
                );
              })}
            </ul>
            <p class="ahead-note">
              Adds up each pension’s own prediction below. One that gets there first is counted as it stood then, with
              nothing taken out. The State Pension isn’t included. An estimate, not a promise.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
