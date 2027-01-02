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
 * The activities with checks (carousing, selling a magic item, gambling, work, religious service, research where the DM asks for
 * some) are rolled after that too, each for the character's player and the DM. What they bring is added to the purse, and a
 * complication by its chance is told to the DM alone, with the campaign's table named `Downtime complications` rolled where there
 * is one. SRD 5.1 prints no numbers for them: cost, days, DCs and gains are the DM's.
 * shortcut: the gain is a second write of the sheet: should the server stop between the two, the DM adds the coins by hand.
 *
 * Finished level training is kept on the character's row (`trainedForLevel`), which no sheet save writes (routes/characters.ts).
 *
 * The request's id on each sheet (`downtime.applied`, the last few) says that the days were written there: a repeat takes nothing twice.
 * The campaign's time passes with the first request of an id that writes a sheet, the last hours of it as a long rest, so
 * that nothing that lasts until one outlives the days. The same sheets keep for a repeat whether it did
 * (`downtime.passed`, `downtime.stood`); of days applied before they did, nobody can say.
 */

import { Prisma, type Character } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import { ownerStillIn } from '../utils/characterCampaign';
import { APPLIED_MAX, downtimeOf, keptDowntime, projectsAfter, ventureGain, type DowntimeOutcome, type Venture } from '../utils/downtime';
import { purseOf, purseWith } from '../utils/rules/dayRules';
import { findSkill, formatModifier, skillLabel } from '../utils/rules/fifthEdition';
import logger from '../utils/logger';
import { holdCharacter } from '../utils/memberCharacters';
import { toJson } from '../utils/prisma-json';
import { sheetIsDead } from '../utils/rules/hitPoints';
import { restMinutes, tableRulesOf } from '../utils/rules/tableRules';
import type { DowntimeApply, DowntimePreview } from '../validators/downtime';
import { bestEffort, emitCharacterUpdated, getSocketInstance } from '../websocket/utils';
import { passTime, playerController, rollOneDie, rollRowSave, skillCheck, d20Ruling } from './effectClock';
import { termsReadBy } from './effects';
import { gmRoller, rollForMember, type DiceRoller } from './dice';
import { rollForGm } from './libraryTables';
import type { StoredTable, TableRow } from './randomTables';
import { checkBonus, askRoll, type RollGiven } from './rollRequests';
import { passControlTime } from './effectControl';
import { passLongRests } from './longRest';
import { clearPace } from './travelPace';
import { passCalendar } from './calendar';
import { endNight } from './nightWatch';
import { passSceneTime } from './sceneSaves';
import { typedExpression, typedWords } from './typedRolls';
import { firstDieIs } from '../utils/foretold';
import { tellGms } from './falls';
import { throwsRealDice } from './realDice';

/** `refused`: the days do not allow it (`reason`). `not-found` names the id alone. `short`: the purse does not pay for it, nothing is written. */
export type DowntimeStatus = 'ready' | 'applied' | 'short' | 'refused' | 'already-applied' | 'by-hand' | 'dead' | 'not-found';
export interface DowntimeResult extends Partial<DowntimeOutcome> { characterId: string; name?: string; status: DowntimeStatus; reason?: string; /** The save after recuperating, once rolled; null where the server cannot. */ ventured?: Ventured; /** Its player rolls real dice and is asked for the save or the checks: what comes of them is told to the DMs. */ asked?: true; saved?: { total: number | null; passed: boolean } | null }

/** What the checks of an activity came to. A check without a total is the DM's to roll: its bonus cannot be read. */
export interface Ventured { checks: Array<{ skill: string; dc: number; total: number | null; passed: boolean | null }>; gainCp: number; /** The DM's alone: the d100 came up within the chance; `text` what the table says. */ complication?: { text?: string } }

