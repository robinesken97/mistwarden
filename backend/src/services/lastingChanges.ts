// Added for Mistwarden on 2026-12-21.
/**
 * Lasting changes on a character, given and ended by the DM alone
 * (`character.lasting.give`, `character.lasting.end`): a lowered hit point
 * maximum, an ability score lowered or set, a resistance, an immunity
 * (rules/effects/lasting.ts).
 *
 * Each is an entry of the sheet's own `activeEffects`, not an ActiveEffect
 * row (services/effects.ts): a row needs a campaign and ends when the
 * character leaves it, its target's player may end it, an export or a copy
 * leaves it behind, and no ability score reads it. A player's save keeps the
 * entries (utils/lastingChanges.ts), and two from one source add up.
 *
 * Written under the character's row lock with the current hit points capped at
 * the lowered maximum, then sent as any change to a sheet is. A maximum of 0
 * is death (SRD 5.1, a vampire's bite): said to the DM as an `effect.hook`,
 * never carried out.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { characterInCampaign } from '../utils/characterCampaign';
import { sheetHpNow } from '../utils/lastingChanges';
import { readJsonObject, toJson } from '../utils/prisma-json';
import { cappedAtLoweredMaximum, isLasting, lastingEntry, withoutLasting, type LastingEntry } from '../utils/rules/effects/lasting';
import { readEffects, type Effect } from '../utils/rules/effects/model';
import type { LastingEndRequest, LastingGive } from '../validators/effects';
import { FIFTH_EDITION_ACTIVE_EFFECTS_MAX } from '../validators/game-systems/sheetLimits';
import { getState } from '../websocket/initiativeState';
import { bestEffort, campaignSockets, emitCharacterUpdated, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
import { inForce, type EffectMember, type EffectOutcome } from './effects';
import { resendInitiativeState } from './initiative';
import { emitToSheetHpReaders } from './sheetHp';

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** The table's effects in force on a character. */
export async function effectsInForceOn(tx: Prisma.TransactionClient | typeof prisma, campaignId: string, characterId: string): Promise<Effect[]> {
  const rows = await tx.activeEffect.findMany({ where: { ...inForce(campaignId), targetCharacterId: characterId }, select: { effect: true } });
  return rows.flatMap((row) => readEffects([row.effect]) ?? []);
}

/** The hit points after a change, as it is answered and sent. */
type Hp = NonNullable<ReturnType<typeof sheetHpNow>>;

/** `change` applied to the 5E sheet as stored now, under its row's lock; the new sheet and its hit points, or why not. */
async function changeSheet<T extends object>(
  campaignId: string, characterId: string,
  change: (sheet: Record<string, unknown>) => { sheet: Record<string, unknown>; answer: T } | { error: string },
): Promise<{ error: string } | { character: Character; hp: Hp | null; answer: T }> {
  const found = await prisma.character.findUnique({ where: { id: characterId }, select: { userId: true, campaignId: true } });
  if (!found || !(await characterInCampaign(found, campaignId))) return { error: 'Character not found' };
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    const character = await tx.character.findFirst({ where: { id: characterId, campaignId } });
    if (!character) return { error: 'Character not found' };
    const stored = character.gameSystem === 'FIFTH_EDITION' ? readJsonObject(sheetAsRead(character.gameSystem, character.data)) : null;
    if (!stored) return { error: 'Lasting changes are for 5E characters' };
    const changed = change(stored);
    if ('error' in changed) return changed;
    const applied = await effectsInForceOn(tx, campaignId, characterId);
    const sheet = cappedAtLoweredMaximum(changed.sheet, applied);
    const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(sheet) } });
    return { character: updated, hp: sheetHpNow('FIFTH_EDITION', sheet, applied), answer: changed.answer };
  });
}

/** The changed sheet to those who may read it, its hit points to those who may read them, and a fight's order with the speeds. */
async function sendSheet(io: Server, campaignId: string, character: Character, hp: Hp | null): Promise<void> {
  await bestEffort('lasting.sheet', () => emitCharacterUpdated(campaignId, character, { characterId: character.id, tokensChanged: false }));
  if (hp) await bestEffort('lasting.hp', () => emitToSheetHpReaders(io, campaignId, character.id, 'character.hp.updated', () => ({ characterId: character.id, hp })));
  if (getState(campaignId).active) await bestEffort('lasting.initiative', () => resendInitiativeState(io, campaignId));
}

