import { describe, expect, it } from 'vitest';
import { personFor, setPerson, withPerson } from '../src/model/repo';
import { account, state } from './helpers';

const ctx = { deviceId: 'd', now: '2027-01-02T09:00:00.000Z' };
const pension = (id: string, owner: 'A' | 'B' | 'joint', extra = {}) => account({ id, kind: 'pension', owner, ...extra });
const find = (s: ReturnType<typeof state>, id: string) => withPerson(s, s.accounts.find((a) => a.id === id)!);

describe("each partner's date of birth and retirement age", () => {
  it('set once in Settings, covers all their pensions and nobody else', () => {
    const s = setPerson(
      state({ accounts: [pension('a1', 'A'), pension('a2', 'A', { birthDate: '1980-01-01' }), pension('b', 'B'), pension('j', 'joint')] }),
      ctx, 'A', { birthDate: '1990-05-17', retireAge: 68 },
    );
    expect(find(s, 'a1')).toMatchObject({ birthDate: '1990-05-17', forecastAge: 68 });
    expect(find(s, 'a2')).toMatchObject({ birthDate: '1990-05-17', forecastAge: 68 });
    expect(find(s, 'b').birthDate).toBeNull();
    expect(find(s, 'j').birthDate).toBeUndefined();
  });

  it('starts from what was already typed on one of their pensions', () => {
    const s = state({ accounts: [pension('a1', 'A', { birthDate: '1990-05-17', forecastAge: 60 }), pension('a2', 'A')] });
    expect(personFor(s, 'A')).toEqual({ birthDate: '1990-05-17', retireAge: 60 });
    expect(find(s, 'a2')).toMatchObject({ birthDate: '1990-05-17', forecastAge: 60 });
  });

  it('clearing it really clears it, old copies included', () => {
    const s = setPerson(state({ accounts: [pension('a1', 'A', { birthDate: '1990-05-17', forecastAge: 60 })] }), ctx, 'A', { birthDate: null });
    expect(personFor(s, 'A')).toEqual({ birthDate: null, retireAge: 60 });
  });

  it("leaves a child's date of birth on the Junior ISA", () => {
    const isa = account({ id: 'isa', kind: 'junior_isa', owner: 'A', birthDate: '2024-09-01' });
    expect(withPerson(setPerson(state({ accounts: [isa] }), ctx, 'A', { birthDate: '1990-05-17' }), isa).birthDate).toBe('2024-09-01');
  });
});
