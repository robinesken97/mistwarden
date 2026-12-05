// The hit point field of the Party roster and the token editor.

import { useRef, useState } from 'react';
import { Input } from './Input';
import { cn } from '@/utils/cn';

/**
 * The current hit points, typed over: Enter or leaving the field sets them
 * (0 to the maximum), Escape keeps them. Only a whole number: a phone's
 * number pad has no minus key, so −1/+1 beside it do the steps. While it
 * has the focus, an update from the table does not overwrite what is typed.
 */
export default function HpField({ current, max, label, onCommit, className }: { current: number; max: number; label: string; onCommit: (value: number) => void; className?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const keep = useRef(false);
  const commit = () => {
    const typed = draft;
    setDraft(null);
    if (keep.current || typed === null || typed === '') { keep.current = false; return; }
    const value = Math.min(max, Math.max(0, Number.parseInt(typed, 10)));
    if (Number.isFinite(value) && value !== current) onCommit(value);
  };
  return (
    <Input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      enterKeyHint="done"
      aria-label={`Hit points of ${label}, out of ${max}`}
      value={draft ?? String(current)}
      // Empty on focus, the current value as placeholder: WebKit puts a tap's caret inside a selected value.
      placeholder={String(current)}
      onFocus={() => setDraft('')}
      onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { keep.current = true; e.currentTarget.blur(); }
      }}
      // 16 px on a finger's screen, so focusing it does not zoom the page.
      className={cn('input-field-number rounded-[10px] px-1 py-0 text-center font-semibold tabular-nums pointer-coarse:text-base', className ?? 'h-7 w-14! text-xs')}
    />
  );
}
