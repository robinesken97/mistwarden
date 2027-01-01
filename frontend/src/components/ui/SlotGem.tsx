// Added for Mistwarden on 2026-12-25 (moved here from the sheet's SpellcastingBlock, for the log and the texts).

import { cn } from '@/utils/cn';

/** A slot: the mockup's gem, filled in the accent with its facets while it is left, an outline once used. */
export const GEM_PATH = 'M7 1 13 5.5 7 15 1 5.5Z';
const GEM_EDGE = 'stroke-[color-mix(in_srgb,var(--sheet-accent),white_35%)]';
/** `strong` (r14h-2, the close-gems variants, which have no text beside them): the used gem's outline is 3.6:1 on the card surface (65 %, was 2.7:1 at 50 %), the 3:1 a graphic needs. */
export default function SlotGem({ left, slotMark = false, strong = false }: { left: boolean; slotMark?: boolean; strong?: boolean }) {
  return (
    <svg viewBox="0 0 14 16" aria-hidden="true" data-slot={slotMark ? (left ? 'left' : 'used') : undefined} className="h-4.5 w-4 shrink-0">
      <path d={GEM_PATH} strokeLinejoin="round"
        className={left ? `fill-(--sheet-accent) ${GEM_EDGE}` : cn('fill-none', strong ? 'stroke-(--sheet-accent)/65' : 'stroke-(--sheet-accent)/50')} strokeWidth={left ? 1 : 1.3} />
      {left && <path d="M1 5.5H13M4.3 5.5 7 1 9.7 5.5 7 15 4.3 5.5Z" className="fill-none stroke-[#1c1c20]/35" strokeWidth="1" />}
    </svg>
  );
}
