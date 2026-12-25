// Added for Mistwarden on 2026-12-25.
/**
 * The DM enters a day of travel for the group (routes/campaignTravel.ts): the miles, and what the forced march, food and
 * water do to each character by SRD 5.1 (utils/travelDay.ts has the rules).
 *
 * - `previewTravel` works it out and rolls nothing.
 * - `applyTravel` rolls the saves here and follows the campaign's `effects` automation: `auto` writes the levels, `suggest`
 *   answers the numbers and writes nothing, `manual` rolls nothing either.
 * - `confirmTravel` writes the numbers the DM sends, as answered or changed.
 *
 * Nothing is kept between them. The day's id on each sheet (`lastTravelDay`) says that the day was written there: a repeat
 * writes nothing. The time passes, and the chat line is said, in the request that is the first to store the day on any
 * sheet of the campaign. Exhaustion 6 is death and always waits for the DM's confirm.
 *
 * Who is told: a save is a secret roll, its character's player's and the DM's. The sheet goes out as any change of it does
 * (emitCharacterUpdated), the food count to its owner and the DM alone (utils/travelFields.ts).
 */

import type { Character } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import logger from '../utils/logger';
import { ownerStillIn } from '../utils/characterCampaign';
import { holdCharacter } from '../utils/memberCharacters';
import { toJson } from '../utils/prisma-json';
import { heldEffectsOn, immuneConditions, tokensFollowSheetConditions } from '../utils/sheetConditions';
import { exhaustionLevel, sheetAbilityModifier } from '../utils/rules/fifthEdition';
import { diedOfExhaustion, sheetIsDead } from '../utils/rules/hitPoints';
import { travelDistance, travelPace, type TravelPace } from '../utils/rules/worldRules';
import { travelDay, travelNumbers, type AskSave, type Traveller, type TravelNumbers, type TravelOutcome } from '../utils/travelDay';
import type { CheckRequest } from '../validators/rollRequests';
import { rationOf, type TravelApply, type TravelConfirm, type TravelPreview } from '../validators/travel';
import { bestEffort, emitCharacterUpdated, getSocketInstance, sendSystemMessage } from '../websocket/utils';
import { passTime, playerController, rollRowSave } from './effectClock';
import { afterMaps } from './effectConditions';
import { passControlTime } from './effectControl';
import { campaignEffectsMode } from './effects';
import { emitHitPoints, hpMaxBonuses, withinMaximum } from './sheetHp';

type Mode = Awaited<ReturnType<typeof campaignEffectsMode>>;

/** `not-found` names the id alone. `waiting`: nothing written, confirm takes its numbers. */
export type TravelStatus = 'applied' | 'waiting' | 'already-applied' | 'by-hand' | 'dead' | 'not-found';
export interface TravelResult extends Partial<Omit<TravelOutcome, 'reasons'>> { characterId: string; name?: string; status: TravelStatus; reasons: string[] }

const NOT_HERE = 'Not a character of this campaign';
const ALREADY = 'This day is already applied to the character';

interface Found { id: string; name: string; userId: string; sheet: Record<string, unknown>; who: Traveller }

const found = (row: { gameSystem: string | null } | undefined): boolean => row?.gameSystem === 'FIFTH_EDITION';

/** The campaign's characters among `ids`. One whose player left is this table's no more, like one of another campaign. */
async function charactersOf(campaignId: string, ids: readonly string[]) {
  const rows = await prisma.character.findMany({ where: { id: { in: [...ids] }, campaignId }, select: { id: true, name: true, userId: true, gameSystem: true, data: true } });
  const here = await Promise.all(rows.map(async (row) => ((await ownerStillIn(row.userId, campaignId)) ? [row] : [])));
  return new Map(here.flat().map((row) => [row.id, row]));
}

