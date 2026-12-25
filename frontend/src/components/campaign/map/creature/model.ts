// Added for Mistwarden on 2026-12-25.
// What the creature's head and rows read out of a stat block: the type line, speeds, and what an attack's prose says of its reach and save.

import { abilityModifier, type AbilityKey } from '@/utils/rules/fifthEdition';
import { npcSpeedOf, npcWalkSpeed } from '@/utils/rules/effects/npcStat';
import { readDamageType } from '@/utils/rules/effects/res';
import type { NpcStatBlock } from '@/types';
import type { Ability } from '@/utils/levelUp';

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
  return { ...(reach && { reach: `${reach} ft` }), ...(range && { range: `${range} ft` }) };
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
  return [...description.matchAll(/(\d+d\d+(?:\s*[+-]\s*\d+)?)\)?\s*(?:([a-z]+) damage)?/gi)].map((found) => {
    const type = readDamageType(found[2]);
    return { expression: found[1]!.replace(/\s+/g, ' '), ...(type && { type }) };
  });
}
