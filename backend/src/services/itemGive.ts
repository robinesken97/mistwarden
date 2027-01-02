/**
 * A campaign's GM gives a character an item from the Item Library: a new
 * inventory row copied from the item (its fields; the description stays in
 * the library and is read from there), or more of one the character holds
 * already, by the same root link (itemLinks.ts) and name. Read and written under the
 * character's row lock, as hit points are, so a save landing meanwhile is
 * neither lost nor undoes this; the write moves updatedAt, so an editor open
 * on the sheet gets its 409 and loads the new version.
 *
 * Mistwarden (2026-12-14): a magic variant of a base item
 * (utils/rules/effects/itemVariants.ts). `bonus` on a base armor, shield,
 * weapon or ammunition row gives "+N <Base>": the base's fields, its
 * `armor.bonus` (a weapon's bonus is the "+N" of its name, weaponBonus), and
 * the rarity and price the campaign library's family row ("Armor, +1, +2, or
 * +3") names for that bonus. A family row itself is given only with
 * `baseItemId` and `bonus`; a base-dependent entry (Adamantine Armor) takes
 * `baseItemId` alone. The variant links to its base (or to the entry it
 * stands on its base) and carries `libraryBonus` / `libraryBaseItemId`, so
 * giving it again adds to the same row and never to the plain item's.
 *
 * The library item's own effects go onto the row; one without any gets those of the instance's mapping for its name (FeatureMapping, kind `item`).
 *
 * An item given unidentified: itemSecrets.ts. With a curse: itemCurses.ts. An SRD item that is cursed is given only so.
 */

import type { ItemTemplate, Prisma } from '@prisma/client';
import type { LibraryItem } from './itemLinks';
import { z } from 'zod';
import { prisma } from '../config/database';
import { validateCharacterData } from '../validators/game-systems';
import { issueMessages } from '../validators/issueMessages';
import { sheetAsRead } from '../legacy/sheetConversion';
import { migrateLegacySheetFields } from '../utils/sheetFieldMigrations';
import { ownerStillIn } from '../utils/characterCampaign';
import { holdCharacter } from '../utils/memberCharacters';
import { toJson } from '../utils/prisma-json';
import { hiddenSheetConditions, sheetWithHiddenConditions } from '../utils/sheetConditions';
import { armorOf, itemRowData } from '../utils/rules/fifthEdition';
import { inPieces } from '../utils/rules/gearRules';
import { itemStructureOf } from '../utils/rules/effects/itemFields';
import {
  baseFits, dependentName, familyOfBase, familyRarity, isBaseDependent, itemFamilyOf, variantName, type ItemFamily,
} from '../utils/rules/effects/itemVariants';
import { chargedItemFields } from '../utils/rules/effects/chargedItems';
import { withItemEffects } from '../utils/rules/effects/resync';
import { EFFECTS_PER_SOURCE_MAX, readEffects } from '../utils/rules/effects/model';
import { mappingRows } from './featureMappings';
import { gmItem, ITEM_NOT_FOUND } from './itemLibrary';
import { campaignItems, linkItemSpells } from './itemLinks';
import { srdCurse } from './srdCurses';
import { withStoredForm } from './storedForm';
import { GiveItemSchema, MAX_GIVE_QUANTITY } from '../validators/items';

export const FAMILY_NEEDS_BASE = 'A family entry is given on a base item: send baseItemId and a bonus of 1, 2 or 3';
export const NO_BONUS_HERE = 'Only an armor, shield, weapon or ammunition item takes a bonus';
export const NO_BASE_HERE = 'baseItemId is for a family entry or a base-dependent entry (Adamantine Armor) only';
export const DEPENDENT_NO_BONUS = 'A base-dependent entry takes a baseItemId, and no bonus';
export const BASE_DOES_NOT_FIT = 'The base item does not fit the entry';

const RARITIES = new Set(['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact']);
const rarityOf = (text: string | null | undefined) => (text && RARITIES.has(text.trim().toLowerCase()) ? text.trim().toLowerCase() : null);

const EQUIPPABLE = new Set(['weapon', 'armor', 'shield']);

/** "1d8 slashing; Versatile (1d10)", "AC 11 + Dex modifier": what the sheet row shows without the library. */
export function summary(item: Pick<ItemTemplate, 'kind' | 'damage' | 'properties' | 'armorClass'>): string {
  // A weapon's damage and properties, an armor's or shield's AC: an item whose type changed keeps the other kind's text unseen.
  const weapon = item.kind === 'weapon';
  return [
    weapon && item.damage,
    weapon && item.properties.length ? item.properties.join(', ') : null,
    (item.kind === 'armor' || item.kind === 'shield') && item.armorClass ? `AC ${item.armorClass}` : null,
  ].filter(Boolean).join('; ');
}

