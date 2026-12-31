import type { Ref } from 'preact';
import { Icon } from './Icon';

/**
 * A date field that can be emptied again. Android's date picker has no
 * "clear", so once a date is set a × sits at the field's end to take it away
 * (an optional goal or deal date is cleared by leaving it blank). Without a
 * date, a calendar icon shows instead. Tapping anywhere else on the field
 * opens the picker.
 */
export function DateInput({
  value,
  onChange,
  label,
  disabled = false,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  /** What the date is, for screen readers ("Pay off by"); the clear button says "Clear pay off by". */
  label: string;
  disabled?: boolean;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <span class={`date-input ${value ? 'has-value' : ''}`}>
      <input
        ref={inputRef}
        type="date"
        aria-label={label}
        value={value}
        disabled={disabled}
        onInput={(e) => onChange((e.target as HTMLInputElement).value)}
      />
      {value && !disabled ? (
        <button type="button" class="clear-btn date-clear" aria-label={`Clear ${label.toLowerCase()}`} onClick={() => onChange('')}>
          <Icon name="x" />
        </button>
      ) : (
        <Icon name="calendar" size={18} class="date-icon" />
      )}
    </span>
  );
}
