// Added for Mistwarden on 2026-12-12.
// What a subspecies' row in Library › Options › Species says: its bonuses in all and its key trait.

import type { DmOnlyMark } from '@/types/dmOnly';
import type { SpeciesData } from '@/types/characterOptions';
import { abilityCode } from '@/utils/libraryRowMeta';
import { traitUnder } from '@/utils/characterBuilder';

export type Subspecies = SpeciesData['subspecies'][number];

export interface Subrace {
  sub: Subspecies;
  /** The book the subrace is from: its texts and source pill. */
  row: NonNullable<Subspecies['from']> & DmOnlyMark & { textsOf?: string };
}

/**
 * What a character of this subrace gets in all: the species' ability bonuses plus the subrace's (summed per ability),
 * or the subrace's alone where they stand in place of the species' (`replacesAbilityBonuses`). Largest first.
 */
export function subraceTotals(sub: Subspecies, species: SpeciesData | undefined): Subspecies {
  const sums = new Map<string, number>();
  for (const b of [...(sub.replacesAbilityBonuses ? [] : species?.abilityBonuses ?? []), ...(sub.abilityBonuses ?? [])]) sums.set(b.ability, (sums.get(b.ability) ?? 0) + b.value);
  const abilityBonuses = [...sums].map(([ability, value]) => ({ ability, value }) as Subspecies['abilityBonuses'][number]).sort((a, b) => b.value - a.value);
  return { ...sub, abilityBonuses };
}

/** Traits that are numbers on the sheet (the sheet shows their effect), not the trait a subrace is known by. */
const NUMBER_TRAIT = /^(ability score increase|age|alignment|size|speed|languages?|subraces?|creature type)$/i;

/** A subrace's ability bonuses as codes: "+1 DEX", "+2 CON, +1 STR", "+1 any" for a +1 the player places. */
export function subraceAbilities(sub: Subspecies): string {
  const named = (sub.abilityBonuses ?? []).map((b) => `${b.value >= 0 ? '+' : ''}${b.value} ${abilityCode(b.ability)}`);
  const free = [...(sub.abilityChoices ? [sub.abilityChoices === 1 ? '+1 any' : `+1 any ×${sub.abilityChoices}`] : []), ...(sub.flexibleAbilities ? ['+2 +1 any'] : [])];
  return [...named, ...free].join(', ');
}

/** A subrace's key trait: its first trait that is not a number, else its darkvision, else nothing. */
export function subraceKeyTrait(sub: Subspecies): string {
  const trait = (sub.traits ?? []).map((t) => traitUnder(sub.name, t)).find((t) => !NUMBER_TRAIT.test(t.trim()));
  return trait ?? (sub.darkvision ? 'Darkvision' : '');
}