/** The campaign's own table of this name is the one rolled for a complication. */
export const COMPLICATION_TABLE = 'Downtime complications';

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
    // A night that waits is over before the days pass.
    await endNight(campaignId);
    if (minutes > rest) await passTime(io, campaignId, { minutes: minutes - rest });
    await passTime(io, campaignId, minutes >= rest ? { rest: 'long' } : { minutes });
    await passSceneTime(campaignId, minutes);
    await passControlTime(campaignId, minutes);
    await passLongRests(campaignId, userId, rules, minutes, false);
    await passCalendar(campaignId, minutes);
    // Also where the days are too few for a long rest (slower rests).
    await clearPace(campaignId);
    return true;
  } catch (error) {
    // The sheets are written: the answer says that the time did not pass, and the DM lets it pass by time.pass.
    logger.error('The days between adventures did not pass; their costs stand', { err: error });
    return false;
  }
}

/** One check of a character away from the map, as a check the DM asks for is rolled: for its player and the DM, or the DM alone. */
async function rollVentureCheck(campaignId: string, character: Character, { skill, dc }: { skill: string; dc: number }, asks = false): Promise<Ventured['checks'][number]> {
  const unread = { skill, dc, total: null, passed: null };
  const player = await playerController(campaignId, character.userId);
  const by = player ?? await gmRoller(campaignId);
  const { ability } = findSkill(skill)!;
  const row = { targetCharacterId: character.id, targetTokenId: null };
  // What only the DM knows of is not in a roll the player reads.
  const bonus = by && await checkBonus(campaignId, character.data, null, row, { kind: 'skill', ability, skill }, !player);
  if (!by || !bonus) return unread;
  const made = await skillCheck(campaignId, { id: '', characterId: character.id, conditions: [] }, skill, ability, `1d20${formatModifier(bonus.total)}`, !player);
  const label = `${skillLabel(skill)} Check`;
  const io = getSocketInstance();
  const terms = await termsReadBy(campaignId, by, row, [...bonus.terms, ...(made.terms ?? [])]);
  const roll = (roller: DiceRoller, { typed, face }: RollGiven = {}) => rollForMember(io, roller, {
    expression: typed ? typedExpression(typed) : face !== undefined ? made.expression.replace(/^2d20k[hl]1/, '1d20') : made.expression, terms, characterName: character.name, sheetId: character.id,
    purpose: `${label} between adventures${typed ? typedWords(typed) : ''}`, label, kind: 'check', secret: true,
  }, undefined, face !== undefined ? firstDieIs(face) : undefined, undefined, undefined, made.floor);
  if (asks) {
    const d20 = d20Ruling(made.ruled);
    const answered = await askRoll(io, campaignId, { characterId: character.id, tokenId: null, name: character.name, check: { kind: 'skill', ability, skill }, label, dc, showDc: false, ...(d20 && { d20 }) }, async (member, given) => {
      const done = await roll(member.role === 'PLAYER' ? { campaignId, userId: member.userId, role: 'PLAYER' } : by, given);
      return done.ok ? { total: done.roll.result, passed: done.roll.result >= dc, rollId: done.roll.id } : null;
    });
    return answered ? { skill, dc, total: answered.total, passed: answered.passed } : unread;
  }
  const rolled = await roll(by);
  return rolled.ok ? { skill, dc, total: rolled.roll.result, passed: rolled.roll.result >= dc } : unread;
}

/** The days' checks and save of a player who rolls real dice: asked one after the other, and the DMs are told what came of them. */
async function askForDays(campaignId: string, userId: string, character: Character, { venture, save }: DowntimeResult): Promise<void> {
  const tell = (text: string) => tellGms(campaignId, 'Downtime', `${character.name}: ${text}`);
  if (venture) {
    const { checks, gainCp, complication } = await runVenture(campaignId, userId, character, venture, true);
    await tell([
      ...checks.map((c) => `${skillLabel(c.skill)} ${c.total === null ? 'is yours to judge' : `${c.total}, ${c.passed ? 'passed' : 'failed'}`}`),
      ...(gainCp > 0 ? [`brings ${gainCp / 100} gp`] : []), ...(complication ? [`a complication${complication.text ? `: ${complication.text}` : ''}`] : []),
    ].join('. '));
  }
  if (!save) return;
  const rolled = await rollRowSave(getSocketInstance(), campaignId, { targetCharacterId: character.id, targetTokenId: null, hidden: false }, save.ability, 'Recuperating', save.dc, undefined, { keptTo: await playerController(campaignId, character.userId), mayAsk: true });
  await tell(`the save after recuperating ${!rolled || rolled.passed === null ? 'is yours to judge' : `${rolled.passed ? 'succeeds' : 'fails'}${rolled.total === null ? '' : ` with ${rolled.total}`}`}.`);
}

