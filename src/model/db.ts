import { openDB, type IDBPDatabase } from 'idb';
import type { DashboardSectionKey, DeviceState, SyncedState } from './types';
import { isPhoto } from '../logic/photo';
import { DEFAULT_DASHBOARD_ORDER, DEFAULT_SETTINGS } from './types';

// The dev build (see .env.dev-pages) uses a distinct name. It's on its own
// origin now so storage is separate anyway; the name also keeps a local
// `npm run build:dev` preview from touching data saved by a local prod build.
const DB_NAME = import.meta.env.VITE_DB_NAME || 'finance-pocket';
// Stays at 2. The 'shares' store, left over from the (now-removed) Web Share
// feature, holds the account photos, which avoids a version bump: IndexedDB can't open a database at a version lower than
// one it's already been upgraded to, and phones in the wild are already at 2.
const DB_VERSION = 2;

const PHOTOS = 'shares';

type DB = IDBPDatabase;

let dbPromise: Promise<DB> | null = null;

function getDB(): Promise<DB> {
  dbPromise ??= openDB(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('accounts', { keyPath: 'id' });
        db.createObjectStore('aliases', { keyPath: 'id' });
        const snapshots = db.createObjectStore('snapshots', { keyPath: 'id' });
        snapshots.createIndex('byAccount', 'accountId');
        db.createObjectStore('voids', { keyPath: 'snapshotId' });
        db.createObjectStore('settings', { keyPath: 'id' });
        db.createObjectStore('device', { keyPath: 'id' });
      }
      if (oldVersion < 2) {
        db.createObjectStore('shares', { keyPath: 'id' }); // now holds photos (see DB_VERSION)
      }
    },
  });
  return dbPromise;
}

export async function loadState(): Promise<SyncedState> {
  const db = await getDB();
  const tx = db.transaction(['accounts', 'aliases', 'snapshots', 'voids', 'settings', PHOTOS], 'readonly');
  const [accounts, aliases, snapshots, voids, settings, stored] = await Promise.all([
    tx.objectStore('accounts').getAll(),
    tx.objectStore('aliases').getAll(),
    tx.objectStore('snapshots').getAll(),
    tx.objectStore('voids').getAll(),
    tx.objectStore('settings').get('settings'),
    tx.objectStore(PHOTOS).getAll(),
  ]);
  await tx.done;
  // Anything else in there is an old shared file from the feature before.
  const photos = stored.filter(isPhoto);
  return {
    accounts,
    aliases,
    snapshots,
    voids,
    settings: settings ?? { ...DEFAULT_SETTINGS },
    ...(photos.length ? { photos } : {}),
  };
}

/** Persist the whole synced state atomically (the dataset is tiny). */
export async function saveState(state: SyncedState): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['accounts', 'aliases', 'snapshots', 'voids', 'settings', PHOTOS], 'readwrite');
  const stores = ['accounts', 'aliases', 'snapshots', 'voids'] as const;
  const lists = [state.accounts, state.aliases, state.snapshots, state.voids];
  await Promise.all(
    stores.map(async (name, i) => {
      const store = tx.objectStore(name);
      await store.clear();
      for (const record of lists[i]) void store.put(record);
    }),
  );
  void tx.objectStore('settings').put(state.settings);
  // Never cleared: removing a photo is a record too, so there's nothing to drop.
  for (const photo of state.photos ?? []) void tx.objectStore(PHOTOS).put(photo);
  await tx.done;
}

/** A stored order might be missing keys added since (or, in principle, corrupted). */
function sanitizeDashboardOrder(order: unknown): DashboardSectionKey[] {
  const seen = Array.isArray(order)
    ? order.filter((k): k is DashboardSectionKey => DEFAULT_DASHBOARD_ORDER.includes(k as DashboardSectionKey))
    : [];
  const missing = DEFAULT_DASHBOARD_ORDER.filter((k) => !seen.includes(k));
  const full = [...seen, ...missing];
  // The pension pot split off from the Held apart card: start it where that was.
  if (!seen.includes('pot') && seen.includes('held')) {
    full.splice(full.indexOf('pot'), 1);
    full.splice(full.indexOf('held'), 0, 'pot');
  }
  return full;
}

export async function loadDevice(): Promise<DeviceState> {
  const db = await getDB();
  const existing = (await db.get('device', 'device')) as DeviceState | undefined;
  // theme and dashboardOrder were added after v1 shipped — an older device record has neither.
  if (existing) {
    return {
      ...existing,
      theme: existing.theme ?? 'dark',
      dashboardOrder: sanitizeDashboardOrder(existing.dashboardOrder),
    };
  }
  const created: DeviceState = {
    id: 'device',
    deviceId: crypto.randomUUID(),
    lastSyncAt: null,
    lastSyncStateHash: null,
    theme: 'dark',
    dashboardOrder: DEFAULT_DASHBOARD_ORDER,
  };
  await db.put('device', created);
  return created;
}

export async function saveDevice(device: DeviceState): Promise<void> {
  const db = await getDB();
  await db.put('device', device);
}
