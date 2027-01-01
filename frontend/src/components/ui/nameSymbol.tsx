// Added for Mistwarden on 2026-12-26.
// The symbol of a game element that is only known by its name or key (rules §5, one look per element): a skill, an ability, a
// saving throw, a condition, a damage type, and a proficiency's armor, weapon or tool. TermParts does the same for the terms of
// a calculation, which carry their kind.

import type { ReactNode } from 'react';
import { ArrowBigDown, ArrowBigUp, Gauge, Trophy, Virus, type LucideIcon } from 'lucide-react';
import meal from '@/assets/library-icons/option-meal.svg?url';
import waterFlask from '@/assets/library-icons/option-water-flask.svg?url';
import { EXPERTISE_ICON, SAVE_ICON, SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { cn } from '@/utils/cn';
import { FIFTH_EDITION_SKILLS, ABILITY_KEYS, ABILITY_LABELS } from '@/utils/rules/fifthEdition';
import { srdWeaponByName } from '@/utils/rules/effects/attacks';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import { SRD_LANGUAGES } from '@/utils/profGrants';
import { knownStateIcon } from '@/utils/tokenStates';
import { isRangedWeapon } from '@/utils/libraryRowContent';
import type { Ability } from '@/utils/levelUp';
import SlotGem from './SlotGem';
import AbilityIcon from './AbilityIcon';
import DamageTypeIcon from './DamageTypeIcon';
import { ELEMENT_LUCIDE } from './ElementIcon';
import ItemKindIcon from './ItemKindIcon';
import StateIcon from './StateIcon';
import { CAP } from './SettingsBlocks';
import { ICON_ON_CAPS_18 } from './AbilityWord';

/** What the name is, where the caller knows: it settles names that two kinds share. */
export type NameKind = 'skill' | 'expertise' | 'save' | 'ability' | 'tool' | 'weapon' | 'armor' | 'language';

/** The elements no sheet names by a skill, ability or item (the owner picked them by picture, 26.12.). */
export const ELEMENT_SYMBOLS: Readonly<Record<'xp' | 'challenge' | 'language' | 'food' | 'water' | 'disease', LucideIcon | string>> = {
  xp: Trophy, challenge: Gauge, language: ELEMENT_LUCIDE.languages, food: meal, water: waterFlask, disease: Virus,
};
/** The symbol of one of them, `size` px. */
export function elementSymbol(element: keyof typeof ELEMENT_SYMBOLS, size = 14, className?: string): ReactNode {
  const Icon = ELEMENT_SYMBOLS[element];
  const style = { width: `${size / 16}rem`, height: `${size / 16}rem` };
  if (typeof Icon === 'string') return <span aria-hidden="true" data-symbol={element} className={cn('inline-block shrink-0 bg-current', className)} style={{ ...style, mask: `url("${Icon}") center / contain no-repeat`, WebkitMask: `url("${Icon}") center / contain no-repeat` }} />;
  return <Icon aria-hidden="true" data-symbol={element} strokeWidth={1.6} className={cn('shrink-0', className)} style={style} />;
}

/** The arrows' drawing leaves more air than the others' (rules 5: one size to the eye), so their box is tighter. */
export const ARROW = { viewBox: '1.8 1.8 20.4 20.4', strokeWidth: 1.4 };

const flat = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
const skillKey = (name: string) => FIFTH_EDITION_SKILLS.find((s) => flat(s.key) === flat(name) || flat(s.label) === flat(name))?.key;
const abilityOf = (name: string): Ability | undefined => {
  const key = ABILITY_KEYS.find((k) => k === name.toLowerCase() || ABILITY_LABELS[k].toLowerCase() === name.toLowerCase());
  return key && (ABILITY_LABELS[key].toLowerCase() as Ability);
};
/** "Longswords", "Crossbows, light" and "Simple weapons" are weapons. */
const weaponWord = (name: string) => !!srdWeaponByName(name) || !!srdWeaponByName(name.replace(/s$/i, '')) || /\bweapons?\b|\bcrossbows?\b/i.test(name);
const TOOL_WORD = /\b(tools?|kit|supplies|utensils|set|instruments?|vehicles?|bagpipes|drum|dulcimer|flute|lute|lyre|horn|shawm|viol)\b/i;

/**
 * The symbol of `name`, `size` px; null where the element has none. A plain function, so a Select's `optionIcon` and a row's
 * `lead` can ask whether there is one.
 */
export function nameSymbol(name: string, { what, size = 14, className }: { what?: NameKind; size?: number; className?: string } = {}): ReactNode {
  const lucide = (Icon: LucideIcon) => <Icon aria-hidden="true" strokeWidth={1.6} className={cn('shrink-0', className)} style={{ width: `${size / 16}rem`, height: `${size / 16}rem` }} />;
  const word = name.trim();
  if (!word) return null;
  if (what === 'save') return lucide(SAVE_ICON);
  if (!what && (word === 'Advantage' || word === 'Disadvantage')) {
    const Arrow = word === 'Advantage' ? ArrowBigUp : ArrowBigDown;
    return <Arrow aria-hidden="true" {...ARROW} className={cn('shrink-0', className)} style={{ width: `${size / 16}rem`, height: `${size / 16}rem` }} />;
  }
  const skill = !what || what === 'skill' || what === 'expertise' ? skillKey(word) : undefined;
  if (skill) return lucide(what === 'expertise' ? EXPERTISE_ICON : SKILL_ICONS[skill]);
  const ability = !what || what === 'ability' ? abilityOf(word) : undefined;
  if (ability) return <AbilityIcon ability={ability} size={size} className={className} />;
  if (what === 'language' || (!what && SRD_LANGUAGES.includes(word))) return elementSymbol('language', size, className);
  if (!what) {
    const damage = word.toLowerCase();
    if ((DAMAGE_TYPES as readonly string[]).includes(damage)) return <DamageTypeIcon type={damage as DamageType} size={size} className={className} />;
    const state = knownStateIcon(word);
    if (state) return <StateIcon name={state} size={size} className={className} />;
  }
  const item = what === 'armor' || (!what && /\b(armou?r|shields?)\b/i.test(word)) ? (/shield/i.test(word) ? 'shield' : 'armor')
    : what === 'weapon' || (!what && weaponWord(word)) ? (isRangedWeapon({ name: word.replace(/s$/i, '') }) ? 'bow' : 'weapon')
    : what === 'tool' || (!what && TOOL_WORD.test(word)) ? 'tool'
    : null;
  return item ? <ItemKindIcon kind={item} size={size} className={className} /> : null;
}

/** A Select's `optionIcon` for options whose value names an element: 14 px in the closed box, 16 in the menu. */
export const nameOption = (what?: NameKind) => (value: string, closed?: boolean) => nameSymbol(value, { what, size: closed ? 14 : 16 });

/** A segment's words behind the element's symbol; the words alone where it has none. */
export function withSymbol(name: string, words: ReactNode, what?: NameKind): ReactNode {
  const symbol = nameSymbol(name, { what });
  return symbol ? <span className="flex items-center justify-center gap-1">{symbol}<span className={CAP}>{words}</span></span> : words;
}

/** A part that counts spell slots: the slot's gem in the words' ink, 6 px of ink before them. */
export function slotPart(words: ReactNode): ReactNode {
  return <><span aria-hidden="true" className={cn('mr-[0.3125rem] inline-block [--sheet-accent:currentColor]', ICON_ON_CAPS_18)}><SlotGem left /></span>{words}</>;
}

/** A part of a row's second line: the element's 18 px symbol on the words' capitals, the words; the words alone where it has none. */
export function symbolPart(name: string, words: ReactNode, what?: NameKind): ReactNode {
  const symbol = nameSymbol(name, { what, size: 18, className: cn('mr-1 inline-block', ICON_ON_CAPS_18) });
  return symbol ? <>{symbol}{words}</> : words;
}
