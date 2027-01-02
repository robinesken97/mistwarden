// Added for Mistwarden on 2026-12-18 (C4).
/**
 * The payloads of the item-use events (services/itemUse.ts): a shot's
 * ammunition, the ammunition recovered after a battle, a spell cast from a
 * wand or staff, a Spell Scroll read, adventuring gear used. Every place is an index into the
 * character's inventory, checked against the row's name where the client
 * sends one, so a list changed in between is refused, not misread.
 */

import { z } from 'zod';
import { TypedRollSchema } from './typedRoll';

const id = z.string().min(1).max(100);
const place = z.number().int().min(0).max(10000);
const name = z.string().trim().min(1).max(200);

/** `item.ammo.spend`: one attack with the weapon at `weaponIndex`, or of the sheet's attack `attack`, fires a piece of `ammoIndex` (else the server picks); `spend: false` keeps it in suggest mode; `offerId` is the `id` of the `ammo.offer` taken, which gives one piece. */
export const AmmoSpendSchema = z.object({
  characterId: id,
  weaponIndex: place.optional(),
  attack: name.optional(),
  weaponName: name.optional(),
  ammoIndex: place.optional(),
  spend: z.boolean().optional(),
  offerId: id.optional(),
}).strict().refine((d) => (d.weaponIndex === undefined) !== (d.attack === undefined), { error: 'Name the weapon or the attack' });
export type AmmoSpend = z.infer<typeof AmmoSpendSchema>;

/** `item.ammo.recover`: the minute's search after the battle. */
export const AmmoRecoverSchema = z.object({ characterId: id }).strict();
export type AmmoRecover = z.infer<typeof AmmoRecoverSchema>;

/** `item.charges.cast`: cast `spell` from the item at `itemIndex` for `charges` (its cost where unset); `spend: false` keeps them in suggest mode. */
export const ChargesCastSchema = z.object({
  characterId: id,
  itemIndex: place,
  itemName: name.optional(),
  spell: name,
  charges: z.number().int().min(0).max(100).optional(),
  spend: z.boolean().optional(),
}).strict();
export type ChargesCast = z.infer<typeof ChargesCastSchema>;

/**
 * `item.scroll.read`: read the Spell Scroll at `itemIndex`. Where the spell is above what the reader can cast, the server
 * rolls the ability check (d20 + the spellcasting ability modifier) in `mode`; `onClassList` is the GM's word where the
 * library does not say which lists hold the spell. `roll` files the check's roll; without it the server's own rule decides.
 * `typed`: the check as the reader rolled it with real dice, in place of the server's d20; left unused where no check is needed.
 * `byHand`: the reader rolls real dice, so where a check is needed and none is typed nothing is rolled and the scroll stays:
 * the answer is outcome 'check' with its DC.
 */
export const ScrollReadSchema = z.object({
  characterId: id,
  itemIndex: place,
  itemName: name.optional(),
  mode: z.enum(['normal', 'advantage', 'disadvantage']).optional(),
  onClassList: z.boolean().optional(),
  typed: TypedRollSchema.optional(),
  byHand: z.boolean().optional(),
  // Only how it would be read: nothing is rolled and nothing used up.
  look: z.boolean().optional(),
  // How the page files its rolls (name shown, token, secret), as `character.hitdice.spend` carries it: the check is logged so.
  roll: z.object({ characterName: name.optional(), tokenId: id.optional(), mapId: id.optional(), secret: z.boolean().optional() }).strict().optional(),
}).strict();
export type ScrollRead = z.infer<typeof ScrollReadSchema>;

/**
 * `item.use`: use the healer's kit, the antitoxin, the injury poison or the Manual or Tome at `itemIndex`, on the creature of `targetTokenId` (the character
 * itself where unset); `spend: false` keeps the piece in suggest mode. A poison names the `weapon` or the ammunition of the
 * same inventory it coats, by its name; a hooded lantern, a torch, a candle or a lamp names its `light` (`hooded` is the lantern's alone); `typed` is a healing potion's total thrown by hand; `slot` 'bonus' takes the bonus action for it where a feature lets (Fast Hands). `requestId`: the client's own id of this use; sent again with it, nothing is spent twice.
 * With `light` `out` the row may be left out (`itemIndex`): whatever light the character's gear set is put out.
 */
export const ItemUseSchema = z.object({
  characterId: id,
  itemIndex: place.optional(),
  itemName: name.optional(),
  targetTokenId: id.optional(),
  weapon: name.optional(),
  slot: z.enum(['action', 'bonus']).optional(),
  // The weapon at `itemIndex` is reloaded, or sprays fire at `targetTokenId` (the house rule `firearms`).
  fire: z.enum(['reload', 'spray']).optional(),
  // A hooded lantern, a torch, a candle, a lamp: how it is left.
  light: z.enum(['lit', 'hooded', 'out']).optional(),
  // A healing potion's total, rolled with real dice.
  typed: TypedRollSchema.optional(),
  spend: z.boolean().optional(),
  requestId: id.optional(),
}).strict().refine((d) => d.itemIndex !== undefined || d.light === 'out', { error: 'Name the item by its place in the inventory' });
export type ItemUseRequest = z.infer<typeof ItemUseSchema>;
/** The same, its row named. */
export type ItemUse = ItemUseRequest & { itemIndex: number };

/** `item.drunk`: the character has drunk the potion `itemName`, which its sheet took off already. For the table rule `potionMixing` alone. */
export const ItemDrunkSchema = z.object({ characterId: id, itemName: name }).strict();
export type ItemDrunk = z.infer<typeof ItemDrunkSchema>;

/** `item.burning`: how long the character's lights still burn. Changes nothing. */
export const ItemBurningSchema = z.object({ characterId: id }).strict();
