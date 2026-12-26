// Added for Mistwarden on 2026-12-21.
/**
 * Lasting changes on a character (rules/effects/lasting.ts): a lowered hit
 * point maximum, an ability score lowered or set, a resistance, an immunity, a
 * curse. Given and ended by the DM (`character.lasting.give`,
 * `character.lasting.end`), given by a creature's hit once the DM's automation
 * or the DM applies it (services/hitFollowUps.ts), and ended by a rest, or by
 * Greater Restoration and Remove Curse cast at its bearer (endBySpell).
 *
 * Each is an entry of the sheet's own `activeEffects`, not an ActiveEffect
 * row (services/effects.ts): a row needs a campaign and ends when the
 * character leaves it, its target's player may end it, an export or a copy
 * leaves it behind, and no ability score reads it. A player's save keeps the
 * entries (utils/lastingChanges.ts), and two from one source add up.
 *
 * Written under the character's row lock with the current hit points no higher
 * than the maximum it leaves (sheetHp.ts), then sent as any change to a sheet
 * is. A maximum of 0 is death (SRD 5.1, a vampire's bite): said to the DM
 * alone, never carried out.
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { characterInCampaign } from '../utils/characterCampaign';
import type { CharacterHpInfo } from '../utils/characterHp';
import { rollDice } from '../utils/dice-parser';
import { readJsonObject, toJson } from '../utils/prisma-json';
import { endedByRest, lastingAfter, lastingChanges, lastingEntry, lastingSpellOf, loweredFurther, withoutLasting, type LastingChange, type LastingEnd, type LastingEntry } from '../utils/rules/effects/lasting';
import type { LastingEndRequest, LastingGive } from '../validators/effects';
import { FIFTH_EDITION_ACTIVE_EFFECTS_MAX } from '../validators/game-systems/sheetLimits';
import { getState } from '../websocket/initiativeState';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { campaignEffectsMode, type EffectMember, type EffectOutcome } from './effects';
import { toGms, tellGms } from './falls';
import { resendInitiativeState } from './initiative';
import { emitHitPoints, hitPointsSent, hpMaxBonuses, withinMaximum } from './sheetHp';

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

/**
 * `change` applied to the 5E sheet as stored now, under its row's lock; the new sheet, or why not. `within`: written with it in
 * the same transaction, which it stops by throwing.
 */
async function changeSheet<T extends object>(
  campaignId: string, characterId: string,
  change: (sheet: Record<string, unknown>) => { sheet: Record<string, unknown>; answer: T } | { error: string },
  within?: (tx: Prisma.TransactionClient, answer: T) => Promise<void>,
): Promise<{ error: string } | { character: Character; answer: T }> {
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
    const bonus = (await hpMaxBonuses(tx, campaignId, [{ id: characterId, gameSystem: character.gameSystem, data: toJson(changed.sheet) }])).get(characterId)?.all ?? 0;
    const updated = await tx.character.update({ where: { id: characterId }, data: { data: toJson(withinMaximum(changed.sheet, bonus)) } });
    await within?.(tx, changed.answer);
    return { character: updated, answer: changed.answer };
  });
}

/** The changed sheet to those who may read it, its hit points to those who may read them, and a fight's order with the speeds. The hit points as the DM reads them. */
async function sendSheet(io: Server, campaignId: string, character: Character): Promise<CharacterHpInfo | null> {
  await bestEffort('lasting.sheet', () => emitCharacterUpdated(campaignId, character, { characterId: character.id, tokensChanged: false }));
  await bestEffort('lasting.hp', () => emitHitPoints(io, campaignId, character.id));
  if (getState(campaignId).active) await bestEffort('lasting.initiative', () => resendInitiativeState(io, campaignId));
  return (await hitPointsSent(campaignId, [character]))(character.id, true);
}

/** Tell the DM, and no one else, that a character's hit point maximum is 0: it dies, which the DM carries out. */
export const sayMaximumZero = (campaignId: string, name: string, source: string): Promise<void> =>
  tellGms(campaignId, source, `The hit point maximum of ${name} is 0: ${name} dies. That is yours to carry out.`);

