// Added for Mistwarden on 2026-12-13.
/**
 * Temporary hit points an effect gives when it comes into force: a spell, a
 * feature or a hand-made effect with a `tempHp` modifier (utils/rules/effects/
 * tempHp.ts). Called where rows go into force (handlers/effects.ts: an
 * apply, and the GM's accept of a proposal), never from the service itself,
 * so a failure here is logged and the effect stands.
 *
 * Rolled once per call and the same number goes to every target. The formula
 * reads the source character's sheet, else the first target's. What a target
 * does with it is `giveTempHp` (effectClock.ts): written to a character's
 * sheet, never added to what it has; said only, for the GM to apply by hand,
 * on a token with no sheet or where the campaign's `effects` setting is manual.
 *
 * A gift that gives its giver some too (`userTempHp`, services/featureHeal.ts) gives them here, so never before the DM accepted it.
 *
 * Reckless Attack put on by its holder gives what the holder's own features give then (`on: 'reckless'`, utils/rules/effects/featureTempHp.ts);
 * these go as its rage ends. In a fight only on its own turn, and once a turn: Reckless put off and on again gives none.
 */

import type { Server } from 'socket.io';
import type { ActiveEffect } from '@prisma/client';
import { prisma } from '../config/database';
import { effectTempHp, givesTempHp } from '../utils/rules/effects/tempHp';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import { RECKLESS } from '../utils/rules/effects/attacks';
import { bestFeatureTempHp } from '../utils/rules/effects/featureTempHp';
import { RAGE_STATE } from '../utils/rules/effects/states';
import { grantCharacterTemporaryHp } from '../websocket/handlers/characters';
import { getState } from '../websocket/initiativeState';
import { bestEffort } from '../websocket/utils';
import { giveTempHp, rollOneDie } from './effectClock';
import { inForce } from './effects';

export async function grantEffectTempHp(io: Server, campaignId: string, rowIds: readonly string[]): Promise<void> {
  if (rowIds.length === 0) return;
  await bestEffort('effects.tempHp', async () => {
    const rows = await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), id: { in: [...rowIds] } } });
    const groups = new Map<string, { effect: Effect; rows: ActiveEffect[] }>();
    const givers = new Map<string, { characterId: string; each: number; now: number }>();
    for (const row of rows) {
      const effect = readEffects([row.effect])?.[0];
      if (effect && !effect.off && effect.name === RECKLESS) await grantRecklessTempHp(io, campaignId, row, effect);
      if (effect?.userTempHp && effect.source.id && row.sourceCharacterId) givers.set(effect.source.id, { characterId: row.sourceCharacterId, each: effect.userTempHp, now: (givers.get(effect.source.id)?.now ?? 0) + 1 });
      if (!effect || effect.off || !givesTempHp(effect)) continue;
      const key = JSON.stringify([row.effect, row.sourceCharacterId]);
      groups.set(key, { effect, rows: [...(groups.get(key)?.rows ?? []), row] });
    }
    for (const { effect, rows: group } of groups.values()) {
      const byId = group[0].sourceCharacterId ?? group.find((r) => r.targetCharacterId)?.targetCharacterId;
      const sheet = byId ? await prisma.character.findFirst({ where: { id: byId, campaignId }, select: { data: true } }) : null;
      const amount = effectTempHp(effect, sheet?.data, rollOneDie);
      if (amount <= 0) continue;
      for (const row of group) await giveTempHp(io, campaignId, row, effect, amount);
    }
    // For every creature of that use it is in force on by now. Those the DM accepts one by one raise the number by their own share, so points spent in between do not come back.
    for (const [id, { characterId, each, now }] of givers) {
      const on = await prisma.activeEffect.count({ where: { ...inForce(campaignId), sourceCharacterId: characterId, effect: { path: ['source', 'id'], equals: id } } });
      await grantCharacterTemporaryHp(io, campaignId, characterId, (held) => Math.min(held + each * now, each * on));
    }
  });
}

/** The turn each character last got them in. shortcut: a restart of the server forgets it; store it with the fight once that matters. */
const recklessIn = new Map<string, string>();

async function grantRecklessTempHp(io: Server, campaignId: string, row: ActiveEffect, effect: Effect): Promise<void> {
  if (!row.targetCharacterId || row.sourceCharacterId !== row.targetCharacterId) return;
  const { active, turnId, currentTokenId, combatants } = getState(campaignId);
  const own = active ? combatants.filter((c) => c.characterId === row.targetCharacterId) : [];
  const key = `${campaignId}:${row.targetCharacterId}`;
  if (own.length > 0 && (!own.some((c) => c.tokenId === currentTokenId) || (turnId && recklessIn.get(key) === turnId))) return;
  const sheet = await prisma.character.findFirst({ where: { id: row.targetCharacterId, campaignId }, select: { data: true } });
  // A hidden effect is the DM's alone: no points tell of it.
  const held = (await prisma.activeEffect.findMany({ where: { ...inForce(campaignId), targetCharacterId: row.targetCharacterId, hidden: false } })).flatMap((r) => (readEffects([r.effect]) ?? []).filter((e) => !e.off).map((e) => ({ id: r.id, effect: e })));
  const best = bestFeatureTempHp(sheet?.data, 'reckless', rollOneDie, held.map((h) => h.effect));
  if (!best) return;
  if (own.length > 0 && turnId) recklessIn.set(key, turnId);
  await giveTempHp(io, campaignId, row, { ...effect, name: best.name }, best.amount, held.find((h) => h.effect.inState?.key === RAGE_STATE)?.id ?? null);
}
