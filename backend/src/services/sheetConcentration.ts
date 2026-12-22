// Added for Mistwarden on 2026-12-18.
/**
 * End a 5E sheet's concentration, as a failed concentration save does: the
 * effects it held, on every character and token, end in the same transaction
 * as the sheet's own change, then the effects are sent and their conditions
 * cleared. The caller sends the sheet (emitCharacterUpdated), which also ends
 * the map areas the concentration held (services/areaConcentration.ts).
 */

import type { Character } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { withoutConcentration } from '../utils/concentrationSaves';
import { getSocketInstance } from '../websocket/utils';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { endConcentration, resendEffects } from './effects';

/**
 * Ends the character's concentration while `holds` says its sheet, read under
 * the row's lock, still concentrates on what the caller means. Returns the row
 * as it now stands and whether it ended.
 */
export async function endSheetConcentration(campaignId: string, characterId: string, holds: (sheet: unknown) => boolean): Promise<{ character: Character; ended: boolean }> {
  let effectsEnded = 0;
  let ended = false;
  const rows: EndedRow[] = [];
  const character = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const fresh = await tx.character.findUniqueOrThrow({ where: { id: characterId } });
    if (!holds(fresh.data)) return fresh;
    effectsEnded = await endConcentration(campaignId, characterId, tx, rows);
    ended = true;
    return tx.character.update({ where: { id: characterId }, data: { data: toJson(withoutConcentration(fresh.data)) } });
  });
  if (effectsEnded > 0) await resendEffects(campaignId, getSocketInstance());
  await clearEffectConditions(rows, { concentration: false });
  return { character, ended };
}
