import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp, mutate, getStore } from '../model/store';
import { partnerName } from './names';
import { addAccount, aliasForAccount, personFor, photoFor, setPerson, setPhoto, updateAccount, updateAlias } from '../model/repo';
import type { AccountKind, Owner, SyncedState } from '../model/types';
import { ACCOUNT_KIND_LABELS, HELD_ONLY_KINDS, OWED_KINDS, POT_KINDS } from '../model/types';
import { DEFAULT_GROWTH_PCT, DEFAULT_PENSION_AGE, INFLATION_PCT, JUNIOR_ISA_AGE, monthlyPaidIn } from '../logic/projection';
import { formatMoneyWhole } from '../logic/money';
import { formatDay } from '../logic/progress';
import { MoneyInput } from './components/MoneyInput';
import { DateInput } from './components/DateInput';
import { PhotoField } from './components/PhotoField';
import { relayReady } from '../sync/relay';
import { currencySymbol } from '../logic/money';
import { goBack } from '../router';
import { Icon } from './components/Icon';

interface Props {
  id: string | null; // null = create
  /** Opened from a held account's page ("held", or "held-pot" via the pension pot) or the pot's ("pot"): back, cancel and save return there. */
  from?: string | null;
  /** Opened from a prediction: start at its fields. */
  focusPrediction?: boolean;
}

