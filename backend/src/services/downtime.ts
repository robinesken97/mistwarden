// Added for Mistwarden on 2026-12-25.
/**
 * The days between adventures (SRD 5.1, Lifestyle Expenses, Downtime Activities, Services), entered by the DM for the
 * characters they name (routes/campaignDowntime.ts). utils/downtime.ts has what they cost and bring.
 *
 * - `previewDowntime` works it out and writes nothing.
 * - `applyDowntime` takes the coins from each sheet and keeps what is learned or made so far (`downtime.projects`). A purse
 *   that holds too little pays nothing and gets nothing: the DM picks another lifestyle. After three days of recuperating the
 *   save is rolled here, for the character's player and the DM to read, and what a success ends is the DM's to do.
 *
 * Finished level training is kept on the character's row (`trainedForLevel`), which no sheet save writes (routes/characters.ts).
 *
 * The request's id on each sheet (`downtime.applied`, the last few) says that the days were written there: a repeat takes nothing twice.
 * The campaign's time passes with the first request of an id that writes a sheet, the last hours of it as a long rest, so
 * that nothing that lasts until one outlives the days.
 */

import type { Character } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { ownerStillIn } from '../utils/characterCampaign';
import { APPLIED_MAX, downtimeOf, keptDowntime, projectsAfter, type DowntimeOutcome } from '../utils/downtime';
import logger from '../utils/logger';
import { holdCharacter } from '../utils/memberCharacters';
import { toJson } from '../utils/prisma-json';
import { sheetIsDead } from '../utils/rules/hitPoints';
import { restMinutes, tableRulesOf } from '../utils/rules/tableRules';
import type { DowntimeApply, DowntimePreview } from '../validators/downtime';
import { bestEffort, emitCharacterUpdated, getSocketInstance } from '../websocket/utils';
import { passTime, playerController, rollRowSave } from './effectClock';
import { passControlTime } from './effectControl';
import { passLongRests } from './longRest';
import { passCalendar } from './calendar';
import { passSceneTime } from './sceneSaves';

/** `refused`: the days do not allow it (`reason`). `not-found` names the id alone. `short`: the purse does not pay for it, nothing is written. */
export type DowntimeStatus = 'ready' | 'applied' | 'short' | 'refused' | 'already-applied' | 'by-hand' | 'dead' | 'not-found';
export interface DowntimeResult extends Partial<DowntimeOutcome> { characterId: string; name?: string; status: DowntimeStatus; reason?: string; /** The save after recuperating, once rolled; null where the server cannot. */ saved?: { total: number | null; passed: boolean } | null }

const NOT_HERE = 'Not a character of this campaign';
const DAY = 24 * 60;

type Row = Pick<Character, 'id' | 'name' | 'userId' | 'gameSystem' | 'data' | 'trainedForLevel'>;

/** Why nothing can be worked out for this character, or null. */
function barred(row: Row): Pick<DowntimeResult, 'status' | 'reason'> | null {
  if (row.gameSystem !== 'FIFTH_EDITION') return { status: 'by-hand', reason: 'Not a 5E character: work its days out by hand' };
  return sheetIsDead(row.data) ? { status: 'dead', reason: 'Dead: no costs' } : null;
}

const charactersOf = async (campaignId: string, ids: readonly string[]): Promise<Map<string, Row>> => {
  const rows = await prisma.character.findMany({ where: { id: { in: [...ids] }, campaignId }, select: { id: true, name: true, userId: true, gameSystem: true, data: true, trainedForLevel: true } });
  // One whose player left is this table's no more (services/travelDay.ts).
  const here = await Promise.all(rows.map(async (row) => ((await ownerStillIn(row.userId, campaignId)) ? [row] : [])));
  return new Map(here.flat().map((row) => [row.id, row]));
};

export async function previewDowntime(campaignId: string, request: DowntimePreview): Promise<{ days: number; characters: DowntimeResult[] }> {
  const rows = await charactersOf(campaignId, request.characters.map((c) => c.characterId));
  return { days: request.days, characters: request.characters.map(({ characterId, ...plan }): DowntimeResult => {
    const row = rows.get(characterId);
    if (!row) return { characterId, status: 'not-found', reason: NOT_HERE };
    const why = barred(row);
    if (why) return { characterId, name: row.name, ...why };
    const outcome = downtimeOf(sheetAsRead(row.gameSystem, row.data), request.days, plan, row.trainedForLevel);
    return { characterId, name: row.name, ...outcome, ...(outcome.refused ? { status: 'refused' as const, reason: outcome.refused } : { status: outcome.shortCp ? 'short' as const : 'ready' as const }) };
  }) };
}

