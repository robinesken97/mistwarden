// Added for Mistwarden on 2026-12-25.
/**
 * "Once per creature until it finishes a long rest": a feature with `oncePerTarget` (utils/rules/effects/model.ts FeatureHeal,
 * FeatureSaveAttack) leaves a mark on the creature it was used on, an effect for the DMs alone that does nothing and ends with
 * the rest `time.pass` gives (services/effectClock.ts), or by the DM's hand. It is written in the transaction that pays the use.
 *
 * The mark remembers which token was named (`source.id`): asked through another token of the same character, it does not
 * refuse a player, as the refusal would tell that the two tokens are one creature. The DM is told instead.
 */

import type { Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import type { Effect, OncePer } from '../utils/rules/effects/model';
import { campaignSockets, stillInCampaign } from '../websocket/utils';
import { inForce, sendEffectsState, type EffectsRecipient } from './effects';

/** The creature a use is on: its sheet where it has one, and the token it was named by. */
export interface OnceTarget { characterId: string | null; tokenId: string | null }

const MARK = 'once:';
const markName = (feature: string) => `${feature} used`;
const on = ({ characterId, tokenId }: OnceTarget) => (characterId ? { targetCharacterId: characterId } : { targetTokenId: tokenId });

/** Whether this user's feature was used on the creature since its last rest: `known` where the asker may be told so, `unknown` where it was through another token of it. */
export async function usedOnBefore(campaignId: string, userCharacterId: string, feature: string, target: OnceTarget, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<'known' | 'unknown' | null> {
  const rows = await db.activeEffect.findMany({
    where: { ...inForce(campaignId), ...on(target), sourceCharacterId: userCharacterId, AND: [{ effect: { path: ['name'], equals: markName(feature) } }, { effect: { path: ['source', 'kind'], equals: 'feature' } }] },
    select: { effect: true },
  });
  const marks = rows.flatMap((r) => (r.effect as unknown as Effect).source.id ?? []).filter((id) => id.startsWith(MARK));
  if (marks.length === 0) return null;
  // Named by its sheet, now or then: the asker knows whose it is.
  return !target.tokenId || !target.characterId || marks.some((id) => id === MARK + target.tokenId || id === MARK + target.characterId) ? 'known' : 'unknown';
}

/** Leave the mark on each creature, in the transaction that pays the use. */
export async function markUsedOn(tx: Prisma.TransactionClient, campaignId: string, user: { characterId: string; userId: string }, feature: string, until: OncePer, targets: readonly OnceTarget[]): Promise<void> {
  for (const target of targets) {
    const effect: Effect = { name: markName(feature), source: { kind: 'feature', name: feature, id: MARK + (target.tokenId ?? target.characterId) }, modifiers: [], duration: { until }, tone: 'neutral' };
    await tx.activeEffect.create({ data: { campaignId, ...on(target), sourceCharacterId: user.characterId, appliedById: user.userId, hidden: true, effect: toJson(effect) as Prisma.InputJsonValue } });
  }
}

/** The DMs' pages are sent the marks; nobody else is sent anything. */
export async function tellMarks(io: Server, campaignId: string): Promise<void> {
  const gms = stillInCampaign(await campaignSockets(io, campaignId), campaignId).map((s) => s as unknown as EffectsRecipient & { role?: string }).filter((s) => s.role === 'GM');
  if (gms.length > 0) await sendEffectsState(io, campaignId, gms);
}

/** Why a player may not use it again on that creature. */
export const usedOnceText = (feature: string, until: OncePer): string => `${feature} works once on a creature until it finishes a ${until === 'short' ? 'short or long' : 'long'} rest`;
