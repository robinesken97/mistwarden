// Added for Mistwarden on 2026-12-22.
// ============================================
// The small parts of a log row (sketch nacht/skizzen/log-a6): the ring, the 18 px disc of the second line, the slot gem and the
// advantage arrow. Symbols inside a row carry no tooltip of their own, since a row that opens is one button: their words are
// read out as hidden text (`Hidden`).
// ============================================

import type { ReactNode } from 'react';
import { ArrowBigDown, ArrowBigUp, Dices, Heart, ShieldCheck, Sparkles, Sword, Zap } from 'lucide-react';
import { SlotGem } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { SymbolDisc, TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import AbilityIcon from '@/components/ui/AbilityIcon';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import type { Ability } from '@/utils/levelUp';
import { FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';
import type { AbilityKey } from '@/utils/rules/effects/model';
import { cn } from '@/utils/cn';
import { itemSymbol, spellSymbol } from '@/utils/libraryRowContent';
import { KIND_RING, type SpellKind } from '@/utils/spellKinds';
import type { LogRing as LogRingSpec } from './model';

/** Text whose box is its capitals: gaps between such boxes are gaps between ink. */
export const CAP = '[text-box:trim-both_cap_alphabetic]';

/** An ability word as heavy as the quiet line or sentence it stands in (the approved log), not the bold of a label. */
export const QUIET_ABILITY = '[&_[data-ability-text]]:font-normal [&_[data-ability-text]]:tracking-normal';

/** Words for a screen reader only: a symbol's name, and the pause between two columns of a row's accessible name. */
export function Hidden({ children }: { children: ReactNode }) {
  return <span className="sr-only">{children}</span>;
}

const FULL_ABILITY: Record<AbilityKey, Ability> = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' };
export const fullAbility = (key: AbilityKey): Ability => FULL_ABILITY[key];

// The row's ring is 40 px (32 in a narrow log); the letter in it is the sketch's 16 px (14).
const ROW_RING = 'size-10 @max-[23.125rem]/log:size-8 [&>span]:text-base @max-[23.125rem]/log:[&>span]:text-sm';
const HEAD_RING = 'size-6 [&>span]:text-sm';
const GLYPH = { attack: Sword, save: ShieldCheck, heal: Heart, effect: Sparkles, initiative: Zap, die: Dices, damage: Dices };

/** The ring of a row or a turn head. Decoration: the name beside it says who or what. */
export function LogRing({ ring, name, head = false }: { ring: LogRingSpec; name: string; head?: boolean }) {
  const className = head ? HEAD_RING : ROW_RING;
  if (ring.kind === 'creature') {
    const token = ring.token ?? undefined;
    return <span aria-hidden="true" className="flex"><TokenSymbolAvatar token={token} name={name} type={token?.type} disposition={token?.disposition} className={className} /></span>;
  }
  const { symbol } = ring;
  const colour = KIND_RING[ring.tone];
  const iconClass = head ? 'size-3.5' : 'size-6 @max-[23.125rem]/log:size-5';
  if (symbol.kind === 'spell' || symbol.kind === 'weapon') {
    const spec = symbol.kind === 'spell' ? spellSymbol({ name: symbol.name }) : itemSymbol('weapon');
    return <span aria-hidden="true" className="flex"><SymbolDisc {...spec} ring={colour} className={className} /></span>;
  }
  const ability = symbol.kind === 'ability' ? symbol.ability
    : symbol.kind === 'skill' ? FIFTH_EDITION_SKILLS.find((skill) => skill.label === symbol.name)?.ability : undefined;
  const Icon = symbol.kind === 'ability' || symbol.kind === 'skill' ? Dices : GLYPH[symbol.kind];
  return (
    <span aria-hidden="true" className="flex">
      <SymbolDisc ring={colour} className={className}>
        {ability
          ? <AbilityIcon ability={fullAbility(ability)} size={head ? 14 : 22} className={head ? undefined : '@max-[23.125rem]/log:size-[1.125rem]!'} />
          : symbol.kind === 'damage' && symbol.type
            ? <DamageTypeIcon type={symbol.type} size={head ? 14 : 22} />
            : <Icon strokeWidth={1.6} className={iconClass} />}
      </SymbolDisc>
    </span>
  );
}

/** A spell's disc in the second line: 18 px with a 1 px ring, over the line box so the words keep their place. */
export function LineDisc({ spell, tone }: { spell: string; tone: SpellKind }) {
  return <SymbolDisc {...spellSymbol({ name: spell })} ring={KIND_RING[tone]} className="-my-1 size-[1.125rem] [box-shadow:inset_0_0_0_1px_var(--disc-ring)]!" />;
}

/** The sheet's slot gem at the sketch's 13 px of ink, in the accent; it hangs out of the line it stands in. */
export function LogGem() {
  return (
    <span aria-hidden="true" className="-my-1 flex [--sheet-accent:var(--color-brand-ink)] [&>svg]:h-[0.9375rem]! [&>svg]:w-[0.8125rem]!">
      <SlotGem left />
    </span>
  );
}

export type LogMode = 'advantage' | 'disadvantage';

export function ModeArrow({ mode }: { mode: LogMode }) {
  const Arrow = mode === 'advantage' ? ArrowBigUp : ArrowBigDown;
  return (
    <span data-mode={mode} className={cn('-my-0.5 flex', mode === 'advantage' ? 'text-success-ink' : 'text-danger-ink')}>
      <Arrow aria-hidden="true" strokeWidth={2} className="size-3.5" />
      <Hidden>{mode === 'advantage' ? 'Advantage' : 'Disadvantage'}</Hidden>
    </span>
  );
}
