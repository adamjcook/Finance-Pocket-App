import { useState } from 'preact/hooks';
import { useApp, mutate, getStore } from '../model/store';
import { aliasForAccount, bankLabel, latestBalances, photoFor, roleName, switchBank, undoSwitch, withPerson } from '../model/repo';
import type { Account, Owner } from '../model/types';
import { GROWTH_KINDS, HELD_ONLY_KINDS, OWED_KINDS } from '../model/types';
import { currencySymbol, formatMoneyWhole } from '../logic/money';
import { formatDay } from '../logic/progress';
import { monthlyPaidIn } from '../logic/projection';
import { navigate } from '../router';
import { MoneyInput } from './components/MoneyInput';
import { DateInput } from './components/DateInput';
import { Icon } from './components/Icon';
import { showUndo } from './components/UndoToast';

/**
 * #/accounts/<id>/switch: moving a card, loan or pot to a new bank in one
 * step. The name stays (it becomes the account's lasting name if it hasn't
 * got one), the goal, owner and prediction settings come along, the old
 * account is archived at the same moment with its history kept, and an Undo
 * stays up for a few seconds afterwards.
 */
export function SwitchBank({ id }: { id: string }) {
  const app = useApp();
  const old = app?.state.accounts.find((a) => a.id === id);
  const [name, setName] = useState(old && app ? roleName(app.state, old) : '');
  const [institution, setInstitution] = useState('');
  const [opening, setOpening] = useState<number | null>(
    old && app ? (latestBalances(app.state).get(old.id)?.balance ?? null) : null,
  );
  const [promoEndsOn, setPromoEndsOn] = useState('');
  const [useExisting, setUseExisting] = useState(false);
  const [existingId, setExistingId] = useState('');

  const backToForm = () => navigate(`/accounts/${id}`);

  if (!app) return null;
  const { state } = app;
  if (!old || old.archived) {
    return (
      <div>
        <button class="back-link" onClick={() => navigate('/accounts')}>
          <Icon name="back" size={20} />
          Accounts
        </button>
        <p class="empty">{old ? 'This account is archived, so it can’t move.' : 'Account not found.'}</p>
      </div>
    );
  }

  const currency = state.settings.currency;
  const owed = OWED_KINDS.includes(old.kind);
  // The old account by its bank, or plainly "the old account" if it hasn't one.
  const oldBank = bankLabel(state, old);
  const oldOne = oldBank || 'the old account';
  // Accounts already added that it could move to: the same kind (savings and
  // investments count as one), not already carrying a lasting name, newest first.
  const sameKind = (a: Account) =>
    a.kind === old.kind || (GROWTH_KINDS.includes(a.kind) && GROWTH_KINDS.includes(old.kind));
  const candidates = state.accounts
    .filter((a) => a.id !== old.id && !a.archived && sameKind(a) && !aliasForAccount(state, a.id))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const target = useExisting ? candidates.find((a) => a.id === existingId) : undefined;
  const newBank = useExisting ? (target ? bankLabel(state, target) || target.name : '') : institution.trim();
  const ready = name.trim() !== '' && (useExisting ? !!target : institution.trim() !== '');

  const ownerName = (o: Owner) =>
    o === 'A' ? state.settings.partnerAName : o === 'B' ? state.settings.partnerBName : 'Joint';
  const carried = carriedOver(withPerson(state, old), currency, ownerName);
  if (photoFor(state, old.id)) carried.push('Its photo');

  const save = async () => {
    if (!ready) return;
    const ctx = { deviceId: getStore().device.deviceId };
    let undo: ReturnType<typeof switchBank>['undo'] | null = null;
    await mutate((s) => {
      const result = switchBank(s, ctx, old.id, {
        name: name.trim(),
        institution: institution.trim(),
        openingBalance: opening,
        promoEndsOn: promoEndsOn || null,
        existingAccountId: target?.id ?? null,
      });
      undo = result.undo;
      return result.state;
    });
    navigate(HELD_ONLY_KINDS.includes(old.kind) ? '/' : '/accounts');
    if (undo) {
      const steps = undo;
      showUndo(`${name.trim()} moved to ${newBank}.${oldBank ? ` ${oldBank} is archived.` : ''}`, () =>
        mutate((s) => undoSwitch(s, { deviceId: getStore().device.deviceId }, steps)),
      );
    }
  };

  return (
    <div>
      <button class="back-link" onClick={backToForm}>
        <Icon name="back" size={20} />
        Edit account
      </button>
      <header class="page-header" style="display:block;padding-top:6px">
        <h1>Move to a new bank</h1>
        <p class="lede">
          {old.kind === 'credit_card' ? 'For a balance transfer. ' : owed ? 'For a loan moved elsewhere. ' : 'For a new provider. '}
          It keeps its name and its chart carries straight on. {oldBank || 'The old account'} is archived, with its history kept.
        </p>
      </header>

      <div class="card">
        <label class="field">
          <span>Name that stays</span>
          <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          <p class="field-hint">Shown everywhere in the app, whichever bank it’s at.</p>
        </label>

        {candidates.length > 0 && (
          <div class="field">
            <span class="field-label" id="switch-to-label">
              Moving to
            </span>
            <div class="segmented" role="group" aria-labelledby="switch-to-label">
              <button type="button" aria-pressed={!useExisting} onClick={() => setUseExisting(false)}>
                <span>A new account</span>
              </button>
              <button
                type="button"
                aria-pressed={useExisting}
                onClick={() => {
                  setUseExisting(true);
                  if (!existingId) setExistingId(candidates[0].id);
                }}
              >
                <span>One already added</span>
              </button>
            </div>
          </div>
        )}

        {useExisting ? (
          <label class="field">
            <span>Which account</span>
            <select value={existingId} onChange={(e) => setExistingId((e.target as HTMLSelectElement).value)}>
              {candidates.map((a) => (
                <option key={a.id} value={a.id}>
                  {roleName(state, a)}
                  {bankLabel(state, a) ? ` · ${bankLabel(state, a)}` : ''}
                </option>
              ))}
            </select>
            <p class="field-hint">It becomes {name.trim() || 'this account'}, keeping its own balance.</p>
          </label>
        ) : (
          <>
            <label class="field">
              <span>New bank or provider</span>
              <input
                value={institution}
                onInput={(e) => setInstitution((e.target as HTMLInputElement).value)}
                placeholder={owed ? 'e.g. Virgin Money' : 'e.g. Chip'}
                autofocus
              />
            </label>
            <label class="field">
              <span>{owed ? 'Owed there today' : 'Balance there today'}</span>
              <MoneyInput
                initial={opening}
                symbol={currencySymbol(currency)}
                ariaLabel={owed ? 'Owed at the new bank today' : 'Balance at the new provider today'}
                onChange={setOpening}
                wide
              />
              <p class="field-hint">
                Starts at what’s on {oldOne} now. Change it if a fee was added or not all of it moved.
              </p>
            </label>
            {old.kind === 'credit_card' && (
              <label class="field">
                <span>New 0% deal ends</span>
                <DateInput label="New 0% deal ends" value={promoEndsOn} onChange={setPromoEndsOn} />
                <p class="field-hint">Optional. You can get a reminder 30, 7 and 1 days before.</p>
              </label>
            )}
          </>
        )}

        {carried.length > 0 && (
          <div class="carried">
            <p class="carried-title">Comes along too</p>
            <ul>
              {carried.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div class="stack" style="margin-top:20px">
        <button class="btn-primary btn-big" disabled={!ready} onClick={() => void save()}>
          {newBank ? `Move to ${newBank}` : 'Move'}
        </button>
        <button class="btn-big btn-quiet" onClick={backToForm}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** What the new account takes over, in plain lines: "Whose: Adam", "Pay off by 1 Jun 2027". */
function carriedOver(a: Account, currency: string, ownerName: (o: Owner) => string): string[] {
  const lines = [`Whose: ${ownerName(a.owner)}`];
  if (OWED_KINDS.includes(a.kind) && a.goalDate) lines.push(`Pay off by ${formatDay(a.goalDate)}`);
  if (!OWED_KINDS.includes(a.kind) && (a.goalMinor ?? 0) > 0) {
    lines.push(`Goal of ${formatMoneyWhole(a.goalMinor!, currency)}${a.goalDate ? ` by ${formatDay(a.goalDate)}` : ''}`);
  }
  if (a.birthDate) {
    const monthly = monthlyPaidIn(a);
    lines.push(`Prediction settings${monthly > 0 ? `, with ${formatMoneyWhole(monthly, currency)} a month going in` : ''}`);
  }
  return lines;
}
