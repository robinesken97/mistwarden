// Added for Mistwarden on 2026-12-25.
/**
 * "A creature's attunement to an item ends ... if the creature dies" (SRD 5.1, Magic Items, Attunement).
 *
 * Whatever wrote a sheet sends it (websocket/utils.ts onCharacterUpdated): a third failed death save, exhaustion 6, damage, a
 * save of the sheet. One that is dead then (utils/rules/hitPoints.ts sheetIsDead) is attuned to nothing any more, a cursed
 * item included; the curse stays with the item. The DM and the owner are told what ended, as a revival does not bring it
 * back: attuning again takes a short rest, or the DM's tick where the death was a slip.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { sheetIsDead } from '../utils/rules/hitPoints';
import type { Effect } from '../utils/rules/effects/model';
import { bestEffort, emitCharacterUpdated, getSocketInstance, onCharacterUpdated } from '../websocket/utils';
import { tell } from './effectClock';
import { sheetInventory } from './itemGive';

const attunedNames = (rows: ReadonlyArray<Record<string, unknown> | null>): string[] => rows.flatMap((row) => (row?.attuned === true ? [String(row.name)] : []));

/** End the attunements of a dead character. Nothing for one that is alive, or attuned to nothing. Never throws. */
export async function endAttunementOfDead(io: Server, campaignId: string, characterId: string): Promise<void> {
  await bestEffort('attunement.death', async () => {
    const done = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
      const fresh = await tx.character.findFirst({ where: { id: characterId, campaignId, gameSystem: 'FIFTH_EDITION' } });
      if (!fresh) return null;
      const { sheet, inventory } = sheetInventory(fresh.data);
      const names = attunedNames(inventory);
      if (names.length === 0 || !sheetIsDead(sheet)) return null;
      const data = { ...sheet, inventory: inventory.map((row) => (row?.attuned === true ? { ...row, attuned: false } : row)) };
      return { names, character: await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } }) };
    });
    if (!done) return;
    await emitCharacterUpdated(campaignId, done.character, { characterId, tokensChanged: false });
    const effect: Effect = { name: 'Attunement', source: { kind: 'manual', name: 'Attunement' }, modifiers: [] };
    const row = { id: 'sheet:Attunement', targetCharacterId: characterId, targetTokenId: null, sourceCharacterId: null, sourceTokenId: null, hidden: false };
    await tell(io, campaignId, row, effect, `${done.character.name} died: no longer attuned to ${done.names.join(', ')}`, done.character.userId);
  });
}

let unhook: (() => void) | null = null;

/** Once per process. */
export function registerAttunementHooks(): void {
  if (unhook) return;
  unhook = onCharacterUpdated(({ campaignId, characterId, gameSystem, data }) => {
    const { inventory } = (data ?? {}) as { inventory?: unknown };
    if (gameSystem !== 'FIFTH_EDITION' || !Array.isArray(inventory) || attunedNames(inventory).length === 0 || !sheetIsDead(data)) return;
    void endAttunementOfDead(getSocketInstance(), campaignId, characterId);
  });
}