/** Roll an activity's checks, add what they bring to the purse, and see whether a complication comes of it. */
async function runVenture(campaignId: string, userId: string, character: Character, venture: Venture, asks = false): Promise<Ventured> {
  const checks: Ventured['checks'] = [];
  for (const check of venture.checks) checks.push(await rollVentureCheck(campaignId, character, check, asks));
  const gainCp = ventureGain(venture, checks.filter((c) => c.passed).length);
  if (gainCp > 0) {
    const updated = await prisma.$transaction(async (tx) => {
      if ((await holdCharacter(tx, character.id))?.campaignId !== campaignId) return null;
      const row = await tx.character.findUniqueOrThrow({ where: { id: character.id } });
      const sheet = (sheetAsRead(row.gameSystem, row.data) ?? {}) as Record<string, unknown>;
      return tx.character.update({ where: { id: row.id }, data: { data: toJson({ ...sheet, currency: purseWith(purseOf(sheet.currency), gainCp) }) } });
    });
    if (updated) await bestEffort('downtime.gain', () => emitCharacterUpdated(campaignId, updated, { characterId: updated.id, userId, tokensChanged: false }));
  }
  const happens = venture.complication > 0 && rollOneDie(100) <= venture.complication;
  return { checks, gainCp, ...(happens && { complication: await complicationOf(campaignId, userId) }) };
}

/** What the campaign's table says of a complication, for the DM's answer alone; nothing where there is no such table. */
async function complicationOf(campaignId: string, userId: string): Promise<{ text?: string }> {
  try {
    const tables = new Map((await prisma.campaignTable.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } }))
      .map((t): [string, StoredTable] => [t.id, { id: t.id, name: t.name, die: t.die, rows: t.rows as unknown as TableRow[] }]));
    const table = [...tables.values()].find((t) => t.name.trim().toLowerCase() === COMPLICATION_TABLE.toLowerCase());
    const text = table && (await rollForGm(campaignId, userId, table, tables, false)).steps.map((s) => s.result).join(' ');
    return text ? { text } : {};
  } catch (error) {
    logger.warn('The table of complications could not be rolled', { err: error, campaignId });
    return {};
  }
}

type Applied = { downtimeId: string; days: number; characters: DowntimeResult[]; /** Whether the time has passed for this id, now or with an earlier request of it; null where that is not known. */ timePassed: boolean | null };

/**
 * The answers to each `downtimeId`, by campaign, for a request sent again after a lost one: promises, as the repeat may come while the
 * first is still rolling. Not on the sheet, whose player would read the complication there.
 * shortcut: kept in memory, so after a restart a repeat does not say what came of an activity.
 */
const answersTo = new Map<string, Array<Promise<Applied | null>>>();
const ANSWERS_KEPT = 1000;

/** Apply the days, once for a `downtimeId`: a repeat changes nothing, and is told what the first did: what its checks came to, and whether the time passed. */
export async function applyDowntime(campaignId: string, userId: string, request: DowntimeApply): Promise<Applied> {
  const key = `${campaignId}:${request.downtimeId}`;
  const answers = answersTo.get(key) ?? [];
  if (answers.length === 0 && answersTo.size >= ANSWERS_KEPT) answersTo.delete(answersTo.keys().next().value!);
  const applying = applyNow(campaignId, userId, request);
  answersTo.set(key, [...answers, applying.catch(() => null)].slice(-10));
  const answer = await applying;
  for (const other of await Promise.all(answersTo.get(key) ?? [])) {
    // The first may still have been letting the days pass as this one read the sheets.
    if (other?.timePassed) answer.timePassed = true;
    for (const result of answer.characters.filter((c) => c.status === 'already-applied')) {
      const ventured = other?.characters.find((c) => c.characterId === result.characterId)?.ventured;
      if (ventured) result.ventured = ventured;
    }
  }
  return answer;
}