/** The days pass for the campaign: the effects, the areas, the scene, the control and the long rests count them. True where they did. */
async function passDays(campaignId: string, userId: string, days: number): Promise<boolean> {
  try {
    const rules = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rules: true } }))?.rules;
    const minutes = days * DAY;
    const rest = restMinutes(tableRulesOf(rules).restVariant, 'long');
    const io = getSocketInstance();
    if (minutes > rest) await passTime(io, campaignId, { minutes: minutes - rest });
    await passTime(io, campaignId, minutes >= rest ? { rest: 'long' } : { minutes });
    await passSceneTime(campaignId, minutes);
    await passControlTime(campaignId, minutes);
    await passLongRests(campaignId, userId, rules, minutes, false);
    await passCalendar(campaignId, minutes);
    return true;
  } catch (error) {
    // The sheets are written: the answer says that the time did not pass, and the DM lets it pass by time.pass.
    logger.error('The days between adventures did not pass; their costs stand', { err: error });
    return false;
  }
}

export async function applyDowntime(campaignId: string, userId: string, request: DowntimeApply): Promise<{ downtimeId: string; days: number; characters: DowntimeResult[]; timePassed: boolean }> {
  const { downtimeId, days } = request;
  const rows = await charactersOf(campaignId, request.characters.map((c) => c.characterId));
  const results = new Map<string, DowntimeResult>();
  const written: Character[] = [];
  // One order for every request, so two at once wait for each other rather than deadlock.
  const inOrder = [...request.characters].sort((a, b) => (a.characterId < b.characterId ? -1 : 1));
  const first = await prisma.$transaction(async (tx) => {
    // Two requests of one id at once: the second waits here and finds the first one's sheets.
    await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
    const before = await tx.character.count({ where: { campaignId, data: { path: ['downtime', 'applied'], array_contains: [downtimeId] } } });
    for (const { characterId, ...plan } of inOrder) {
      const held = rows.has(characterId) && (await holdCharacter(tx, characterId))?.campaignId === campaignId;
      const row = held ? await tx.character.findUnique({ where: { id: characterId } }) : null;
      if (!row) { results.set(characterId, { characterId, status: 'not-found', reason: NOT_HERE }); continue; }
      const told = { characterId, name: row.name };
      const why = barred(row);
      if (why) { results.set(characterId, { ...told, ...why }); continue; }
      const sheet = (sheetAsRead(row.gameSystem, row.data) ?? {}) as Record<string, unknown>;
      const kept = keptDowntime(sheet);
      if (kept.applied?.includes(downtimeId)) { results.set(characterId, { ...told, status: 'already-applied', reason: 'These days are already applied to the character' }); continue; }
      const outcome = downtimeOf(sheet, days, plan, row.trainedForLevel);
      if (outcome.refused) { results.set(characterId, { ...told, ...outcome, status: 'refused', reason: outcome.refused }); continue; }
      if (outcome.shortCp) { results.set(characterId, { ...told, ...outcome, status: 'short' }); continue; }
      const projects = projectsAfter(kept, outcome.project);
      const data = { ...sheet, currency: outcome.purse, downtime: { applied: [downtimeId, ...(kept.applied ?? [])].slice(0, APPLIED_MAX), ...(projects.length > 0 && { projects }) } };
      written.push(await tx.character.update({ where: { id: characterId }, data: { data: toJson(data), ...(outcome.trainedFor && { trainedForLevel: outcome.trainedFor }) } }));
      results.set(characterId, { ...told, ...outcome, status: 'applied' });
    }
    return before === 0 && written.length > 0;
  });
  for (const character of written) await bestEffort('downtime.sheet', () => emitCharacterUpdated(campaignId, character, { characterId: character.id, userId, tokensChanged: false }));
  const timePassed = first && request.passTime === true ? await passDays(campaignId, userId, days) : false;
  // Once the days are over, and only for a sheet just written: a repeat rolls nothing.
  for (const character of written) {
    const result = results.get(character.id)!;
    if (!result.save) continue;
    await bestEffort('downtime.save', async () => {
      const keptTo = await playerController(campaignId, character.userId);
      const rolled = await rollRowSave(getSocketInstance(), campaignId, { targetCharacterId: character.id, targetTokenId: null, hidden: false }, result.save!.ability, 'Recuperating', result.save!.dc, undefined, { keptTo });
      result.saved = rolled && rolled.passed !== null ? { total: rolled.total, passed: rolled.passed } : null;
    });
  }
  return { downtimeId, days, characters: request.characters.map((c) => results.get(c.characterId)!), timePassed };
}
