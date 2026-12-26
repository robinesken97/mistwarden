// Added for Mistwarden on 2026-12-18.
// ============================================
// DcPart: "[target] DC 15" as an inline part of a line (rules §5), moved here from
// the target-pick dev page so the live trigger card reads like the save card.
// ============================================

import { ShieldCheck } from 'lucide-react';
import type { Ability } from '@/utils/levelUp';
import { cn } from '@/utils/cn';
import AbilityWord from './AbilityWord';
import ElementIcon from './ElementIcon';

/** A 16 px symbol lifted onto the capitals of the line it stands in (Safari 17 has no `cap` unit: .35 em is their middle there). */
export const ICON_ON_CAPS_16 = 'ink-gap [vertical-align:calc(.35em-8px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.5rem)]';

/**
 * The gap from a DC to the ability it is against ("DC 15 [symbol] DEX"), the one value for every such pair (Robin 18.12., the save card:
 * 12 px read as two parts). 8 px, twice the 4 px from a symbol to its own word, so the ability's symbol reads with its word, not the DC.
 */
export const DC_ABILITY_GAP = 'ml-2';

/**
 * "[target] DC 15": the DC once, in the head of a cast (Robin 18.12., 05/06c), never in a row. The target is the picked arrow-in-target symbol (ElementIcon dc),
 * for a check; a saving throw's DC (`save`) carries the shield with the check instead (rules §5, Robin 22.12.).
 * With `ability`, the pair "DC 15 [symbol] DEX" as one unit that never breaks inside (a line too short takes it whole).
 */
export default function DcPart({ dc, ability, className, save, said }: { dc: number; ability?: Ability; className?: string; save?: boolean; /** The line has said "save" already: the shield is for the eye alone. */ said?: boolean }) {
  return (
    <span data-dc="" className={cn('whitespace-nowrap', className)}>
      {save
        ? <ShieldCheck {...(said ? { 'aria-hidden': true } : { 'aria-label': 'Save' })} className={cn('mr-1.5 inline-block size-4', ICON_ON_CAPS_16)} />
        : <ElementIcon name="dc" size={16} className={cn('mr-1.5 inline-block', ICON_ON_CAPS_16)} />}
      DC {dc}{/* A real space for readers and copy, out of the layout: the visible gap is the margin. */}<span className="sr-only">{' '}</span>
      {ability && <AbilityWord ability={ability} className={DC_ABILITY_GAP} />}
    </span>
  );
}
