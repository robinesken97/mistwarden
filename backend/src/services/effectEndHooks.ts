// Added for Mistwarden on 2026-12-14.
/**
 * End hooks: an effect with `onEnd` (model.ts) puts that effect on the same
 * creature as it ends, by any path (Haste: its lethargy). Run from
 * clearEffectConditions, which every end path calls once its transaction
 * commits (services/effectConditions.ts).
 *
 * The new row has no source, concentration or end hook of its own; its clock
 * is the creature's own token where it is in the initiative order, else the
 * round's wrap. Time passing outside a fight runs none (services/effectClock.ts
 * passTime): the lethargy would be over before it began. Never throws.
 */

import { randomUUID } from 'crypto';
import type { ActiveEffect, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import { readTokens } from '../utils/prisma-json';
import { getState as getCombatState, type CombatantEntry } from '../websocket/initiativeState';

/** What an ended row must still say for its end hook to run. */
export type EndHookRow = Pick<ActiveEffect, 'id' | 'campaignId' | 'targetCharacterId' | 'targetTokenId' | 'hidden' | 'effect'>;

/** The effect an ended row's end hook puts on, as its own row will hold it, or null for none. */
export function endHookEffect(row: Pick<EndHookRow, 'effect'>): Effect | null {
  const onEnd = readEffects([row.effect])?.[0]?.onEnd;
  if (!onEnd) return null;
  const effect = readEffects([onEnd])?.[0];
  if (!effect) return null;
  const { onEnd: _none, concentration: _held, ...rest } = effect;
  return rest;
}

/** The creature's own token in the order: its character's or the token itself. */
export function clockOf(row: Pick<EndHookRow, 'targetCharacterId' | 'targetTokenId'>, combatants: readonly Pick<CombatantEntry, 'tokenId' | 'characterId'>[]): string | null {
  return combatants.find((c) => (row.targetTokenId && c.tokenId === row.targetTokenId) || (row.targetCharacterId && c.characterId === row.targetCharacterId))?.tokenId ?? null;
}

/** Whether the creature is still in the campaign: a character that left it, or a token deleted, takes no end hook. */
async function stillThere(row: Pick<EndHookRow, 'campaignId' | 'targetCharacterId' | 'targetTokenId'>): Promise<boolean> {
  if (row.targetCharacterId) return (await prisma.character.count({ where: { id: row.targetCharacterId, campaignId: row.campaignId } })) > 0;
  if (!row.targetTokenId) return false;
  const maps = await prisma.map.findMany({ where: { campaignId: row.campaignId }, select: { tokens: true } });
  return maps.some((m) => readTokens(m.tokens).some((t) => t.id === row.targetTokenId));
}

/** Put on each ended row's creature the effect its end hook names; the ids made. The caller sends the state. */
export async function runEndHooks(rows: readonly EndHookRow[]): Promise<string[]> {
  const made: string[] = [];
  for (const row of rows) {
    const effect = endHookEffect(row);
    if (!effect) continue;
    try {
      if (!(await stillThere(row))) continue;
      const rounds = effect.duration && 'rounds' in effect.duration ? effect.duration.rounds : null;
      const id = randomUUID();
      const data: Prisma.ActiveEffectUncheckedCreateInput = {
        id,
        campaignId: row.campaignId,
        ...(row.targetCharacterId ? { targetCharacterId: row.targetCharacterId } : { targetTokenId: row.targetTokenId }),
        clockTokenId: clockOf(row, getCombatState(row.campaignId).combatants),
        remainingRounds: rounds,
        hidden: row.hidden,
        effect: effect as unknown as Prisma.InputJsonValue,
      };
      await prisma.activeEffect.create({ data });
      made.push(id);
    } catch (err) {
      // A creature gone with its effect (a deleted token) takes no end hook.
      logger.warn('an effect\'s end hook was not run', { err, campaignId: row.campaignId, effectId: row.id });
    }
  }
  return made;
}
