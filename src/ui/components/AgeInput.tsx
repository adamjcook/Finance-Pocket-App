import { useState } from 'preact/hooks';

const MIN = 30;
const MAX = 100;

/**
 * A retirement age. Typing is left alone, as an age is out of range halfway
 * through ("6" on the way to "68"): each sensible age saves as it's reached,
 * and leaving the box tidies up, with a blank going back to the usual age.
 * Tapping in selects the number, so typing replaces it ("66" → "68", not "6668").
 */
export function AgeInput({
  value,
  usual,
  label,
  onSave,
}: {
  /** The saved age, or null for the usual one. */
  value: number | null;
  usual: number;
  label: string;
  onSave: (age: number | null) => void;
}) {
  /** What's being typed; null when the box isn't in use. */
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      type="text"
      inputMode="numeric"
      maxLength={3}
      enterkeyhint="done"
      aria-label={label}
      value={text ?? String(value ?? usual)}
      onFocus={(e) => {
        const el = e.currentTarget as HTMLInputElement;
        // After the tap has placed the caret, or Android undoes the selection.
        requestAnimationFrame(() => {
          if (document.activeElement === el) el.select();
        });
      }}
      onInput={(e) => {
        const typed = (e.target as HTMLInputElement).value;
        setText(typed);
        const age = /^\d+$/.test(typed.trim()) ? Number(typed) : NaN;
        if (age >= MIN && age <= MAX && age !== value) onSave(age);
      }}
      onBlur={() => {
        if (text !== null && text.trim() === '' && value !== null) onSave(null);
        setText(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
      }}
    />
  );
}
