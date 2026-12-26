// Added for Mistwarden on 2026-12-25.
/**
 * "Once per creature until it finishes a long rest": a feature with `oncePerTarget` (utils/rules/effects/model.ts FeatureHeal,
 * FeatureSaveAttack) leaves a mark on the creature it was used on, an effect for the DMs alone that does nothing and ends with
 * the rest `time.pass` gives (services/effectClock.ts), or by the DM's hand. It is written in the transaction that pays the use.
 *
 * The mark remembers how the creature was named (`source.id`): by a token, or by its sheet. Named another way, it does not
 * refuse a player who is not sent that the two are one creature (a token whose name is hidden, or that does not name its
 * sheet to them), as the refusal would tell it. The DM is told instead.
 */

import type { Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { holdOwnerCreates } from '../utils/ownerLimit';
import { toJson } from '../utils/prisma-json';
import type { Effect, OncePer } from '../utils/rules/effects/model';
import { campaignSockets, stillInCampaign } from '../websocket/utils';
import { drawnBy, inForce, nameKept, sendEffectsState, type EffectsRecipient } from './effects';
import { sheetIdsSentTo } from './sheetHp';

/** The creature a use is on: its sheet where it has one, and the token it was named by. */
export interface OnceTarget { characterId: string | null; tokenId: string | null }

const MARK = 'once:';
const markName = (feature: string) => `${feature} used`;
const on = ({ characterId, tokenId }: OnceTarget) => (characterId ? { targetCharacterId: characterId } : { targetTokenId: tokenId });

/** Who asks, for what they may be told. */
interface Asker { userId: string; role?: string }

/** Whether each way of naming the creature is one the asker is sent the sheet of: the sheet itself, or a token that names it to them. */
async function namesTheSheet(campaignId: string, asker: Asker, characterId: string): Promise<(ref: string) => boolean> {
  const role = asker.role ?? 'PLAYER';
  const seen = (await drawnBy(campaignId, [{ userId: asker.userId, role }])).get(asker.userId);
  const named = (await sheetIdsSentTo(campaignId, [{ userId: asker.userId, role }], [characterId]))({ userId: asker.userId, role })(characterId);
  return (ref) => ref === characterId || !!seen && (seen.controlled.has(ref) || (named && seen.tokenIds.has(ref) && !nameKept(seen, ref)));
}

/**
 * Whether this user's feature was used on the creature since its last rest: `known` where the asker may be told so, that is
 * named the same way then, or both ways name its sheet to them; else `unknown`. Without an `asker` only the same way is known.
 */
export async function usedOnBefore(campaignId: string, userCharacterId: string, feature: string, target: OnceTarget, asker?: Asker, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<'known' | 'unknown' | null> {
  const rows = await db.activeEffect.findMany({
    where: { ...inForce(campaignId), ...on(target), sourceCharacterId: userCharacterId, AND: [{ effect: { path: ['name'], equals: markName(feature) } }, { effect: { path: ['source', 'kind'], equals: 'feature' } }] },
    select: { effect: true },
  });
  const refs = rows.flatMap((r) => (r.effect as unknown as Effect).source.id ?? []).filter((id) => id.startsWith(MARK)).map((id) => id.slice(MARK.length));
  return refs.length === 0 ? null : toldOf(campaignId, target, refs, asker);
}

/** Whether the asker may be told what they did to this creature when they named it as one of `refs`: named the same way now, or its sheet named to them both ways. */
export async function toldOf(campaignId: string, target: OnceTarget, refs: readonly string[], asker?: Asker): Promise<'known' | 'unknown'> {
  const now = target.tokenId ?? target.characterId!;
  if (!target.characterId || refs.includes(now)) return 'known';
  if (!asker) return 'unknown';
  const names = await namesTheSheet(campaignId, asker, target.characterId);
  return names(now) && refs.some(names) ? 'known' : 'unknown';
}

/** Leave the mark on each creature, in the transaction that pays the use. */
export async function markUsedOn(tx: Prisma.TransactionClient, campaignId: string, user: { characterId: string; userId: string }, feature: string, until: OncePer, targets: readonly OnceTarget[]): Promise<void> {
  for (const target of targets) {
    const effect: Effect = { name: markName(feature), source: { kind: 'feature', name: feature, id: MARK + (target.tokenId ?? target.characterId) }, modifiers: [], duration: { until }, tone: 'neutral' };
    await tx.activeEffect.create({ data: { campaignId, ...on(target), sourceCharacterId: user.characterId, appliedById: user.userId, hidden: true, effect: toJson(effect) as Prisma.InputJsonValue } });
  }
}

/** Leave a creature safe from a feature it withstood (saveAttack.ts saveAttackImmunity), for the DMs alone. One mark, also of two saves at once: the lock is the one applyEffect takes. */
export async function markSafe(io: Server, campaignId: string, target: { targetCharacterId: string | null } | { targetTokenId: string | null }, source: { sourceCharacterId: string } | { sourceTokenId: string }, mark: Effect): Promise<void> {
  const remainingRounds = mark.duration && 'rounds' in mark.duration ? mark.duration.rounds : null;
  const made = await prisma.$transaction(async (tx) => {
    await holdOwnerCreates(tx, 'activeEffect', campaignId);
    if ((await tx.activeEffect.count({ where: { ...inForce(campaignId), ...target, ...source, effect: { path: ['name'], equals: mark.name } } })) > 0) return false;
    await tx.activeEffect.create({ data: { campaignId, ...target, ...source, hidden: true, effect: toJson(mark) as Prisma.InputJsonValue, remainingRounds } });
    return true;
  });
  if (made) await tellMarks(io, campaignId);
}

/** The DMs' pages are sent the marks; nobody else is sent anything. */
export async function tellMarks(io: Server, campaignId: string): Promise<void> {
  const gms = stillInCampaign(await campaignSockets(io, campaignId), campaignId).map((s) => s as unknown as EffectsRecipient & { role?: string }).filter((s) => s.role === 'GM');
  if (gms.length > 0) await sendEffectsState(io, campaignId, gms);
}

/** Why a player may not use it again on that creature. */
export const usedOnceText = (feature: string, until: OncePer): string => `${feature} works once on a creature until it finishes a ${until === 'short' ? 'short or long' : 'long'} rest`;
