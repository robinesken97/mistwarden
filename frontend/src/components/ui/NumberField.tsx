import { useEffect, useRef, useState } from 'react';

/**
 * A number input you can actually clear and retype.
 *
 * The sheets used to write `parseInt(e.target.value) || <default>` straight into
 * form state, which makes an empty box unrepresentable: deleting the contents
 * snapped the field to its default, and the next keystroke appended to *that*.
 * Selecting "10" and typing "18" gave you something other than 18, which is why
 * players described the ability scores as unusable.
 *
 * The fix is to keep the box's text separate from the committed number while it
 * is being edited. An empty box stays empty, a value is committed as soon as it
 * parses, and range correction happens on blur rather than on every keystroke —
 * clamping mid-type is what turns "1" on the way to "18" into "10".
 *
 * Styling is entirely the caller's: these inputs sit on a coloured sheet header
 * in some places and a white panel in others, so the component takes `className`
 * and adds nothing of its own.
 */
interface NumberFieldProps {
  value: number | undefined | null;
  onChange: (value: number) => void;
  /**
   * For a number that others depend on (the uses spent, of this many). Every
   * key commits through `onChange`, "1" on the way to "12" too, so nothing is
   * cut to it there. Once something was typed and the box is left or Enter is
   * pressed, the final number comes here instead, to be written with what it
   * cuts.
   */
  onSettle?: (value: number) => void;
  /** Applied on blur, not per keystroke. */
  min?: number;
  max?: number;
  /** Passed straight through; decimals parse fine, e.g. item weights. */
  step?: string | number;
  /**
   * Whole numbers only, which is the default because nearly every field on a
   * sheet is one and the backend schemas declare them `z.number().int()`.
   * Committing a float would fail validation and take every other edit in that
   * save down with it, so decimals are truncated the way the `parseInt` these
   * call sites used to do already did. Set false for genuinely fractional
   * fields such as item weight.
   */
  integer?: boolean;
  /** Shows a value of 0 or more with its sign ("+5"), as a bonus is written. A text box then, since a number box drops the plus. */
  signed?: boolean;
  /**
   * Committed when the field is left empty or unparseable. Defaults to
   * `min ?? 0`. Null commits nothing and shows the committed value again, for
   * a box whose stored value it cannot show and must not replace. 'before'
   * takes back what stood there when the box was entered: of a 15 emptied
   * digit by digit, 15, not the 1 committed on the way.
   */
  fallback?: number | null | 'before';
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
  /** Marks the box as holding a value the form refused, or none where one is needed. */
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  title?: string;
}

export default function NumberField({
  value,
  onChange,
  onSettle,
  min,
  max,
  step,
  integer = true,
  signed = false,
  fallback,
  className,
  placeholder,
  disabled,
  id,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
  'aria-describedby': describedBy,
  title,
}: NumberFieldProps) {
  // A fraction is written with a point whatever the device's language says, so not in a number box; a typed comma is read as one.
  const textBox = signed || !integer;
  // One comma with at most two digits after it is a decimal comma; "1,000" and "1.234,5" are no number here.
  const read = (s: string) => {
    const t = s.trim();
    return t === '' ? NaN : Number(/^-?\d*,\d{1,2}$/.test(t) ? t.replace(',', '.') : t);
  };
  // What an entry that turns out to be no number goes back to.
  const before = useRef(value);
  /** Something was typed since the box was entered or last settled. */
  const typed = useRef(false);
  // What the box shows. Tracks `value` except while the user is mid-edit, which
  // is the whole point — "" and "-" are valid things to be typing and neither is
  // a number yet.
  const format = (n: number | null | undefined) => (n == null ? '' : signed && n >= 0 ? `+${n}` : String(n));
  const [text, setText] = useState<string>(format(value));

  // Follow the value when it changes from outside (a recalculation, a reset, or
  // switching to a different character), without fighting the user's typing.
  useEffect(() => {
    const asNumber = text === '' ? null : read(text);
    if (asNumber !== value) {
      setText(format(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on value only: reacting to text here would undo each keystroke as it is typed
  }, [value]);

  const handleChange = (next: string) => {
    setText(next);
    typed.current = true;

    // Commit as soon as it is a number, so downstream derived values (modifiers,
    // totals) keep up as you type. Leave the box alone if it is not — an empty
    // field is a legitimate intermediate state, not a reason to substitute a
    // default.
    if (next === '' || next === '-') return;
    const parsed = read(next);
    if (Number.isFinite(parsed)) {
      onChange(integer ? Math.trunc(parsed) : parsed);
    }
  };

  /** The final number, or null where none is committed: what was typed on the way then stands. */
  const commit = (final: number | null | undefined) => {
    const settles = typed.current && onSettle;
    typed.current = false;
    if (settles) { const last = final ?? value; if (last != null) settles(last); }
    else if (final != null && final !== value) onChange(final);
  };

  const handleBlur = () => {
    const resolvedFallback = fallback === null ? null : fallback === 'before' ? before.current ?? min ?? 0 : fallback ?? min ?? 0;
    // Now that editing has finished, settle on something valid. A value that
    // is already the committed one is not reported again: focus passing
    // through a box is not an edit.
    if (text.trim() !== '' && text !== '-' && !Number.isFinite(read(text))) {
      // A box that began empty may have stored the digits typed so far ("1" of "1,000"): those go too.
      const back = before.current ?? (value == null ? null : resolvedFallback);
      setText(format(back ?? value));
      commit(back);
      return;
    }
    if (text.trim() === '' || text === '-') {
      if (resolvedFallback === null) {
        setText(format(value));
        commit(null);
        return;
      }
      setText(format(resolvedFallback));
      commit(resolvedFallback);
      return;
    }

    let settled = read(text);
    if (integer) settled = Math.trunc(settled);
    if (min !== undefined && settled < min) settled = min;
    if (max !== undefined && settled > max) settled = max;

    setText(format(settled));
    commit(settled);
  };

  // The arrow keys a number box steps with, for the text box a fraction needs.
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (onSettle && e.key === 'Enter') handleBlur();
    if (integer || disabled || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const by = Number(step) || 1;
    const now = Number.isFinite(read(text)) ? read(text) : value ?? min ?? 0;
    const places = Math.max(...[by, now].map((n) => String(n).split('.')[1]?.length ?? 0));
    const next = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, Number((now + (e.key === 'ArrowUp' ? by : -by)).toFixed(places))));
    setText(format(next));
    if (next !== value) onChange(next);
  };

  return (
    <input
      type={textBox ? 'text' : 'number'}
      inputMode={integer ? 'numeric' : 'decimal'}
      id={id}
      aria-label={ariaLabel}
      aria-invalid={ariaInvalid || undefined}
      aria-describedby={describedBy}
      title={title}
      value={text}
      min={min}
      max={max}
      step={step}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => handleChange(e.target.value)}
      onFocus={() => { before.current = value; }}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      className={className}
    />
  );
}
