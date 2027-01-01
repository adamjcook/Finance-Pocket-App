import type {
  Account,
  AccountKind,
  Alias,
  ISOTime,
  Owner,
  Settings,
  Snapshot,
  SyncedState,
  UUID,
} from './types';
import { combinedDailySeries, effectiveSnapshots, toDay, type SeriesPoint } from '../logic/progress';

/**
 * Domain mutations. Each takes the current state and returns a new state;
 * persistence and re-render happen in the store. All LWW records are stamped
 * with { updatedAt: now, updatedBy: deviceId } so merges resolve correctly.
 */

export interface Ctx {
  deviceId: string;
  now?: ISOTime;
}

function stamp(ctx: Ctx) {
  return { updatedAt: ctx.now ?? new Date().toISOString(), updatedBy: ctx.deviceId };
}

export interface NewAccount {
  name: string;
  institution: string;
  kind: AccountKind;
  owner: Owner;
  openingBalance: number | null; // minor units; creates the first snapshot
  goalMinor?: number | null;
  goalDate?: string | null;
  promoEndsOn?: string | null;
  birthDate?: string | null;
  forecastAge?: number | null;
  monthlyInMinor?: number | null;
  paidInMinor?: number | null;
  paidInPer?: 'week' | 'month' | null;
  taxRelief?: boolean | null;
  growthPct?: number | null;
}

export function addAccount(state: SyncedState, ctx: Ctx, input: NewAccount): { state: SyncedState; account: Account } {
  const meta = stamp(ctx);
  const account: Account = {
    id: crypto.randomUUID(),
    name: input.name,
    institution: input.institution,
    kind: input.kind,
    owner: input.owner,
    archived: false,
    goalMinor: input.goalMinor ?? null,
    goalDate: input.goalDate ?? null,
    promoEndsOn: input.promoEndsOn ?? null,
    birthDate: input.birthDate ?? null,
    forecastAge: input.forecastAge ?? null,
    monthlyInMinor: input.monthlyInMinor ?? null,
    paidInMinor: input.paidInMinor ?? null,
    paidInPer: input.paidInPer ?? null,
    taxRelief: input.taxRelief ?? null,
    growthPct: input.growthPct ?? null,
    createdAt: meta.updatedAt,
    ...meta,
  };
  let snapshots = state.snapshots;
  if (input.openingBalance !== null) {
    snapshots = [
      ...snapshots,
      {
        id: crypto.randomUUID(),
        accountId: account.id,
        balance: input.openingBalance,
        at: meta.updatedAt,
        deviceId: ctx.deviceId,
        createdAt: meta.updatedAt,
      },
    ];
  }
  return { state: { ...state, accounts: [...state.accounts, account], snapshots }, account };
}

export function updateAccount(
  state: SyncedState,
  ctx: Ctx,
  id: UUID,
  changes: Partial<
    Pick<
      Account,
      | 'name'
      | 'institution'
      | 'kind'
      | 'owner'
      | 'archived'
      | 'goalMinor'
      | 'goalDate'
      | 'promoEndsOn'
      | 'birthDate'
      | 'forecastAge'
      | 'monthlyInMinor'
      | 'paidInMinor'
      | 'paidInPer'
      | 'taxRelief'
      | 'growthPct'
    >
  >,
): SyncedState {
  return {
    ...state,
    accounts: state.accounts.map((a) => {
      if (a.id !== id) return a;
      const meta = stamp(ctx);
      const next: Account = { ...a, ...changes, ...meta };
      if (changes.archived === true && !a.archived) next.archivedAt = meta.updatedAt;
      if (changes.archived === false) next.archivedAt = null;
      return next;
    }),
  };
}

export function addSnapshots(
  state: SyncedState,
  ctx: Ctx,
  entries: { accountId: UUID; balance: number; at?: ISOTime }[],
  by: 'A' | 'B' | null = null,
): SyncedState {
  const now = ctx.now ?? new Date().toISOString();
  const snapshots: Snapshot[] = entries.map((e) => ({
    id: crypto.randomUUID(),
    accountId: e.accountId,
    balance: e.balance,
    at: e.at ?? now,
    deviceId: ctx.deviceId,
    createdAt: now,
    ...(by ? { by } : {}),
  }));
  return { ...state, snapshots: [...state.snapshots, ...snapshots] };
}

export function voidSnapshot(state: SyncedState, ctx: Ctx, snapshotId: UUID): SyncedState {
  if (state.voids.some((v) => v.snapshotId === snapshotId)) return state;
  const now = ctx.now ?? new Date().toISOString();
  return {
    ...state,
    voids: [...state.voids, { snapshotId, at: now, deviceId: ctx.deviceId }],
  };
}

