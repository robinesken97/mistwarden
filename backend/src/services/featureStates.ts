// Added for Mistwarden on 2026-12-26.
/**
 * Switching on a feature's state that costs something or is held by concentration (model.ts FeatureState `cost`, `concentration`:
 * Draconic Presence). It is asked for as any state is, by `effect.apply` on the holder, and the stored sheet says what it takes:
 *
 * - The cost is taken from the feature that pays, in the transaction that makes the effect: neither stands without the other, and the
 *   same request again takes nothing. A player with too little left is refused; a use of the DM's takes what it can.
 * - The sheet concentrates on the feature from then on (SRD 5.1: "as if you were casting a concentration spell"), so damage asks for the
 *   save it asks for a spell, and what it concentrated on before is over with the effects that held.
 *
 * Every other effect goes on as services/effects.ts applyEffect puts it.
 */

import type { Character, Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { spendRefusal, takeNamedCost } from '../utils/featureSpend';
import { readTokens, toJson } from '../utils/prisma-json';
import { switchableStates } from '../utils/rules/effects/evaluate';
import type { EffectApply } from '../validators/effects';
import { emitCharacterUpdated } from '../websocket/utils';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { applyEffect, endRows, resendEffects, type EffectMember, type WithinApply } from './effects';

/** The cost cannot be met: thrown in the transaction, so the effect goes back with it. */
class NotPaid extends Error {}

/** The character an effect is put on, named by itself or by its token. */
async function holderOf(campaignId: string, [target, more]: EffectApply['targets']): Promise<Character | null> {
  if (!target || more) return null;
  let id = 'characterId' in target ? target.characterId : undefined;
  if (!id && 'tokenId' in target) id = (await prisma.map.findMany({ where: { campaignId }, select: { tokens: true } })).flatMap((m) => readTokens(m.tokens)).find((t) => t.id === target.tokenId)?.characterId ?? undefined;
  return id ? prisma.character.findFirst({ where: { id, campaignId, gameSystem: 'FIFTH_EDITION' } }) : null;
}

/** `applyEffect` for a request of a member: with what a state of a feature costs its holder, as the head of this file says. */
export async function switchOn(io: Server, member: EffectMember, data: EffectApply, /** As applyEffect's, for an effect that is no such state. */ within?: WithinApply): ReturnType<typeof applyEffect> {
  const key = data.effect.inState?.key;
  const holder = key ? await holderOf(member.campaignId, data.targets) : null;
  const state = holder && switchableStates(sheetAsRead(holder.gameSystem, holder.data)).find((s) => s.key === key);
  if (!holder || !state || (!state.cost && !state.effect.concentration)) return applyEffect(io, member, data, within);
  const { campaignId } = member;
  const gm = member.role === 'GM';
  // Only somebody who may spend from the sheet: the state is its holder's own, whoever put the same name on it.
  const barred = await spendRefusal(member, holder.id, 'the features');
  if (barred) return { ok: false, error: barred.error };
  const ended: EndedRow[] = [];
  let written: Character | null = null;
  try {
    const done = await applyEffect(io, member, { ...data, effect: state.effect, sourceCharacterId: holder.id, sourceTokenId: undefined }, async (tx, applied, created) => {
      if (created.length === 0) return;
      if (state.cost) {
        const spent = await takeNamedCost(tx, holder.id, state.cost);
        if (spent.ok) written = spent.character;
        else if (!gm) throw new NotPaid(spent.error);
      }
      if (!state.effect.concentration) return;
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${holder.id} FOR UPDATE`;
      const fresh = await tx.character.findUniqueOrThrow({ where: { id: holder.id } });
      await endRows(tx, { campaignId, concentrationOf: holder.id, id: { notIn: [...applied] } }, ended);
      const sheet = sheetAsRead(fresh.gameSystem, fresh.data) as Record<string, Prisma.JsonValue>;
      written = await tx.character.update({ where: { id: holder.id }, data: { data: toJson({ ...sheet, concentration: { spell: state.effect.source.name, startedAt: new Date().toISOString() } }) } });
    });
    if (!done.ok) return done;
    if (ended.length > 0) {
      await resendEffects(campaignId, io);
      await clearEffectConditions(ended, { concentration: false });
    }
    if (written) await emitCharacterUpdated(campaignId, written, { characterId: holder.id, userId: member.userId, tokensChanged: false });
    return done;
  } catch (error) {
    if (error instanceof NotPaid) return { ok: false, error: error.message };
    throw error;
  }
}
