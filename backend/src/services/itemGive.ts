/**
 * A campaign's GM gives a character an item from the Item Library: a new
 * inventory row copied from the item (its fields; the description stays in
 * the library and is read from there), or more of one the character holds
 * already, by the same root link (itemLinks.ts). Read and written under the
 * character's row lock, as hit points are, so a save landing meanwhile is
 * neither lost nor undoes this; the write moves updatedAt, so an editor open
 * on the sheet gets its 409 and loads the new version.
 */

import type { ItemTemplate } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/database';
import { validateCharacterData } from '../validators/game-systems';
import { issueMessages } from '../validators/issueMessages';
import { sheetAsRead } from '../legacy/sheetConversion';
import { migrateLegacySheetFields } from '../utils/sheetFieldMigrations';
import { ownerStillIn } from '../utils/characterCampaign';
import { toJson } from '../utils/prisma-json';
import { armorOf } from '../utils/rules/fifthEdition';
import { gmItem, ITEM_NOT_FOUND } from './itemLibrary';

/** The most one gift adds, and the most a row it adds to may hold. */
export const MAX_GIVE_QUANTITY = 10_000;

const GiveItemSchema = z.object({
  itemId: z.uuid({ error: 'itemId is an item id' }),
  quantity: z.number().int().min(1).max(MAX_GIVE_QUANTITY).default(1),
}, { error: 'Give an itemId and a quantity' });

const EQUIPPABLE = new Set(['weapon', 'armor', 'shield']);

/** "1d8 slashing; Versatile (1d10)", "AC 11 + Dex modifier": what the sheet row shows without the library. */
function summary(item: ItemTemplate): string {
  return [
    item.damage,
    item.properties.length ? item.properties.join(', ') : null,
    item.armorClass ? `AC ${item.armorClass}` : null,
  ].filter(Boolean).join('; ');
}

/** The sheet's new inventory row, copied from the row applied, linked to the root. */
export function inventoryRowFrom(item: ItemTemplate, quantity: number) {
  const notes = summary(item);
  const armor = armorOf(item);
  return {
    name: item.name,
    quantity,
    ...(item.weightLb !== null && { weight: item.weightLb }),
    // The sheet's value is in gold pieces, the library's cost in copper.
    ...(item.costCp !== null && { value: item.costCp / 100 }),
    ...(notes && { notes }),
    equippable: EQUIPPABLE.has(item.kind),
    equipped: false,
    requiresAttunement: item.requiresAttunement,
    attuned: false,
    ...(armor && { armor }),
    libraryItemId: item.baseItemId ?? item.id,
    libraryAppliedId: item.id,
    librarySyncedAt: item.updatedAt.toISOString(),
  };
}

const outcome = (status: number, error: string, message: string) => ({ status, body: { error, message } } as const);

export async function giveItem(campaignId: string, characterId: string, input: unknown) {
  const parsed = GiveItemSchema.safeParse(input);
  if (!parsed.success) return outcome(400, 'Validation Error', issueMessages(parsed.error));
  const { itemId, quantity } = parsed.data;

  const character = await prisma.character.findUnique({ where: { id: characterId }, select: { campaignId: true, userId: true, gameSystem: true } });
  // A character of another campaign, or one whose owner left this one, answers as one that is not there.
  if (!character || character.campaignId !== campaignId || !(await ownerStillIn(character.userId, campaignId))) {
    return outcome(404, 'Not Found', 'Character not found');
  }
  if (character.gameSystem !== 'FIFTH_EDITION') return outcome(400, 'Validation Error', 'Items can be given to a 5E character only');
  const item = await gmItem(campaignId, itemId);
  if (!item) return outcome(404, 'Not Found', ITEM_NOT_FOUND);

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUniqueOrThrow({ where: { id: characterId }, select: { data: true } });
    const sheet = migrateLegacySheetFields('FIFTH_EDITION', sheetAsRead('FIFTH_EDITION', fresh.data)) as Record<string, unknown> | null;
    const inventory = Array.isArray(sheet?.inventory) ? [...sheet.inventory] as Array<Record<string, unknown>> : [];
    const root = item.baseItemId ?? item.id;
    const at = inventory.findIndex((row) => row?.libraryItemId === root);
    if (at >= 0) {
      const total = (Number(inventory[at].quantity) || 0) + quantity;
      if (total > MAX_GIVE_QUANTITY) return outcome(400, 'Validation Error', `A row holds at most ${MAX_GIVE_QUANTITY.toLocaleString('en-US')} of an item`);
      inventory[at] = { ...inventory[at], quantity: total };
    } else {
      inventory.push(inventoryRowFrom(item, quantity));
    }
    const checked = validateCharacterData('FIFTH_EDITION', { ...(sheet ?? {}), inventory });
    if (!checked.success) {
      return outcome(400, 'Validation Error', `The sheet cannot take the item: ${issueMessages(checked.errors)}`);
    }
    const updated = await tx.character.update({
      where: { id: characterId },
      data: { data: toJson(checked.data) },
      include: { campaign: { select: { id: true, name: true } } },
    });
    return { status: 200, body: { message: 'Item given', added: at < 0, quantity: inventory[at < 0 ? inventory.length - 1 : at].quantity }, character: updated } as const;
  });
}
