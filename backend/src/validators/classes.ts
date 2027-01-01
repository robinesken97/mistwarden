// Added for Mistwarden on 2026-12-06.
/**
 * What a class and a subclass of the class library may be: as the SRD seed
 * stores one (services/classSeed.ts), and the shape a Markdown or file
 * import of a book's classes will write. The progression holds numbers and
 * feature names only; the texts sit apart (description, featureTexts), so
 * the rule on imported texts (services/libraryText.ts) can leave them out
 * without touching the numbers. Spell slots are not stored: the caster kind
 * picks a row of one generic table (frontend utils/levelUp.ts), which also
 * serves multiclassing. Only a pact caster's slots are its own, per level.
 */

import { z } from 'zod';
import { GameSystemSchema } from './gameSystem';
import { CASTER_KINDS } from '../utils/rules/fifthEdition';
import { baseFeatureName } from '../utils/rules/effects/srdFeatures';
import { listSpellsSchema } from './effects';
import { PROF_GRANTS_MAX, profGrantSchema } from './featureMappings';

export const CLASS_LIMITS = {
  maxNameLength: 100,
  maxFeatureNameLength: 120,
  maxFeaturesPerLevel: 20,
  /** A class's intro, proficiencies and equipment. */
  maxDescriptionLength: 20_000,
  /** One feature's text; the SRD's longest (Spellcasting, Wild Shape) is under 6,000 characters. */
  maxFeatureTextLength: 20_000,
  maxFeatureTexts: 100,
  maxOptionalFeatures: 60,
} as const;

export const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;

const ability = z.enum(ABILITIES);
const featureName = z.string().trim().min(1).max(CLASS_LIMITS.maxFeatureNameLength);
const level = z.number().int().min(1).max(20);
const count = z.number().int().min(0).max(30);
const proficiencyText = z.string().trim().max(300);

/**
 * The schools a class's or subclass's levelled spells come from; cantrips are free. `freeAt`: the class levels at which one of
 * the spells learned may be of any school.
 */
export const spellSchoolsSchema = z.object({
  schools: z.array(z.string().trim().min(1).max(40)).min(1).max(7),
  freeAt: z.array(level).max(20).optional(),
}).strict();

const classLevelSchema = z.object({
  /** As the class table names them; "Ability Score Improvement" marks an ASI level. */
  features: z.array(featureName).max(CLASS_LIMITS.maxFeaturesPerLevel).default([]),
  cantripsKnown: count.optional(),
  spellsKnown: count.optional(),
  /** A pact caster's slots at this level: all of one level. */
  pactSlots: z.object({ count: z.number().int().min(1).max(9), level: z.number().int().min(1).max(9) }).optional(),
  /** The table's other columns as it prints them: "Rages": "3", "Sneak Attack": "2d6". */
  columns: z.record(z.string().max(40), z.string().max(40)).optional(),
});

/** Marks a level with an ability score improvement, which no optional feature replaces. */
const ASI_FEATURE = 'Ability Score Improvement';

/** Abilities a class asks for, each once. */
const minimumAbilities = z.array(ability).min(1).max(6).refine((list) => new Set(list).size === list.length, { message: 'Each ability once' });

/** What multiclassing asks and gives, in place of what the SRD tables say for the class's name. A part left out goes by the name. */
const multiclassSchema = z.object({
  /** Every ability of `all` and one of `any`, at `score` or higher (13 where absent); `{}` asks for nothing. */
  minimums: z.object({ all: minimumAbilities.optional(), any: minimumAbilities.optional(), score: z.number().int().min(1).max(30).optional() }).strict()
    .refine((m) => m.score === undefined || !!(m.all ?? m.any), { message: 'A score needs the abilities it is for (all or any)' }).optional(),
  /** What a first level in the class gives after another class; an empty list gives nothing. */
  proficiencies: z.array(profGrantSchema).max(PROF_GRANTS_MAX).optional(),
}).strict();

