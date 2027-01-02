// Added for Mistwarden on 2026-12-26.
/** What the DM gives to characters at once (services/loot.ts). */

import { z } from 'zod';
import { GiveItemSchema, MAX_GIVE_QUANTITY } from './items';
import { MAX_COIN_FACTOR, MAX_PART_NAME, MAX_ROW_BOUND, MAX_ROW_PARTS } from './randomTables';

export const MAX_LOOT_CHARACTERS = 20;
export const MAX_LOOT_ITEMS = 100;
/** As much of one coin as a rolled result can hold (services/randomTables.ts: 100 rolls on tables). */
const MAX_COINS = MAX_ROW_BOUND * MAX_COIN_FACTOR * MAX_ROW_PARTS * 100;

const id = z.string().min(1).max(100);
const coins = z.int({ error: 'Coins are whole numbers' }).min(0, { error: 'Coins are 0 or more' }).max(MAX_COINS, { error: 'Too many coins at once' }).optional();
const freeItem = z.object({
  name: z.string().trim().min(1).max(MAX_PART_NAME),
  quantity: z.int().min(1).max(MAX_GIVE_QUANTITY).default(1),
  /** In gold pieces. */
  value: z.number().min(0).max(1_000_000_000).optional(),
}).strict();

export const GiveLootSchema = z.object({
  requestId: id,
  gives: z.array(z.object({
    characterId: id,
    coins: z.object({ cp: coins, sp: coins, ep: coins, gp: coins, pp: coins }).strict().optional(),
    items: z.array(z.union([GiveItemSchema.strict(), freeItem], { error: 'An item is { itemId, quantity?, bonus?, baseItemId? } or { name, quantity?, value? }' }))
      .max(MAX_LOOT_ITEMS, { error: `At most ${MAX_LOOT_ITEMS} items for one character` }).optional(),
  }).strict().refine((g) => (g.items?.length ?? 0) > 0 || Object.values(g.coins ?? {}).some((n) => (n ?? 0) > 0), { error: 'Give each character coins or an item' }))
    .min(1, { error: 'Name at least one character' }).max(MAX_LOOT_CHARACTERS, { error: `At most ${MAX_LOOT_CHARACTERS} characters at once` })
    .refine((gives) => new Set(gives.map((g) => g.characterId)).size === gives.length, { error: 'Name each character once' }),
}).strict();
export type GiveLoot = z.infer<typeof GiveLootSchema>;

/** A hoard to roll (services/hoards.ts): a challenge rating as a stat block writes it, "1/4" or 7. */
export const RollHoardSchema = z.object({
  challengeRating: z.union([z.number().min(0).max(30), z.enum(['1/8', '1/4', '1/2']).transform((cr) => 1 / Number(cr.slice(2))), z.string().regex(/^(?:[12]?\d|30)$/).transform(Number)], { error: 'challengeRating is 0 to 30, or 1/8, 1/4 or 1/2' }),
}, { error: 'Name a challenge rating' }).strict();
