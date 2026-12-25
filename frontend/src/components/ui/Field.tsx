// ============================================
// Field — label (FieldLabel) + control + hint/error wrapper, 12 px of ink apart
//
// Encodes the accessible form-row pattern the better modals already used
// by hand: <label htmlFor>, aria-describedby wiring, required marker with
// sr-only text, hint line, and a role="alert" error line using the danger
// token (not raw red/spirit-red).
//
// Usage:
//   <Field label="Campaign Name" required hint="2-100 characters" error={error}>
//     {(props) => <Input {...props} value={name} onChange={…} />}
//   </Field>
// ============================================

import { useId } from 'react';
import { Block, Hint } from './Block';
import { FieldLabel } from './SettingsBlocks';

/** Props injected into the child control so label/hint/error wire up correctly. */
export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-required'?: boolean;
  invalid?: boolean;
}

export interface FieldProps {
  label: string;
  /** The symbol of the game element the field holds, before the label. */
  icon?: React.ReactNode;
  /** Appends the * marker and aria-required. */
  required?: boolean;
  /** Muted helper line under the control. */
  hint?: string;
  /** Error line (role="alert"); also flags the control invalid. */
  error?: string | null;
  className?: string;
  children: (controlProps: FieldControlProps) => React.ReactNode;
}

export default function Field({ label, icon, required, hint, error, className, children }: FieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <Block className={className}>
      <FieldLabel htmlFor={id} icon={icon}>
        {label}
        {required && (
          <>
            <span className="text-danger-ink" aria-hidden="true"> *</span>
            <span className="sr-only">(required)</span>
          </>
        )}
      </FieldLabel>
      {children({
        id,
        'aria-describedby': describedBy,
        'aria-required': required || undefined,
        invalid: !!error || undefined,
      })}
      {error && (
        <p id={errorId} role="alert" className="hint text-sm font-medium text-danger-ink">
          {error}
        </p>
      )}
      {hint && (
        <Hint id={hintId}>{hint}</Hint>
      )}
    </Block>
  );
}
