// Added for Mistwarden on 2026-12-06.
/** The character options as their route sends them (backend routes/campaignCharacterOptions.ts, validators/characterOptions.ts). */

import type { DmOnlyMark } from '@/types/dmOnly';
import type { Ability } from '@/utils/levelUp';
import type { FeatureRecharge } from '@/utils/featureEntries';

export interface SpeciesNumbers {
  abilityBonuses: Array<{ ability: Ability; value: number }>;
  /** +1s the player places. */
  abilityChoices?: number;
  /** The player places the bonuses: +2 to one score and +1 to another, or +1 to three. */
  flexibleAbilities?: boolean;
  skills: string[];
  skillChoices?: number;
  /** The skills `skillChoices` are picked from (any skill without it). */
  skillsFrom?: string[];
  languages: string[];
  languageChoices?: number;
  proficiencies: string[];
  traits: string[];
  darkvision?: number;
  /** Feats the player picks. */
  featChoices?: number;
}

export interface SpeciesData extends SpeciesNumbers {
  size?: string;
  speed?: number;
  /**
   * `replacesAbilityBonuses`: its ability bonuses stand in place of the species', not beside them.
   * `replacesTraits`: species traits it takes the place of, by name (a variant's trade).
   * `from`: set by the builder on a subspecies merged in from another row of the same name (its texts and source).
   */
  subspecies: Array<SpeciesNumbers & { name: string; replacesAbilityBonuses?: boolean; replacesTraits?: string[]; from?: CharacterOptionRow<SpeciesData> }>;
}

export interface BackgroundData {
  skills: string[];
  /** Skills the player picks: `count` of them from `from`, or from any skill without it. */
  skillChoices?: { count: number; from?: string[] };
  tools: string[];
  languages: string[];
  languageChoices?: number;
  equipment: string[];
  gold?: number;
  feature?: string;
  /** A feat it gives, by name. */
  feat?: string;
}

export interface FeatData {
  prerequisite?: string;
  /** Uses it gives a sheet to tick off. */
  uses?: { max: number; recharge: FeatureRecharge };
  /** A score it raises, up to 20: the one in `from`, or the player's pick of several. */
  abilityBonus?: { value: number; from: Ability[] };
}

export interface CharacterOptionRow<T> extends DmOnlyMark {
  id: string;
  name: string;
  /** "srd", "custom", or "custom:<tag>" for an imported book's. */
  source: string;
  gameSystem: string | null;
  campaignId: string | null;
  data: T;
  /** A species' or feat's symbol an administrator picked (utils/optionIcons). */
  icon?: string | null;
  /** Null for a reader without the right to an imported book's texts. */
  description: string | null;
  featureTexts: Record<string, string> | null;
  /** A feature's own short line by its name (a feat's by the feat's), null where the texts are (utils/featureLines.ts). */
  shorts?: Record<string, string> | null;
}

export type SpeciesRow = CharacterOptionRow<SpeciesData>;
export type BackgroundRow = CharacterOptionRow<BackgroundData>;
export type FeatRow = CharacterOptionRow<FeatData>;

export interface CharacterOptions {
  species: SpeciesRow[];
  backgrounds: BackgroundRow[];
  feats: FeatRow[];
}
