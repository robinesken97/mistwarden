// Added for Mistwarden on 2026-12-13.
/**
 * What follows the table's effects whenever they change (an apply, an
 * accept, an end, a round or a rest that runs one out, a creature that leaves):
 * called by sendEffectsState for a full send, which every such change makes.
 *
 * - Hit points: a 5E character whose current hit points are above its
 *   maximum as the effects in force now read it (an Aid that ended, a drain
 *   put on) is capped at it, and a maximum of 0 is said to the DM. The stored maximum is never written (rules/hitPoints.ts
 *   hitPointsWithMaxBonus).
 * - Sight: every token carries the sight its effects give (a Darkvision
 *   spell), and a map whose tokens changed is sent again, since a token's
 *   sight decides what its player is sent (utils/sheetConditions.ts
 *   tokensFollowEffectSight).
 *
 * Never fails the change it follows: a failure is logged, and the next change
 * catches up.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readEffects } from '../utils/rules/effects/model';
import { collectModifiers, hpMaxBonus } from '../utils/rules/effects/evaluate';
import { effectiveMaxHitPoints, hitPointsWithMaxBonus } from '../utils/rules/hitPoints';
import { readJsonObject, toJson } from '../utils/prisma-json';
import { readFormHp } from '../utils/characterHp';
import { tokensFollowEffectSight } from '../utils/sheetConditions';
import { broadcastMapData } from '../websocket/shared';
import { bestEffort } from '../websocket/utils';
import { sayMaximumZero } from './lastingChanges';
import { emitToSheetHpReaders } from './sheetHp';

type HpBlock = { current?: unknown; maximum?: unknown; temporary?: unknown };

const hpOf = (data: unknown): HpBlock | null => {
  const hp = readJsonObject(data as never)?.hp;
  return hp && typeof hp === 'object' && !Array.isArray(hp) ? (hp as HpBlock) : null;
};

/**
 * The current hit points `data` may keep with these effects on it, or null
 * when they stand as they are: only a sheet whose current hit points are
 * above its maximum as the effects read it is capped.
 */
export function cappedCurrentHitPoints(data: unknown, applied: ReadonlyArray<unknown>): number | null {
  const hp = hpOf(data);
  if (!hp || typeof hp.maximum !== 'number' || typeof hp.current !== 'number') return null;
  const effects = applied.flatMap((raw) => readEffects([raw]) ?? []);
  const bonus = hpMaxBonus(data, collectModifiers({ sheet: data, applied: effects }));
  const temp = typeof hp.temporary === 'number' ? hp.temporary : 0;
  const capped = hitPointsWithMaxBonus({ current: hp.current, max: hp.maximum, temp }, bonus);
  return capped.current < hp.current ? capped.current : null;
}

/** Cap the campaign's 5E characters whose current hit points are above what their effects allow now; each under its row lock. */
async function capHitPoints(io: Server, campaignId: string): Promise<void> {
  const [characters, rowsNow] = await Promise.all([
    prisma.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, name: true, data: true } }),
    prisma.activeEffect.findMany({ where: { campaignId, pending: false, targetCharacterId: { not: null } }, select: { targetCharacterId: true, effect: true } }),
  ]);
  // Only a sheet above its stored maximum, or with an effect that may lower it, can be above what the effects allow: the rest are not read again.
  const above = characters.filter((c) => {
    const hp = hpOf(c.data);
    if (typeof hp?.current !== 'number' || typeof hp.maximum !== 'number') return false;
    const own = readJsonObject(c.data)?.activeEffects;
    const rows = rowsNow.filter((r) => r.targetCharacterId === c.id);
    return hp.current > hp.maximum || ((rows.length > 0 || (Array.isArray(own) && own.length > 0)) && cappedCurrentHitPoints(c.data, rows.map((r) => r.effect)) !== null);
  });
  for (const { id, name } of above) {
    const hp = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${id} FOR UPDATE`;
      const fresh = await tx.character.findUnique({ where: { id }, select: { data: true } });
      if (!fresh) return null;
      const rows = await tx.activeEffect.findMany({ where: { campaignId, pending: false, targetCharacterId: id }, select: { effect: true } });
      const current = cappedCurrentHitPoints(fresh.data, rows.map((r) => r.effect));
      if (current === null) return null;
      const sheet = readJsonObject(fresh.data) ?? {};
      const block = hpOf(sheet) ?? {};
      await tx.character.update({ where: { id }, data: { data: toJson({ ...sheet, hp: { ...block, current } }) } });
      const effects = rows.flatMap((r) => readEffects([r.effect]) ?? []);
      const max = effectiveMaxHitPoints(block.maximum as number, hpMaxBonus(sheet, collectModifiers({ sheet, applied: effects })));
      // A form keeps its own hit points over these (utils/characterHp.ts): sent beside them, as every hit point send does.
      const form = readFormHp((block as { form?: unknown }).form);
      return { sent: { current, max, temp: typeof block.temporary === 'number' ? block.temporary : 0, ...(form && { form }) }, died: max === 0 && (block.maximum as number) > 0 };
    });
    if (hp) await emitToSheetHpReaders(io, campaignId, id, 'character.hp.updated', () => ({ characterId: id, hp: hp.sent }));
    // Capped to 0 by a maximum of 0: death (SRD 5.1), the DM's to carry out.
    if (hp?.died) await sayMaximumZero(io, campaignId, { id, name }, '', 'Effects');
  }
}

/** Hit points and sight after the campaign's effects changed. */
export async function followEffects(io: Server, campaignId: string): Promise<void> {
  await bestEffort('effects.follow hit points', () => capHitPoints(io, campaignId));
  await bestEffort('effects.follow sight', async () => {
    for (const map of await tokensFollowEffectSight(campaignId)) await broadcastMapData(io, campaignId, map);
  });
}
