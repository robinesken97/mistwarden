/**
 * Foretold rolls: d20s a feature's holder rolls in advance after a long rest
 * (the sheet's `foretoldRolls`) and later spends to replace the d20 of a roll.
 *
 * The unused values are the owner's and the GM's to read: every other
 * member's copy of the sheet comes without them (`sheetHidingForetold`).
 * Spending one is the server's (`removeForetold`, under the row's lock), so a
 * value the sheet does not hold, or holds once and two tabs spend at the same
 * time, replaces nothing twice.
 */

import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from './prisma-json';
import { ownerStillIn } from './characterCampaign';
import { playsSheet } from './standIns';

/** A d20 test as the sheets send it, a single plain d20 first: `1d20`, `1d20+5`, `1d20+5+1d4`; no keep-highest or lowest (advantage does not apply). */
export const FORETOLD_D20 = /^1d20(?=$|[+-])/i;

/** The d20s of a stored sheet, as it holds them: whole numbers from 1 to 20. */
export function foretoldRollsOf(data: unknown): number[] {
  const list = data && typeof data === 'object' ? (data as Record<string, unknown>).foretoldRolls : undefined;
  return Array.isArray(list) ? list.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 20) : [];
}

/** The character as a reader other than its owner and the GM is sent it: a sheet without its foretold d20s and the dice rolled ahead (aheadDice.ts). */
export function sheetHidingForetold<C extends { userId?: string; data: Prisma.JsonValue }>(character: C, readerId: string): C {
  const data = character.data;
  if (playsSheet(readerId, character as unknown as { id: string; userId: string }) || !data || typeof data !== 'object' || Array.isArray(data) || !('foretoldRolls' in data || 'aheadDice' in data)) return character;
  const { foretoldRolls: _hidden, aheadDice: _ahead, ...rest } = data as Record<string, Prisma.JsonValue>;
  return { ...character, data: rest as Prisma.JsonValue };
}

/** Dice that give `value` on the first d20 and roll as always after it. */
export function firstDieIs(value: number): () => number {
  let first = true;
  return () => {
    if (!first) return Math.random();
    first = false;
    return (value - 0.5) / 20;
  };
}

export type Taken =
  | { ok: true; character: Character }
  | { ok: false; status: 400 | 404; error: string };

const notHere = { ok: false, status: 404, error: 'Character not found' } as const;

/**
 * Why `roller` may not spend a foretold d20 of character `characterId` at their table, or null: the character's owner or
 * the campaign's GM, never a spectator, in this campaign, a 5E sheet.
 */
export async function foretoldRefusal(
  roller: { campaignId: string; userId: string; role: string | undefined },
  characterId: string
): Promise<Extract<Taken, { ok: false }> | null> {
  const found = await prisma.character.findUnique({ where: { id: characterId }, select: { userId: true, campaignId: true, gameSystem: true } });
  // Another table's character is answered as if it were not there.
  if (!found || found.campaignId !== roller.campaignId || !(await ownerStillIn(found.userId, roller.campaignId))) return notHere;
  if (roller.role === 'SPECTATOR' || (!playsSheet(roller.userId, { id: characterId, userId: found.userId }) && roller.role !== 'GM')) {
    return { ok: false, status: 400, error: 'You may spend foretold rolls of your own character only' };
  }
  if (found.gameSystem !== 'FIFTH_EDITION') return { ok: false, status: 400, error: 'Foretold rolls are for 5E characters only' };
  return null;
}

/**
 * Removes one occurrence of `value` from the character's stored foretold list, read afresh under the row's lock, so two
 * requests for a value held once cannot both succeed. Runs in the caller's transaction, so a step that fails after it
 * (storing the roll) gives the value back. The caller has checked who may (foretoldRefusal).
 */
export async function removeForetold(tx: Prisma.TransactionClient, characterId: string, value: number): Promise<Taken> {
  await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
  const fresh = await tx.character.findUnique({ where: { id: characterId } });
  if (!fresh) return notHere;
  const held = foretoldRollsOf(fresh.data);
  const at = held.indexOf(value);
  if (at === -1) return { ok: false, status: 400, error: `The character holds no foretold ${value}` };
  const rest = held.filter((_, i) => i !== at);
  const character = await tx.character.update({ where: { id: characterId }, data: { data: toJson({ ...(fresh.data as Record<string, unknown>), foretoldRolls: rest }) } });
  return { ok: true, character };
}
