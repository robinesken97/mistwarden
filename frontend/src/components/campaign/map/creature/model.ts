// Added for Mistwarden on 2026-12-25.
// What the creature's head and rows read out of a stat block: the type line, speeds, and what an attack's prose says of its reach and save.

import { abilityModifier, type AbilityKey } from '@/utils/rules/fifthEdition';
import { npcSpeedOf, npcWalkSpeed } from '@/utils/rules/effects/npcStat';
import { DAMAGE_TERM } from '@/utils/npcRolls';
import { readDamageType } from '@/utils/rules/effects/res';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import type { NpcStatBlock } from '@/types';
import type { Ability } from '@/utils/levelUp';
import type { RollOption } from '@/utils/characterRolls';

/** "Medium humanoid" and "CR 1/8": no alignment, no "(any race)". */
export function typeParts({ creatureType, challengeRating }: Pick<NpcStatBlock, 'creatureType' | 'challengeRating'>): string[] {
  const type = creatureType?.replace(/\s*\([^)]*\)/g, '').trim();
  return [type, challengeRating && `CR ${challengeRating}`].filter((part): part is string => !!part);
}

export type SpeedKind = 'walk' | 'fly' | 'swim' | 'climb' | 'burrow';

/** The speeds a block names, walking first; with nothing else it is just "Speed". */
export function speedFacts(speed: string | undefined): Array<{ kind: SpeedKind; word: string; feet: number }> {
  const others = (['fly', 'swim', 'climb', 'burrow'] as const).flatMap((kind) => {
    const feet = npcSpeedOf(speed, kind);
    return feet ? [{ kind, word: kind[0]!.toUpperCase() + kind.slice(1), feet }] : [];
  });
  return [{ kind: 'walk', word: others.length ? 'Walk' : 'Speed', feet: npcWalkSpeed(speed) ?? 0 }, ...others];
}

/** "5 ft" for a reach, "80/320 ft" for a range, as the attack's prose names them. */
export function reachParts(description: string): { reach?: string; range?: string } {
  const reach = /\breach (\d+) ?(?:ft|feet)/i.exec(description)?.[1];
  const range = /\brange (\d+(?:\/\d+)?) ?(?:ft|feet)/i.exec(description)?.[1];
  // An area or how far a presence reaches stands where a range would.
  const area = /\b(\d+)-foot(?:-radius)?[ -](line|cone|cube|sphere)/i.exec(description);
  const within = /\bwithin (\d+) (?:ft|feet)/i.exec(description)?.[1];
  const far = range ? `${range} ft` : reach ? undefined : area ? `${area[1]} ft ${area[2]!.toLowerCase()}` : within ? `${within} ft` : undefined;
  return { ...(reach && { reach: `${reach} ft` }), ...(far && { range: far }) };
}

export const ABILITY_OF: Record<AbilityKey, Ability> = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' };

const ABILITY_WORDS: Record<string, AbilityKey> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };

/** The first save an entry asks for: "DC 18 Dexterity saving throw". */
export function saveOf(description: string): { dc: number; ability: AbilityKey } | null {
  const found = /\bDC (\d+) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\b/i.exec(description);
  return found ? { dc: Number(found[1]), ability: ABILITY_WORDS[found[2]!.toLowerCase()]! } : null;
}

export const initiativeBonus = (statBlock: Pick<NpcStatBlock, 'abilities'>) => abilityModifier(statBlock.abilities?.dex ?? 10);

/** A dash is the library's "none": it says nothing. */
export const said = (text: string | undefined) => (text && text.trim() && text.trim() !== '\u2014' ? text : undefined);

/** The dice an attack's prose names, each with the damage type written after it ("5 (1d6 + 2) slashing damage"). */
export function damageGroups(description: string): Array<{ expression: string; type?: string }> {
  return [...description.matchAll(new RegExp(String.raw`(${DAMAGE_TERM})\)?\s*(?:([a-z]+) damage)?`, 'gi'))].map((found) => {
    const type = readDamageType(found[2]);
    return { expression: found[1]!.replace(/\s+/g, ' '), ...(type && { type }) };
  });
}

/** Dice the prose joins by "plus" are one damage roll (a Bite's 2d10+6 and its 1d8 acid); anything else ("or") keeps a die of its own. */
export function damageRolls(description: string, damage: RollOption[]): RollOption[] {
  const between = description.split(new RegExp(DAMAGE_TERM, 'i'));
  return damage.reduce<RollOption[]>((rolls, option, i) => {
    const last = rolls[rolls.length - 1];
    // A save's dice stay apart from the hit's.
    if (!last || !/\bplus\b/i.test(between[i] ?? '') || !!last.bySave !== !!option.bySave) return [...rolls, option];
    return [...rolls.slice(0, -1), { ...last, expression: `${last.expression}+${option.expression}`, purpose: last.purpose.replace(/ \d+$/, '') }];
  }, []);
}

/** The damage types a block is simply immune to, for the hit points' line; a qualified one ("from nonmagical attacks") is not one. */
export function immuneTypes(immunities: string | undefined): DamageType[] {
  return (immunities ?? '').split(/[,;]/).map((part) => part.trim().toLowerCase()).filter((part): part is DamageType => (DAMAGE_TYPES as readonly string[]).includes(part));
}

/** The die of "17d12 + 85", for the Hit Dice symbol; a d8 (Medium) when none is written. */
export function hitDie(hitDice: string | undefined): number {
  return Number(/d(\d+)/i.exec(hitDice ?? '')?.[1] ?? 8);
}

const singular = (name: string) => name.replace(/\s*\([^)]*\)/g, '').trim().toLowerCase().replace(/(?:\s+attacks?)$/, '').replace(/s$/, '');
/** The entry of `actions` a legendary action's text makes ("The unicorn makes one attack with its hooves", "makes a tail attack", "uses its Paralyzing Touch"); null where it names none, or a choice of two. */
export function namedEntry<T extends { name: string }>(description: string, actions: readonly T[]): T | null {
  const sentence = /^[^.]*\b(?:makes|uses)\b[^.]*/i.exec(description)?.[0] ?? '';
  if (/\bor\b/i.test(sentence)) return null;
  const words = /\bmakes (?:one|an?) (?:[\w' -]+? )?attack with its ([\w' -]+)/i.exec(sentence) ?? /\bmakes (?:one|an?) ([\w' -]+? attack|unarmed strike)\b/i.exec(sentence) ?? /\buses its ([\w' -]+)/i.exec(sentence);
  return (words && actions.find((a) => singular(a.name) === singular(words[1]))) ?? null;
}