const holdsEntry = (sheet: Record<string, unknown>, entry: LastingEntry): { sheet: Record<string, unknown> } | { error: string } => {
  const held = Array.isArray(sheet.activeEffects) ? sheet.activeEffects : [];
  if (held.length >= FIFTH_EDITION_ACTIVE_EFFECTS_MAX) return { error: `A sheet keeps at most ${FIFTH_EDITION_ACTIVE_EFFECTS_MAX} effects. End one first.` };
  return { sheet: { ...sheet, activeEffects: [...held, entry] } };
};

/** Give a character a lasting change and send it. A curse it bears already is not given twice: `id` is then the one it bears. `within` as in changeSheet. */
export async function giveLasting(
  io: Server, campaignId: string, characterId: string, change: LastingChange, given: { source: string; ends: LastingEnd },
  within?: (tx: Prisma.TransactionClient, id: string) => Promise<void>,
): Promise<{ error: string } | { id: string; hp: CharacterHpInfo | null; dies: boolean; character: Character }> {
  const entry = lastingEntry(change, { id: randomUUID(), source: given.source, ends: given.ends, givenAt: new Date().toISOString() });
  const outcome = await changeSheet<{ id: string }>(campaignId, characterId, (sheet) => {
    const borne = change.kind === 'curse' ? lastingChanges(sheet).find((e) => e.name === change.name && e.lasting.ends === given.ends) : undefined;
    if (borne) return { sheet, answer: { id: borne.id } };
    const next = holdsEntry(sheet, entry);
    return 'error' in next ? next : { ...next, answer: { id: entry.id } };
  }, within && ((tx, { id }) => within(tx, id)));
  if ('error' in outcome) return outcome;
  const { character, answer: { id } } = outcome;
  const hp = await sendSheet(io, campaignId, character);
  const dies = (change.kind === 'hpMax' || (change.kind === 'score' && change.ability === 'con')) && hp?.max === 0;
  if (dies) await sayMaximumZero(campaignId, character.name, given.source);
  return { id, hp, dies, character };
}

/** The DM gives a character a lasting change. `dies`: it brought the hit point maximum to 0. */
export async function giveLastingChange(io: Server, member: EffectMember, data: LastingGive): Promise<EffectOutcome<{ id: string; hp: CharacterHpInfo | null; dies: boolean }>> {
  if (member.role !== 'GM') return refuse('Only the DM can give a lasting change');
  const given = await giveLasting(io, member.campaignId, data.characterId, data.change, { source: data.source, ends: data.ends });
  if ('error' in given) return refuse(given.error);
  return { ok: true, id: given.id, hp: given.hp, dies: given.dies };
}

/** The DM ends lasting changes on a character: one by hand, or those a spell ends. The ids ended. */
export async function endLastingChange(io: Server, member: EffectMember, data: LastingEndRequest): Promise<EffectOutcome<{ ended: string[]; hp: CharacterHpInfo | null }>> {
  if (member.role !== 'GM') return refuse('Only the DM can end a lasting change');
  const named = (e: LastingEntry) => (data.id === undefined || e.id === data.id) && (data.by === undefined || e.lasting.ends === data.by);
  const outcome = await changeSheet<{ ended: string[] }>(member.campaignId, data.characterId, (sheet) => {
    const after = withoutLasting(sheet, named);
    if (after.ended.length === 0 && data.id !== undefined) return { error: data.by ? 'That spell does not end that change' : 'Lasting change not found' };
    return { sheet: after.sheet, answer: { ended: after.ended.map((e) => e.id) } };
  });
  if ('error' in outcome) return refuse(outcome.error);
  const { ended } = outcome.answer;
  const hp = ended.length > 0 ? await sendSheet(io, member.campaignId, outcome.character) : (await hitPointsSent(member.campaignId, [outcome.character]))(data.characterId, true);
  return { ok: true, ended, hp };
}

/**
 * A cast of Greater Restoration or Remove Curse that went through (combatEvents.ts carryOut, so after Counterspell), at the characters
 * it names. For each that bears changes the spell ends, the DM gets the choice (`character.lasting.offer`, to the DMs alone).
 * `automation.effects` auto ends the one that fits by itself and asks where more do; manual does nothing. The caster is told
 * nothing: their answer is the same with and without a change.
 */