/** The effects of the library's items together, for the row given of them: a magic variant does what its base and its entry do. */
const effectsOf = (...items: Array<Pick<ItemTemplate, 'effects'> | null>) => {
  const effects = items.flatMap((item) => readEffects(item?.effects) ?? []).slice(0, EFFECTS_PER_SOURCE_MAX);
  return effects.length > 0 ? { effects, libraryEffects: true } : {};
};

/** The sheet's new inventory row, copied from the row applied, linked to the root; ammunition sold by the bundle by the piece (gearRules.ts inPieces). */
export function inventoryRowFrom(sold: LibraryItem, quantity: number) {
  const { item, pieces } = inPieces(sold);
  const notes = summary(item);
  const armor = armorOf(item);
  return {
    name: item.name,
    quantity: quantity * pieces,
    ...(item.weightLb !== null && { weight: item.weightLb }),
    // The sheet's value is in gold pieces, the library's cost in copper.
    ...(item.costCp !== null && { value: item.costCp / 100 }),
    ...(notes && { notes }),
    equippable: EQUIPPABLE.has(item.kind),
    equipped: false,
    requiresAttunement: item.requiresAttunement,
    attuned: false,
    ...(armor && { armor }),
    ...itemRowData(item),
    // An SRD wand or staff: its charges and the roll each charge spent grows (effects/chargedItems.ts); the library keeps no charges.
    ...chargedItemFields({ name: item.name }),
    ...(rarityOf(item.rarity) && { rarity: rarityOf(item.rarity) }),
    ...effectsOf(item),
    libraryItemId: item.baseItemId ?? item.id,
    libraryAppliedId: item.id,
    librarySyncedAt: item.updatedAt.toISOString(),
  };
}

/**
 * The row of a base item's "+N" variant: the base's fields, named "+N
 * <Base>", its armor's bonus, and the rarity and price of the family row
 * (null: none found, and the row has neither; the plain item's price is no
 * price for the magic one).
 */
export function variantRowFrom(base: LibraryItem, bonus: 1 | 2 | 3, family: LibraryItem | null, quantity: number) {
  const { value: _plainPrice, rarity: _plainRarity, ...row } = inventoryRowFrom(base, quantity) as ReturnType<typeof inventoryRowFrom> & { value?: number; rarity?: string };
  const rarity = family ? familyRarity(family, bonus) : null;
  return {
    ...row,
    name: variantName(row.name, bonus),
    ...(row.armor ? { armor: { ...row.armor, bonus } } : { bonus }),
    // The price is for what the base is sold by: a bundle of ammunition, not each piece.
    ...(family?.costCp != null && { value: family.costCp / 100 / inPieces(base).pieces }),
    ...(rarity && { rarity }),
    requiresAttunement: family?.requiresAttunement ?? false,
    ...effectsOf(base, family),
    libraryBonus: bonus,
  };
}

/** The row of a base-dependent entry on its base: the base's fields, the entry's name, rarity, attunement, price and link. */
export function dependentRowFrom(entry: LibraryItem, plain: LibraryItem, quantity: number) {
  // One Arrow of Slaying is one arrow, not a bundle of them.
  const base = inPieces(plain).item;
  const { value: _plainPrice, rarity: _plainRarity, ...row } = inventoryRowFrom(base, quantity) as ReturnType<typeof inventoryRowFrom> & { value?: number; rarity?: string };
  const rarity = rarityOf(entry.rarity);
  // The entry's material on the base's armor (SRD 5.1): Adamantine Armor turns critical hits into normal hits, Mithral Armor
  // asks no Strength and gives no Stealth disadvantage. The entry's own material, or its name's on a row the backfill has not reached.
  const material = entry.material !== 'none' ? entry.material : itemStructureOf(entry).material;
  const { strengthReq: _s, stealthDisadvantage: _d, ...unburdened } = row.armor ?? {};
  const armor = row.armor && (material === 'adamantine' ? { ...row.armor, adamantine: true as const } : material === 'mithral' ? unburdened : row.armor);
  return {
    ...row,
    ...(armor && { armor }),
    name: dependentName(entry.name, base.name),
    ...(entry.costCp !== null && { value: entry.costCp / 100 }),
    ...(rarity && { rarity }),
    requiresAttunement: entry.requiresAttunement,
    ...effectsOf(base, entry),
    libraryItemId: entry.baseItemId ?? entry.id,
    libraryAppliedId: entry.id,
    librarySyncedAt: entry.updatedAt.toISOString(),
    libraryBaseItemId: base.baseItemId ?? base.id,
  };
}

/** The campaign library's family row for a family, as its GM sees it: the campaign's own first. Null for none. */
async function familyRow(campaignId: string, family: ItemFamily): Promise<LibraryItem | null> {
  const rows = (await campaignItems(campaignId, { userId: '', isGm: true })).filter((r) => itemFamilyOf(r.name) === family);
  const pick = rows.find((r) => r.campaignId !== null) ?? rows[0];
  return pick ? gmItem(campaignId, pick.id) : null;
}

