import { describe, expect, it } from 'vitest';
import { summariseCheckIn } from '../src/logic/checkin';
import { debtProgress } from '../src/logic/progress';
import { ourStory } from '../src/logic/story';
import { addSnapshots, bankLabel, latestBalances, lineage, roleName, switchBank, undoSwitch } from '../src/model/repo';
import { account, alias, snapshot, state } from './helpers';

const TODAY = '2026-11-28';
const NOW = '2026-11-28T09:00:00.000Z';
const ctx = { deviceId: 'd', now: NOW };

function withCard() {
  const card = account({
    id: 'card',
    name: 'Barclaycard',
    institution: 'Barclays',
    kind: 'credit_card',
    owner: 'B',
    goalDate: '2027-06-01',
    promoEndsOn: '2026-12-10',
    createdAt: '2026-01-01T00:00:00.000Z',
  });
  return state({
    accounts: [card],
    snapshots: [
      snapshot({ accountId: 'card', balance: 3000_00, at: '2026-06-30T09:00:00.000Z' }),
      snapshot({ accountId: 'card', balance: 2150_00, at: '2026-10-31T09:00:00.000Z' }),
    ],
  });
}

describe('names that stay', () => {
  it('names an account by its alias, with the bank underneath', () => {
    const card = account({ id: 'c', name: 'Barclaycard', institution: 'Barclays' });
    const s = state({ accounts: [card], aliases: [alias({ name: 'Main card', accountId: 'c' })] });
    expect(roleName(s, card)).toBe('Main card');
    expect(bankLabel(s, card)).toBe('Barclays');
    expect(bankLabel(s, { ...card, institution: '' })).toBe('Barclaycard');
    expect(roleName(state({ accounts: [card] }), card)).toBe('Barclaycard');
  });
});

describe('switchBank', () => {
  it('makes the new account, carries the goal and owner, keeps the name, and archives the old one', () => {
    const { state: s, undo } = switchBank(withCard(), ctx, 'card', {
      name: 'Barclaycard',
      institution: 'Virgin Money',
      openingBalance: 2150_00,
      promoEndsOn: '2028-01-31',
    });
    const fresh = s.accounts.find((a) => a.id === undo.newId)!;
    expect(fresh).toMatchObject({ institution: 'Virgin Money', owner: 'B', goalDate: '2027-06-01', promoEndsOn: '2028-01-31', archived: false });
    expect(s.accounts.find((a) => a.id === 'card')!.archived).toBe(true);
    expect(roleName(s, fresh)).toBe('Barclaycard');
    expect(bankLabel(s, fresh)).toBe('Virgin Money');
    expect(lineage(s, fresh.id)).toEqual(['card', fresh.id]);
    expect(latestBalances(s).get(fresh.id)!.balance).toBe(2150_00);
    // Nothing is counted twice: debt is the same before and after.
    expect(debtProgress(s, TODAY).current).toBe(2150_00);
  });

  it('can move onto an account already added, filling only what it lacks', () => {
    const base = withCard();
    const added = account({ id: 'virgin', name: 'Virgin card', institution: 'Virgin Money', kind: 'credit_card', owner: 'B', promoEndsOn: '2028-01-31' });
    const s0 = { ...base, accounts: [...base.accounts, added] };
    const { state: s } = switchBank(s0, ctx, 'card', { name: 'Main card', institution: '', openingBalance: null, promoEndsOn: null, existingAccountId: 'virgin' });
    const v = s.accounts.find((a) => a.id === 'virgin')!;
    expect(v.goalDate).toBe('2027-06-01');
    expect(v.promoEndsOn).toBe('2028-01-31');
    expect(roleName(s, v)).toBe('Main card');
    expect(s.accounts).toHaveLength(2);
  });

  it('undo puts everything back', () => {
    const before = withCard();
    const { state: s, undo } = switchBank(before, ctx, 'card', { name: 'Main card', institution: 'Virgin Money', openingBalance: 2150_00, promoEndsOn: null });
    const back = undoSwitch(s, { deviceId: 'd', now: '2026-11-28T09:00:05.000Z' }, undo);
    const card = back.accounts.find((a) => a.id === 'card')!;
    expect(card.archived).toBe(false);
    expect(roleName(back, card)).toBe('Barclaycard');
    expect(back.accounts.find((a) => a.id === undo.newId)!.archived).toBe(true);
    expect(debtProgress(back, TODAY).current).toBe(2150_00);
  });

  it('undo of a second move puts the name back on the account before', () => {
    const first = switchBank(withCard(), ctx, 'card', { name: 'Main card', institution: 'Virgin Money', openingBalance: 2150_00, promoEndsOn: null });
    const later = { deviceId: 'd', now: '2027-02-01T09:00:00.000Z' };
    const second = switchBank(first.state, later, first.undo.newId, { name: 'Main card', institution: 'MBNA', openingBalance: 2000_00, promoEndsOn: null });
    const back = undoSwitch(second.state, { ...later, now: '2027-02-01T09:00:05.000Z' }, second.undo);
    const virgin = back.accounts.find((a) => a.id === first.undo.newId)!;
    expect(virgin.archived).toBe(false);
    expect(roleName(back, virgin)).toBe('Main card');
    expect(lineage(back, virgin.id)).toEqual(['card', virgin.id]);
  });
});

describe('a balance transfer is not a payoff', () => {
  it('Story skips "paid off" for a card that moved bank', () => {
    const { state: s } = switchBank(withCard(), ctx, 'card', { name: 'Main card', institution: 'Virgin Money', openingBalance: 2150_00, promoEndsOn: null });
    // The old card zeroed after the move (the transfer landing).
    const zeroed = addSnapshots(s, ctx, [{ accountId: 'card', balance: 0, at: NOW }]);
    expect(ourStory(zeroed, TODAY).some((m) => m.kind === 'paid')).toBe(false);
  });

  it('the check-in skips "paid off" when a newly added card of the same owner now holds money', () => {
    const base = withCard();
    const fresh = account({ id: 'virgin', name: 'Virgin card', kind: 'credit_card', owner: 'B', createdAt: '2026-11-20T09:00:00.000Z' });
    const before = addSnapshots({ ...base, accounts: [...base.accounts, fresh] }, ctx, [{ accountId: 'virgin', balance: 2150_00, at: '2026-11-20T09:00:00.000Z' }]);
    const after = addSnapshots(before, ctx, [{ accountId: 'card', balance: 0, at: NOW }]);
    const ids = after.snapshots.slice(before.snapshots.length).map((x) => x.id);
    expect(summariseCheckIn(before, after, NOW, ids, TODAY).milestones).not.toContain('Barclaycard paid off');
  });

  it('a real payoff is still celebrated', () => {
    const before = withCard();
    const after = addSnapshots(before, ctx, [{ accountId: 'card', balance: 0, at: NOW }]);
    const ids = after.snapshots.slice(before.snapshots.length).map((x) => x.id);
    expect(summariseCheckIn(before, after, NOW, ids, TODAY).milestones).toContain('Barclaycard paid off');
  });
});
