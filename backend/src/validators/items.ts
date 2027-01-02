/**
 * What an item in the Item Library may be: as an administrator or a GM
 * writes one, as the Markdown import stores one, and as a campaign archive
 * carries one. A magic item is one with a rarity; its kind is what it is
 * made as (a ring, a weapon, a wondrous item).
 */

import { z } from 'zod';
import { GameSystemSchema } from './gameSystem';
import { DAMAGE_TYPES } from '../utils/rules/effects/model';
import { featureEffectFields } from './effects';
import { ARMOR_CATEGORIES, DAMAGE_DICE, ITEM_MATERIALS, WEAPON_CATEGORIES, WEAPON_HANDS, WEAPON_RANGES } from '../utils/rules/effects/itemFields';

export const ITEM_KINDS = [
  'weapon', 'armor', 'shield', 'gear', 'tool', 'mount', 'vehicle', 'trade',
  'wondrous', 'potion', 'ring', 'rod', 'scroll', 'staff', 'wand',
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** "varies" stands for a type line naming several, or "rarity varies". */
export const ITEM_RARITIES = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact', 'varies'] as const;

export const ITEM_LIMITS = {
  maxNameLength: 100,
  /** Subtype, damage, armor class, attunement note. */
  maxShortLength: 300,
  maxProperties: 20,
  maxPropertyLength: 100,
  /** A few hundred thousand gold pieces and more: a galley is 30,000 gp. */
  maxCostCp: 1_000_000_000,
  maxWeightLb: 1_000_000,
  maxStrength: 30,
  /** A magic item's bonus, either way: the SRD's go to +3. */
  maxBonus: 5,
  /** A weapon's range in feet: a longbow's long range is 600. */
  maxRangeFt: 5000,
  /** Body armor's base AC; a shield's bonus at most maxShieldAc. */
  maxBaseAc: 30,
  maxShieldAc: 10,
  maxDescriptionLength: 20_000,
} as const;

const short = (what: string) =>
  z.string({ error: `An item's ${what} is text` }).trim()
    .max(ITEM_LIMITS.maxShortLength, { error: `An item's ${what} is at most ${ITEM_LIMITS.maxShortLength} characters` })
    .transform((s) => (s === '' ? null : s)).nullable().optional();

const feet = (what: string) =>
  z.number({ error: `A weapon's ${what} is a whole number of feet` }).int().min(0)
    .max(ITEM_LIMITS.maxRangeFt, { error: `A weapon's ${what} is at most ${ITEM_LIMITS.maxRangeFt} feet` }).nullable().optional();

const dice = (what: string) =>
  z.string({ error: `A weapon's ${what} is dice, as 1d8` }).trim().toLowerCase()
    .regex(DAMAGE_DICE, { error: `A weapon's ${what} is one die kind with a count (1d8, 2d6) or a flat number` }).nullable().optional();

const bonusRange = `An item's bonus is from -${ITEM_LIMITS.maxBonus} to +${ITEM_LIMITS.maxBonus}`;

const itemFields = {
  gameSystem: GameSystemSchema.nullable().optional(),
  kind: z.enum(ITEM_KINDS, { error: `An item's kind is one of ${ITEM_KINDS.join(', ')}` }),
  subtype: short('subtype'),
  rarity: z.enum(ITEM_RARITIES, { error: `An item's rarity is one of ${ITEM_RARITIES.join(', ')}, or none` }).nullable().optional(),
  requiresAttunement: z.boolean().optional(),
  attunementNote: short('attunement note'),
  costCp: z.number({ error: "An item's cost is a whole number of copper pieces" }).int().min(0).max(ITEM_LIMITS.maxCostCp).nullable().optional(),
  weightLb: z.number({ error: "An item's weight is a number of pounds" }).min(0).max(ITEM_LIMITS.maxWeightLb).nullable().optional(),
  damage: short('damage'),
  properties: z.array(z.string().trim().min(1).max(ITEM_LIMITS.maxPropertyLength))
    .max(ITEM_LIMITS.maxProperties, { error: `An item has at most ${ITEM_LIMITS.maxProperties} properties` }).optional(),
  armorClass: short('armor class'),
  strengthReq: z.number({ error: "An item's Strength requirement is a whole number" }).int().min(1).max(ITEM_LIMITS.maxStrength).nullable().optional(),
  bonus: z.number({ error: "An item's bonus is a whole number" }).int()
    .min(-ITEM_LIMITS.maxBonus, { error: bonusRange }).max(ITEM_LIMITS.maxBonus, { error: bonusRange }).nullable().optional(),
  stealthDisadvantage: z.boolean().optional(),
  description: z.string().max(ITEM_LIMITS.maxDescriptionLength, {
    error: `An item's description is at most ${ITEM_LIMITS.maxDescriptionLength.toLocaleString('en-US')} characters`,
  }).optional(),
  hidden: z.boolean().optional(),
  // What it does while in use, checked as a feature entry's and an inventory row's effects are; an empty list is none.
  effects: featureEffectFields.effects.nullable(),
  // The editor's structured fields (utils/rules/effects/itemFields.ts); the server writes the text fields above from them.
  material: z.enum(ITEM_MATERIALS, { error: `An item's material is one of ${ITEM_MATERIALS.join(', ')}` }).optional(),
  weaponCategory: z.enum(WEAPON_CATEGORIES, { error: "A weapon's category is simple or martial" }).nullable().optional(),
  weaponRange: z.enum(WEAPON_RANGES, { error: "A weapon's range is melee or ranged" }).nullable().optional(),
  rangeNormal: feet('normal range'),
  rangeLong: feet('long range'),
  damageDice: dice('damage'),
  damageType: z.enum(DAMAGE_TYPES, { error: `A damage type is one of ${DAMAGE_TYPES.join(', ')}` }).nullable().optional(),
  hands: z.enum(WEAPON_HANDS, { error: "A weapon's hands are one, two or versatile" }).nullable().optional(),
  versatileDie: dice('two-handed die'),
  armorCategory: z.enum(ARMOR_CATEGORIES, { error: "An armor's category is light, medium or heavy" }).nullable().optional(),
  baseAc: z.number({ error: "An armor's base AC is a whole number" }).int().min(0).max(ITEM_LIMITS.maxBaseAc, { error: `An armor's base AC is at most ${ITEM_LIMITS.maxBaseAc}` }).nullable().optional(),
  shieldAc: z.number({ error: "A shield's AC bonus is a whole number" }).int().min(0).max(ITEM_LIMITS.maxShieldAc, { error: `A shield's AC bonus is at most ${ITEM_LIMITS.maxShieldAc}` }).nullable().optional(),
};

const name = z.string({ error: 'An item needs a name' }).trim()
  .min(1, { error: 'An item needs a name' })
  .max(ITEM_LIMITS.maxNameLength, { error: `An item's name is at most ${ITEM_LIMITS.maxNameLength} characters` });

export const CreateItemSchema = z.object({ name, ...itemFields, kind: itemFields.kind.default('gear') }, { error: 'Invalid item' });
export const UpdateItemSchema = z.object({ name, ...itemFields }, { error: 'Invalid item' }).partial();

export type CreateItem = z.infer<typeof CreateItemSchema>;

/** The most one gift adds, and the most a row it adds to may hold. */
export const MAX_GIVE_QUANTITY = 10_000;

export const GiveItemSchema = z.object({
  itemId: z.uuid({ error: 'itemId is an item id' }),
  quantity: z.number().int().min(1).max(MAX_GIVE_QUANTITY).default(1),
  bonus: z.union([z.literal(1), z.literal(2), z.literal(3)], { error: 'bonus is 1, 2 or 3' }).optional(),
  baseItemId: z.uuid({ error: 'baseItemId is an item id' }).optional(),
}, { error: 'Give an itemId and a quantity' });