export function addAlias(state: SyncedState, ctx: Ctx, name: string, accountId: UUID): SyncedState {
  const meta = stamp(ctx);
  const alias: Alias = {
    id: crypto.randomUUID(),
    name,
    accountId,
    history: [{ accountId, from: meta.updatedAt }],
    archived: false,
    createdAt: meta.updatedAt,
    ...meta,
  };
  return { ...state, aliases: [...state.aliases, alias] };
}

export function updateAlias(
  state: SyncedState,
  ctx: Ctx,
  id: UUID,
  changes: Partial<Pick<Alias, 'name' | 'archived'>>,
): SyncedState {
  return {
    ...state,
    aliases: state.aliases.map((a) => (a.id === id ? { ...a, ...changes, ...stamp(ctx) } : a)),
  };
}

/** Re-point an alias at a different account, preserving its history. */
export function repointAlias(state: SyncedState, ctx: Ctx, id: UUID, accountId: UUID): SyncedState {
  const meta = stamp(ctx);
  return {
    ...state,
    aliases: state.aliases.map((a) =>
      a.id === id
        ? {
            ...a,
            accountId,
            history: [...a.history, { accountId, from: meta.updatedAt }],
            ...meta,
          }
        : a,
    ),
  };
}

export function updateSettings(
  state: SyncedState,
  ctx: Ctx,
  changes: Partial<Omit<Settings, 'id' | 'updatedAt' | 'updatedBy'>>,
): SyncedState {
  return { ...state, settings: { ...state.settings, ...changes, ...stamp(ctx) } };
}

/** Save a partner's date of birth or retirement age (null clears it, along with any copy on their pensions). */
export function setPerson(
  state: SyncedState,
  ctx: Ctx,
  who: 'A' | 'B',
  changes: { birthDate?: string | null; retireAge?: number | null },
): SyncedState {
  const settings: Parameters<typeof updateSettings>[2] = {};
  if (changes.birthDate !== undefined) settings[`birthDate${who}`] = changes.birthDate;
  if (changes.retireAge !== undefined) settings[`retireAge${who}`] = changes.retireAge;
  let next = updateSettings(state, ctx, settings);
  for (const a of state.accounts) {
    if (a.kind !== 'pension' || a.owner !== who) continue;
    const clear: { birthDate?: null; forecastAge?: null } = {};
    if (changes.birthDate === null && a.birthDate) clear.birthDate = null;
    if (changes.retireAge === null && a.forecastAge) clear.forecastAge = null;
    if (Object.keys(clear).length) next = updateAccount(next, ctx, a.id, clear);
  }
  return next;
}

// ---- queries ----

/**
 * A partner's date of birth and retirement age: from Settings, else from one
 * of their pensions, where these were set before Settings had them.
 */
export function personFor(state: SyncedState, who: 'A' | 'B'): { birthDate: string | null; retireAge: number | null } {
  const theirs = state.accounts
    .filter((a) => a.kind === 'pension' && a.owner === who)
    .sort((a, b) => Number(a.archived) - Number(b.archived));
  return {
    birthDate: state.settings[`birthDate${who}`] ?? theirs.find((a) => a.birthDate)?.birthDate ?? null,
    retireAge: state.settings[`retireAge${who}`] ?? theirs.find((a) => a.forecastAge)?.forecastAge ?? null,
  };
}

/** An account ready to predict from: a partner's pension takes its date of birth and age from them. */
export function withPerson(state: SyncedState, account: Account): Account {
  if (account.kind !== 'pension' || account.owner === 'joint') return account;
  const person = personFor(state, account.owner);
  const { settings } = state;
  return {
    ...account,
    birthDate: settings[`birthDate${account.owner}`] ?? account.birthDate ?? person.birthDate,
    forecastAge: settings[`retireAge${account.owner}`] ?? account.forecastAge ?? person.retireAge,
  };
}

/** Latest effective balance per account id. */
export function latestBalances(state: SyncedState): Map<UUID, Snapshot> {
  const out = new Map<UUID, Snapshot>();
  for (const s of effectiveSnapshots(state.snapshots, state.voids)) {
    out.set(s.accountId, s); // effective order: later readings overwrite
  }
  return out;
}

export function aliasForAccount(state: SyncedState, accountId: UUID): Alias | undefined {
  return state.aliases.find((al) => !al.archived && al.accountId === accountId);
}

/**
 * An alias's balance series stitches together the snapshots of whichever
 * account it pointed to during each interval of its history, so switching
 * banks continues the chart with no reset.
 */
