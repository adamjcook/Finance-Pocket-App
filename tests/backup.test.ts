import { describe, expect, it } from 'vitest';
import { backupDue } from '../src/model/backup';
import type { DeviceState } from '../src/model/types';
import { snapshot, state } from './helpers';

const device = (lastBackupAt?: string): DeviceState => ({
  id: 'device',
  deviceId: 'device-a',
  lastSyncAt: null,
  lastSyncStateHash: null,
  theme: 'dark',
  dashboardOrder: [],
  lastBackupAt,
});

describe('backup nudge', () => {
  const history = state({ snapshots: [snapshot({ at: '2026-06-01T09:00:00.000Z' })] });

  it('says nothing before there is any history', () => {
    expect(backupDue(state(), device(), '2026-12-08')).toBeNull();
  });

  it('gives a new phone a month before suggesting its first backup', () => {
    expect(backupDue(history, device(), '2026-06-30')).toBeNull();
    expect(backupDue(history, device(), '2026-07-01')).toEqual({ days: null });
  });

  it('suggests another once the last is three months old', () => {
    expect(backupDue(history, device('2026-09-10T12:00:00.000Z'), '2026-12-08')).toBeNull();
    expect(backupDue(history, device('2026-09-09T12:00:00.000Z'), '2026-12-08')).toEqual({ days: 90 });
  });
});
