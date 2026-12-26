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
import type { ExhaustionRule } from '../utils/rules/fifthEdition';
import { hitPointsWithMaxBonus } from '../utils/rules/hitPoints';
import { readJsonObject, toJson } from '../utils/prisma-json';
import { sheetWithoutHiddenSaves, withoutConcentration } from '../utils/concentrationSaves';
import { sheetWithoutHiddenConditions, tokensFollowEffectSight } from '../utils/sheetConditions';
import { broadcastMapData } from '../websocket/shared';
import { bestEffort } from '../websocket/utils';
import { sayMaximumZero } from './lastingChanges';
import { emitHitPoints, exhaustionRuleFor, hpMaxBonuses, withCurrentHp } from './sheetHp';

type HpBlock = { current?: unknown; maximum?: unknown; temporary?: unknown };

const hpOf = (data: unknown): HpBlock | null => {
  const hp = readJsonObject(data as never)?.hp;
  return hp && typeof hp === 'object' && !Array.isArray(hp) ? (hp as HpBlock) : null;
};

/**
 * The current hit points `data` may keep with these effects on it, or null
 * when they stand as they are: only a sheet whose current hit points are
 * above its maximum as the effects, its items and its exhaustion (by the campaign's `rule`) read it is capped. Any of
 * them may lower it, so the stored maximum alone tells nothing.
 */
export function cappedCurrentHitPoints(data: unknown, applied: ReadonlyArray<unknown>, rule?: ExhaustionRule): number | null {
  const hp = hpOf(data);
  if (!hp || typeof hp.maximum !== 'number' || typeof hp.current !== 'number' || hp.maximum <= 0) return null;
  const effects = applied.flatMap((raw) => readEffects([raw]) ?? []);
  const bonus = hpMaxBonus(data, collectModifiers({ sheet: data, applied: effects }), rule);
  const temp = typeof hp.temporary === 'number' ? hp.temporary : 0;
  const capped = hitPointsWithMaxBonus({ current: hp.current, max: hp.maximum, temp }, bonus);
  return capped.current < hp.current ? capped.current : null;
}

/** A sheet no effect of a campaign holds any more (a copy, a character leaving): its current hit points no higher than its own maximum, no save whose numbers told of one, no condition a hidden one gave, and no spell held for a fight it is not in (services/heldSpells.ts). */
export const sheetOffEffects = <T>(gameSystem: string | null, data: T): T =>
  gameSystem === 'FIFTH_EDITION' ? withoutHeldSpell(withCurrentHp(sheetWithoutHiddenConditions(sheetWithoutHiddenSaves(data)), cappedCurrentHitPoints(data, []))) : data;

const withoutHeldSpell = <T>(data: T): T =>
  ((data as { concentration?: { holding?: unknown } | null } | null)?.concentration?.holding ? withoutConcentration(data) : data);

/** Cap the campaign's 5E characters whose current hit points are above what their effects allow now; each under its row lock. */
async function capHitPoints(io: Server, campaignId: string): Promise<void> {
  const characters = await prisma.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, name: true, gameSystem: true, data: true } });
  // Judged by the maximum in force, one read for all of them: only a sheet above it is locked and read again.
  const bonuses = await hpMaxBonuses(prisma, campaignId, characters);
  const above = characters.filter((c) => {
    const hp = hpOf(c.data);
    return typeof hp?.current === 'number' && typeof hp.maximum === 'number' && hp.maximum > 0 && hp.current > Math.max(0, hp.maximum + (bonuses.get(c.id)?.all ?? 0));
  });
  for (const { id, name, data } of above) {
    const capped = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${id} FOR UPDATE`;
      const fresh = await tx.character.findUnique({ where: { id }, select: { data: true } });
      if (!fresh) return false;
      const rows = await tx.activeEffect.findMany({ where: { campaignId, pending: false, targetCharacterId: id }, select: { effect: true } });
      const current = cappedCurrentHitPoints(fresh.data, rows.map((r) => r.effect), await exhaustionRuleFor(tx, campaignId, [fresh.data]));
      if (current === null) return false;
      const sheet = readJsonObject(fresh.data) ?? {};
      const block = hpOf(sheet) ?? {};
      await tx.character.update({ where: { id }, data: { data: toJson({ ...sheet, hp: { ...block, current } }) } });
      return true;
    });
    if (!capped) continue;
    await emitHitPoints(io, campaignId, id);
    // An effect that held the maximum up over a drain is gone.
    if ((hpOf(data)!.maximum as number) + (bonuses.get(id)?.all ?? 0) <= 0) await sayMaximumZero(campaignId, name, 'Hit point maximum');
  }
}

/** Hit points and sight after the campaign's effects changed. */
export async function followEffects(io: Server, campaignId: string): Promise<void> {
  await bestEffort('effects.follow hit points', () => capHitPoints(io, campaignId));
  await bestEffort('effects.follow sight', async () => {
    for (const map of await tokensFollowEffectSight(campaignId)) await broadcastMapData(io, campaignId, map);
  });
}
