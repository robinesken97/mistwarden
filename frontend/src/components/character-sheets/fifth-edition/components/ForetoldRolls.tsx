/**
 * The d20s a foretelling feature rolled and has not used, as one line of
 * pills under the feature (utils/foretold.ts). Tapping a value picks it, and
 * "Use" then spends it on someone else's roll; its own d20 test it replaces
 * from the roll menu. Rolling them again and typing them in by hand
 * (the owner's own dice at an in-person table) sit at the line's end. The
 * line never wraps: at most FORETOLD_MAX values and two icon buttons.
 */

import { useId, useState } from 'react';
import { Check, CircleCheck, Pencil, RefreshCw, X } from 'lucide-react';
import { cn } from '@/utils/cn';
import { parseForetoldInput } from '@/utils/foretold';
import { CAP, EX, SHEET_FIELD, SHEET_PILL, SHEET_PILL_OFF, SHEET_PILL_ON } from '../sheetStyle';

/** What the sheet can do with its foretold d20s, for the owner and the GM. */
export interface SheetForetold {
  /** Replaces the d20 of a roll with `value`: the roll menu's; omitted where nothing can be rolled. */
  use?: (value: number, expression: string, purpose: string) => void;
  /** Spends `value` on someone else's roll, and says so in the log. */
  spend: (value: number) => void;
  /** Rolls them again; omitted where nothing can be rolled. */
  reroll?: () => void;
  /** Stores exactly these (rolled by hand). */
  set: (values: number[]) => void;
}

const ICON_BUTTON = cn(SHEET_PILL, SHEET_PILL_OFF, 'min-w-11 shrink-0 px-0 hover:bg-(--sheet-accent-bg)');

export function ForetoldRolls({ name, values, actions }: { name: string; values: number[]; actions?: SheetForetold }) {
  const [pick, setArmed] = useState<number | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const problemId = useId();
  // A pick another tab spent meanwhile is no pick.
  const armed = pick !== null && values.includes(pick) ? pick : null;
  const typed = typing === null ? null : parseForetoldInput(typing);
  const problem = typed && 'problem' in typed ? typed.problem : null;
  if (!actions && values.length === 0) return null;

  if (typing !== null && actions) {
    return (
      <div role="group" aria-label={`${name} foretold rolls`}>
        <div className="flex items-center gap-1.5">
          <input
            type="text" inputMode="numeric" autoFocus value={typing} placeholder="14, 3" aria-label="Foretold d20s, separated by commas"
            aria-invalid={!!problem} aria-describedby={problem ? problemId : undefined}
            onChange={(e) => setTyping(e.target.value)}
            className={cn(SHEET_FIELD, 'min-w-0 flex-1')}
          />
          <button type="button" className={cn(ICON_BUTTON, SHEET_PILL_ON)} aria-label="Save the foretold rolls" disabled={!!problem}
            onClick={() => { if (typed && 'values' in typed) { actions.set(typed.values); setTyping(null); } }}>
            <Check className="size-4" aria-hidden="true" />
          </button>
          <button type="button" className={ICON_BUTTON} aria-label="Cancel" onClick={() => setTyping(null)}><X className="size-4" aria-hidden="true" /></button>
        </div>
        {problem && <p id={problemId} role="alert" className="mt-1 text-sm text-danger-ink">{problem}</p>}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={`${name} foretold rolls`}>
      <span className={cn('mr-1 max-sm:sr-only text-sm text-ink-secondary whitespace-nowrap', EX)}>Foretold rolls</span>
      {values.length === 0 && <span className={cn('text-sm text-ink-muted whitespace-nowrap', EX)}>None left</span>}
      {values.map((value, i) => (actions ? (
        <button key={`${i}-${value}`} type="button" aria-pressed={armed === value}
          aria-label={`Foretold ${value}`} title="Pick it to replace someone else's d20, or use it from a roll's menu."
          onClick={() => setArmed(armed === value ? null : value)}
          className={cn(SHEET_PILL, 'min-w-11 shrink-0 px-0 lining-nums tabular-nums', armed === value ? SHEET_PILL_ON : SHEET_PILL_OFF)}>
          <span className={CAP}>{value}</span>
        </button>
      ) : (
        <span key={`${i}-${value}`} className={cn(SHEET_PILL, SHEET_PILL_ON, 'min-w-11 shrink-0 px-0 lining-nums tabular-nums')}><span className={CAP}>{value}</span></span>
      )))}
      {actions && (
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {armed !== null ? (
            <>
              <button type="button" className={cn(ICON_BUTTON, SHEET_PILL_ON)} aria-label={`Use foretold ${armed} on someone else's roll`} title="Replaces someone else's d20 with it, and tells the table"
                onClick={() => { actions.spend(armed); setArmed(null); }}>
                <CircleCheck className="size-4" aria-hidden="true" />
              </button>
              <button type="button" className={ICON_BUTTON} aria-label="Cancel" onClick={() => setArmed(null)}><X className="size-4" aria-hidden="true" /></button>
            </>
          ) : (
            <>
              {actions.reroll && <button type="button" className={ICON_BUTTON} aria-label="Roll the foretold d20s again" title="Roll them again" onClick={actions.reroll}><RefreshCw className="size-4" aria-hidden="true" /></button>}
              <button type="button" className={ICON_BUTTON} aria-label="Enter the foretold d20s by hand" title="Enter them by hand" onClick={() => setTyping(values.join(', '))}><Pencil className="size-4" aria-hidden="true" /></button>
            </>
          )}
        </span>
      )}
    </div>
  );
}
