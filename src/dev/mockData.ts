import type { SyncPayload } from '../model/types';
import { applyPayload } from '../sync/apply';

/**
 * Realistic seed data for the dev deployment (see vite.config.ts /
 * .env.dev-pages) — only reachable when VITE_DEV_BUILD is set, so this
 * never ships as reachable UI in the real app. Merged in exactly like a
 * partner sync.
 */

const day = (offset: number) => new Date(Date.now() - offset * 86400000).toISOString();
const meta = (offset: number) => ({ updatedAt: day(offset), updatedBy: 'mock-device' });

function account(
  id: string,
  name: string,
  institution: string,
  kind: 'credit_card' | 'loan' | 'savings' | 'investment' | 'pension' | 'junior_isa',
  owner: 'A' | 'B' | 'joint',
  offset = 200,
) {
  return { id, name, institution, kind, owner, archived: false, createdAt: day(offset), ...meta(offset) };
}

function snapshot(accountId: string, balance: number, offset: number) {
  return { id: crypto.randomUUID(), accountId, balance, at: day(offset), deviceId: 'mock-device', createdAt: day(offset) };
}

export function buildMockPayload(): SyncPayload {
  return {
    v: 1,
    deviceId: 'mock-device',
    sentAt: day(0),
    settings: {
      id: 'settings',
      partnerAName: 'Adam',
      partnerBName: 'Sam',
      currency: 'GBP',
      debtBaselineMinor: null,
      ...meta(0),
    },
    accounts: [
      // "Main card" moved from MBNA to a Barclaycard 0% deal four months ago.
      {
        ...account('mock-cc-0', 'MBNA card', 'MBNA', 'credit_card', 'A', 260),
        archived: true,
        archivedAt: day(120),
        ...meta(120),
      },
      { ...account('mock-cc-1', 'Barclaycard', 'Barclays', 'credit_card', 'A', 120), goalDate: day(-200).slice(0, 10) },
      { ...account('mock-cc-2', 'Amex Gold', 'American Express', 'credit_card', 'B'), promoEndsOn: day(-20).slice(0, 10) },
      { ...account('mock-ln-1', 'Car Loan', 'Santander', 'loan', 'joint'), goalDate: day(-320).slice(0, 10) },
      {
        ...account('mock-sv-1', 'Wedding Fund', 'Marcus', 'savings', 'joint'),
        goalMinor: 15000_00,
        goalDate: day(-300).slice(0, 10),
      },
      account('mock-iv-1', 'Vanguard ISA', 'Vanguard', 'investment', 'joint'),
      {
        ...account('mock-pn-1', 'Private Pension', 'Aviva', 'pension', 'A'),
        birthDate: '1994-03-12',
        forecastAge: 66,
        paidInMinor: 25_00,
        paidInPer: 'week',
        taxRelief: true,
      },
      {
        ...account('mock-pn-2', "Sam's SIPP", 'Vanguard', 'pension', 'B', 90),
        birthDate: '1996-10-05',
        forecastAge: 66,
        paidInMinor: 100_00,
        paidInPer: 'month',
        taxRelief: true,
      },
      {
        ...account('mock-jisa-1', "Ellie's Junior ISA", 'Hargreaves Lansdown', 'junior_isa', 'joint'),
        goalMinor: 10000_00,
        birthDate: '2023-09-01',
        paidInMinor: 50_00,
        paidInPer: 'month',
      },
    ],
    aliases: [
      {
        id: 'mock-alias-1',
        name: 'Main card',
        accountId: 'mock-cc-1',
        history: [
          { accountId: 'mock-cc-0', from: day(260) },
          { accountId: 'mock-cc-1', from: day(120) },
        ],
        archived: false,
        createdAt: day(260),
        ...meta(120),
      },
    ],
    snapshots: [
      snapshot('mock-ln-1', 11800_00, 200), snapshot('mock-ln-1', 10400_00, 120),
      snapshot('mock-ln-1', 9200_00, 60), snapshot('mock-ln-1', 8700_00, 14),
      snapshot('mock-cc-0', 4300_00, 200), snapshot('mock-cc-2', 2450_00, 200),
      snapshot('mock-cc-1', 3600_00, 120), snapshot('mock-cc-2', 2100_00, 120),
      snapshot('mock-cc-1', 2900_00, 60), snapshot('mock-cc-2', 1500_00, 60),
      snapshot('mock-cc-1', 2150_00, 14), snapshot('mock-cc-2', 900_00, 14),
      snapshot('mock-sv-1', 5200_00, 200), snapshot('mock-iv-1', 8100_00, 200),
      snapshot('mock-sv-1', 6400_00, 120), snapshot('mock-iv-1', 8900_00, 120),
      snapshot('mock-sv-1', 7900_00, 60), snapshot('mock-iv-1', 9800_00, 60),
      snapshot('mock-sv-1', 8750_00, 14), snapshot('mock-iv-1', 10900_00, 40), // left stale on purpose
      snapshot('mock-pn-1', 41200_00, 200), snapshot('mock-pn-1', 43900_00, 90), snapshot('mock-pn-1', 46350_00, 14),
      snapshot('mock-pn-2', 11200_00, 90), snapshot('mock-pn-2', 12400_00, 14),
      snapshot('mock-jisa-1', 3100_00, 200), snapshot('mock-jisa-1', 3700_00, 120),
      snapshot('mock-jisa-1', 4300_00, 60), snapshot('mock-jisa-1', 4900_00, 14),
    ],
    voids: [],
  };
}

export async function loadMockData(): Promise<void> {
  await applyPayload(buildMockPayload());
}
