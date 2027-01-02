import { describe, expect, it } from 'vitest';
import {
  addMonths,
  birthdayAt,
  DEFAULT_PENSION_AGE,
  monthlyPaidIn,
  projectAccount,
  projectPot,
  realMonthlyRate,
  roughly,
} from '../src/logic/projection';
import { account } from './helpers';

describe('projection dates', () => {
  it('finds birthdays, with 29 Feb on 1 Mar in other years', () => {
    expect(birthdayAt('1990-05-17', 66)).toBe('2056-05-17');
    expect(birthdayAt('2024-02-29', 18)).toBe('2042-03-01');
    expect(birthdayAt('2024-02-29', 4)).toBe('2028-02-29');
  });

  it('adds months, keeping to the end of shorter months', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-15', 2)).toBe('2027-02-15');
  });

  it('takes inflation off growth', () => {
    expect(realMonthlyRate(2.5)).toBeCloseTo(0, 10);
    expect(Math.pow(1 + realMonthlyRate(5), 12)).toBeCloseTo(1.05 / 1.025, 10);
  });
});

describe('projectAccount', () => {
  const today = '2027-01-10';

  it('needs a date of birth, and stops once the birthday has passed', () => {
    expect(projectAccount(account({ kind: 'pension' }), 1000_00, today)).toBeNull();
    expect(projectAccount(account({ kind: 'junior_isa', birthDate: '2008-01-01' }), 1000_00, today)).toBeNull();
  });

  it('runs a Junior ISA to the 18th birthday and a pension to its age', () => {
    const isa = projectAccount(account({ kind: 'junior_isa', birthDate: '2024-09-01' }), 1000_00, today)!;
    expect(isa.end).toBe('2042-09-01');
    expect(isa.age).toBe(18);
    expect(isa.final.day).toBe('2042-09-01');
    const pension = projectAccount(account({ kind: 'pension', birthDate: '1990-05-17' }), 1000_00, today)!;
    expect(pension.age).toBe(DEFAULT_PENSION_AGE);
    expect(projectAccount(account({ kind: 'pension', birthDate: '1990-05-17', forecastAge: 60 }), 0, today)!.end).toBe(
      '2050-05-17',
    );
  });

  it('with growth equal to inflation, just adds up what goes in', () => {
    const p = projectAccount(
      account({ kind: 'junior_isa', birthDate: '2026-01-10', monthlyInMinor: 100_00, growthPct: 2.5 }),
      500_00,
      today,
    )!;
    // 17 years to the 18th birthday: 204 monthly payments.
    expect(p.points).toHaveLength(205);
    expect(p.final.value).toBe(500_00 + 204 * 100_00);
  });

  it('compounds, with the range either side of the central line', () => {
    const p = projectAccount(
      account({ kind: 'pension', birthDate: '1990-05-17', monthlyInMinor: 300_00 }),
      20000_00,
      today,
    )!;
    expect(p.growthPct).toBe(5);
    expect(p.final.low).toBeLessThan(p.final.value);
    expect(p.final.high).toBeGreaterThan(p.final.value);
    // Growth beats inflation, so it ends above balance + payments alone.
    expect(p.final.value).toBeGreaterThan(20000_00 + (p.points.length - 1) * 300_00);
    for (let i = 1; i < p.points.length; i++) expect(p.points[i].value).toBeGreaterThan(p.points[i - 1].value);
  });
});

describe('roughly', () => {
  it('rounds estimates so they do not look exact', () => {
    expect(roughly(317_151_00)).toBe(317_000_00);
    expect(roughly(17_608_00)).toBe(18_000_00);
    expect(roughly(4_949_00)).toBe(4_900_00);
  });
});

describe('monthlyPaidIn', () => {
  it('spreads weekly payments over the year and adds basic-rate tax relief to pensions', () => {
    expect(monthlyPaidIn({ kind: 'pension', paidInMinor: 25_00, paidInPer: 'week', taxRelief: true })).toBe(13542);
    expect(monthlyPaidIn({ kind: 'pension', paidInMinor: 25_00, paidInPer: 'week', taxRelief: false })).toBe(10833);
    expect(monthlyPaidIn({ kind: 'pension', paidInMinor: 80_00, paidInPer: 'month', taxRelief: true })).toBe(100_00);
  });

  it('never adds tax relief to a Junior ISA, and reads the first version’s monthly figure', () => {
    expect(monthlyPaidIn({ kind: 'junior_isa', paidInMinor: 50_00, paidInPer: 'month', taxRelief: true })).toBe(50_00);
    expect(monthlyPaidIn({ kind: 'pension', monthlyInMinor: 350_00 })).toBe(350_00);
    expect(monthlyPaidIn({ kind: 'pension' })).toBe(0);
  });
});

describe('projectPot', () => {
  const today = '2027-01-10';
  const pension = (birthDate: string, extra = {}) => account({ kind: 'pension', birthDate, growthPct: 2.5, ...extra });
  const pot = (a: ReturnType<typeof account>, balance: number) => ({ projection: projectAccount(a, balance, today), balance });

  it('counts each pension at its own age, holding the first to get there', () => {
    // Growth equal to inflation, so only what goes in changes it. 66 in 2028 and in 2030.
    const first = pot(pension('1962-01-10', { monthlyInMinor: 100_00 }), 20000_00);
    const second = pot(pension('1964-01-10', { monthlyInMinor: 200_00 }), 30000_00);
    const p = projectPot([first, second])!;
    expect(p.end).toBe('2030-01-10');
    expect(p.points[0]).toMatchObject({ day: today, value: 50000_00 });
    expect(p.points[24].value).toBe(20000_00 + 12 * 100_00 + 30000_00 + 24 * 200_00);
    expect(p.final.value).toBe(first.projection!.final.value + second.projection!.final.value);
    expect(p.parts).toEqual([21000_00, 37000_00]);
    expect(p.about).toBe(58000_00);
    expect(projectPot([second, first])!.final).toEqual(p.final);
  });

  it('counts a pension already past its age as it is today', () => {
    const p = projectPot([pot(pension('1950-01-01'), 40000_00), pot(pension('1964-01-10'), 30000_00)])!;
    expect(p.about).toBe(70000_00);
    expect(projectPot([pot(pension('1950-01-01'), 40000_00)])).toBeNull();
  });

  it('ends on the later birthday when both fall in the same month', () => {
    const p = projectPot([pot(pension('1964-02-20'), 100_00), pot(pension('1964-02-12'), 100_00)])!;
    expect(p.end).toBe('2030-02-20');
    expect(p.final.day).toBe('2030-02-20');
  });
});
