import { describe, expect, it } from 'vitest';
import { clampCrop, isPhoto, sourceSquare, zoomTo } from '../src/logic/photo';
import { mergeState, stateHash } from '../src/logic/merge';
import { photoFor, setPhoto, switchBank, undoSwitch } from '../src/model/repo';
import { account, state } from './helpers';

const A = 'data:image/webp;base64,AAAA';
const B = 'data:image/webp;base64,BBBB';
const ctx = (now: string) => ({ deviceId: 'd', now });
const T1 = '2026-11-01T09:00:00.000Z';
const T2 = '2026-11-02T09:00:00.000Z';
const T3 = '2026-11-03T09:00:00.000Z';

describe('photo records', () => {
  it('accepts only small WebP or JPEG data, and removals', () => {
    const p = { id: 'a', updatedAt: T1, updatedBy: 'd' };
    expect(isPhoto({ ...p, data: A })).toBe(true);
    expect(isPhoto({ ...p, data: null })).toBe(true);
    expect(isPhoto({ ...p, data: 'https://example.com/x.webp' })).toBe(false);
    expect(isPhoto({ ...p, data: 'data:image/svg+xml;base64,AAAA' })).toBe(false);
    expect(isPhoto({ ...p, data: `data:image/webp;base64,${'A'.repeat(70_000)}` })).toBe(false);
    expect(isPhoto({ id: 'old-shared-file', blob: {} })).toBe(false); // left in the reused store
  });
});

describe('merging photos', () => {
  const base = state({ accounts: [account({ id: 'a' })] });

  it('the latest wins either way round, removals included', () => {
    const first = setPhoto(base, ctx(T1), 'a', A);
    const second = setPhoto(base, ctx(T2), 'a', B);
    expect(mergeState(first, second)).toEqual(mergeState(second, first));
    expect(photoFor(mergeState(first, second), 'a')).toBe(B);
    const removed = setPhoto(first, ctx(T3), 'a', null);
    expect(photoFor(mergeState(second, removed), 'a')).toBeNull();
  });

  it('a copy without photos (QR, or an older version) never drops them', () => {
    const mine = setPhoto(base, ctx(T1), 'a', A);
    expect(photoFor(mergeState(mine, base), 'a')).toBe(A);
    expect(mergeState(base, base)).not.toHaveProperty('photos');
  });

  it('photos leave the check code alone', async () => {
    expect(await stateHash(setPhoto(base, ctx(T1), 'a', A))).toBe(await stateHash(base));
  });
});

describe('photos and bank switches', () => {
  const input = { name: 'Main card', institution: 'Virgin Money', openingBalance: 0, promoEndsOn: null };

  it('follows the account to its new bank, and back on undo', () => {
    const s = setPhoto(state({ accounts: [account({ id: 'old' })] }), ctx(T1), 'old', A);
    const moved = switchBank(s, ctx(T2), 'old', input);
    expect(photoFor(moved.state, moved.undo.newId)).toBe(A);
    expect(photoFor(undoSwitch(moved.state, ctx(T3), moved.undo), 'old')).toBe(A);
    // Removing it at the new bank doesn't bring the old one back.
    expect(photoFor(setPhoto(moved.state, ctx(T3), moved.undo.newId, null), moved.undo.newId)).toBeNull();
  });

  it('an account with its own photo keeps it', () => {
    let s = state({ accounts: [account({ id: 'old' }), account({ id: 'new' })] });
    s = setPhoto(setPhoto(s, ctx(T1), 'old', A), ctx(T1), 'new', B);
    expect(photoFor(switchBank(s, ctx(T2), 'old', { ...input, existingAccountId: 'new' }).state, 'new')).toBe(B);
  });
});

describe('cropping', () => {
  it('starts on the middle square of the picture', () => {
    expect(sourceSquare({ zoom: 1, x: 0, y: 0 }, 400, 200)).toEqual({ x: 100, y: 0, size: 200 });
  });

  it('never leaves part of the frame empty', () => {
    const c = clampCrop({ zoom: 1, x: 9, y: 9 }, 400, 200);
    expect(c).toEqual({ zoom: 1, x: 0.5, y: 0 });
    expect(sourceSquare(c, 400, 200)).toEqual({ x: 0, y: 0, size: 200 });
    expect(clampCrop({ zoom: 0.2, x: 0, y: 0 }, 400, 200).zoom).toBe(1);
  });

  it('zooms about the middle of the frame', () => {
    const before = { zoom: 2, x: 0.3, y: 0.1 };
    const centre = (c: typeof before) => {
      const s = sourceSquare(c, 400, 200);
      return [s.x + s.size / 2, s.y + s.size / 2];
    };
    const [x, y] = centre(zoomTo(before, 3, 400, 200));
    expect(x).toBeCloseTo(centre(before)[0]);
    expect(y).toBeCloseTo(centre(before)[1]);
  });
});
