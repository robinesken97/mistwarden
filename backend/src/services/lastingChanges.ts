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
import { ABILITY_LABELS } from '../utils/rules/fifthEdition';
import { sheetAsRead } from '../legacy/sheetConversion';
import { characterInCampaign } from '../utils/characterCampaign';
import type { CharacterHpInfo } from '../utils/characterHp';
import { rollDice } from '../utils/dice-parser';
import { readJsonObject, toJson } from '../utils/prisma-json';
import {
  LASTING_RESULTS, endedByRest, endedBySpell, lastingAfter, lastingChanges, lastingEntry, lastingKind, lastingName, lastingScore, lastingSpellOf, loweredFurther, resultAfter, withoutLasting,
  type LastingChange, type LastingEnd, type LastingEntry, type LastingKind,
} from '../utils/rules/effects/lasting';
import type { LastingEndRequest, LastingGive } from '../validators/effects';
import { FIFTH_EDITION_ACTIVE_EFFECTS_MAX } from '../validators/game-systems/sheetLimits';
import { getState } from '../websocket/initiativeState';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { answeredOnce } from './answeredOnce';
import { campaignEffectsMode, endEffect, type EffectMember, type EffectOutcome } from './effects';
import { endedOn } from './spellResults';
// A cycle (effectClock.ts imports this file), used at call time only.
import { rollRowSave } from './effectClock';
import { goOnWhileAsked } from './realDice';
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

/**
 * The changed sheet to those who may read it, its hit points to those who may read them, and a fight's order with the speeds;
 * without `numbers` (nothing the sheet counts changed) the sheet alone. The hit points as the DM reads them.
 */