export function aliasSeries(state: SyncedState, alias: Alias, today: string): SeriesPoint[] {
  const epochs = [...alias.history].sort((a, b) => a.from.localeCompare(b.from));
  const effective = effectiveSnapshots(state.snapshots, state.voids);
  const stitched: Snapshot[] = [];
  for (let i = 0; i < epochs.length; i++) {
    const from = toDay(epochs[i].from);
    const until = i + 1 < epochs.length ? toDay(epochs[i + 1].from) : null;
    for (const s of effective) {
      if (s.accountId !== epochs[i].accountId) continue;
      const day = toDay(s.at);
      // First epoch also claims the account's earlier history (pre-alias).
      if (i > 0 && day < from) continue;
      if (until !== null && day >= until) continue;
      stitched.push(s);
    }
  }
  // Treat the stitched readings as one virtual account for carry-forward.
  const virtual = stitched
    .map((s) => ({ ...s, accountId: alias.id }))
    .sort((a, b) => a.at.localeCompare(b.at) || a.createdAt.localeCompare(b.createdAt));
  return combinedDailySeries(virtual, today);
}

// ---- photos ----

/** Set an account's photo, or remove it with null. */
export function setPhoto(state: SyncedState, ctx: Ctx, accountId: UUID, data: string | null): SyncedState {
  const photo = { id: accountId, data, ...stamp(ctx) };
  return { ...state, photos: [...(state.photos ?? []).filter((p) => p.id !== accountId), photo] };
}

/**
 * An account's photo, or null for its type's icon. Like the name, it follows
 * the account across bank switches: without one of its own (or a removal), it
 * shows the one from the account it moved from.
 */
export function photoFor(state: SyncedState, accountId: UUID): string | null {
  if (!state.photos?.length) return null;
  const own = state.photos.find((p) => p.id === accountId);
  if (own) return own.data;
  for (const id of lineage(state, accountId).reverse()) {
    const photo = state.photos.find((p) => p.id === id);
    if (photo) return photo.data;
  }
  return null;
}

// ---- names that stay across a bank switch ----
//
// An alias is the name a card or pot keeps when it moves bank ("Main card").
// Wherever an account is named, the alias wins; the bank becomes the small
// line underneath. So the couple name a role once, and a switch never asks
// them to type it again.

/** What to call an account: its alias if it has one, else its own name. */
export function roleName(state: SyncedState, account: Account): string {
  return aliasForAccount(state, account.id)?.name ?? account.name;
}

/** The small line under a name: the bank, or the account's own name when it's under an alias and no bank is set. */
export function bankLabel(state: SyncedState, account: Account): string {
  const alias = aliasForAccount(state, account.id);
  if (!alias) return account.institution;
  return account.institution || (account.name !== alias.name ? account.name : '');
}

/** Every account an account's alias has been at, oldest first; just the account itself without one. */
export function lineage(state: SyncedState, accountId: UUID): UUID[] {
  const alias = aliasForAccount(state, accountId);
  if (!alias) return [accountId];
  const ids = [...alias.history].sort((a, b) => a.from.localeCompare(b.from)).map((e) => e.accountId);
  return [...new Set([...ids, accountId])];
}

/** True when an account was moved on from: an alias went on to another account after it. */
export function wasSwitchedFrom(state: SyncedState, accountId: UUID): boolean {
  return state.aliases.some((al) => {
    if (al.archived) return false;
    const steps = [...al.history].sort((a, b) => a.from.localeCompare(b.from));
    const i = steps.findIndex((e) => e.accountId === accountId);
    return i >= 0 && steps.slice(i + 1).some((e) => e.accountId !== accountId);
  });
}

export interface SwitchInput {
  /** The name that stays (the alias's), e.g. "Main card". */
  name: string;
  /** The new bank or provider. */
  institution: string;
  /** What the new account holds or owes today; null leaves it without a reading. */
  openingBalance: number | null;
  /** A credit card's new 0% end date, if any. */
  promoEndsOn: string | null;
  /** Move to an account that's already been added, instead of making a new one. */
  existingAccountId?: UUID | null;
}

export interface SwitchResult {
  state: SyncedState;
  /** Enough to put everything back (see undoSwitch). */
  undo: { oldId: UUID; newId: UUID; createdAccount: boolean; aliasId: UUID; createdAlias: boolean; voidIds: UUID[] };
}

/**
 * Move an account to a new bank in one go: the new account (made here, or one
 * already added) takes over its owner, goal and prediction settings; the name
 * that stays follows it, with the chart's history; the old account is archived
 * at the same moment, so nothing is counted twice and its going to zero is a
 * transfer, never "paid off".
 */
