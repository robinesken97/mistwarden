// Added for Mistwarden on 2027-01-02.
/** What real dice came to, typed in the row beside the button that would roll it (the initiative card's form). Enter does what the button does. */

import { Input } from './Input';

/** Its slot in a row. */
export const TOTAL_SLOT = 80;

export default function TotalField({ label, value, onChange, onEnter, invalid, disabled, autoFocus }: {
  /** The field's accessible name. */ label: string; value: string; onChange: (value: string) => void; onEnter?: () => void; invalid?: boolean; disabled?: boolean; autoFocus?: boolean;
}) {
  return (
    // A phone's number pad has no minus.
    <Input data-total-field="" aria-label={label} inputMode="text" autoComplete="off" placeholder="Total" maxLength={3} value={value} disabled={disabled} autoFocus={autoFocus} aria-invalid={invalid || undefined}
      onChange={(e) => onChange(e.target.value.trim())} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter?.(); } }} className="min-h-11 text-center text-base" />
  );
}
