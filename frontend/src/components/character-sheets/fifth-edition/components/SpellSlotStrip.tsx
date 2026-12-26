/** The slots left at a glance, read only: the GM's character overview. One centred line of "1st" and its dots, the pact slots after. */

import { slotChips } from '@/utils/rules/fifthEdition';
import { ORDINAL } from '@/utils/featureUses';
import { cn } from '@/utils/cn';
import type { FifthEditionSpellcasting } from '@/types/game-systems';
import { CAP } from '../sheetStyle';

export function SpellSlotStrip({ spellcasting }: { spellcasting: FifthEditionSpellcasting }) {
  const levels = slotChips({ spellcasting });
  if (levels.length === 0) return null;
  return (
    <div role="group" aria-label="Spell slots" className="flex flex-wrap justify-center gap-x-4 gap-y-3">
      {levels.map(({ level, label, total, expended }) => {
        const pact = label === 'Pact';
        const left = total - expended;
        return (
          <div key={label} data-slot-chip={pact ? 'Pact' : level} role="img" aria-label={`${pact ? 'Pact level' : 'Level'} ${level} slots: ${left} of ${total} left`} className="flex shrink-0 items-center gap-1.5">
            <span className="text-sm text-ink"><span className={CAP}>{pact ? 'Pact ' : ''}{ORDINAL[level - 1]}</span></span>
            {/* Four dots beside a level, two beside "Pact"; more are the number. */}
            {total <= (pact ? 2 : 4) ? (
              <span className="flex shrink-0 items-center gap-1.25">
                {Array.from({ length: total }, (_, i) => (
                  <span key={i} className="grid size-2.75 place-items-center"><span aria-hidden="true" className={cn('block size-2.75 rounded-full border-[1.5px] border-(--sheet-accent)', i < left && 'bg-(--sheet-accent)')} /></span>
                ))}
              </span>
            ) : (
              <span className="text-[13px] whitespace-nowrap lining-nums tabular-nums"><span className={CAP}><b className="font-semibold text-ink">{left}</b><span className="text-ink-secondary">/{total}</span></span></span>
            )}
          </div>
        );
      })}
    </div>
  );
}
