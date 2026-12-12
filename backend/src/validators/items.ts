/**
 * What an item in the Item Library may be: as an administrator or a GM
 * writes one, as the Markdown import stores one, and as a campaign archive
 * carries one. A magic item is one with a rarity; its kind is what it is
 * made as (a ring, a weapon, a wondrous item).
 */

import { z } from 'zod';
import { GameSystemSchema } from './gameSystem';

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
  maxDescriptionLength: 20_000,
} as const;

const short = (what: string) =>
  z.string({ error: `An item's ${what} is text` }).trim()
    .max(ITEM_LIMITS.maxShortLength, { error: `An item's ${what} is at most ${ITEM_LIMITS.maxShortLength} characters` })
    .transform((s) => (s === '' ? null : s)).nullable().optional();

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
};

const name = z.string({ error: 'An item needs a name' }).trim()
  .min(1, { error: 'An item needs a name' })
  .max(ITEM_LIMITS.maxNameLength, { error: `An item's name is at most ${ITEM_LIMITS.maxNameLength} characters` });

export const CreateItemSchema = z.object({ name, ...itemFields, kind: itemFields.kind.default('gear') }, { error: 'Invalid item' });
export const UpdateItemSchema = z.object({ name, ...itemFields }, { error: 'Invalid item' }).partial();

export type CreateItem = z.infer<typeof CreateItemSchema>;
