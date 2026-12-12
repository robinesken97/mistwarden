// Added for Mistwarden on 2026-12-06.
/**
 * A feature's uses on the 5E sheet: one 22-px pip per use, filled while it is
 * available and a ring once spent, then a small tag saying when they come
 * back. Each pip is a 44-px target; on a phone a feature with more than five
 * has a compact − n/max + stepper instead. Without `onSet` (a reader who may
 * not edit) the same pips are drawn, not tappable.
 */

import { Minus, Plus } from 'lucide-react';
import { cn } from '@/utils/cn';
import type { FeatureUses } from '@/utils/featureEntries';
import { CAP } from '../sheetStyle';

const RECHARGE: Record<FeatureUses['recharge'], string> = { short: 'Short rest', long: 'Long rest', dawn: 'Dawn', none: '' };
const STEP_BUTTON = 'grid size-11 shrink-0 place-items-center rounded-[10px] border border-ink/12 bg-surface-light text-ink hover:bg-ink/10 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)';

/** A use: 22 px, filled in the accent while it is available, a ring once it is spent. */
function Pip({ available }: { available: boolean }) {
  return <span aria-hidden="true" className={cn('block size-5.5 shrink-0 rounded-full border-2 border-(--sheet-accent)', available && 'bg-(--sheet-accent)')} />;
}

/** When the uses come back, a small grey pill: "Long rest". The words are centred on their cap height. Nothing for uses that do not come back. */
export function RechargeTag({ recharge }: { recharge: FeatureUses['recharge'] }) {
  return RECHARGE[recharge] ? (
    <span data-recharge-tag className="inline-flex h-7 shrink-0 items-center rounded-full border border-ink/15 px-2.5 text-sm whitespace-nowrap text-ink-secondary">
      <span className={CAP}>{RECHARGE[recharge]}</span>
    </span>
  ) : null;
}

/**
 * One pip per use, the available ones first, then the tag. Tapped (with `onSet`, which takes the number spent) a pip sets
 * the uses left to count up to it: an available pip spends it and those after it, a spent one gives it back. Each pip is a
 * 44-px target. Used for a feature's uses and for an item's charges alike. More than five go to a stepper (the number, for a reader).
 */
export function UsePips({ name, uses, onSet, noun = 'use' }: { name: string; uses: FeatureUses; onSet?: (used: number) => void; noun?: string }) {
  const left = uses.max - uses.used;
  // Pips do not scale: from six on, the number, with the stepper for whoever may change it.
  const compact = uses.max > 5;
  const pips = Array.from({ length: uses.max }, (_, i) => i < left);
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1" role={onSet ? 'group' : 'img'} aria-label={onSet ? `${name} ${noun}s` : `${name}: ${left} of ${uses.max} ${noun}s left`}>
      {compact ? (
        onSet ? (
          <div className="flex items-center gap-2">
            <button type="button" className={STEP_BUTTON} aria-label={`Spend a ${noun} of ${name}`} disabled={left === 0} onClick={() => onSet(uses.used + 1)}>
              <Minus className="size-[18px]" aria-hidden="true" />
            </button>
            <span className="min-w-12 text-center font-heading text-xl font-semibold tabular-nums text-ink" aria-live="polite">{left}/{uses.max}</span>
            <button type="button" className={STEP_BUTTON} aria-label={`Get a ${noun} of ${name} back`} disabled={uses.used === 0} onClick={() => onSet(uses.used - 1)}>
              <Plus className="size-[18px]" aria-hidden="true" />
            </button>
          </div>
        ) : <span className="min-w-12 text-center font-heading text-xl font-semibold tabular-nums text-ink">{left}/{uses.max}</span>
      ) : (
        <div className={cn('flex flex-wrap items-center', onSet ? '-ml-3' : 'gap-1.5')}>
          {pips.map((available, i) => onSet ? (
            <button key={i} type="button" aria-pressed={!available} aria-label={`${name}: ${noun} ${i + 1} of ${uses.max}`}
              onClick={() => onSet(available ? uses.max - i : uses.max - i - 1)}
              className="grid size-11 place-items-center rounded-[10px] hover:bg-(--sheet-accent-bg) focus-visible:outline-2 focus-visible:outline-(--sheet-accent)">
              <Pip available={available} />
            </button>
          ) : <Pip key={i} available={available} />)}
        </div>
      )}
      <RechargeTag recharge={uses.recharge} />
    </div>
  );
}

export function FeatureUsesTracker({ name, uses, onSet }: { name: string; uses: FeatureUses; onSet?: (used: number) => void }) {
  return <UsePips name={name} uses={uses} onSet={onSet} />;
}