/** Who of `ids` the rules can work the day out for, and what is said of the others, by id. */
async function travellersOf(campaignId: string, ids: readonly string[]): Promise<{ ready: Found[]; others: Map<string, TravelResult> }> {
  const rows = await charactersOf(campaignId, ids);
  const ready: Found[] = [];
  const others = new Map<string, TravelResult>();
  for (const characterId of new Set(ids)) {
    const row = rows.get(characterId);
    const other = (status: TravelStatus, reason: string) => others.set(characterId, { characterId, ...(row && { name: row.name }), status, reasons: [reason] });
    if (!row) { other('not-found', NOT_HERE); continue; }
    if (!found(row)) { other('by-hand', 'Not a 5E character: work its day out by hand'); continue; }
    const sheet = (sheetAsRead(row.gameSystem, row.data) ?? {}) as Record<string, unknown>;
    if (typeof (sheet.stats as { constitution?: { score?: unknown } } | undefined)?.constitution?.score !== 'number') { other('by-hand', 'Its sheet has no Constitution score: work its day out by hand'); continue; }
    if (sheetIsDead(sheet)) { other('dead', 'Dead: no march, food or water'); continue; }
    const immune = immuneConditions(['exhausted'], { sheet, applied: await heldEffectsOn(prisma, campaignId, { characterId }) })[0];
    ready.push({
      id: row.id, name: row.name, userId: row.userId, sheet,
      who: { ...travelNumbers(sheet), constitutionModifier: sheetAbilityModifier(sheet, 'constitution'), immune: immune ? immune.sources.join(', ') : null },
    });
  }
  return { ready, others };
}

const round = (miles: number) => Math.round(miles * 100) / 100;

/** What holds for the whole group: the distance and the pace's side rules, and the DM's check as `check.request` takes it. */
function journey(request: Pick<TravelPreview, 'pace' | 'hours' | 'difficultTerrain' | 'check'>, ready: readonly Found[]) {
  const { passivePerceptionModifier, canUseStealth, milesPerHour, milesPerDay } = travelPace(request.pace, request.difficultTerrain);
  const body: CheckRequest | null = request.check && ready.length
    ? { targets: ready.map((c) => ({ characterId: c.id })), check: { kind: 'skill', skill: 'survival' }, dc: request.check.dc }
    : null;
  return {
    miles: round(travelDistance(request.pace, request.hours, request.difficultTerrain).miles),
    pace: {
      name: request.pace, milesPerHour, milesPerDay, passivePerceptionModifier, canUseStealth,
      reasons: [
        ...(passivePerceptionModifier ? [`${passivePerceptionModifier} to passive Wisdom (Perception) scores`] : []),
        ...(canUseStealth ? ['Able to use Stealth'] : []),
        ...(request.difficultTerrain ? ['Difficult terrain: half the distance'] : []),
      ],
    },
    ...(request.check && { check: { purpose: request.check.purpose, request: body } }),
  };
}

const dayOf = (request: TravelPreview, characterId: string) => ({ hours: request.hours, hotWeather: request.hotWeather, ...rationOf(request.perCharacter, characterId)! });
const always = (passed: boolean): AskSave => () => ({ total: null, passed });

/** Inventory rows called "Rations", for the DM to see. Nothing is taken off. */
function rationsOf(sheet: Record<string, unknown>): Array<{ name: string; quantity: number }> {
  const items = Array.isArray(sheet.inventory) ? sheet.inventory as Array<{ name?: unknown; quantity?: unknown } | null> : [];
  return items.flatMap((item) => (typeof item?.name === 'string' && /^\s*rations?\b/i.test(item.name) ? [{ name: item.name, quantity: typeof item.quantity === 'number' ? item.quantity : 1 }] : []));
}

/** The day worked out, nothing rolled or written: what comes if every save succeeds, and if every one fails. */
export async function previewTravel(campaignId: string, request: TravelPreview) {
  const { ready, others } = await travellersOf(campaignId, request.characterIds);
  const worked = new Map<string, object>(others);
  for (const c of ready) {
    // Neither path asks the dice, so neither is ever left to the DM.
    const best = (await travelDay(c.who, dayOf(request, c.id), always(true)))!;
    const worst = (await travelDay(c.who, dayOf(request, c.id), always(false)))!;
    const bare = ({ total: _total, passed: _passed, ...save }: TravelOutcome['saves'][number]) => save;
    worked.set(c.id, {
      characterId: c.id, name: c.name, status: 'ready',
      // A march that may kill shortens the worst path; the best one names every save.
      saves: best.saves.map(bare),
      food: best.food, water: best.water, waterIfMarchFails: worst.water,
      before: best.before, best: best.after, worst: worst.after,
      reasons: best.reasons.filter((r) => !r.startsWith('Forced march')).concat(best.saves.some((s) => s.for === 'march') ? ['Forced march: a Constitution save for each hour beyond 8'] : []),
      rations: rationsOf(c.sheet),
    });
  }
  return { ...journey(request, ready), characters: [...new Set(request.characterIds)].map((id) => worked.get(id)!) };
}

// ── Writing ──