/** Keep on these sheets that the days of this id passed, where they said that they had not. No save of theirs is refused for it: a sheet's save never writes `downtime` (utils/travelFields.ts). */
async function keepPassed(characterIds: string[], downtimeId: string): Promise<void> {
  const id = JSON.stringify([downtimeId]);
  await prisma.$executeRaw`UPDATE "Character" SET data = jsonb_set(jsonb_set(data, '{downtime,passed}', COALESCE(data #> '{downtime,passed}', '[]'::jsonb) || ${id}::jsonb), '{downtime,stood}', COALESCE(data #> '{downtime,stood}', '[]'::jsonb) - ${downtimeId}::text)
    WHERE id IN (${Prisma.join(characterIds)}) AND data #> '{downtime,applied}' @> ${id}::jsonb`;
}

async function applyNow(campaignId: string, userId: string, request: DowntimeApply): Promise<Applied> {
  const { downtimeId, days } = request;
  const rows = await charactersOf(campaignId, request.characters.map((c) => c.characterId));
  const results = new Map<string, DowntimeResult>();
  const written: Character[] = [];
  // One order for every request, so two at once wait for each other rather than deadlock.
  const inOrder = [...request.characters].sort((a, b) => (a.characterId < b.characterId ? -1 : 1));
  const { first, passedBefore } = await prisma.$transaction(async (tx) => {
    // Two requests of one id at once: the second waits here and finds the first one's sheets.
    await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
    const keeping = (list: 'applied' | 'passed' | 'stood') => tx.character.count({ where: { campaignId, data: { path: ['downtime', list], array_contains: [downtimeId] } } });
    const before = await keeping('applied');
    const passedBefore = before === 0 ? false : (await keeping('passed')) > 0 ? true : (await keeping('stood')) > 0 ? false : null;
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
      const applied = [downtimeId, ...(kept.applied ?? [])].slice(0, APPLIED_MAX);
      const still = (ids: string[] | undefined, own: boolean) => [...(own ? [downtimeId] : []), ...(ids ?? []).filter((id) => applied.includes(id))];
      const passed = still(kept.passed, passedBefore === true);
      // Until they have passed (keepPassed).
      const stood = still(kept.stood, passedBefore === false);
      const data = { ...sheet, currency: outcome.purse, downtime: { applied, ...(passed.length > 0 && { passed }), ...(stood.length > 0 && { stood }), ...(projects.length > 0 && { projects }) } };
      written.push(await tx.character.update({ where: { id: characterId }, data: { data: toJson(data), ...(outcome.trainedFor && { trainedForLevel: outcome.trainedFor }) } }));
      results.set(characterId, { ...told, ...outcome, status: 'applied' });
    }
    return { first: before === 0 && written.length > 0, passedBefore };
  });
  for (const character of written) await bestEffort('downtime.sheet', () => emitCharacterUpdated(campaignId, character, { characterId: character.id, userId, tokensChanged: false }));
  const passesNow = first && request.passTime === true && await passDays(campaignId, userId, days);
  if (passesNow) await bestEffort('downtime.passed', () => keepPassed(written.map((c) => c.id), downtimeId));
  // Once the days are over, and only for a sheet just written: a repeat rolls nothing.
  for (const character of written) {
    const result = results.get(character.id)!;
    if ((result.venture || result.save) && (await throwsRealDice(campaignId, { targetCharacterId: character.id }))) {
      result.asked = true;
      void bestEffort('downtime.asked', () => askForDays(campaignId, userId, character, result));
      continue;
    }
    if (result.venture) await bestEffort('downtime.venture', async () => { result.ventured = await runVenture(campaignId, userId, character, result.venture!); });
    if (!result.save) continue;
    await bestEffort('downtime.save', async () => {
      const keptTo = await playerController(campaignId, character.userId);
      const rolled = await rollRowSave(getSocketInstance(), campaignId, { targetCharacterId: character.id, targetTokenId: null, hidden: false }, result.save!.ability, 'Recuperating', result.save!.dc, undefined, { keptTo });
      result.saved = rolled && rolled.passed !== null ? { total: rolled.total, passed: rolled.passed } : null;
    });
  }
  return { downtimeId, days, characters: request.characters.map((c) => results.get(c.characterId)!), timePassed: passesNow || passedBefore };
}