async function sendSheet(io: Server, campaignId: string, character: Character, numbers = true): Promise<CharacterHpInfo | null> {
  await bestEffort('lasting.sheet', () => emitCharacterUpdated(campaignId, character, { characterId: character.id, tokensChanged: false }));
  if (numbers) await bestEffort('lasting.hp', () => emitHitPoints(io, campaignId, character.id));
  if (numbers && getState(campaignId).active) await bestEffort('lasting.initiative', () => resendInitiativeState(io, campaignId));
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

/** Whether a change counts in the sheet's numbers. */
const numbered = (e: LastingEntry): boolean => e.modifiers.some((m) => m.kind === 'bonus' || m.kind === 'set');

/** Give a character a lasting change and send it. A curse it bears already is not given twice: `id` is then the one it bears. `within` as in changeSheet. */
export async function giveLasting(
  io: Server, campaignId: string, characterId: string, change: LastingChange, given: { source: string; ends: LastingEnd },
  within?: (tx: Prisma.TransactionClient, id: string) => Promise<void>,
): Promise<{ error: string } | { id: string; hp: CharacterHpInfo | null; dies: boolean; character: Character }> {
  const entry = lastingEntry(change, { id: randomUUID(), source: given.source, ends: given.ends, givenAt: new Date().toISOString() });
  const outcome = await changeSheet<{ id: string }>(campaignId, characterId, (sheet) => {
    const borne = change.kind === 'curse' ? lastingChanges(sheet).find((e) => e.name === change.name && e.lasting.ends === given.ends)
      : change.kind === 'spell' ? lastingChanges(sheet).find((e) => e.lasting.spell?.key === change.spell) : undefined;
    if (borne) return { sheet, answer: { id: borne.id } };
    const next = holdsEntry(sheet, entry);
    return 'error' in next ? next : { ...next, answer: { id: entry.id } };
  }, within && ((tx, { id }) => within(tx, id)));
  if ('error' in outcome) return outcome;
  const { character, answer: { id } } = outcome;
  const hp = await sendSheet(io, campaignId, character, id === entry.id && numbered(entry));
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

/** The DMs' open cards drop these changes; with `eventId` the card of that cast, answered, goes from all of them. */
export const sayClosed = (campaignId: string, characterId: string, ids: string[], eventId?: string): Promise<void> =>
  toGms(campaignId, 'character.lasting.closed', (s) => s.emit('character.lasting.closed', { characterId, ids, ...(eventId && { eventId }) }));

type Ended = EffectOutcome<{ ended: string[]; hp: CharacterHpInfo | null }>;
const answered = answeredOnce<Ended>();

/**
 * The DM ends lasting changes on a character: one by hand (`id`), or those a spell ends (`by`), the `ids` offered of them. The
 * ids ended. With `eventId` it answers that cast's offer, once: a second DM's answer is told the first's and does nothing.
 */
export async function endLastingChange(io: Server, member: EffectMember, data: LastingEndRequest): Promise<Ended> {
  if (member.role !== 'GM') return refuse('Only the DM can end a lasting change');
  return answered({ campaignId: member.campaignId, userId: '' }, data.eventId && `${data.characterId}:${data.eventId}`, () => end(io, member, data));
}

async function end(io: Server, member: EffectMember, data: LastingEndRequest): Promise<Ended> {
  const named = (e: LastingEntry) => (data.id === undefined || e.id === data.id) && (data.ids === undefined || data.ids.includes(e.id)) && (data.by === undefined || endedBySpell(e, data.by));
  let numbers = false;
  const outcome = await changeSheet<{ ended: string[] }>(member.campaignId, data.characterId, (sheet) => {
    const after = withoutLasting(sheet, named);
    if (after.ended.length === 0 && data.id !== undefined) return { error: data.by ? 'That spell does not end that change' : 'Lasting change not found' };
    numbers = after.ended.some(numbered);
    return { sheet: after.sheet, answer: { ended: after.ended.map((e) => e.id) } };
  });
  if ('error' in outcome) return refuse(outcome.error);
  const { ended } = outcome.answer;
  // What a spell left as an effect of the table ends with them (Geas): only where a spell ends it, by the ids offered.
  if (data.by && data.ids) {
    for (const row of await endedOn(member.campaignId, data.by, { characterIds: [data.characterId] })) {
      if (data.ids.includes(row.id) && (await endEffect(io, member, row.id)).ok) ended.push(row.id);
    }
  }
  answered.acted({ ok: true, ended, hp: null });
  const hp = ended.length > 0 ? await sendSheet(io, member.campaignId, outcome.character, numbers) : (await hitPointsSent(member.campaignId, [outcome.character]))(data.characterId, true);
  if (ended.length > 0 || data.eventId) await sayClosed(member.campaignId, data.characterId, ended, data.eventId);
  return { ok: true, ended, hp };
}

/** One choice of the card: the changes it ends, and what it says (`ability`, `amount`: a score's, for its symbol and short words). */
interface LastingChoice { id: string; ids: string[]; name: string; source: string; kind: LastingKind; ability?: string; amount?: number }

/** What the DM is offered of these: the reductions of one ability score are one choice (SRD 5.1, Greater Restoration), every other change is its own. */
function choicesOf(entries: readonly LastingEntry[]): LastingChoice[] {
  const choices: LastingChoice[] = [];
  for (const entry of entries) {
    const kind = lastingKind(entry);
    const score = lastingScore(entry);
    const same = kind === 'scoreLower' ? choices.find((c) => c.kind === kind && c.ability === score?.ability) : undefined;
    if (!same) {
      choices.push({ id: entry.id, ids: [entry.id], name: entry.name, source: entry.source, kind, ...score });
      continue;
    }
    same.ids.push(entry.id);
    same.amount! += score!.amount;
    same.name = lastingName({ kind: 'score', ability: score!.ability, reduceBy: same.amount! });
    if (!same.source.split(', ').includes(entry.source)) same.source += `, ${entry.source}`;
  }
  return choices;
}

/**
 * A cast of Greater Restoration or Remove Curse that went through (combatEvents.ts carryOut, so after Counterspell), at the characters
 * it names. For each that bears changes the spell ends, the DMs get the choice (`character.lasting.offer`, to the DMs alone).
 * `automation.effects` auto ends a DM's cast's one fit by itself and asks where more fit; a player's cast (`byDm` false) always
 * asks, as a player's combat event waits for the DM; manual does nothing. The caster is told nothing: their answer is the same
 * with and without a change.
 */
export async function endBySpell(io: Server, campaignId: string, spell: string, characterIds: readonly string[], cast: { eventId: string; byDm: boolean }, /** Its targets without a character. */ tokenIds: readonly string[] = []): Promise<void> {
  const by = lastingSpellOf(spell);
  if (!by || characterIds.length + tokenIds.length === 0) return;
  const mode = await campaignEffectsMode(campaignId);
  if (mode === 'manual') return;
  const rows = await endedOn(campaignId, by, { characterIds, tokenIds });
  for (const row of rows.filter((r) => r.tokenId)) {
    const ends = mode === 'auto' && cast.byDm && (await endEffect(io, { campaignId, userId: '', role: 'GM' }, row.id)).ok;
    await tellGms(campaignId, spell, `${spell} ends ${row.name} on its target${ends ? '' : '. End it by hand'}.`, row.tokenId!);
  }
  const sheets = await prisma.character.findMany({ where: { id: { in: [...characterIds] }, campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, name: true, gameSystem: true, data: true } });
  for (const { id, name, gameSystem, data } of sheets) {
    const fits = lastingChanges(sheetAsRead(gameSystem, data)).filter((e) => endedBySpell(e, by));
    const left = rows.filter((r) => r.characterId === id);
    if (fits.length + left.length === 0) continue;
    const changes: LastingChoice[] = [...choicesOf(fits), ...left.map((r) => ({ id: r.id, ids: [r.id], name: r.name, source: 'A spell', kind: 'curse' as const }))];
    if (mode === 'auto' && cast.byDm && changes.length === 1) {
      const ended = await endLastingChange(io, { campaignId, userId: '', role: 'GM' }, { characterId: id, ids: changes[0].ids, by });
      if (ended.ok) await tellGms(campaignId, spell, `${spell} ends ${changes[0].name} on ${name}.`);
      continue;
    }
    const offer = { characterId: id, eventId: cast.eventId, name, by, changes };
    await toGms(campaignId, 'character.lasting.offer', (s) => s.emit('character.lasting.offer', offer));
  }
}

/** The saves a spell's result asks for every 30 days (Feeblemind): rolled, and a success ends it, by `automation.effects` as a turn's save is. */
async function repeatSave(io: Server, campaignId: string, character: Pick<Character, 'id' | 'name'>, { entry, saves }: { entry: LastingEntry; saves: number }): Promise<void> {
  const { key, dc } = entry.lasting.spell!;
  const { name, ability, days } = LASTING_RESULTS[key];
  const mode = await campaignEffectsMode(campaignId);
  const asks = `${name} on ${character.name}: ${days} days have passed`;
  const byHand = () => tellGms(campaignId, name, `${asks}. Its ${ABILITY_LABELS[ability]} save${dc === null ? '' : `, DC ${dc},`} is due${saves > 1 ? ` ${saves} times` : ''}. A success ends it.`);
  if (mode === 'manual') return byHand();
  // shortcut: a year of saves at once ends the matter for any table.
  for (let i = 0; i < Math.min(saves, 12); i++) {
    const saved = await rollRowSave(io, campaignId, { targetCharacterId: character.id, targetTokenId: null, hidden: false }, ability, name, dc, undefined, { mayAsk: true });
    if (!saved || saved.passed === null) return byHand();
    if (!saved.passed) continue;
    const ended = mode === 'auto' && (await endLastingChange(io, { campaignId, userId: '', role: 'GM' }, { characterId: character.id, id: entry.id })).ok;
    return tellGms(campaignId, name, `${asks}, and its save succeeds. ${ended ? 'It ends.' : 'End it by hand.'}`);
  }
  await tellGms(campaignId, name, `${asks}, and its save fails. It goes on.`);
}

/**
 * Time the DM lets pass (effectClock.ts passTime), on every character of the campaign: a rest ends the lasting changes it ends,
 * and a curse with a `daily` loss takes it for each 24 hours that are full. `byHand` (`automation.effectClock` manual) changes
 * neither: the DM is told. How many ended.
 */
export async function passLasting(io: Server, campaignId: string, { minutes, rest, byHand }: { minutes: number; rest: 'short' | 'long' | null; byHand: boolean }): Promise<number> {
  const meant = (e: LastingEntry) => (!!rest && endedByRest(e, rest)) || !!e.lasting.daily || !!e.lasting.spell;
  const sheets = await prisma.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, name: true, gameSystem: true, data: true } });
  let count = 0;
  for (const sheet of sheets) {
    const { id, name } = sheet;
    if (!lastingChanges(sheet.data).some(meant)) continue;
    await bestEffort('lasting.time', async () => {
      const was = (await hitPointsSent(campaignId, [sheet]))(id, true)?.max ?? 0;
      let numbers = false;
      const outcome = await changeSheet<{ ended: string[]; said: Array<{ source: string; text: string }>; lowered?: string; due?: { entry: LastingEntry; saves: number } }>(campaignId, id, (stored) => {
        const said: Array<{ source: string; text: string }> = [];
        const over = (e: LastingEntry) => !!rest && endedByRest(e, rest);
        if (byHand) for (const e of lastingChanges(stored).filter(over)) said.push({ source: e.source, text: `${name}, ${e.name}: a ${rest} rest ends it. End it by hand.` });
        const { sheet, ended } = byHand ? { sheet: stored, ended: [] } : withoutLasting(stored, over);
        numbers = ended.some(numbered);
        let lowered: string | undefined;
        let due: { entry: LastingEntry; saves: number } | undefined;
        const kept = new Set<unknown>(lastingChanges(sheet));
        const activeEffects = (Array.isArray(sheet.activeEffects) ? sheet.activeEffects : []).map((e: unknown) => {
          if (!kept.has(e)) return e;
          const result = resultAfter(e as LastingEntry, minutes);
          if (result.saves > 0) due = result;
          if (result.entry.lasting.spell) return result.entry;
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
        return { sheet: { ...sheet, activeEffects }, answer: { ended: ended.map((e) => e.id), said, ...(lowered && { lowered }), ...(due && { due }) } };
      });
      if ('error' in outcome) return;
      const { ended, said, lowered } = outcome.answer;
      count += ended.length;
      const hp = await sendSheet(io, campaignId, outcome.character, numbers || !!lowered);
      if (ended.length > 0) await sayClosed(campaignId, id, ended);
      for (const { source, text } of said) await tellGms(campaignId, source, text);
      const { character, answer: { due } } = outcome;
      if (due) await goOnWhileAsked(campaignId, { targetCharacterId: character.id }, 'lasting.save', () => repeatSave(io, campaignId, character, due));
      if (lowered && was > 0 && hp?.max === 0) await sayMaximumZero(campaignId, name, lowered);
    });
  }
  return count;
}