/** One travel request of a campaign at a time, so a double press rolls once. */
const busy = new Map<string, Promise<unknown>>();
async function inTurn<T>(campaignId: string, work: () => Promise<T>): Promise<T> {
  const run = (busy.get(campaignId) ?? Promise.resolve()).catch(() => undefined).then(work);
  busy.set(campaignId, run);
  try { return await run; } finally { if (busy.get(campaignId) === run) busy.delete(campaignId); }
}

interface Write { characterId: string; next: TravelNumbers; /** The numbers the day was worked out from; left out for the DM's own. */ from?: TravelNumbers }
type Written = 'applied' | 'already-applied' | 'changed' | 'not-found';

const same = (a: TravelNumbers, b: TravelNumbers) => a.exhaustionLevel === b.exhaustionLevel && a.needsExhaustion === b.needsExhaustion && a.daysWithoutFood === b.daysWithoutFood;

/** Store the numbers, all in one transaction and each under its row's lock, then tell the table. `first`: no sheet of the campaign held the day before. */
async function store(campaignId: string, userId: string, dayId: string, writes: readonly Write[]): Promise<{ outcomes: Map<string, Written>; first: boolean }> {
  const outcomes = new Map<string, Written>();
  const updated: Array<{ character: Character; hitPoints: boolean }> = [];
  // One order for every request, so two at once wait for each other rather than deadlock.
  const inOrder = [...writes].sort((a, b) => (a.characterId < b.characterId ? -1 : 1));
  const first = await prisma.$transaction(async (tx) => {
    const before = await tx.character.count({ where: { campaignId, data: { path: ['lastTravelDay'], equals: dayId } } });
    for (const { characterId, next, from } of inOrder) {
      const held = await holdCharacter(tx, characterId);
      const row = held?.campaignId === campaignId ? await tx.character.findUnique({ where: { id: characterId }, select: { gameSystem: true, data: true } }) : null;
      if (!row || !found(row)) { outcomes.set(characterId, 'not-found'); continue; }
      const sheet = (sheetAsRead(row.gameSystem, row.data) ?? {}) as Record<string, unknown>;
      if (sheet.lastTravelDay === dayId) { outcomes.set(characterId, 'already-applied'); continue; }
      if (from && !same(from, travelNumbers(sheet))) { outcomes.set(characterId, 'changed'); continue; }
      const tired = { ...sheet, ...next, needsExhaustion: Math.min(next.needsExhaustion, next.exhaustionLevel), lastTravelDay: dayId };
      const bonusOf = async (data: unknown) => (await hpMaxBonuses(tx, campaignId, [{ id: characterId, gameSystem: row.gameSystem, data }])).get(characterId)?.all ?? 0;
      const [was, now] = [await bonusOf(sheet), await bonusOf(tired)];
      // Exhaustion 4 halves the maximum, and the current hit points stay within it. No damage: no concentration save.
      const data = withinMaximum(tired, now);
      updated.push({ character: await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } }), hitPoints: was !== now || data !== tired });
      outcomes.set(characterId, 'applied');
    }
    return before === 0;
  });
  const maps = new Set<string>();
  for (const { character, hitPoints } of updated) {
    await bestEffort('travel.sheet', async () => {
      const changed = await tokensFollowSheetConditions(character.id);
      changed.forEach((id) => maps.add(id));
      await emitCharacterUpdated(campaignId, character, { characterId: character.id, userId, tokensChanged: changed.length > 0 });
      if (hitPoints) await emitHitPoints(getSocketInstance(), campaignId, character.id);
    });
  }
  await bestEffort('travel.maps', () => afterMaps(campaignId, [...maps]));
  return { outcomes, first: first && updated.length > 0 };
}

/** What follows the first store of a day: its hours pass, its miles are said. True where the time passed. */
async function afterStore(campaignId: string, request: { passTime?: boolean; announce?: boolean; hours?: number; pace?: TravelPace; difficultTerrain?: boolean }): Promise<boolean> {
  const { hours = 0, pace } = request;
  if (request.announce && pace && hours > 0) {
    const miles = round(travelDistance(pace, hours, request.difficultTerrain).miles);
    await sendSystemMessage(campaignId, `The group travels ${miles} ${miles === 1 ? 'mile' : 'miles'} at a ${pace} pace.`);
  }
  const minutes = Math.round(hours * 60);
  if (!request.passTime || minutes < 1) return false;
  try {
    await passTime(getSocketInstance(), campaignId, { minutes });
    await passControlTime(campaignId, minutes);
    return true;
  } catch (error) {
    // The levels are stored: the answer says that the time did not pass, and the DM lets it pass by time.pass.
    logger.error('The time of a day of travel did not pass; its levels stand', { err: error });
    return false;
  }
}

