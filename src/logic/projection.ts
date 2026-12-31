import type { Account } from '../model/types';
import { daysBetween } from './progress';

/**
 * Where a pension or Junior ISA could get to: today's balance, plus what's
 * paid in each month, growing at an assumed yearly rate, up to an age (the
 * pension holder's chosen age, or a child's 18th birthday). Shown in today's
 * money: growth is taken net of inflation, so what's paid in each month is
 * assumed to keep pace with prices and the end figure means what it would buy
 * now. A shaded range 3 points either side of the rate (2% to 8% at the
 * default 5%) keeps it honest that this is an estimate, not a promise.
 */

/** Yearly inflation taken off growth, so predictions are in today's money. */
export const INFLATION_PCT = 2.5;
/** The middle of the growth rates UK providers use for projections. */
export const DEFAULT_GROWTH_PCT = 5;
/** The shaded range is this many points either side of the growth rate. */
export const RANGE_PCT = 3;
/** A pension's prediction runs to this age unless the account says otherwise. */
export const DEFAULT_PENSION_AGE = 66;
/** A Junior ISA becomes the child's at 18. */
export const JUNIOR_ISA_AGE = 18;

export interface ProjectionPoint {
  day: string;
  value: number;
  low: number;
  high: number;
}

export interface Projection {
  /** The day the prediction runs to (the birthday). */
  end: string;
  age: number;
  points: ProjectionPoint[];
  final: ProjectionPoint;
  monthlyIn: number;
  growthPct: number;
}

/** An estimate shouldn't look exact: to the nearest £1,000, or £100 under £10,000. */
export function roughly(minor: number): number {
  const step = minor >= 10000_00 ? 1000_00 : 100_00;
  return Math.round(minor / step) * step;
}

/** The date someone born on `birth` (YYYY-MM-DD) turns `age`. A 29 Feb birthday falls on 1 Mar in other years. */
export function birthdayAt(birth: string, age: number): string {
  const [y, m, d] = birth.split('-').map(Number);
  return new Date(Date.UTC(y + age, m - 1, d)).toISOString().slice(0, 10);
}

/** `day` moved on by whole months, kept to the last day of a shorter month. */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

/** A yearly growth rate as a monthly one, after inflation. */
export function realMonthlyRate(growthPct: number): number {
  return Math.pow((1 + growthPct / 100) / (1 + INFLATION_PCT / 100), 1 / 12) - 1;
}

/** The age a held account's prediction runs to. */
export function projectionAge(account: Account): number {
  return account.kind === 'junior_isa' ? JUNIOR_ISA_AGE : (account.forecastAge ?? DEFAULT_PENSION_AGE);
}

/**
 * Month by month from `today` to the birthday: grow, then add the month's
 * payment in. Null when there's no date of birth or the birthday has passed.
 */
export function projectAccount(account: Account, balance: number, today: string): Projection | null {
  if (!account.birthDate) return null;
  const age = projectionAge(account);
  const end = birthdayAt(account.birthDate, age);
  if (daysBetween(today, end) <= 0) return null;
  const monthlyIn = Math.max(0, account.monthlyInMinor ?? 0);
  const growthPct = account.growthPct ?? DEFAULT_GROWTH_PCT;
  const rates = [growthPct, growthPct - RANGE_PCT, growthPct + RANGE_PCT].map(realMonthlyRate);

  let values = [balance, balance, balance];
  const points: ProjectionPoint[] = [{ day: today, value: balance, low: balance, high: balance }];
  for (let m = 1; ; m++) {
    const day = addMonths(today, m);
    const last = day >= end;
    values = values.map((v, i) => v * (1 + rates[i]) + monthlyIn);
    const [value, low, high] = values.map(Math.round);
    points.push({ day: last ? end : day, value, low, high });
    if (last) break;
  }
  return { end, age, points, final: points[points.length - 1], monthlyIn, growthPct };
}