export const ClassProgressionSchema = z.object({
  hitDie: z.number().int().min(4).max(20),
  savingThrows: z.array(ability).max(6).default([]),
  /** `half`: half the levels, rounded down under the 2014 rules; `half-up`: rounded up under every edition, with slots from class level 1. */
  casterKind: z.enum(CASTER_KINDS).default('none'),
  spellcastingAbility: ability.optional(),
  /** A class that prepares its spells: the ability's modifier (the spellcasting ability's where absent) plus the class level, or half of it rounded down; at least one. */
  preparedSpells: z.object({ level: z.enum(['full', 'half']), ability: ability.optional() }).strict().optional(),
  spellSchools: spellSchoolsSchema.optional(),
  /** What a new character may take in place of the class's starting equipment: `dice` times `times` gold pieces ("5d4" times 10). */
  startingWealth: z.object({ dice: z.string().trim().regex(/^([1-9]|1\d|20)d(4|6|8|10|12|20|100)$/), times: z.number().int().min(1).max(1000).optional() }).strict().optional(),
  /** What a new character has on top from a level on; the highest entry at or below its level counts. */
  startingAtLevel: z.array(z.object({ level, gold: z.number().int().min(0).max(100000).optional(), items: z.array(z.string().trim().min(1).max(200)).max(12).optional() }).strict()).max(20).optional(),
  multiclass: multiclassSchema.optional(),
  /**
   * Features the class may take at a level while the campaign's Optional features rule is on: added to its own, or in the place of
   * the class feature `replaces` names. Their texts are in featureTexts, as the others'.
   */
  optionalFeatures: z.array(z.object({ name: featureName, level, replaces: featureName.optional() }).strict()).max(CLASS_LIMITS.maxOptionalFeatures).optional(),
  /** What the class calls its subclass, as its table names the feature: "Sacred Oath". */
  subclassTitle: z.string().trim().max(60).optional(),
  /** The class level its subclass is chosen at. */
  subclassLevel: level,
  /** Levels 1 to 20, in order. */
  levels: z.array(classLevelSchema).length(20),
  /** For the character builder (stage 3): the skills a new character picks from; an empty list is any skill. */
  skillChoices: z.object({ count: z.number().int().min(0).max(18), from: z.array(z.string().trim().min(1).max(40)).max(18) }).optional(),
  /** As the class prints them: "Light armor, medium armor, shields". */
  proficiencies: z.object({ armor: proficiencyText, weapons: proficiencyText, tools: proficiencyText }).partial().optional(),
  /** Starting equipment, one entry per line: its options as written ("a greataxe", "any martial melee weapon"), one for a fixed line. */
  startingEquipment: z.array(z.array(z.string().trim().min(1).max(200)).min(1).max(4)).max(12).optional(),
}).refine((p) => !p.preparedSpells || !!(p.preparedSpells.ability ?? p.spellcastingAbility), { message: 'Name an ability here or a spellcastingAbility', path: ['preparedSpells', 'ability'] })
  .superRefine((p, ctx) => {
    const seen = new Set<string>();
    (p.optionalFeatures ?? []).forEach((f, i) => {
      const key = `${f.level}:${baseFeatureName(f.name)}`;
      if (seen.has(key)) ctx.addIssue({ code: 'custom', path: ['optionalFeatures', i, 'name'], message: 'Listed twice at this level' });
      seen.add(key);
      // A name the class does not have by then would leave the feature never offered, without a word.
      const has = p.levels.slice(0, f.level).some((l) => l.features.some((n) => n !== ASI_FEATURE && baseFeatureName(n) === baseFeatureName(f.replaces ?? '')));
      if (f.replaces !== undefined && !has) ctx.addIssue({ code: 'custom', path: ['optionalFeatures', i, 'replaces'], message: `The class has no feature "${f.replaces}" to replace by level ${f.level}` });
    });
  });

export const SubclassProgressionSchema = z.object({
  /** Each at the class level it is gained at. */
  features: z.array(z.object({
    level, name: featureName,
    /** Spells the feature adds to the class's spell list, by name: offered beside the list's own and counted as those are. */
    listSpells: listSpellsSchema.optional(),
  })).max(60).default([]),
  /**
   * A subclass that casts where its class does not (a third caster): how it casts, with what ability, and its
   * table's counts by class level, 1 to 20 in order. The class's own casting, where it has any, is never replaced.
   */
  spellcasting: z.object({
    casterKind: z.enum(CASTER_KINDS),
    spellcastingAbility: ability.optional(),
    spellSchools: spellSchoolsSchema.optional(),
    levels: z.array(z.object({ cantripsKnown: count.optional(), spellsKnown: count.optional() })).length(20).optional(),
  }).optional(),
});

const name = z.string().trim().min(1).max(CLASS_LIMITS.maxNameLength);
const description = z.string().max(CLASS_LIMITS.maxDescriptionLength).default('');
/** The longest short line of a feature (services/shortLine.ts): room for a rule with two conditions, three lines in half a printed page. */
export const SHORT_LINE_MAX = 180;
/** Feature name to its own short line, one sentence. */
export const featureShorts = z.record(featureName, z.string().trim().min(1).max(SHORT_LINE_MAX))
  .refine((shorts) => Object.keys(shorts).length <= CLASS_LIMITS.maxFeatureTexts, { message: `At most ${CLASS_LIMITS.maxFeatureTexts} short lines` })
  .default({});

/** Feature name (as a heading names it) to its text. */
const featureTexts = z.record(featureName, z.string().max(CLASS_LIMITS.maxFeatureTextLength))
  .refine((texts) => Object.keys(texts).length <= CLASS_LIMITS.maxFeatureTexts, { message: `At most ${CLASS_LIMITS.maxFeatureTexts} feature texts` })
  .default({});

export const CreateClassSchema = z.object({
  name,
  gameSystem: GameSystemSchema.nullable().optional(),
  description,
  progression: ClassProgressionSchema,
  featureTexts,
  shorts: featureShorts,
});

export const CreateSubclassSchema = z.object({
  name,
  /** The class it belongs to, by name: a book's subclass may extend the SRD's class. */
  className: name,
  gameSystem: GameSystemSchema.nullable().optional(),
  description,
  progression: SubclassProgressionSchema,
  featureTexts,
  shorts: featureShorts,
});

export type ClassProgression = z.infer<typeof ClassProgressionSchema>;
export type SubclassProgression = z.infer<typeof SubclassProgressionSchema>;
export type CreateClass = z.infer<typeof CreateClassSchema>;
export type CreateSubclass = z.infer<typeof CreateSubclassSchema>;

/** The class symbols an administrator may pick (frontend assets/library-icons/class-<key>.svg); null clears the pick. */
export const CLASS_ICONS = ['axe', 'book', 'bow', 'dagger', 'fist', 'flame', 'gear', 'harp', 'hat', 'leaf', 'shield', 'sigil', 'swords', 'tentacles'] as const;
export const ClassIconSchema = z.object({ icon: z.enum(CLASS_ICONS).nullable() }).strict();
