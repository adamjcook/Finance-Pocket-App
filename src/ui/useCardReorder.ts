import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { patchDevice } from '../model/store';
import type { DashboardSectionKey } from '../model/types';

/**
 * Reordering Home's cards: drag a card's grip, or use its up/down buttons.
 * The order is this phone's own (device.dashboardOrder), never synced.
 */

interface Drag {
  key: DashboardSectionKey;
  startClientY: number;
  startIndex: number; // index of `key` within `visibleBase`
  visibleBase: DashboardSectionKey[]; // frozen for the whole drag — see note in useCardReorder
  // Collapsed rows are (near enough) uniform height, so the target slot is
  // just offset / rowHeight — recomputed fresh from the total drag distance
  // on every move, never accumulated, so there's nothing to drift or desync.
  rowHeight: number;
  lastOffset: number;
}

function moveItem<T>(arr: T[], from: number, to: number): T[] {
  const next = [...arr];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Re-insert keys hidden during the drag (e.g. 'loans' with no accounts) at their original slot. */
function mergeVisibleOrder(
  fullOrder: DashboardSectionKey[],
  visibleBase: DashboardSectionKey[],
  reorderedVisible: DashboardSectionKey[],
): DashboardSectionKey[] {
  let i = 0;
  return fullOrder.map((k) => (visibleBase.includes(k) ? reorderedVisible[i++] : k));
}

/**
 * `order` is this phone's full saved order; `visible` the cards showing now.
 *
 * The rendered order stays fixed at the pre-drag order for the whole drag:
 * Chromium silently releases pointer capture when the captured element is
 * moved in the DOM (which is exactly what reordering a keyed list node
 * does), so actually reordering mid-drag would drop tracking the moment a
 * card crossed a neighbour. The new position is only committed — and the
 * DOM only reordered — once, on release, after capture has already ended.
 */
export function useCardReorder(order: DashboardSectionKey[], visible: DashboardSectionKey[]) {
  const drag = useRef<Drag | null>(null);
  const sectionRefs = useRef(new Map<DashboardSectionKey, HTMLDivElement>());
  const [dragKey, setDragKey] = useState<DashboardSectionKey | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  // Reordering lives behind "Reorder cards" so the grips aren't on every card
  // all the time; it's done once in a while, not every visit.
  const [editing, setEditing] = useState(false);

  // All cards collapse to their heading row for the duration of any drag —
  // measure that row's real height once it's rendered, rather than assuming
  // a hard-coded pixel value that could drift from the actual CSS.
  useLayoutEffect(() => {
    const d = drag.current;
    if (!d || d.key !== dragKey) return;
    const el = sectionRefs.current.get(dragKey);
    if (el) d.rowHeight = el.getBoundingClientRect().height;
  }, [dragKey]);

  const targetIndexFor = (d: Drag, offset: number): number =>
    d.rowHeight
      ? Math.min(d.visibleBase.length - 1, Math.max(0, d.startIndex + Math.round(offset / d.rowHeight)))
      : d.startIndex;

  const startDrag = (key: DashboardSectionKey, e: PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = {
      key,
      startClientY: e.clientY,
      startIndex: visible.indexOf(key),
      visibleBase: visible,
      rowHeight: 0, // set by the layout effect just after every card collapses
      lastOffset: 0,
    };
    setDragKey(key);
    setDragOffset(0);
  };

  const continueDrag = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const offset = e.clientY - d.startClientY;
    d.lastOffset = offset;
    setDragOffset(offset);
  };

  // Keyboard and screen-reader alternative to dragging, in Reorder mode.
  const moveBy = (key: DashboardSectionKey, by: -1 | 1) => {
    const from = visible.indexOf(key);
    const to = from + by;
    if (to < 0 || to >= visible.length) return;
    void patchDevice({ dashboardOrder: mergeVisibleOrder(order, visible, moveItem(visible, from, to)) });
  };

  const endDrag = () => {
    const d = drag.current;
    if (!d) return;
    const targetIndex = targetIndexFor(d, d.lastOffset);
    const reorderedVisible = moveItem(d.visibleBase, d.startIndex, targetIndex);
    drag.current = null;
    setDragKey(null);
    setDragOffset(0);
    void patchDevice({ dashboardOrder: mergeVisibleOrder(order, d.visibleBase, reorderedVisible) });
  };

  // Non-dragged sections shift by one row to preview the gap the dragged
  // card would land in — a CSS transform only, never a real DOM move.
  const shiftFor = (key: DashboardSectionKey): number => {
    const d = drag.current;
    if (!d || key === d.key || !d.rowHeight) return 0;
    const targetIndex = targetIndexFor(d, dragOffset);
    const otherIndex = d.visibleBase.indexOf(key);
    if (d.startIndex < targetIndex && otherIndex > d.startIndex && otherIndex <= targetIndex) {
      return -d.rowHeight;
    }
    if (d.startIndex > targetIndex && otherIndex >= targetIndex && otherIndex < d.startIndex) {
      return d.rowHeight;
    }
    return 0;
  };

  const setRef = (key: DashboardSectionKey) => (el: HTMLDivElement | null) => {
    if (el) sectionRefs.current.set(key, el);
    else sectionRefs.current.delete(key);
  };

  return {
    editing,
    setEditing,
    dragKey,
    dragOffset,
    reordering: dragKey !== null || editing,
    startDrag,
    continueDrag,
    endDrag,
    moveBy,
    shiftFor,
    setRef,
  };
}
