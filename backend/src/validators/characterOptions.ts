// Added for Mistwarden on 2026-12-06.
/**
 * What a species, a background and a feat of the character-option library
 * may be: as the SRD seed stores one (services/characterOptionSeed.ts), and
 * the shape a file import of a book's options will write. As for classes
 * (validators/classes.ts), `data` holds numbers and names only and the texts
 * sit apart (description, featureTexts), so the rule on imported texts
 * (services/libraryText.ts) can leave them out and keep the numbers.
 */

import { z } from 'zod';
import { GameSystemSchema } from './gameSystem';
import { ABILITIES, CLASS_LIMITS, featureShorts } from './classes';
import { FEATURE_RECHARGES, FEATURE_USES_MAX, type FeatureRecharge } from '../utils/featureEntries';

const ability = z.enum(ABILITIES);
/** The longest name of a subspecies, a skill or a language. */
export const MAX_SHORT_NAME = 60;
const shortName = z.string().trim().min(1).max(MAX_SHORT_NAME);
const featureName = z.string().trim().min(1).max(CLASS_LIMITS.maxFeatureNameLength);
/** A proficiency or an item as the rules print it: "Smith's tools", "A pouch containing 15 gp". */
const entry = z.string().trim().min(1).max(300);
const count = (max: number) => z.number().int().min(0).max(max).optional();

/** The numbers a species and each of its subspecies give. */
const speciesNumbers = {
  abilityBonuses: z.array(z.object({ ability, value: z.number().int().min(-2).max(3) })).max(6).default([]),
  /** +1s the player places where they like (two for the SRD's half-elf). */
  abilityChoices: count(6),
  /** The player places the bonuses: +2 to one score and +1 to another, or +1 to three (Mistwarden, 2026-12-14). */
  flexibleAbilities: z.boolean().optional(),
  skills: z.array(shortName).max(18).default([]),
  skillChoices: count(18),
  /** The skills `skillChoices` are picked from (any skill without it). */
  skillsFrom: z.array(shortName).max(18).optional(),
  languages: z.array(shortName).max(12).default([]),
  languageChoices: count(12),
  /** Weapons, armour and tools, as written: "Battleaxe, handaxe, light hammer, and warhammer". */
  proficiencies: z.array(entry).max(12).default([]),
  /** Trait names in order; their texts are in featureTexts. */
  traits: z.array(featureName).max(30).default([]),
  darkvision: z.number().int().min(0).max(300).optional(),
  /** Feats the player picks (Mistwarden, 2026-12-08). */
  featChoices: count(4),
};

/** The most subspecies of a species, and the most of its traits one may replace. */
export const MAX_SUBSPECIES = 20;
export const MAX_TRADED_TRAITS = 5;

export const SpeciesDataSchema = z.object({
  size: z.string().trim().max(20).optional(),
  speed: z.number().int().min(0).max(200).optional(),
  ...speciesNumbers,
  /** Its subspecies, each added to the species, or with its ability bonuses (replacesAbilityBonuses) or named traits (replacesTraits) in place of the species'; a subspecies' own text is featureTexts[name]. */
  subspecies: z.array(z.object({ name: shortName, replacesAbilityBonuses: z.boolean().optional(), replacesTraits: z.array(featureName).max(MAX_TRADED_TRAITS).optional(), ...speciesNumbers })).max(MAX_SUBSPECIES).default([]),
});

export const BackgroundDataSchema = z.object({
  skills: z.array(shortName).max(18).default([]),
  /** Skills the player picks, `count` of them from `from` (any skill without it). Mistwarden, 2026-12-06. */
  skillChoices: z.object({ count: z.number().int().min(1).max(18), from: z.array(shortName).max(18).optional() }).optional(),
  tools: z.array(entry).max(12).default([]),
  languages: z.array(shortName).max(12).default([]),
  languageChoices: count(12),
  /** Items as written, one per entry. */
  equipment: z.array(entry).max(40).default([]),
  /** Gold pieces it starts with. */
  gold: z.number().int().min(0).max(100_000).optional(),
  /** The background's feature; its text is featureTexts[feature]. */
  feature: featureName.optional(),
  /** A feat it gives, by name. */
  feat: featureName.optional(),
});

export const FeatDataSchema = z.object({
  prerequisite: z.string().trim().max(200).optional(),
  /** Uses it gives a sheet to tick off, and when they come back (Mistwarden, 2026-12-06). */
  uses: z.object({
    max: z.number().int().min(1).max(FEATURE_USES_MAX),
    recharge: z.enum(FEATURE_RECHARGES as [FeatureRecharge, ...FeatureRecharge[]]),
  }).optional(),
  /** A score it raises: the one in `from`, or the player's pick of several (Mistwarden, 2026-12-08). */
  abilityBonus: z.object({ value: z.number().int().min(1).max(2), from: z.array(ability).min(1).max(6) }).optional(),
});

const name = z.string().trim().min(1).max(CLASS_LIMITS.maxNameLength);
const description = z.string().max(CLASS_LIMITS.maxDescriptionLength).default('');
const featureTexts = z.record(featureName, z.string().max(CLASS_LIMITS.maxFeatureTextLength))
  .refine((texts) => Object.keys(texts).length <= CLASS_LIMITS.maxFeatureTexts, { message: `At most ${CLASS_LIMITS.maxFeatureTexts} texts` })
  .default({});

const option = <T extends z.ZodTypeAny>(data: T) => z.object({
  name,
  gameSystem: GameSystemSchema.nullable().optional(),
  description,
  data,
  featureTexts,
  /** A feat's own is shorts[its name]. */
  shorts: featureShorts,
});

export const CreateSpeciesSchema = option(SpeciesDataSchema);
export const CreateBackgroundSchema = option(BackgroundDataSchema);
export const CreateFeatSchema = option(FeatDataSchema);

export type CreateSpecies = z.infer<typeof CreateSpeciesSchema>;
export type CreateBackground = z.infer<typeof CreateBackgroundSchema>;
export type CreateFeat = z.infer<typeof CreateFeatSchema>;

/** The symbols an administrator may pick for a species or a feat (frontend utils/optionIcons.ts, the twins); null clears the pick. */
export const SPECIES_ICONS = ['dwarf', 'elf', 'halfling', 'human', 'dragonborn', 'gnome', 'half-elf', 'half-orc', 'tiefling'] as const;
export const FEAT_ICONS = ['weapon', 'armour', 'magic', 'skill', 'body', 'mind', 'luck', 'movement', 'other'] as const;
export const SpeciesIconSchema = z.object({ icon: z.enum(SPECIES_ICONS).nullable() }).strict();
export const FeatIconSchema = z.object({ icon: z.enum(FEAT_ICONS).nullable() }).strict();
