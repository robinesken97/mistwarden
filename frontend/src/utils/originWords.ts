// Added for Mistwarden on 2027-01-01.
/**
 * The word for where a character comes from, by the rules edition: the 2014 rules (SRD 5.1) say race and subrace, the 2024
 * rules species. For what a person reads alone: stored keys, routes, types and the import format say species everywhere.
 */

export interface OriginWords {
  one: string;
  many: string;
  subOne: string;
  subMany: string;
  /** The same with a capital, for labels and heads. */
  One: string;
  Many: string;
  SubOne: string;
  SubMany: string;
}

const RACE: OriginWords = { one: 'race', many: 'races', subOne: 'subrace', subMany: 'subraces', One: 'Race', Many: 'Races', SubOne: 'Subrace', SubMany: 'Subraces' };
const SPECIES: OriginWords = { one: 'species', many: 'species', subOne: 'subspecies', subMany: 'subspecies', One: 'Species', Many: 'Species', SubOne: 'Subspecies', SubMany: 'Subspecies' };

/** An edition that is not known, or a list that mixes both without a campaign, reads as the 2014 rules. */
export const originWords = (edition?: unknown): OriginWords => (edition === '2024' ? SPECIES : RACE);
