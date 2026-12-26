// Added for Mistwarden on 2026-12-25.
// What a creature's entry shows in a row, shared by the creature block and the stat block editor: its symbol and the
// facts of its second line.

import type { ReactNode } from 'react';
import { Eye, ScrollText, ShieldCheck, Skull, WandSparkles, Waves, Wind } from 'lucide-react';
import { abilityCode } from '@/utils/libraryRowMeta';
import { cn } from '@/utils/cn';
import { ICON_ON_CAPS_18, ICON_ON_CAPS_20 } from '@/components/ui/AbilityWord';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { attackGlyph } from '@/components/sheet/tab-sheet/fight/model';
import { ABILITY_OF, saveOf } from './model';

/** The sketch's 18 px symbols within a line of parts: inline, so the part keeps its cap trim and stands 12 px under the name. */
/** A row's button: 72 x 40 where it says w-18, 44 to press on touch. */
export const BUTTON = 'relative z-10 inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold pointer-coarse:h-11 focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-[.42]';
/** The approved statblock's arrow before "Undo": 16 px, 1.6 px of line. */
export const UNDO_ICON = { size: 16, strokeWidth: 1.6, absoluteStrokeWidth: true, 'aria-hidden': true } as const;
export const INLINE = cn('mr-1 inline-block size-4.5 text-ink-secondary', ICON_ON_CAPS_18);
/** Line icons of a line of parts draw 13 to 17 px of their 18 px box: the view box cut to the drawing, the stroke kept at 1.5 px. */
export const SHIELD_INK = { viewBox: '1.15 1.15 21.7 21.7', strokeWidth: 1.8 };
export const RULER_INK = SHIELD_INK;
export const REACH_INK = { viewBox: '2.2 2.2 19.6 19.6', strokeWidth: 1.65 };

/** A creature's entries have no symbols of their own; an attack shows its weapon's. */
export function entrySymbol(name: string, attack: boolean): ReactNode {
  // Spellcasting names a spell attack in its prose, yet is no weapon.
  if (/spellcasting\b/i.test(name)) return <WandSparkles aria-hidden="true" />;
  if (attack || /^multiattack\b/i.test(name)) return <SymbolGlyph src={attackGlyph(name, undefined, [], [], [])} />;
  const Icon = entryIcon(name);
  return <Icon aria-hidden="true" />;
}

/** The line symbol of an entry that is no attack and no casting. */
export const entryIcon = (name: string) => /breath/i.test(name) ? Wind : /presence/i.test(name) ? Skull : /resistance/i.test(name) ? ShieldCheck : /amphibious/i.test(name) ? Waves : /^detect/i.test(name) ? Eye : ScrollText;

/** "DC 18 DEX" with its symbols. */
export function saveMark(save: NonNullable<ReturnType<typeof saveOf>>): ReactNode {
  return (
    <><ShieldCheck aria-hidden="true" {...SHIELD_INK} className={cn(INLINE, '-ml-0.5 mr-[0.125rem]')} />DC {save.dc}
      <AbilityIcon ability={ABILITY_OF[save.ability]} size={20} className={cn('mr-1.5 ml-1.5 inline-block text-ink-secondary', ICON_ON_CAPS_20)} />{abilityCode(ABILITY_OF[save.ability])}</>
  );
}