/** Tell the DM, and no one else, that a character's hit point maximum is 0: it dies, which the DM carries out. */
export async function sayMaximumZero(io: Server, campaignId: string, who: { id: string; name: string }, effectId: string, source: string): Promise<void> {
  await bestEffort('lasting.death', async () => {
    const payload = { effectId, effect: source, text: `${source}: the hit point maximum of ${who.name} is 0. ${who.name} dies.`, characterId: who.id };
    for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
      if ((s as unknown as AuthenticatedFields).role === 'GM') s.emit('effect.hook', payload);
    }
  });
}

/** The DM gives a character a lasting change. `dies`: it brought the hit point maximum to 0. */
export async function giveLastingChange(io: Server, member: EffectMember, data: LastingGive): Promise<EffectOutcome<{ id: string; hp: Hp | null; dies: boolean }>> {
  if (member.role !== 'GM') return refuse('Only the DM can give a lasting change');
  const entry = lastingEntry(data.change, { id: randomUUID(), source: data.source, ends: data.ends, givenAt: new Date().toISOString() });
  const outcome = await changeSheet(member.campaignId, data.characterId, (sheet) => {
    const held = Array.isArray(sheet.activeEffects) ? sheet.activeEffects : [];
    if (held.length >= FIFTH_EDITION_ACTIVE_EFFECTS_MAX) return { error: `A sheet keeps at most ${FIFTH_EDITION_ACTIVE_EFFECTS_MAX} effects. End one first.` };
    return { sheet: { ...sheet, activeEffects: [...held, entry] }, answer: {} };
  });
  if ('error' in outcome) return refuse(outcome.error);
  const { character, hp } = outcome;
  await sendSheet(io, member.campaignId, character, hp);
  const dies = data.change.kind === 'hpMax' && hp?.max === 0;
  if (dies) await sayMaximumZero(io, member.campaignId, character, entry.id, entry.source);
  return { ok: true, id: entry.id, hp, dies };
}

/** The DM ends lasting changes on a character: one by hand, or those a spell ends. The ids ended. */
export async function endLastingChange(io: Server, member: EffectMember, data: LastingEndRequest): Promise<EffectOutcome<{ ended: string[]; hp: Hp | null }>> {
  if (member.role !== 'GM') return refuse('Only the DM can end a lasting change');
  const named = (e: LastingEntry) => (data.id === undefined || e.id === data.id) && (data.by === undefined || e.lasting.ends === data.by);
  const outcome = await changeSheet<{ ended: string[] }>(member.campaignId, data.characterId, (sheet) => {
    const after = withoutLasting(sheet, named);
    if (after.ended.length === 0 && data.id !== undefined) return { error: data.by ? 'That spell does not end that change' : 'Lasting change not found' };
    return { sheet: after.sheet, answer: { ended: after.ended.map((e) => e.id) } };
  });
  if ('error' in outcome) return refuse(outcome.error);
  if (outcome.answer.ended.length > 0) await sendSheet(io, member.campaignId, outcome.character, outcome.hp);
  return { ok: true, ended: outcome.answer.ended, hp: outcome.hp };
}

/** A long rest the DM lets pass (effectClock.ts passTime): every character of the campaign loses the lasting changes that end with one. How many ended. */
export async function endLastingOnLongRest(io: Server, campaignId: string): Promise<number> {
  const byRest = (e: LastingEntry) => e.lasting.ends === 'longRest';
  const sheets = await prisma.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, data: true } });
  let count = 0;
  for (const { id, data } of sheets) {
    const held = readJsonObject(data)?.activeEffects;
    if (!Array.isArray(held) || !held.some((e) => isLasting(e) && byRest(e))) continue;
    await bestEffort('lasting.longRest', async () => {
      const outcome = await changeSheet<{ ended: number }>(campaignId, id, (sheet) => {
        const after = withoutLasting(sheet, byRest);
        return { sheet: after.sheet, answer: { ended: after.ended.length } };
      });
      if ('error' in outcome || outcome.answer.ended === 0) return;
      count += outcome.answer.ended;
      await sendSheet(io, campaignId, outcome.character, outcome.hp);
    });
  }
  return count;
}
