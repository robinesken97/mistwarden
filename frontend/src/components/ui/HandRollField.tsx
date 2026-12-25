// Added for Mistwarden on 2026-12-25.
/** What was rolled with real dice, typed beside the button that would roll it: a d20 or a whole total. Enter does what the button does. */

import { DieIcon } from './DieButton';
import { Hint } from './Block';
import { Input } from './Input';

interface Props {
  /** The field's accessible name. */
  label: string;
  placeholder: string;
  maxLength: number;
  value: string;
  onChange: (value: string) => void;
  hint: string;
  onEnter: () => void;
}

export default function HandRollField({ label, placeholder, maxLength, value, onChange, hint, onEnter }: Props) {
  return (
    <form className="flex items-center gap-3" data-by-hand onSubmit={(e) => { e.preventDefault(); onEnter(); }}>
      <div className="w-20 shrink-0"><Input aria-label={label} inputMode="numeric" autoComplete="off" placeholder={placeholder} maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value.trim())} className="min-h-11 text-center" /></div>
      <Hint className="min-w-0 flex-1"><span className="inline-flex items-center gap-u4"><DieIcon face={20} size={14} className="shrink-0" />{hint}</span></Hint>
    </form>
  );
}