export function AccountForm({ id, from = null, focusPrediction = false }: Props) {
  const app = useApp();
  const existing = id ? app?.state.accounts.find((a) => a.id === id) : undefined;
  // A name kept across bank switches: the Name field edits that, not the account's own.
  const alias = existing && app ? aliasForAccount(app.state, existing.id) : undefined;

  const [name, setName] = useState(alias?.name ?? existing?.name ?? '');
  const savedPhoto = existing && app ? photoFor(app.state, existing.id) : null;
  const [photo, setPhotoData] = useState(savedPhoto);
  const [placingPhoto, setPlacingPhoto] = useState(false);
  const [institution, setInstitution] = useState(existing?.institution ?? '');
  const [kind, setKind] = useState<AccountKind>(existing?.kind ?? 'credit_card');
  const [owner, setOwner] = useState<Owner>(existing?.owner ?? 'joint');
  const [opening, setOpening] = useState<number | null>(null);
  const [goalMinor, setGoalMinor] = useState<number | null>(existing?.goalMinor ?? null);
  const [goalDate, setGoalDate] = useState(existing?.goalDate ?? '');
  const [promoEndsOn, setPromoEndsOn] = useState(existing?.promoEndsOn ?? '');
  // Pensions and Junior ISAs: what the "Looking ahead" prediction runs on.
  // A date already on one partner's pension is theirs (see personFor), so it's
  // not offered here, where changing whose it is would pass it to the other.
  const ownPension = existing?.kind === 'pension' && existing.owner !== 'joint';
  const [birthDate, setBirthDate] = useState(ownPension ? '' : (existing?.birthDate ?? ''));
  const [forecastAge, setForecastAge] = useState(String(existing?.forecastAge ?? DEFAULT_PENSION_AGE));
  // What's paid in and how often; older accounts only have an all-in monthly figure.
  const [paidIn, setPaidIn] = useState<number | null>(existing?.paidInMinor ?? existing?.monthlyInMinor ?? null);
  const [paidInPer, setPaidInPer] = useState<'week' | 'month'>(existing?.paidInPer ?? 'month');
  const [taxRelief, setTaxRelief] = useState(existing?.taxRelief ?? false);
  const [growth, setGrowth] = useState(String(existing?.growthPct ?? DEFAULT_GROWTH_PCT));
  const predictionRef = useRef<HTMLElement>(null);
  const birthRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusPrediction) return;
    predictionRef.current?.scrollIntoView({ block: 'start' });
    birthRef.current?.focus({ preventScroll: true });
  }, [focusPrediction]);

  // Where back, cancel and save go: the page this was opened from.
  const back =
    from === 'pot'
      ? { route: '/held/pensions', label: 'Our pension pot' }
      : from && id
        ? { route: `/held/${id}${from === 'held-pot' ? '?from=pot' : ''}`, label: alias?.name ?? existing?.name ?? 'Back' }
        : { route: '/accounts', label: 'Accounts' };

  if (!app) return null;
  if (id && !existing) {
    return (
      <div>
        <button class="back-link" onClick={() => goBack(back.route)}>
          <Icon name="back" size={20} />
          {back.label}
        </button>
        <p class="empty">Account not found.</p>
      </div>
    );
  }
  const { state } = app;
  const partner = partnerName(state.settings, app.device.me);

  const isHeld = HELD_ONLY_KINDS.includes(kind);
  // A partner's pension takes its date of birth and age from them, set once
  // for all their pensions; asked for here only if it isn't known yet.
  const pensionOf = kind === 'pension' && owner !== 'joint' ? owner : null;
  const person = pensionOf && personFor(state, pensionOf);
  const personName = pensionOf === 'A' ? state.settings.partnerAName : state.settings.partnerBName;
  /** The prediction's settings, kept only on pensions and Junior ISAs. Blank or odd numbers fall back to the defaults. */
  const predictionFields = () => {
    if (!isHeld) {
      return { birthDate: null, forecastAge: null, monthlyInMinor: null, paidInMinor: null, paidInPer: null, taxRelief: null, growthPct: null };
    }
    const paying = paidIn !== null && paidIn > 0;
    const age = Math.round(Number(forecastAge));
    const pct = Number(growth.replace('%', '').trim());
    return {
      birthDate: pensionOf ? null : birthDate || null,
      forecastAge: kind === 'pension' && !pensionOf && forecastAge.trim() && age > 0 && age <= 120 ? age : null,
      // Replaced by the three fields below once the form is saved.
      monthlyInMinor: null,
      paidInMinor: paying ? paidIn : null,
      paidInPer: paying ? paidInPer : null,
      taxRelief: paying && kind === 'pension' ? taxRelief : null,
      growthPct: growth.trim() && Number.isFinite(pct) && pct >= 0 && pct <= 20 ? pct : null,
    };
  };

  const birthLabel = kind === 'junior_isa' ? 'Child’s date of birth' : pensionOf ? `${personName}’s date of birth` : 'Date of birth';

  const save = async () => {
    if (!name.trim()) return;
    const { device } = getStore();
    const ctx = { deviceId: device.deviceId };
    /** Keep the owner's date of birth and age with them, not on the account. */
    const keepPerson = (s: SyncedState): SyncedState => {
      if (!pensionOf) return s;
      const known = personFor(s, pensionOf);
      const born = known.birthDate ?? (birthDate || null);
      const age = known.retireAge ?? (ownPension ? null : existing?.forecastAge) ?? null;
      const changes = {
        ...(born && !s.settings[`birthDate${pensionOf}`] ? { birthDate: born } : {}),
        ...(age && !s.settings[`retireAge${pensionOf}`] ? { retireAge: age } : {}),
      };
      return Object.keys(changes).length ? setPerson(s, ctx, pensionOf, changes) : s;
    };
    // Only keep the extras that apply to this kind of account.
    const isPot = POT_KINDS.includes(kind);
    const extras = {
      goalMinor: isPot ? goalMinor : null,
      // Pots: the date to reach the target by. Cards/loans: the date to pay off by.
      goalDate: isPot ? (goalMinor !== null ? goalDate || null : null) : OWED_KINDS.includes(kind) ? goalDate || null : null,
      promoEndsOn: kind === 'credit_card' ? promoEndsOn || null : null,
      ...predictionFields(),
    };
    if (existing) {
      await mutate((s) => {
        let next = updateAccount(keepPerson(s), ctx, existing.id, {
          ...(alias ? {} : { name: name.trim() }),
          institution: institution.trim(),
          kind,
          owner,
          ...extras,
        });
        if (alias && alias.name !== name.trim()) next = updateAlias(next, ctx, alias.id, { name: name.trim() });
        return photo !== savedPhoto ? setPhoto(next, ctx, existing.id, photo) : next;
      });
    } else {
      await mutate((s) => {
        const { state: next, account } = addAccount(keepPerson(s), ctx, {
          name: name.trim(),
          institution: institution.trim(),
          kind,
          owner,
          openingBalance: opening,
          ...extras,
        });
        return photo ? setPhoto(next, ctx, account.id, photo) : next;
      });
    }
    // Back where it was opened from, unless it's no longer held apart.
    goBack(HELD_ONLY_KINDS.includes(kind) ? back.route : '/accounts');
  };

  const setArchived = async (archived: boolean) => {
    const { device } = getStore();
    await mutate((s) => updateAccount(s, { deviceId: device.deviceId }, existing!.id, { archived }));
    goBack('/accounts');
  };

  const owners: { value: Owner; label: string }[] = [
    { value: 'A', label: state.settings.partnerAName },
    { value: 'B', label: state.settings.partnerBName },
    { value: 'joint', label: 'Joint' },
  ];

  return (
    <div>
      <button class="back-link" onClick={() => goBack(back.route)}>
        <Icon name="back" size={20} />
        {back.label}
      </button>
      <header class="page-header" style="padding-top:6px">
        <h1>{existing ? 'Edit account' : 'New account'}</h1>
      </header>

      <div class="card">
        <PhotoField
          photo={photo}
          kind={kind}
          note={
            photo && !relayReady()
              ? 'Photos reach your partner’s phone by automatic sync, not by QR code. It’s off on this phone.'
              : undefined
          }
          onChange={setPhotoData}
          onEditing={setPlacingPhoto}
        />
        <label class="field">
          <span>Name</span>
          <input
            value={name}
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
            placeholder="e.g. Main card, Holiday pot"
            autofocus={!existing}
          />
          {alias && (
            <p class="field-hint">
              Stays the same when you move banks
              {alias.history.length > 1 ? `; it’s been at ${alias.history.length} so far, all in one chart.` : '.'}
            </p>
          )}
        </label>
        <label class="field">
          <span>Bank or provider</span>
          <input
            value={institution}
            onInput={(e) => setInstitution((e.target as HTMLInputElement).value)}
            placeholder="Optional — e.g. Barclays"
          />
        </label>
        <label class="field">
          <span>Type</span>
          <select value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value as AccountKind)}>
            {(Object.keys(ACCOUNT_KIND_LABELS) as AccountKind[]).map((k) => (
              <option key={k} value={k}>
                {ACCOUNT_KIND_LABELS[k]}
              </option>
            ))}
          </select>
          {(kind === 'pension' || kind === 'junior_isa') && (
            <p class="field-hint">
              {kind === 'pension'
                ? 'Gets its own card on Home. Not counted in net worth, as you can’t use it until you retire.'
                : 'Gets its own card on Home, named after this account. Not counted in net worth: it’s their money.'}
            </p>
          )}
        </label>
        <div class="field">
          <span class="field-label" id="owner-label">
            Whose is it?
          </span>
          <div class="segmented" role="group" aria-labelledby="owner-label">
            {owners.map((o) => (
              <button
                key={o.value}
                type="button"
                aria-pressed={owner === o.value}
                onClick={() => setOwner(o.value)}
              >
                <span>{o.label}</span>
              </button>
            ))}
          </div>
        </div>
        {POT_KINDS.includes(kind) && (
          <div class="field">
            <span class="field-label">Goal for this pot</span>
            <div class="goal-inputs">
              <MoneyInput
                initial={goalMinor}
                symbol={currencySymbol(state.settings.currency)}
                placeholder="No goal"
                ariaLabel="Goal amount"
                onChange={setGoalMinor}
                wide
              />
              <DateInput label="Reach the goal by" value={goalDate} disabled={goalMinor === null} onChange={setGoalDate} />
            </div>
            <p class="field-hint">Optional. Add a date and Home works out the monthly amount.</p>
          </div>
        )}
        {OWED_KINDS.includes(kind) && (
          <label class="field">
            <span>Pay off by</span>
            <DateInput label="Pay off by" value={goalDate} onChange={setGoalDate} />
            <p class="field-hint">Optional. Home shows the monthly amount it takes, in this account's card.</p>
          </label>
        )}
        {kind === 'credit_card' && (
          <label class="field">
            <span>0% deal ends</span>
            <DateInput label="0% deal ends" value={promoEndsOn} onChange={setPromoEndsOn} />
            <p class="field-hint">Optional. You can get a reminder 30, 7 and 1 days before.</p>
          </label>
        )}
        {!existing && (
          <label class="field">
            <span>{OWED_KINDS.includes(kind) ? 'Amount owed today' : 'Balance today'}</span>
            <MoneyInput
              initial={null}
              symbol={currencySymbol(state.settings.currency)}
              onChange={setOpening}
              wide
            />
            <p class="field-hint">Optional — you can add it later from Update.</p>
          </label>
        )}
      </div>


      {isHeld && (
        <section ref={predictionRef} class="group form-group">
          <h2 class="group-label">Looking ahead</h2>
          <div class="card">
            <p class="form-intro">
              Predicts where this could get to
              {kind === 'pension' ? ' by retirement' : ` by their ${JUNIOR_ISA_AGE}th birthday, when it becomes theirs`}
              , on the Held apart page.{' '}
              {person?.birthDate
                ? 'Everything below is optional.'
                : 'Only the date of birth is needed; the rest start from sensible defaults.'}
            </p>
            {person?.birthDate ? (
              <div class="field">
                <span class="field-label">{personName}’s details</span>
                <p class="person-line num">
                  Born {formatDay(person.birthDate)}, retiring at {person.retireAge ?? DEFAULT_PENSION_AGE}
                </p>
                <p class="field-hint">The same for all of {personName}’s pensions. Change them in Settings, under Predictions.</p>
              </div>
            ) : (
              <label class="field">
                <span>
                  {birthLabel} <span class="field-tag needed">Needed</span>
                </span>
                <DateInput label={birthLabel} value={birthDate} onChange={setBirthDate} inputRef={birthRef} />
                {kind === 'pension' && (
                  <p class="field-hint">
                    {pensionOf
                      ? `Just this once: it’s kept in Settings for all of ${personName}’s pensions.`
                      : 'Of whoever the pension is for. Choose one of you under “Whose is it?” to set this just once, in Settings.'}
                  </p>
                )}
              </label>
            )}
            {kind === 'pension' && !pensionOf && (
              <label class="field">
                <span>
                  Predict up to age <span class="field-tag">Optional</span>
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="120"
                  value={forecastAge}
                  onInput={(e) => setForecastAge((e.target as HTMLInputElement).value)}
                />
                <p class="field-hint">{DEFAULT_PENSION_AGE} unless you change it.</p>
              </label>
            )}
            <div class="field">
              <span class="field-label" id="paid-in-label">
                Paid in <span class="field-tag">Optional</span>
              </span>
              <div class="row paid-in-row">
                <MoneyInput
                  initial={paidIn}
                  symbol={currencySymbol(state.settings.currency)}
                  placeholder="Nothing"
                  ariaLabel="Amount paid in"
                  onChange={setPaidIn}
                  wide
                />
                <div class="segmented" role="group" aria-label="How often">
                  {(['week', 'month'] as const).map((per) => (
                    <button key={per} type="button" aria-pressed={paidInPer === per} onClick={() => setPaidInPer(per)}>
                      <span>{per === 'week' ? 'Weekly' : 'Monthly'}</span>
                    </button>
                  ))}
                </div>
              </div>
              <p class="field-hint">
                {kind === 'pension'
                  ? 'What you pay in, plus anything your employer adds. '
                  : 'There’s no tax relief on a Junior ISA (its growth is tax-free instead). '}
                Leave empty if nothing more goes in.
              </p>
            </div>
            {kind === 'pension' && (
              <div class="field switch-field">
                <div class="grow">
                  <span class="field-label" id="tax-relief-label">
                    Tax relief added on top
                  </span>
                  <p class="field-hint">
                    Most SIPPs and personal pensions add 25%: pay £80 and £100 goes in. Leave off if the amount above
                    already includes it, or for a workplace pension taken from your pay before tax.
                  </p>
                </div>
                <button
                  type="button"
                  class="switch"
                  role="switch"
                  aria-checked={taxRelief}
                  aria-labelledby="tax-relief-label"
                  onClick={() => setTaxRelief(!taxRelief)}
                />
              </div>
            )}
            {paidIn !== null && paidIn > 0 && (paidInPer === 'week' || (kind === 'pension' && taxRelief)) && (
              <p class="paid-in-total" aria-live="polite">
                That’s about{' '}
                <strong class="num">
                  {formatMoneyWhole(
                    monthlyPaidIn({ kind, paidInMinor: paidIn, paidInPer, taxRelief, monthlyInMinor: null }),
                    state.settings.currency,
                  )}{' '}
                  a month
                </strong>{' '}
                going in{kind === 'pension' && taxRelief ? ', tax relief included' : ''}.
              </p>
            )}
            <label class="field">
              <span>
                Growth each year (%) <span class="field-tag">Optional</span>
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max="20"
                step="0.5"
                value={growth}
                onInput={(e) => setGrowth((e.target as HTMLInputElement).value)}
              />
              <p class="field-hint">
                Before inflation. {DEFAULT_GROWTH_PCT}% is the middle of what providers use; the prediction takes
                off {INFLATION_PCT}% a year for inflation, so it’s in today’s money.
              </p>
            </label>
          </div>
        </section>
      )}
      <div class="stack" style="margin-top:20px">
        <button class="btn-primary btn-big" disabled={!name.trim() || placingPhoto} onClick={() => void save()}>
          {placingPhoto ? 'Finish the photo first' : existing ? 'Save changes' : 'Add account'}
        </button>
        <button class="btn-big btn-quiet" onClick={() => goBack(back.route)}>
          Cancel
        </button>
      </div>

      {existing && !existing.archived && (
        <section class="group" style="margin-top:30px">
          <div class="list">
            <a href={`#/accounts/${existing.id}/switch`} class="list-row tappable btn-row move-row">
              <Icon name="move" />
              <span class="grow">
                Move to a new bank
                <span class="row-sub">For a balance transfer or a new provider. Keeps its name, goal and chart.</span>
              </span>
              <Icon name="chevron" size={18} class="row-chevron" />
            </a>
          </div>
        </section>
      )}

      {existing && (
        <section class="group" style="margin-top:30px">
          <button
            class={`btn-big ${existing.archived ? '' : 'btn-danger'}`}
            onClick={() => void setArchived(!existing.archived)}
          >
            {existing.archived ? 'Restore account' : 'Archive account'}
          </button>
          <p class="group-footer">
            {existing.archived
              ? 'This account is archived. Its history still counts up to the point it was archived.'
              : `Closed it for good? Archiving hides it; its history still counts up to today, and it stays synced to ${partner ? `${partner}’s` : 'your partner’s'} phone. Moving to a new bank instead? Use the option above.`}
          </p>
        </section>
      )}
    </div>
  );
}
