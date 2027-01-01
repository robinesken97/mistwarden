// Added for Mistwarden on 2027-01-01.
/**
 * A fortune die spent on a death save (the campaign's `fortuneDice` rule): only the failed save the server has just
 * applied can be turned into a success. Damage at 0 hit points, a natural 1 (two failures), a death, and a failure that
 * stood on the sheet before are not turned. "Just applied" means the sheet has not been written since: the save's write
 * is remembered, in memory, and any later change to the sheet forgets it, as does a restart.
 */

import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { totalLevel } from '../utils/rules/fifthEdition';
import { sheetIsDead, type DeathSaves } from '../utils/rules/hitPoints';
import { tableRulesOf } from '../utils/rules/tableRules';
import { emitCharacterUpdated } from '../websocket/utils';
import { settleHitPoints } from './bindingConditions';
import { campaignSettings } from './turnEconomy';

/** By character: when the sheet was written by the failed save that can still be turned. */
const turnable = new Map<string, number>();

/** A death save was applied: `reason` is its outcome. Call once everything the save writes is written. */
export async function noteDeathSave(characterId: string, reason: string): Promise<void> {
  turnable.delete(characterId);
  if (reason !== 'failure') return;
  const row = await prisma.character.findUnique({ where: { id: characterId }, select: { updatedAt: true } });
  if (row) turnable.set(characterId, row.updatedAt.getTime());
}

export const NOT_TURNABLE = 'Only a failed death save just rolled can be turned';

export async function turnDeathSave(campaignId: string, characterId: string, userId: string): Promise<{ ok: true; left: number } | { ok: false; error: string }> {
  const refuse = (error: string) => ({ ok: false as const, error });
  if (!tableRulesOf((await campaignSettings(campaignId)).rules).fortuneDice) return refuse('This campaign has no fortune dice');
  const done = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id IN (${Prisma.join([characterId])}) FOR UPDATE`;
    const row = await tx.character.findUnique({ where: { id: characterId }, select: { data: true, updatedAt: true } });
    if (!row || turnable.get(characterId) !== row.updatedAt.getTime()) return refuse(NOT_TURNABLE);
    const sheet = row.data as Record<string, unknown> & { deathSaves?: DeathSaves; fortuneDice?: { level: number; left: number } };
    const saves = sheet.deathSaves;
    if (!saves?.failures || sheetIsDead(sheet)) return refuse(NOT_TURNABLE);
    // 5 plus half the level, new at each level (frontend utils/fortuneDice.ts).
    const level = totalLevel(sheet);
    const max = 5 + Math.floor(level / 2);
    const left = sheet.fortuneDice?.level === level ? Math.min(max, sheet.fortuneDice.left) : max;
    if (left < 1) return refuse('No fortune dice left');
    turnable.delete(characterId);
    const data = { ...sheet, fortuneDice: { level, left: left - 1 }, deathSaves: { successes: Math.min(3, saves.successes + 1), failures: saves.failures - 1 } };
    return { ok: true as const, left: left - 1, updated: await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } }) };
  });
  if (!done.ok) return done;
  await emitCharacterUpdated(campaignId, done.updated, { characterId, userId, tokensChanged: false });
  await settleHitPoints(campaignId, characterId);
  return { ok: true, left: done.left };
}
