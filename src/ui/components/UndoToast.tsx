import { useEffect, useState } from 'preact/hooks';
import { Icon } from './Icon';

/**
 * "Main card moved to Virgin Money. Undo": a short-lived message, shown over
 * whatever screen comes next, for a change big enough to want a way back.
 * One at a time; a new one replaces the last.
 */
interface Pending {
  id: number;
  text: string;
  undo: () => Promise<void> | void;
  label: string;
}

const SHOW_FOR_MS = 12000;
let pending: Pending | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function showUndo(text: string, undo: Pending['undo'], label = 'Undo'): void {
  const id = nextId++;
  pending = { id, text, undo, label };
  notify();
  setTimeout(() => {
    if (pending?.id === id) {
      pending = null;
      notify();
    }
  }, SHOW_FOR_MS);
}

function clear() {
  pending = null;
  notify();
}

export function UndoToast() {
  const [, rerender] = useState(0);
  useEffect(() => {
    const listener = () => rerender((n) => n + 1);
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, []);
  if (!pending) return null;
  const { undo, text, label } = pending;
  return (
    <div class="toast" role="status">
      <span style="flex:1">{text}</span>
      <button
        class="btn-primary"
        onClick={() => {
          clear();
          void undo();
        }}
      >
        {label}
      </button>
      <button class="btn-icon btn-quiet" aria-label="Dismiss" onClick={clear}>
        <Icon name="x" size={18} />
      </button>
    </div>
  );
}
