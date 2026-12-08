import { buildPayload } from '../sync/codec';
import { getStore, patchDevice } from './store';
import { daysBetween, toDay } from '../logic/progress';
import type { DeviceState, SyncedState } from './types';

/** How long a phone goes without saving a backup before Home mentions it. */
export const BACKUP_DUE_DAYS = 90;
/** A new phone's grace period: no nudge until it has a month of history. */
const FIRST_BACKUP_DAYS = 30;

/**
 * Save everything as one JSON backup file. On a phone that can share files
 * (Chrome on Android) the share sheet opens, so it can go straight to Drive or
 * a password manager; elsewhere the file downloads. Resolves true once it's
 * saved (or downloaded), false if the share sheet was closed without saving.
 */
export async function saveBackup(): Promise<boolean> {
  const { state, device } = getStore();
  const payload = buildPayload(state, device.deviceId);
  const name = `finpair-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const text = JSON.stringify(payload, null, 2);
  const file = new File([text], name, { type: 'application/json' });

  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return false;
      download(file); // sharing failed for another reason: fall back
    }
  } else {
    download(file);
  }
  await patchDevice({ lastBackupAt: new Date().toISOString() });
  return true;
}

function download(file: File) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  // Revoking straight after click() can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * Whether Home should suggest a backup on this phone: when its last one is
 * three months old (`days` since it), or, if it has never saved one, once its
 * history is a month old (`days` null). Null when there's nothing to say.
 */
export function backupDue(state: SyncedState, device: DeviceState, today: string): { days: number | null } | null {
  if (device.lastBackupAt) {
    const days = daysBetween(toDay(device.lastBackupAt), today);
    return days >= BACKUP_DUE_DAYS ? { days } : null;
  }
  const first = state.snapshots.reduce<string | null>((m, s) => (m === null || s.at < m ? s.at : m), null);
  if (!first) return null;
  return daysBetween(toDay(first), today) >= FIRST_BACKUP_DAYS ? { days: null } : null;
}
