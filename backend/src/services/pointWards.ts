// Added for Mistwarden on 2027-01-02.
/**
 * Wards with hit points of their own that one of the table's effects gives a creature (model.ts `absorb` with `points`): damage meets
 * them after the creature's defenses and before the pools on its sheet, its temporary hit points and its hit points.
 *
 * - Read and written in the transaction that writes the damage, under the creature's own lock and the rows', so two hits at once
 *   count one after the other. The oldest ward is the first.
 * - One without `stays` ends with its last point, in the same transaction.
 * - `refillWard`: a trigger's `refill`, for the pool of its holder's own feature of that name and for the wards it gave by it.
 * - What a ward took is the DM's to read, as with a pool on the sheet; how much is left also who plays the creature or gave it (effects.ts projectEffects).
 */

import type { Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { collectSheetFeatures } from '../utils/featureEntries';
import { lockAndRead, withFeatures } from '../utils/featureSpend';
import { toJson } from '../utils/prisma-json';
import { baseFeatureName } from '../utils/rules/effects';
import { absorbs } from '../utils/rules/effects/buffers';
import { namedCostBack } from '../utils/rules/effects/dice';
import { pointsLeft, pointWard, readEffects, type Effect } from '../utils/rules/effects/model';
import { readFeaturePool } from '../utils/rules/fifthEdition';
import { absorbIntoBuffer } from '../utils/rules/hitPoints';
import type { WardLeft } from '../utils/takeBack';
import { emitCharacterUpdated } from '../websocket/utils';
// Cycles, used at call time only.
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { endRows, inForce, resendEffects } from './effects';
import { tellGms } from './falls';

interface Took { id: string; effect: Effect; amount: number; left: number }
/** What the wards on a creature take of a hit, not written yet. */
export interface Warded { absorbed: number; took: Took[]; /** Every ward as it stood before. */ were: WardLeft[] }
const NOTHING: Warded = { absorbed: 0, took: [], were: [] };

/** When a row was made, in ms. One read as JSON in the database has its time without a zone, which is UTC. */
export const rowTime = (at: Date | string): number => (typeof at === 'string' ? Date.parse(/Z$/.test(at) ? at : `${at}Z`) : at.getTime());

/** What is left of the ward an effect's row is; null for a row that is none. */
export function wardOf(row: { id: string; effect: unknown; createdAt?: Date | string }): WardLeft | null {
  const effect = readEffects([row.effect])?.[0];
  const ward = pointWard(effect);
  const since = row.createdAt === undefined ? undefined : rowTime(row.createdAt);
  return ward && typeof ward.points === 'number' ? { id: row.id, left: pointsLeft(effect!), max: ward.points, ...(ward.stays && { stays: true as const }), ...(since !== undefined && { since }) } : null;
}

/** What they would take of `damage`, the rows locked until the transaction is over. */
export async function readWards(tx: Prisma.TransactionClient, campaignId: string, on: { characterId: string } | { tokenId: string }, damage: number): Promise<Warded> {
  if (!(damage > 0)) return NOTHING;
  const where = { ...inForce(campaignId), ...('characterId' in on ? { targetCharacterId: on.characterId } : { targetTokenId: on.tokenId }) };
  const wards = (await tx.activeEffect.findMany({ where, select: { id: true, effect: true } })).filter((r) => pointWard(readEffects([r.effect])?.[0]));
  if (wards.length === 0) return NOTHING;
  await tx.$queryRaw`SELECT id FROM "ActiveEffect" WHERE id = ANY(${wards.map((r) => r.id)}) ORDER BY id FOR UPDATE`;
  const rows = await tx.activeEffect.findMany({ where: { id: { in: wards.map((r) => r.id) } }, orderBy: { createdAt: 'asc' } });
  const took: Took[] = [];
  let through = damage;
  for (const row of rows) {
    const effect = readEffects([row.effect])![0];
    const left = pointsLeft(effect);
    const met = absorbIntoBuffer(left, through);
    if (met.absorbed > 0) took.push({ id: row.id, effect, amount: met.absorbed, left: left - met.absorbed });
    through = met.through;
  }
  return { absorbed: damage - through, took, were: rows.flatMap((r) => wardOf(r) ?? []) };
}

/** Write what they took; the rows that ended go into `ended`. */
export async function writeWards(tx: Prisma.TransactionClient, { took }: Warded, ended: EndedRow[]): Promise<void> {
  for (const { id, effect, amount, left } of took) {
    if (left <= 0 && !pointWard(effect)!.stays) await endRows(tx, { id }, ended);
    else await tx.activeEffect.update({ where: { id }, data: { effect: toJson({ ...effect, absorbed: (effect.absorbed ?? 0) + amount }) } });
  }
}

/** After the commit: the DMs are told, and everyone is sent the effects. */
export async function afterWards(io: Server, campaignId: string, { took }: Warded, ended: EndedRow[], tokenId?: string): Promise<void> {
  if (took.length === 0) return;
  for (const { effect, amount, left } of took) await tellGms(campaignId, effect.name, `${effect.name}: takes ${amount} damage, ${left > 0 ? `${left} left` : 'nothing is left of it'}`, tokenId);
  await resendEffects(campaignId, io);
  await clearEffectConditions(ended);
}

/** Give back up to `amount` of what the ward `name` of this character took; the points it regained, null where it has none. */
export async function refillWard(io: Server, campaignId: string, characterId: string, name: string, amount: number): Promise<number | null> {
  const wanted = baseFeatureName(name);
  const done = await prisma.$transaction(async (tx) => {
    const fresh = (await lockAndRead(tx, [characterId])).get(characterId);
    if (!fresh) return null;
    let [found, regained] = [false, 0];
    const features = collectSheetFeatures(fresh.data);
    const entry = features.find((f) => baseFeatureName(f.name) === wanted && absorbs(f as unknown as Record<string, unknown>));
    const spent = entry ? readFeaturePool(entry.pool)!.used : 0;
    if (entry) [found, regained] = [true, Math.min(spent, amount)];
    const character = spent > 0 ? await tx.character.update({ where: { id: characterId }, data: { data: toJson(withFeatures(fresh.data as Record<string, unknown>, namedCostBack(features, entry!.name, amount))) } }) : null;
    await tx.$queryRaw`SELECT id FROM "ActiveEffect" WHERE "campaignId" = ${campaignId} AND "sourceCharacterId" = ${characterId} ORDER BY id FOR UPDATE`;
    let rows = 0;
    for (const row of await tx.activeEffect.findMany({ where: { ...inForce(campaignId), sourceCharacterId: characterId } })) {
      const effect = readEffects([row.effect])?.[0];
      if (!effect || !pointWard(effect) || ![effect.name, effect.source.name].some((n) => baseFeatureName(n) === wanted)) continue;
      found = true;
      const back = Math.min(effect.absorbed ?? 0, amount);
      if (back <= 0) continue;
      regained = Math.max(regained, back);
      rows += 1;
      await tx.activeEffect.update({ where: { id: row.id }, data: { effect: toJson({ ...effect, absorbed: (effect.absorbed ?? 0) - back }) } });
    }
    return { found, regained, character, rows };
  });
  if (!done?.found) return null;
  if (done.character) await emitCharacterUpdated(campaignId, done.character, { characterId, tokensChanged: false });
  if (done.rows > 0) await resendEffects(campaignId, io);
  return done.regained;
}

/** A rest gives the wards their points back whose rule names it: a long rest those of a short one too. In the rest's own transaction, for what it did not end. */
export async function restWards(tx: Prisma.TransactionClient, campaignId: string, rest: 'short' | 'long'): Promise<void> {
  const where = { ...inForce(campaignId), effect: { path: ['absorbed'], gt: 0 } };
  const worn = (await tx.activeEffect.findMany({ where, select: { id: true } })).map((r) => r.id);
  if (worn.length === 0) return;
  // Read again under the lock, as a hit reads them: one at the same moment counts before the rest or after it, never under it.
  await tx.$queryRaw`SELECT id FROM "ActiveEffect" WHERE id = ANY(${worn}) ORDER BY id FOR UPDATE`;
  for (const row of await tx.activeEffect.findMany({ where: { ...where, id: { in: worn } } })) {
    const effect = readEffects([row.effect])?.[0];
    const refills = pointWard(effect)?.refills;
    if (!refills || (rest === 'short' && refills === 'long')) continue;
    const { absorbed: _taken, ...whole } = effect!;
    await tx.activeEffect.update({ where: { id: row.id }, data: { effect: toJson(whole) } });
  }
}
