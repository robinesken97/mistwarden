// Added for Mistwarden on 2026-12-12.
// ============================================
// Library › Options › Species: one row per species name
//
// The rows of one name (an SRD row, a book's, a supplement that only adds subraces)
// are one listed species. Only the rows the Source filter lets through are merged.
// The main book is the row that has a size, a non-SRD one this reader may read
// before the SRD's (as preferNonSrd has it), a non-SRD one it may not read last.
// Its size, speed and text are the species'. Every row's subspecies are the
// subrace rows, each with the book it came from.
// ============================================

import type { SpeciesData, SpeciesRow } from '@/types/characterOptions';
import { abilityCode, speciesSize } from '@/utils/libraryRowMeta';
import { traitUnder } from '@/utils/characterBuilder';

export type Subspecies = SpeciesData['subspecies'][number];

export interface Subrace {
  sub: Subspecies;
  /** The book the subrace is from: its texts and source pill. */
  row: SpeciesRow;
}

export interface SpeciesGroup {
  main: SpeciesRow;
  /** Size and speed as the main book has them, else as any book of the name has them (a supplement alone, under its own Source filter). */
  size: string;
  speed: number | undefined;
  subraces: Subrace[];
}

const nameKey = (r: { name: string }) => r.name.trim().toLowerCase();
const readable = (r: SpeciesRow) => r.description !== null;
/** Lower is better: size first, then a readable book over the SRD over an unreadable book. */
const rank = (r: SpeciesRow) => (r.data.size ? 0 : 4) + (r.source === 'srd' ? 1 : readable(r) ? 0 : 2);
const byRank = (a: SpeciesRow, b: SpeciesRow) => rank(a) - rank(b);

/** Groups the rows by name; `shown` are the rows the Source filter lets through, `all` every row (for the size and speed a book without them lacks). */
export function groupSpecies(all: readonly SpeciesRow[], shown: readonly SpeciesRow[]): SpeciesGroup[] {
  const groups = new Map<string, SpeciesRow[]>();
  for (const r of shown) groups.set(nameKey(r), [...(groups.get(nameKey(r)) ?? []), r]);
  return [...groups.values()].map((rows) => {
    const [main, ...others] = [...rows].sort(byRank);
    const same = all.filter((r) => nameKey(r) === nameKey(main)).sort(byRank);
    const subraces: Subrace[] = [];
    for (const row of [main, ...others]) {
      for (const sub of row.data.subspecies ?? []) {
        if (!subraces.some((s) => nameKey(s.sub) === nameKey(sub))) subraces.push({ sub, row });
      }
    }
    return { main, size: speciesSize(main.data.size ?? same.find((r) => r.data.size)?.data.size), speed: main.data.speed || same.find((r) => r.data.speed)?.data.speed, subraces };
  });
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
