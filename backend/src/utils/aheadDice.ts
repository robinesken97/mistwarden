// Added for Mistwarden on 2027-01-02.
/**
 * Dice a feature rolled ahead of time (rules/effects/model.ts RollAhead), on the sheet until they are used (`aheadDice`): each with what
 * it shows. The owner's and the GM's to read, as foretold d20s are (foretold.ts). The server alone rolls and spends them
 * (services/featureUse.ts, services/dice.ts), each under the row's lock, so one die is used once.
 */

import type { Character, Prisma } from '@prisma/client';
import { lockAndRead, type Spent } from './featureSpend';
import { collectSheetFeatures } from './featureEntries';
import { toJson } from './prisma-json';
import { baseFeatureName } from './rules/effects';
import { sheetModifiers } from './rules/effects/evaluate';
import { DICE_SIDES, readEffects, type RollAhead } from './rules/effects/model';

export interface AheadDie { id: string; sides: number; value: number; feature: string }

/** The dice a stored sheet holds. */
export function aheadDiceOf(data: unknown): AheadDie[] {
  const list = (data as { aheadDice?: unknown } | null | undefined)?.aheadDice;
  return Array.isArray(list) ? list.filter((d): d is AheadDie => !!d && typeof d.id === 'string' && typeof d.feature === 'string'
    && (DICE_SIDES as readonly unknown[]).includes(d.sides) && Number.isInteger(d.value) && d.value >= 1 && d.value <= d.sides) : [];
}

/** What the feature that rolled a die lets it do, as the sheet says it now; undefined for one no longer on it. */
export function aheadRule(sheet: unknown, { feature, sides }: Pick<AheadDie, 'feature' | 'sides'>): RollAhead | undefined {
  const name = baseFeatureName(feature);
  const own = collectSheetFeatures(sheet).filter((f) => baseFeatureName(f.name) === name).flatMap((f) => (readEffects(f.effects) ?? []).flatMap((e) => (e.off ? [] : e.modifiers)));
  const found = [...own, ...sheetModifiers(sheet).flatMap(({ source, modifier }) => (baseFeatureName(source.name) === name ? [modifier] : []))];
  return found.find((m): m is Extract<typeof m, { kind: 'rollAhead' }> => m.kind === 'rollAhead' && m.sides === sides);
}

/** Take the die `id` off the sheet, in the caller's transaction, which has checked who may. Refused where the sheet no longer holds it. */
export async function takeAheadDie(tx: Prisma.TransactionClient, characterId: string, id: string): Promise<Spent> {
  const fresh = (await lockAndRead(tx, [characterId])).get(characterId);
  const held = aheadDiceOf(fresh?.data);
  if (!fresh || !held.some((d) => d.id === id)) return { ok: false, status: 400, error: 'That die is used already' };
  return { ok: true, character: await tx.character.update({ where: { id: characterId }, data: { data: withAheadDice(fresh, held.filter((d) => d.id !== id)) } }) };
}

/** The stored sheet holding exactly these. */
export function withAheadDice(character: Pick<Character, 'data'>, dice: readonly AheadDie[]): Prisma.InputJsonValue {
  const { aheadDice: _old, ...rest } = character.data as Record<string, unknown>;
  return toJson(dice.length > 0 ? { ...rest, aheadDice: dice } : rest);
}

/** A whole sheet as it is saved, with the dice `stored` holds whatever it sent for them, as only the server writes them; none where the save is a long rest, or there is no stored sheet. */
export function sheetKeepingAhead<T>(sent: T, stored: unknown, rest?: 'short' | 'long'): T {
  const dice = rest === 'long' ? [] : aheadDiceOf(stored);
  if (!sent || typeof sent !== 'object' || (dice.length === 0 && !('aheadDice' in sent))) return sent;
  const { aheadDice: _sent, ...own } = sent as T & { aheadDice?: unknown };
  return (dice.length > 0 ? { ...own, aheadDice: dice } : own) as T;
}

/** How many dice of a feature were used in the turn now, by campaign, character and feature. In memory, as the turn is. */
const used = new Map<string, { turnId: string; times: number }>();

/** Count one use toward the feature's `perTurn`, in one step with its check; what takes it back, or null where the turn has had all of them. */
export function claimAhead(campaignId: string, turnId: string | undefined, characterId: string, feature: string, perTurn: number | undefined): (() => void) | null {
  if (!perTurn || !turnId) return () => undefined;
  const key = JSON.stringify([campaignId, characterId, baseFeatureName(feature)]);
  const held = used.get(key);
  const count = held?.turnId === turnId ? held : { turnId, times: 0 };
  if (count.times >= perTurn) return null;
  count.times += 1;
  used.set(key, count);
  return () => { count.times -= 1; };
}
