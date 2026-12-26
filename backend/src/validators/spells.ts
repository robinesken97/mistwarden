/**
 * What a spell in the Spell Library may be: as an administrator or a GM
 * writes one, as the SRD seed stores one, and as a campaign archive carries
 * one. Its area takes the AoE tool's shapes and limits (areaLimits.ts), so
 * any spell's area can be placed on a map as it is.
 */

import { z } from 'zod';
import { GameSystemSchema } from './gameSystem';
import { AREA_ELEMENTS, AREA_LIMITS, AREA_SHAPES } from './areaLimits';
import { AREA_ELEMENT_REFUSAL, AREA_SHAPE_REFUSAL, AREA_SIZE_REFUSAL, AREA_WIDTH_REFUSAL, AREA_WIDTH_ON_SHAPE_REFUSAL } from './areas';

export const SPELL_LIMITS = {
  maxNameLength: 100,
  /** School, casting time, range, duration. */
  maxShortLength: 300,
  /** With the material, which in the SRD runs to over 300 characters (Clone). */
  maxComponentsLength: 1000,
  /** The SRD's longest description is under 7,000 characters. */
  maxDescriptionLength: 20_000,
  /** The most class lists one spell is on. */
  maxClasses: 20,
  /** The most darts or rays a spell's text gives, at its level or per slot level above it. */
  maxProjectiles: 20,
} as const;

export const SpellAreaSchema = z
  .object({
    shape: z.enum(AREA_SHAPES, { error: AREA_SHAPE_REFUSAL }),
    sizeFt: z.number({ error: AREA_SIZE_REFUSAL }).int({ error: AREA_SIZE_REFUSAL })
      .min(AREA_LIMITS.minSizeFt, { error: AREA_SIZE_REFUSAL }).max(AREA_LIMITS.maxSizeFt, { error: AREA_SIZE_REFUSAL }),
    widthFt: z.number({ error: AREA_WIDTH_REFUSAL }).int({ error: AREA_WIDTH_REFUSAL })
      .min(AREA_LIMITS.minWidthFt, { error: AREA_WIDTH_REFUSAL }).max(AREA_LIMITS.maxWidthFt, { error: AREA_WIDTH_REFUSAL })
      .optional(),
  }, { error: "A spell's area is a shape and a size in feet, or none" })
  .refine((a) => a.shape === 'line' || a.widthFt === undefined, { error: AREA_WIDTH_ON_SHAPE_REFUSAL });

/** The saving throws and spell attacks a spell's mechanics name (services/spellMechanics.ts). */
export const SAVE_ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;
export const ATTACK_TYPES = ['melee', 'ranged'] as const;
/** What a successful saving throw leaves of a spell's damage: half of it, or none. */
export const SAVE_EFFECTS = ['half', 'none'] as const;
/** What a missed spell attack still deals: half of the damage on a hit (Acid Arrow), or none. */
export const MISS_EFFECTS = ['half', 'none'] as const;

const short = (what: string, max: number = SPELL_LIMITS.maxShortLength) =>
  z.string({ error: `A spell's ${what} is text` }).trim()
    .max(max, { error: `A spell's ${what} is at most ${max} characters` })
    .transform((s) => (s === '' ? null : s)).nullable().optional();

/** A small whole number of darts or rays, or null. */
const count = (what: string) => z.number({ error: `A spell's ${what} is a whole number` }).int({ error: `A spell's ${what} is a whole number` })
  .min(1, { error: `A spell's ${what} is at least 1` }).max(SPELL_LIMITS.maxProjectiles, { error: `A spell's ${what} is at most ${SPELL_LIMITS.maxProjectiles}` }).nullable().optional();

