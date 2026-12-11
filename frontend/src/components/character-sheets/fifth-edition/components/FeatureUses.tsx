// Added for Mistwarden on 2026-12-06.
/**
 * A feature's uses on the 5E sheet: one pip per use, a ticked pip spent. Each
 * pip is a 44-px target; on a phone a feature with more than five has a
 * compact − n/max + stepper instead. Without `onSet` (a reader who may not
 * edit) the pips are drawn small and only show the count.
 */

import { Check, Minus, Plus } from 'lucide-react';
import { cn } from '@/utils/cn';
import type { FeatureUses } from '@/utils/featureEntries';
import { EX_LIFTED } from '../sheetStyle';

const RECHARGE: Record<FeatureUses['recharge'], string> = { short: 'short rest', long: 'long rest', dawn: 'dawn', none: '' };
const STEP_BUTTON = 'grid size-11 shrink-0 place-items-center rounded-[10px] border border-ink/12 bg-surface-light text-ink hover:bg-ink/10 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)';

function Pip({ spent, small }: { spent: boolean; small?: boolean }) {
  return (
    <span aria-hidden="true" className={cn('grid shrink-0 place-items-center rounded-full border-2 border-(--sheet-accent)', small ? 'size-4' : 'size-5', spent && 'border-(--sheet-fill) bg-(--sheet-fill)')}>
      {spent && <Check className={cn('text-(--sheet-on-fill)', small ? 'size-2.5' : 'size-3')} strokeWidth={3.5} />}
    </span>
  );
}

export function FeatureUsesTracker({ name, uses, onSet }: { name: string; uses: FeatureUses; onSet?: (used: number) => void }) {
  const left = uses.max - uses.used;
  const note = `${left}/${uses.max}${RECHARGE[uses.recharge] ? ` · ${RECHARGE[uses.recharge]}` : ' left'}`;
  const pips = Array.from({ length: uses.max }, (_, i) => i < uses.used);

  if (!onSet) {
    return (
      <div className="flex min-h-6 flex-wrap items-center gap-1.5">
        {pips.map((spent, i) => <Pip key={i} spent={spent} small />)}
        <span className={cn('ml-1 whitespace-nowrap text-sm text-ink-secondary', EX_LIFTED)}>{note}</span>
      </div>
    );
  }

  const compact = uses.max > 5;
  return (
    <div className="flex items-center" role="group" aria-label={`${name} uses`}>
      {/* The first pip's ring lines up with the text above it: the target reaches 12 px past it. */}
      <div className={cn('-ml-3 flex flex-wrap items-center', compact && 'max-sm:hidden')}>
        {pips.map((spent, i) => (
          <button key={i} type="button" aria-pressed={spent} aria-label={`${name}: use ${i + 1} of ${uses.max}`}
            onClick={() => onSet(i < uses.used ? i : i + 1)}
            className="grid size-11 place-items-center rounded-[10px] hover:bg-(--sheet-accent-bg) focus-visible:outline-2 focus-visible:outline-(--sheet-accent)">
            <Pip spent={spent} />
          </button>
        ))}
      </div>
      {compact && (
        <div className="flex items-center gap-2 sm:hidden">
          <button type="button" className={STEP_BUTTON} aria-label={`Spend a use of ${name}`} disabled={left === 0} onClick={() => onSet(uses.used + 1)}>
            <Minus className="size-[18px]" aria-hidden="true" />
          </button>
          <span className="min-w-12 text-center font-heading text-xl font-semibold tabular-nums text-ink" aria-live="polite">{left}/{uses.max}</span>
          <button type="button" className={STEP_BUTTON} aria-label={`Get a use of ${name} back`} disabled={uses.used === 0} onClick={() => onSet(uses.used - 1)}>
            <Plus className="size-[18px]" aria-hidden="true" />
          </button>
        </div>
      )}
      {/* One width for every feature's note, so sibling rows' pips end on one line: "99/99 · short rest" from sm up; a phone shows at most "5/5 · short rest" (more uses take the stepper). */}
      {/* Words beside the round marks: centred on the x-height band, as the marks are. */}
      <span className={cn('ml-1 inline-block w-24 shrink-0 sm:w-[7.25rem] whitespace-nowrap text-sm tabular-nums text-ink-secondary', EX_LIFTED, compact && 'max-sm:ml-2')}>
        {compact ? <><span className="sm:hidden">{RECHARGE[uses.recharge]}</span><span className="max-sm:hidden">{note}</span></> : note}
      </span>
    </div>
  );
}