export type Plan = { row: Record<string, unknown>; root: string; bonus: number; baseRoot: string | null };

/** What a give writes, or the refusal: a plain item, a base with a bonus, a family on a base, a base-dependent entry on a base. */
async function plan(campaignId: string, item: LibraryItem, quantity: number, bonus: 1 | 2 | 3 | undefined, baseItemId: string | undefined): Promise<Plan | ReturnType<typeof outcome>> {
  const family = itemFamilyOf(item.name);
  const dependent = isBaseDependent(item);
  if (!family && !dependent && baseItemId) return outcome(400, 'Validation Error', NO_BASE_HERE);
  if (family && (!baseItemId || !bonus)) return outcome(400, 'Validation Error', FAMILY_NEEDS_BASE);
  if (dependent && bonus) return outcome(400, 'Validation Error', DEPENDENT_NO_BONUS);

  const base = baseItemId ? await gmItem(campaignId, baseItemId) : null;
  if (baseItemId && !base) return outcome(404, 'Not Found', 'Base item not found');
  if (family && base && bonus) {
    if (familyOfBase(base) !== family) return outcome(400, 'Validation Error', BASE_DOES_NOT_FIT);
    return { row: variantRowFrom(base, bonus, item, quantity), root: base.baseItemId ?? base.id, bonus, baseRoot: null };
  }
  if (dependent && base) {
    if (!baseFits(item, base)) return outcome(400, 'Validation Error', BASE_DOES_NOT_FIT);
    return { row: dependentRowFrom(item, base, quantity), root: item.baseItemId ?? item.id, bonus: 0, baseRoot: base.baseItemId ?? base.id };
  }
  if (bonus) {
    const of = familyOfBase(item);
    if (!of) return outcome(400, 'Validation Error', NO_BONUS_HERE);
    return { row: variantRowFrom(item, bonus, await familyRow(campaignId, of), quantity), root: item.baseItemId ?? item.id, bonus, baseRoot: null };
  }
  return { row: inventoryRowFrom(item, quantity), root: item.baseItemId ?? item.id, bonus: 0, baseRoot: null };
}

export const outcome = (status: number, error: string, message: string) => ({ status, body: { error, message } } as const);

/** An SRD item whose library text tells its curse, which the player whose sheet links to it may read. */
export const cursedAsIs = (name: string) => `${name} is cursed, and its library text says so to the player: give it with unidentified: { name }`;

export type Refusal = ReturnType<typeof outcome>;
export type InventoryRow = Record<string, unknown>;

/** Thrown inside changeInventory's transaction, so that nothing it wrote stays. */
export class Refused extends Error {
  constructor(readonly refusal: Refusal) { super(refusal.body.message); }
}

/** The refusal where a character is not this campaign's 5E character whose owner is a member of it; null where it is. */
export async function characterRefusal(campaignId: string, characterId: string): Promise<Refusal | null> {
  const character = await prisma.character.findUnique({ where: { id: characterId }, select: { campaignId: true, userId: true, gameSystem: true } });
  // A character of another campaign, or one whose owner left this one, answers as one that is not there.
  if (!character || character.campaignId !== campaignId || !(await ownerStillIn(character.userId, campaignId))) {
    return outcome(404, 'Not Found', 'Character not found');
  }
  return character.gameSystem === 'FIFTH_EDITION' ? null : outcome(400, 'Validation Error', 'Items can be given to a 5E character only');
}

/** A stored 5E sheet as it is read today, and its inventory as a list of its own. */
export function sheetInventory(data: Prisma.JsonValue): { sheet: Record<string, unknown>; inventory: InventoryRow[] } {
  const sheet = (migrateLegacySheetFields('FIFTH_EDITION', sheetAsRead('FIFTH_EDITION', data)) ?? {}) as Record<string, unknown>;
  return { sheet, inventory: Array.isArray(sheet.inventory) ? [...sheet.inventory] as InventoryRow[] : [] };
}

type Change<B extends object> = (inventory: InventoryRow[], tx: Prisma.TransactionClient, sheet: Record<string, unknown>) => Refusal | { body: B } | Promise<Refusal | { body: B }>;