/** A class whose spell list has the spell: "Wizard". Listed once each, whatever the case. */
const spellClasses = z.array(
  z.string({ error: "A spell's classes are class names" }).trim().min(1, { error: "A spell's class name is not empty" }).max(40, { error: "A spell's class name is at most 40 characters" }),
  { error: "A spell's classes are a list of class names" },
).max(SPELL_LIMITS.maxClasses, { error: `A spell is on at most ${SPELL_LIMITS.maxClasses} class lists` })
  .transform((names) => names.filter((n, i) => names.findIndex((m) => m.toLowerCase() === n.toLowerCase()) === i));

const spellFields = {
  gameSystem: GameSystemSchema.nullable().optional(),
  level: z.number({ error: "A spell's level is a whole number from 0 (a cantrip) to 9" }).int().min(0).max(9),
  school: short('school'),
  castingTime: short('casting time'),
  range: short('range'),
  components: short('components', SPELL_LIMITS.maxComponentsLength),
  duration: short('duration'),
  concentration: z.boolean().optional(),
  ritual: z.boolean().optional(),
  description: z.string().max(SPELL_LIMITS.maxDescriptionLength, {
    error: `A spell's description is at most ${SPELL_LIMITS.maxDescriptionLength.toLocaleString('en-US')} characters`,
  }).optional(),
  area: SpellAreaSchema.nullable().optional(),
  element: z.enum(AREA_ELEMENTS, { error: AREA_ELEMENT_REFUSAL }).optional(),
  // Mistwarden (2026-12-11): mechanics read from the description when left out
  // (services/spellMechanics.ts). castingTimeKind is not taken: it follows castingTime.
  damage: short('damage'),
  saveAbility: z.enum(SAVE_ABILITIES, { error: `A spell's saving throw is one of ${SAVE_ABILITIES.join(', ')}` }).nullable().optional(),
  attackType: z.enum(ATTACK_TYPES, { error: "A spell's attack is melee or ranged" }).nullable().optional(),
  higherLevel: short('higher-level dice'),
  // Mistwarden (2026-12-14): the hit points a healing spell gives back ("1d8+mod", "4d8+15", "70"), read from the description when left out.
  healing: short('healing'),
  // Mistwarden (2026-12-18): projectiles and their step per slot level, damage at the end of the target's next turn,
  // what a miss and a successful save leave of the damage, a hit point pool; read from the description when left out.
  projectiles: count('projectiles'),
  projectilesPerSlot: count('projectiles per slot level'),
  delayedDamage: short('delayed damage'),
  missEffect: z.enum(MISS_EFFECTS, { error: `What a spell's miss deals is one of ${MISS_EFFECTS.join(', ')}` }).nullable().optional(),
  hpPool: short('hit point pool'),
  // Mistwarden (2026-12-25): what casting rolls of several damage entries, and which of them grow (frontend utils/spellDice.ts).
  noCastDamage: z.boolean({ error: "A spell's noCastDamage is true or false" }).nullable().optional(),
  damageAddsUp: z.boolean({ error: "A spell's damageAddsUp is true or false" }).nullable().optional(),
  scaledDamage: short('grown damage entries'),
  saveEffect: z.enum(SAVE_EFFECTS, { error: `What a spell's successful save leaves is one of ${SAVE_EFFECTS.join(', ')}` }).nullable().optional(),
  // Mistwarden (2026-12-13): the class spell lists the spell is on (the SRD seed and a Markdown import's Classes field), for a picker's class filter.
  classes: spellClasses.optional(),
};

const name = z.string({ error: 'A spell needs a name' }).trim()
  .min(1, { error: 'A spell needs a name' })
  .max(SPELL_LIMITS.maxNameLength, { error: `A spell's name is at most ${SPELL_LIMITS.maxNameLength} characters` });

export const CreateSpellSchema = z.object({ name, ...spellFields, level: spellFields.level.default(0) }, { error: 'Invalid spell' });
export const UpdateSpellSchema = z.object({ name, ...spellFields }, { error: 'Invalid spell' }).partial();

export type CreateSpell = z.infer<typeof CreateSpellSchema>;
export type SpellAreaData = z.infer<typeof SpellAreaSchema>;