export function switchBank(state: SyncedState, ctx: Ctx, oldId: UUID, input: SwitchInput): SwitchResult {
  const old = state.accounts.find((a) => a.id === oldId);
  if (!old) throw new Error('No such account');
  const now = ctx.now ?? new Date().toISOString();
  const at = { ...ctx, now };
  const carried = {
    owner: old.owner,
    goalMinor: old.goalMinor ?? null,
    goalDate: old.goalDate ?? null,
    birthDate: old.birthDate ?? null,
    forecastAge: old.forecastAge ?? null,
    monthlyInMinor: old.monthlyInMinor ?? null,
    paidInMinor: old.paidInMinor ?? null,
    paidInPer: old.paidInPer ?? null,
    taxRelief: old.taxRelief ?? null,
    growthPct: old.growthPct ?? null,
  };
  let next = state;
  let newId: UUID;
  let createdAccount = false;
  let voidIds: UUID[] = [];
  if (input.existingAccountId) {
    newId = input.existingAccountId;
    const target = state.accounts.find((a) => a.id === newId)!;
    // Fill in only what the account hasn't got of its own.
    const fill: Partial<Account> = {};
    for (const [k, v] of Object.entries(carried) as [keyof typeof carried, unknown][]) {
      if (k !== 'owner' && (target[k] == null) && v != null) (fill as Record<string, unknown>)[k] = v;
    }
    if (input.promoEndsOn) fill.promoEndsOn = input.promoEndsOn;
    next = updateAccount(next, at, newId, fill as Parameters<typeof updateAccount>[3]);
  } else {
    const made = addAccount(next, at, {
      name: input.name,
      institution: input.institution,
      kind: old.kind,
      openingBalance: input.openingBalance,
      promoEndsOn: old.kind === 'credit_card' ? input.promoEndsOn : null,
      ...carried,
    });
    next = made.state;
    newId = made.account.id;
    createdAccount = true;
    voidIds = next.snapshots.filter((s) => s.accountId === newId).map((s) => s.id);
  }
  let alias = aliasForAccount(next, oldId);
  let createdAlias = false;
  if (!alias) {
    next = addAlias(next, at, input.name, oldId);
    alias = next.aliases[next.aliases.length - 1];
    createdAlias = true;
  } else if (alias.name !== input.name) {
    next = updateAlias(next, at, alias.id, { name: input.name });
  }
  next = repointAlias(next, at, alias.id, newId);
  next = updateAccount(next, at, oldId, { archived: true });
  return { state: next, undo: { oldId, newId, createdAccount, aliasId: alias.id, createdAlias, voidIds } };
}

/**
 * Put a switch back as it was: the old account restored, the alias back on it
 * (or gone, if the switch made it), and a new account the switch made
 * archived with its reading voided, so it counts for nothing.
 */
export function undoSwitch(state: SyncedState, ctx: Ctx, undo: SwitchResult['undo']): SyncedState {
  let next = updateAccount(state, ctx, undo.oldId, { archived: false });
  if (undo.createdAlias) {
    next = updateAlias(next, ctx, undo.aliasId, { archived: true });
  } else {
    const meta = stamp(ctx);
    next = {
      ...next,
      aliases: next.aliases.map((al) => {
        if (al.id !== undo.aliasId) return al;
        const history = al.history.slice(0, -1);
        return { ...al, history, accountId: history[history.length - 1]?.accountId ?? undo.oldId, ...meta };
      }),
    };
  }
  if (undo.createdAccount) {
    next = updateAccount(next, ctx, undo.newId, { archived: true });
    for (const id of undo.voidIds) next = voidSnapshot(next, ctx, id);
  }
  return next;
}

/**
 * One-off move of the retired Settings goals onto accounts: "clear the cards
 * by" / "clear the loans by" become each active card's / loan's own pay-off
 * date (unless it already has one). The old combined savings target has no
 * single pot to move to, so it's dropped — pots get their own goals instead.
 * Returns `state` unchanged when there's nothing to migrate.
 */
export function migrateSettingsGoals(state: SyncedState, ctx: Ctx): SyncedState {
  const { debtTargetDate, loanTargetDate, savingsTargetMinor, savingsTargetDate } = state.settings;
  if (!debtTargetDate && !loanTargetDate && savingsTargetMinor == null && !savingsTargetDate) return state;
  const meta = stamp(ctx);
  const accounts = state.accounts.map((a) => {
    if (a.archived || a.goalDate) return a;
    const date = a.kind === 'credit_card' ? debtTargetDate : a.kind === 'loan' ? loanTargetDate : null;
    return date ? { ...a, goalDate: date, ...meta } : a;
  });
  return {
    ...state,
    accounts,
    settings: {
      ...state.settings,
      debtTargetDate: null,
      loanTargetDate: null,
      savingsTargetMinor: null,
      savingsTargetDate: null,
      ...meta,
    },
  };
}
