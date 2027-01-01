import { useState } from 'preact/hooks';
import { useApp, mutate, getStore } from '../model/store';
import { aliasSeries, bankLabel, updateAlias } from '../model/repo';
import { toDay, todayISO } from '../logic/progress';
import { Avatar } from './components/Avatar';
import { Chart } from './components/Chart';
import { Icon } from './components/Icon';
import { navigate } from '../router';

/**
 * #/aliases, "Bank switches": every name that has moved bank, where it is
 * now and where it's been, with the joined-up chart. Switching itself starts
 * from the account ("Move to a new bank" on its form), so this page is for
 * looking back, moving again, or letting a name go.
 */
export function Aliases() {
  const app = useApp();
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  if (!app) return null;
  const { state } = app;
  const today = toDay(todayISO());
  const byId = new Map(state.accounts.map((a) => [a.id, a]));
  const where = (id: string | null) => {
    const a = id ? byId.get(id) : undefined;
    return a ? a.institution || a.name : 'an account that’s gone';
  };

  const live = state.aliases.filter((al) => !al.archived);

  return (
    <div>
      <button class="back-link" onClick={() => navigate('/accounts')}>
        <Icon name="back" size={20} />
        Accounts
      </button>
      <header class="page-header" style="display:block;padding-top:6px">
        <h1>Bank switches</h1>
        <p class="lede">
          Moving a card or pot to a new bank? Open it from Accounts and choose “Move to a new bank”. It keeps its name,
          goal and chart.
        </p>
      </header>

      {live.length === 0 && <p class="empty-note">Nothing has moved bank yet.</p>}

      {live.map((al) => {
        const series = aliasSeries(state, al, today);
        const now = al.accountId ? byId.get(al.accountId) : undefined;
        const steps = [...al.history].sort((a, b) => a.from.localeCompare(b.from));
        return (
          <div class="card switch-card" key={al.id}>
            <div class="row spread" style="align-items:flex-start">
              {now && <Avatar state={state} account={now} />}
              <div class="grow">
                <div class="row-title">{al.name}</div>
                <div class="row-sub" style="margin-top:2px">
                  {now && !now.archived
                    ? `Now at ${bankLabel(state, now) || now.name}`
                    : `Its account (${where(al.accountId)}) is archived`}
                </div>
              </div>
              {now && !now.archived && (
                <button class="btn-sm" onClick={() => navigate(`/accounts/${now.id}/switch`)}>
                  Move again
                </button>
              )}
            </div>
            {series.length > 1 && <Chart series={series} currency={state.settings.currency} color="var(--accent)" />}
            {steps.length > 1 && (
              <p class="small faint" style="margin-top:10px">
                {steps.map((h) => where(h.accountId)).join(' → ')}
              </p>
            )}
            {/* Two taps: letting the name go splits the chart back into separate accounts. */}
            <button
              class={`btn-sm ${confirmRemove === al.id ? 'btn-danger' : 'btn-quiet'}`}
              style="margin:12px 0 0 -14px"
              onClick={() => {
                if (confirmRemove !== al.id) {
                  setConfirmRemove(al.id);
                  return;
                }
                setConfirmRemove(null);
                const { device } = getStore();
                void mutate((s) => updateAlias(s, { deviceId: device.deviceId }, al.id, { archived: true }));
              }}
              onBlur={() => setConfirmRemove((c) => (c === al.id ? null : c))}
            >
              {confirmRemove === al.id
                ? now
                  ? `Tap again: it goes back to “${now.name}”`
                  : 'Tap again to remove'
                : 'Stop keeping this name'}
            </button>
          </div>
        );
      })}
    </div>
  );
}