const REASON: Record<Exclude<Written, 'applied'>, string> = {
  'already-applied': ALREADY, 'not-found': NOT_HERE, changed: 'The sheet changed while the saves were rolled: look at the numbers and confirm them',
};
const STATUS: Record<Written, TravelStatus> = { applied: 'applied', 'already-applied': 'already-applied', 'not-found': 'not-found', changed: 'waiting' };

/** The saves of the day, rolled as any save the server rolls: bonuses, effects and exhaustion count, and the character's player and the DM read it. */
async function saveAsker(campaignId: string, c: Found): Promise<AskSave> {
  const keptTo = await playerController(campaignId, c.userId);
  return async (save, level) => {
    // The sheet still says the level the day began with: the disadvantage of level 3 is named here once the march has led there.
    const newlyTired = level >= 3 && exhaustionLevel(c.sheet.exhaustionLevel) < 3;
    const rolled = await rollRowSave(
      getSocketInstance(), campaignId, { targetCharacterId: c.id, targetTokenId: null, hidden: false }, save.ability, save.for === 'march' ? 'Forced march' : 'Thirst', save.dc, undefined,
      { keptTo, ...(newlyTired && { disadvantage: `Exhaustion ${level}` }) },
    );
    return rolled && rolled.passed !== null ? { total: rolled.total, passed: rolled.passed } : null;
  };
}

/** The day rolled, and written where the campaign's effects are `auto`. */
export async function applyTravel(campaignId: string, userId: string, request: TravelApply) {
  return inTurn(campaignId, async () => {
    const mode: Mode = await campaignEffectsMode(campaignId);
    const { ready, others } = await travellersOf(campaignId, request.characterIds);
    const results = new Map<string, TravelResult>(others);
    const writes: Write[] = [];
    for (const c of ready) {
      const result = (status: TravelStatus, reasons: string[], outcome?: TravelOutcome) => results.set(c.id, { ...outcome, characterId: c.id, name: c.name, status, reasons });
      if (c.sheet.lastTravelDay === request.dayId) { result('already-applied', [ALREADY]); continue; }
      if (mode === 'manual') { result('by-hand', ['This campaign keeps effects by hand: the preview has the numbers']); continue; }
      const outcome = await travelDay(c.who, dayOf(request, c.id), await saveAsker(campaignId, c));
      if (!outcome) { result('by-hand', ['The server cannot roll its save: roll it by hand']); continue; }
      const dies = diedOfExhaustion(outcome.after.exhaustionLevel);
      result('waiting', dies ? [...outcome.reasons, 'Confirm it: exhaustion 6 is never written by itself'] : outcome.reasons, outcome);
      if (mode === 'auto' && !dies) writes.push({ characterId: c.id, next: outcome.after, from: outcome.before });
    }
    let timePassed = false;
    if (writes.length) {
      const { outcomes, first } = await store(campaignId, userId, request.dayId, writes);
      for (const [id, written] of outcomes) {
        const result = results.get(id)!;
        results.set(id, { ...result, status: STATUS[written], reasons: written === 'applied' ? result.reasons : [...result.reasons, REASON[written]] });
      }
      if (first) timePassed = await afterStore(campaignId, request);
    }
    return { dayId: request.dayId, mode, ...journey(request, ready), characters: [...new Set(request.characterIds)].map((id) => results.get(id)!), timePassed };
  });
}

/** The DM's numbers written, whatever the mode: their own word, dice and rules unasked. */
export async function confirmTravel(campaignId: string, userId: string, request: TravelConfirm) {
  return inTurn(campaignId, async () => {
    const rows = await charactersOf(campaignId, request.characters.map((c) => c.characterId));
    const writes = request.characters.filter((c) => found(rows.get(c.characterId))).map(({ characterId, ...next }) => ({ characterId, next }));
    const { outcomes, first } = writes.length ? await store(campaignId, userId, request.dayId, writes) : { outcomes: new Map<string, Written>(), first: false };
    const characters = request.characters.map(({ characterId }): TravelResult => {
      const row = rows.get(characterId);
      if (row && !found(row)) return { characterId, name: row.name, status: 'by-hand', reasons: ['Not a 5E character: work its day out by hand'] };
      const written = outcomes.get(characterId) ?? 'not-found';
      return { characterId, ...(written !== 'not-found' && { name: row!.name }), status: STATUS[written], reasons: written === 'applied' ? [] : [REASON[written]] };
    });
    return { dayId: request.dayId, characters, timePassed: first ? await afterStore(campaignId, request) : false };
  });
}
