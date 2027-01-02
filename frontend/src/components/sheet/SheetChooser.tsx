// Added for Mistwarden on 2026-12-25.
/**
 * The GM's way from one player's character to the next, over the sheet's head (bogen-zustaende 7): a dial each, its
 * letter in a ring that shows the hit points left; the one shown with its name.
 */

import Tooltip from '@/components/ui/Tooltip';
import { INK } from '@/components/sheet-head/types';
import { useCharacterHp } from '@/stores/gameStore';
import type { Character } from '@/types';
import { cn } from '@/utils/cn';

const RADIUS = 16.5;
const ROUND = 2 * Math.PI * RADIUS;

export default function SheetChooser({ characters, chosen, onChoose }: { characters: ReadonlyArray<Pick<Character, 'id' | 'name'>>; chosen: string | null; onChoose: (id: string) => void }) {
  const hitPoints = useCharacterHp();
  return (
    <nav aria-label="Characters" className="flex shrink-0 flex-wrap gap-1 px-4 pt-[calc(1rem+var(--under-grip,0px))] [&+*]:[--under-grip:0px] [&+*]:[--head-fade:linear-gradient(to_bottom,transparent,#000_1.5rem)]">
      {characters.map(({ id, name }) => {
        const own = hitPoints[id];
        const hp = own?.form ?? own;
        const on = id === chosen;
        const left = hp && hp.max > 0 ? Math.min(Math.max(hp.current / hp.max, 0), 1) : 0;
        const said = hp ? `${name}: ${hp.current} of ${hp.max} hit points.` : `${name}.`;
        return (
          <Tooltip key={id} side="bottom" content={said}>
            <button type="button" aria-pressed={on} aria-label={said.slice(0, -1)} onClick={() => onChoose(id)}
              className={cn('flex h-11 shrink-0 items-center gap-2 rounded-full outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
                on ? 'bg-fill pr-3.5 pl-1' : 'px-1 hover:bg-fill')}>
              <span aria-hidden="true" className="relative grid size-9 place-items-center text-sm font-bold text-ink-secondary">
                <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" fill="none" strokeWidth="3">
                  <circle cx="18" cy="18" r={RADIUS} className="stroke-fill-on" />
                  {left > 0 && <circle cx="18" cy="18" r={RADIUS} className="stroke-success-ink" strokeDasharray={`${left * ROUND} ${ROUND}`} />}
                </svg>
                <span className={INK}>{[...name][0]}</span>
              </span>
              {on && <span className={cn('text-sm font-semibold whitespace-nowrap text-ink', INK)}>{name}</span>}
            </button>
          </Tooltip>
        );
      })}
    </nav>
  );
}