export async function endBySpell(io: Server, campaignId: string, spell: string, characterIds: readonly string[]): Promise<void> {
  const by = lastingSpellOf(spell);
  if (!by || characterIds.length === 0) return;
  const mode = await campaignEffectsMode(campaignId);
  if (mode === 'manual') return;
  const sheets = await prisma.character.findMany({ where: { id: { in: [...characterIds] }, campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, name: true, gameSystem: true, data: true } });
  for (const { id, name, gameSystem, data } of sheets) {
    const fits = lastingChanges(sheetAsRead(gameSystem, data)).filter((e) => e.lasting.ends === by);
    if (fits.length === 0) continue;
    if (mode === 'auto' && fits.length === 1) {
      const ended = await endLastingChange(io, { campaignId, userId: '', role: 'GM' }, { characterId: id, id: fits[0].id, by });
      if (ended.ok) await tellGms(campaignId, spell, `${spell} ends ${fits[0].name} on ${name}.`);
      continue;
    }
    const offer = { characterId: id, name, by, changes: fits.map((e) => ({ id: e.id, name: e.name, source: e.source })) };
    await toGms(campaignId, 'character.lasting.offer', (s) => s.emit('character.lasting.offer', offer));
  }
}

/**
 * Time the DM lets pass (effectClock.ts passTime), on every character of the campaign: a rest ends the lasting changes it ends,
 * and a curse with a `daily` loss takes it for each 24 hours that are full. `byHand` (`automation.effectClock` manual) changes
 * neither: the DM is told. How many ended.
 */
export async function passLasting(io: Server, campaignId: string, { minutes, rest, byHand }: { minutes: number; rest: 'short' | 'long' | null; byHand: boolean }): Promise<number> {
  const meant = (e: LastingEntry) => (!!rest && endedByRest(e, rest)) || !!e.lasting.daily;
  const sheets = await prisma.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, name: true, gameSystem: true, data: true } });
  let count = 0;
  for (const sheet of sheets) {
    const { id, name } = sheet;
    if (!lastingChanges(sheet.data).some(meant)) continue;
    await bestEffort('lasting.time', async () => {
      const was = (await hitPointsSent(campaignId, [sheet]))(id, true)?.max ?? 0;
      const outcome = await changeSheet<{ ended: number; said: Array<{ source: string; text: string }>; lowered?: string }>(campaignId, id, (stored) => {
        const said: Array<{ source: string; text: string }> = [];
        const over = (e: LastingEntry) => !!rest && endedByRest(e, rest);
        if (byHand) for (const e of lastingChanges(stored).filter(over)) said.push({ source: e.source, text: `${name}, ${e.name}: a ${rest} rest ends it. End it by hand.` });
        const { sheet, ended } = byHand ? { sheet: stored, ended: [] } : withoutLasting(stored, over);
        let lowered: string | undefined;
        const kept = new Set<unknown>(lastingChanges(sheet));
        const activeEffects = (Array.isArray(sheet.activeEffects) ? sheet.activeEffects : []).map((e: unknown) => {
          if (!kept.has(e)) return e;
          const { entry, days } = lastingAfter(e as LastingEntry, minutes);
          if (days === 0) return entry;
          const dice = entry.lasting.daily!.dice;
          const every = `${days === 1 ? '24 hours' : `${days} times 24 hours`} of ${entry.name} on ${name}`;
          if (byHand) { said.push({ source: entry.source, text: `${every}: lower its hit point maximum by ${dice}${days === 1 ? '' : ' each'}, by hand.` }); return entry; }
          let loss = 0;
          // shortcut: a year at once is enough to end any maximum, count the rest if a table ever passes more.
          for (let day = 0; day < Math.min(days, 366); day++) loss += rollDice(dice).total;
          said.push({ source: entry.source, text: `${every}: its hit point maximum falls by ${loss} (${dice}${days === 1 ? '' : ' each'}).` });
          lowered = entry.source;
          return loweredFurther(entry, loss);
        });
        return { sheet: { ...sheet, activeEffects }, answer: { ended: ended.length, said, ...(lowered && { lowered }) } };
      });
      if ('error' in outcome) return;
      const { ended, said, lowered } = outcome.answer;
      count += ended;
      const hp = await sendSheet(io, campaignId, outcome.character);
      for (const { source, text } of said) await tellGms(campaignId, source, text);
      if (lowered && was > 0 && hp?.max === 0) await sayMaximumZero(campaignId, name, lowered);
    });
  }
  return count;
}