/** changeInventory in the caller's transaction, for several sheets at once (services/loot.ts): a refusal is thrown as Refused, so that the whole transaction is undone. `change` may set fields of `sheet` too. */
export async function changeInventoryIn<B extends object>(tx: Prisma.TransactionClient, campaignId: string, characterId: string, change: Change<B>) {
  const held = await holdCharacter(tx, characterId);
  if (held?.campaignId !== campaignId) throw new Refused(outcome(404, 'Not Found', 'Character not found'));
  const fresh = await tx.character.findUniqueOrThrow({ where: { id: characterId }, select: { data: true } });
  const { sheet, inventory } = sheetInventory(fresh.data);
  const had = [...inventory];
  const done = await change(inventory, tx, sheet);
  if ('status' in done) throw new Refused(done);
  // Every caller is the campaign's DM.
  const linked = await linkItemSpells(campaignId, { userId: '', isGm: true }, had, inventory, tx);
  const checked = validateCharacterData('FIFTH_EDITION', { ...sheet, inventory: linked });
  if (!checked.success) throw new Refused(outcome(400, 'Validation Error', `The sheet cannot take the item: ${issueMessages(checked.errors)}`));
  const character = await tx.character.update({
    where: { id: characterId },
    // The schema keeps no copy of a form's creature, nor of which conditions only the DM sees: both stay as stored.
    data: { data: toJson(sheetWithHiddenConditions(withStoredForm(fresh.data, checked.data), hiddenSheetConditions(fresh.data))) },
    include: { campaign: { select: { id: true, name: true } } },
  });
  return { status: 200, body: done.body, character } as const;
}

/**
 * Change a character's inventory under its row lock: `change` edits the list in place and answers with the body, or with a
 * refusal, after which nothing is written, what it did in `tx` included. The character must still be this campaign's.
 */
export async function changeInventory<B extends object>(
  campaignId: string, characterId: string,
  change: Change<B>,
) {
  try {
    return await prisma.$transaction((tx) => changeInventoryIn(tx, campaignId, characterId, change));
  } catch (error) {
    if (error instanceof Refused) return error.refusal;
    throw error;
  }
}

/** The row a gift writes, from the library as the GM sees it, with the item's own name, or the refusal. */
export async function plannedGift(campaignId: string, { itemId, quantity, bonus, baseItemId }: z.infer<typeof GiveItemSchema>): Promise<(Plan & { itemName: string; calledName: string }) | Refusal> {
  const item = await gmItem(campaignId, itemId);
  if (!item) return outcome(404, 'Not Found', ITEM_NOT_FOUND);
  const planned = await plan(campaignId, item, quantity, bonus, baseItemId);
  if ('status' in planned) return planned;
  // A campaign's version of a cursed SRD item is one under any name. `itemName` finds its curse, `calledName` is what a refusal says.
  const base = item.baseItemId ? await prisma.itemTemplate.findUnique({ where: { id: item.baseItemId }, select: { name: true } }) : null;
  return { ...planned, row: withItemEffects(planned.row, await mappingRows()), calledName: item.name, itemName: base && srdCurse(base.name) ? base.name : item.name };
}

/** Put a planned gift into an inventory: more of the row that holds it already, or a new row. */
export function addPlanned(inventory: InventoryRow[], planned: Plan): Refusal | { body: { message: string; added: boolean; quantity: unknown } } {
  // The same item is the same root, bonus and base: "+2 Chain Mail" never adds to a plain Chain Mail row. And the same
  // name: a row called otherwise may be an item its player does not know yet (services/itemSecrets.ts), or one they
  // renamed, and either way a second row says nothing about the first.
  // Nor to one that shows a curse: more of the item is not cursed. Nor to a scroll with a spell picked: another holds another.
  const at = inventory.findIndex((row) => row?.libraryItemId === planned.root && !row.curse && !row.scroll
    && row.name === planned.row.name
    && (Number(row.libraryBonus) || 0) === planned.bonus
    && ((row.libraryBaseItemId as string | undefined) ?? null) === planned.baseRoot);
  const total = (at >= 0 ? Number(inventory[at].quantity) || 0 : 0) + Number(planned.row.quantity);
  if (total > MAX_GIVE_QUANTITY) return outcome(400, 'Validation Error', `A row holds at most ${MAX_GIVE_QUANTITY.toLocaleString('en-US')} of an item`);
  if (at >= 0) {
    inventory[at] = { ...inventory[at], quantity: total };
  } else {
    inventory.push(planned.row);
  }
  return { body: { message: 'Item given', added: at < 0, quantity: inventory[at < 0 ? inventory.length - 1 : at].quantity } };
}

export async function giveItem(campaignId: string, characterId: string, input: unknown) {
  const parsed = GiveItemSchema.safeParse(input);
  if (!parsed.success) return outcome(400, 'Validation Error', issueMessages(parsed.error));
  const refusal = await characterRefusal(campaignId, characterId);
  if (refusal) return refusal;
  const planned = await plannedGift(campaignId, parsed.data);
  if ('status' in planned) return planned;
  if (srdCurse(planned.itemName)) return outcome(400, 'Validation Error', cursedAsIs(planned.calledName));

  return changeInventory(campaignId, characterId, (inventory) => addPlanned(inventory, planned));
}
