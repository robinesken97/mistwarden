// Added for Mistwarden on 2026-12-18.
// ============================================
// AbilityWord: an ability as an inline part of a line (rules §5, "inline
// part"): its symbol, then its short name ("DEX"), 14 px bold capitals, the
// full name in the title. The words stay INLINE, so the short name stands on
// the line's own baseline (next to "8 +3" or "DC 15"), and the symbol is
// centred on the capitals by vertical-align, never by a flex box: a flex box
// is centred on the line's x-height and pulls the word down (Robin 18.12.,
// "DEX sitzt zu tief").
// ============================================

import type { Ability } from '@/utils/levelUp';
import { abilityCode } from '@/utils/libraryRowMeta';
import { cn } from '@/utils/cn';
import AbilityIcon from './AbilityIcon';

/** Lifts a 14 px symbol's middle onto the middle of the capitals (Safari 17 has no `cap` unit: 0.35 em is the capitals' middle there). */
export const ICON_ON_CAPS_14 = 'ink-gap [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]';
export const ICON_ON_CAPS_20 = 'ink-gap [vertical-align:calc(.35em-10px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.625rem)]';
export const ICON_ON_CAPS_18 = 'ink-gap [vertical-align:calc(.35em-9px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.5625rem)]';

/**
 * The words of a value beside its symbol look as an ability's do (Robin 1.1.2027, B): "Full caster", "Fire", "DC 15" in sentence case. Not a running
 * sentence, a heading or a roll's result. A bare code (INT, d6) takes VALUE_CODE on top.
 */
export const VALUE_WORD = 'font-bold text-ink-secondary';
export const VALUE_CODE = 'tracking-[.05em]';

/** `inherit`: the size of the line it stands in (a 12 px line of parts), not its own 14 px: words of two sizes would need the capitals' middles lined up, one size shares the baseline. */
export default function AbilityWord({ ability, className, inherit, size = 14 }: { ability: Ability; className?: string; inherit?: boolean; /** The symbol's size; 16 heads an ability's tile, 18 stands among the 18 px symbols of a row's second line. */ size?: 14 | 16 | 18 }) {
  return (
    <span data-ability-word={ability} title={ability[0].toUpperCase() + ability.slice(1)} className={cn(!inherit && 'text-sm', 'whitespace-nowrap text-ink-secondary', className)}>
      <AbilityIcon ability={ability} size={size} className={cn('mr-1 inline-block', size === 16 ? 'ink-gap [vertical-align:calc(.35em-8px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.5rem)]' : size === 18 ? ICON_ON_CAPS_18 : ICON_ON_CAPS_14)} />
      <span data-ability-text="" className={cn(VALUE_WORD, VALUE_CODE, 'uppercase', size === 16 && 'text-ink!')}>{abilityCode(ability)}</span>
    </span>
  );
}
