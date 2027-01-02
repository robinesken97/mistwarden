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
 * The day's id on each sheet (`lastTravelDay`) says that the day was written there: a repeat writes nothing. What was
 * rolled and not written is kept in memory for an hour, so a repeat answers the same dice while the sheet's numbers stand. The time passes, and the chat line is said, in the request that is the first to store the day on any
 * sheet of the campaign. Exhaustion 6 is death and always waits for the DM's confirm.
 *
 * A walk on a travel map (services/travelMap.ts) is a part of a day: `applyPart` takes the hours walked before it and who has eaten, and
 * leaves the time to the walk, which has passed it by itself whatever the campaign's mode.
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
import { sceneWith } from '../utils/sceneConditions';
import { heldEffectsOn, immuneConditions, tokensFollowSheetConditions } from '../utils/sheetConditions';
import { WATER_VEHICLES, type WaterVehicle } from '../utils/rules/dayRules';
import { collectModifiers } from '../utils/rules/effects/evaluate';
import { exhaustionLevel, exhaustionSpeed, fifthEditionOtherSpeeds, sheetAbilityModifier } from '../utils/rules/fifthEdition';
import { diedOfExhaustion, sheetIsDead } from '../utils/rules/hitPoints';
import { TRAVEL_DAY_HOURS, travelDistance, travelPace, type TravelPace } from '../utils/rules/worldRules';
import { travelDay, travelNumbers, type AskSave, type TravelBy, type Traveller, type TravelNumbers, type TravelOutcome } from '../utils/travelDay';
import type { CheckRequest } from '../validators/rollRequests';
import { rationOf, type TravelApply, type TravelConfirm, type TravelPreview } from '../validators/travel';
import { bestEffort, emitCharacterUpdated, getSocketInstance, sendSystemMessage } from '../websocket/utils';
import { passTime, playerController, rollRowSave } from './effectClock';
import { tellGms } from './falls';
import { throwsRealDice } from './realDice';
import { afterMaps } from './effectConditions';
import { passControlTime } from './effectControl';
import { campaignEffectsMode } from './effects';
import { passLongRests } from './longRest';
import type { RestKind } from '../utils/rules/tableRules';
import type { HeldClock, Waiting } from './beforeFight';
import { holdMinutes, passCalendar } from './calendar';
import { endNight, strainNight } from './nightWatch';
import { setPace } from './travelPace';
import { passSceneTime } from './sceneSaves';
import { checkEncounters } from './timePassing';
import { emitHitPoints, exhaustionRuleFor, hpMaxBonuses, withinMaximum } from './sheetHp';
import { dropUndo } from './travelUndo';

type Mode = Awaited<ReturnType<typeof campaignEffectsMode>>;

/** `not-found` names the id alone. `waiting`: nothing written, confirm takes its numbers. `changed`: nor did confirm, the sheet holds other numbers (`present`). */
export type TravelStatus = 'applied' | 'waiting' | 'changed' | 'already-applied' | 'by-hand' | 'dead' | 'not-found';
export interface TravelResult extends Partial<Omit<TravelOutcome, 'reasons'>> { characterId: string; name?: string; status: TravelStatus; reasons: string[]; /** The sheet's numbers now, where they are not the ones the day was worked out from. */ present?: TravelNumbers }

const NOT_HERE = 'Not a character of this campaign';
const ALREADY = 'This day is already applied to the character';

interface Found { id: string; name: string; userId: string; sheet: Record<string, unknown>; who: Traveller }

/** Whether the sheet, with the effects on it, gives a swimming speed. */
async function swims(campaignId: string, characterId: string, sheet: unknown): Promise<boolean> {
  const mods = collectModifiers({ sheet, applied: (await heldEffectsOn(prisma, campaignId, { characterId })).map((h) => h.effect) });
  return (fifthEditionOtherSpeeds(sheet, undefined, mods).find((s) => s.kind === 'swim')?.feet ?? 0) > 0;
}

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
      who: { ...travelNumbers(sheet), constitutionModifier: sheetAbilityModifier(sheet, 'constitution'), immune: immune ? immune.sources.join(', ') : null, swimSpeed: await swims(campaignId, characterId, sheet) },
    });
  }
  return { ready, others };
}

const round = (miles: number) => Math.round(miles * 100) / 100;

interface Slowed { name: string; level: number; /** What is left of the speed. */ share: number }

/** The most exhausted of the group, where exhaustion slows them (SRD 5.1: level 2 halves the speed, level 5 leaves none); null otherwise, and under the campaign's other exhaustion rule, which halves nothing. */
async function slowest(campaignId: string, group: ReadonlyArray<{ name: string; level: number }>): Promise<Slowed | null> {
  const worst = group.reduce<{ name: string; level: number } | null>((most, c) => (c.level > (most?.level ?? 0) ? c : most), null);
  if (!worst) return null;
  const rule = await exhaustionRuleFor(prisma, campaignId, [{ exhaustionLevel: worst.level }]);
  const share = rule === '2024-stacking' ? 1 : exhaustionSpeed(2, worst.level) / 2;
  return share < 1 ? { ...worst, share } : null;
}

interface Route { pace?: TravelPace; hours?: number; difficultTerrain?: boolean; by?: TravelBy; vessel?: WaterVehicle; gallop?: boolean }

/**
 * The day's miles. `allSwim`: everyone has a swimming speed. Without it each foot swum costs 1 extra foot, and 2 extra in
 * difficult terrain: half the distance, a third of it there (SRD 5.1, Difficult Terrain; Climbing, Swimming, and Crawling).
 */
function milesOf(day: Route & { pace: TravelPace; hours: number; slowedByExhaustion?: boolean }, slowed: Slowed | null, allSwim = false): number {
  if (day.by === 'ship') return round(day.hours * WATER_VEHICLES[day.vessel ?? 'sailingShip'].speedMph);
  const slowSwim = day.by === 'swim' && !allSwim;
  // The swimmer's extra foot adds to the difficult terrain's, not on top of the halved distance.
  const { miles } = travelDistance(day.pace, day.hours, day.difficultTerrain && !slowSwim);
  // The riders' exhaustion does not slow their mounts. A gallop: an hour at twice the fast pace (SRD 5.1, Mounts and Vehicles).
  if (day.by === 'mount') return round(miles + (day.gallop && day.pace === 'fast' ? travelDistance('fast', Math.min(1, day.hours), day.difficultTerrain).miles : 0));
  return round((slowSwim ? miles / (day.difficultTerrain ? 3 : 2) : miles) * (day.slowedByExhaustion && slowed ? slowed.share : 1));
}

/** How fast this group goes along a route: miles an hour on a road over a day of `hours`, and how often an hour of difficult ground counts. */
export async function routeSpeed(campaignId: string, request: TravelPreview): Promise<{ milesPerHour: number; hard: number }> {
  const { ready } = await travellersOf(campaignId, request.characterIds);
  const allSwim = ready.every((c) => c.who.swimSpeed);
  const slowed = request.by === 'ship' || request.by === 'mount' ? null : await slowest(campaignId, ready.map((c) => ({ name: c.name, level: c.who.exhaustionLevel })));
  const hours = request.hours || TRAVEL_DAY_HOURS;
  const milesIn = (difficultTerrain: boolean) => milesOf({ ...request, hours, difficultTerrain }, slowed, allSwim);
  const open = milesIn(false), difficult = milesIn(true);
  return { milesPerHour: open / hours, hard: difficult > 0 ? open / difficult : 1 };
}

/** What holds for the whole group: the distance and the pace's side rules, and the DM's check as `check.request` takes it. */
async function journey(campaignId: string, request: TravelPreview, ready: readonly Found[], began?: Began) {
  const ship = request.by === 'ship' ? request.vessel ?? 'sailingShip' : null;
  const at = travelPace(request.pace, request.difficultTerrain);
  // A waterborne vessel has its own speed and no effect of the pace.
  const { passivePerceptionModifier, canUseStealth, milesPerHour, milesPerDay } = ship
    ? { passivePerceptionModifier: 0, canUseStealth: false, milesPerHour: WATER_VEHICLES[ship].speedMph, milesPerDay: WATER_VEHICLES[ship].speedMph * 24 }
    : at;
  const slowed = ship || request.by === 'mount' ? null : began ? began.slowed : await slowest(campaignId, ready.map((c) => ({ name: c.name, level: c.who.exhaustionLevel })));
  const allSwim = ready.every((c) => c.who.swimSpeed);
  const body: CheckRequest | null = request.check && ready.length
    ? { targets: ready.map((c) => ({ characterId: c.id })), check: { kind: 'skill', skill: 'survival' }, dc: request.check.dc }
    : null;
  return {
    miles: milesOf(request, slowed, allSwim),
    // As counted: the scene's, where the request does not say (withWeather).
    hotWeather: !!request.hotWeather,
    pace: {
      name: request.pace, milesPerHour, milesPerDay, passivePerceptionModifier, canUseStealth,
      reasons: [
        ...(passivePerceptionModifier ? [`${passivePerceptionModifier} to passive Wisdom (Perception) scores`] : []),
        ...(canUseStealth ? ['Able to use Stealth'] : []),
        ...(request.difficultTerrain && !ship && !(request.by === 'swim' && !allSwim) ? ['Difficult terrain: half the distance'] : []),
        ...(request.by === 'swim' && !allSwim ? [request.difficultTerrain ? 'Swimming without a swimming speed in difficult terrain: a third of the distance' : 'Swimming without a swimming speed: half the distance'] : []),
        ...(slowed ? [`${slowed.name}, exhaustion ${slowed.level}: ${slowed.share === 0 ? 'speed 0, the group stops or leaves them' : 'speed halved'}. At the slowest one's speed ${milesOf({ ...request, slowedByExhaustion: true }, slowed, allSwim)} miles`] : []),
      ],
    },
    ...(request.check && { check: { purpose: request.check.purpose, request: body } }),
  };
}

/** The request with its weather decided: as it says, or, where it says nothing, by the scene the table is on, a condition only the DM knows of included. */
async function withWeather<T extends TravelPreview>(campaignId: string, request: T): Promise<T & { hotWeather: boolean; highAltitude: boolean }> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const map = campaign?.currentMapId ? await prisma.map.findFirst({ where: { id: campaign.currentMapId, campaignId }, select: { sceneConditions: true } }) : null;
  return { ...request, hotWeather: request.hotWeather ?? sceneWith(map?.sceneConditions, 'hotWeather').length > 0, highAltitude: sceneWith(map?.sceneConditions, 'highAltitude').length > 0 };
}

/** A walk on a travel map as a part of a day: the miles of its route, the hours walked before it, and who had the day's food and water. */
export interface PartOfDay { miles: number; walkedBefore: number; fed: readonly string[] }

const dayOf = (request: TravelPreview & { highAltitude?: boolean }, characterId: string, part?: PartOfDay) => ({ ...(part && { walkedBefore: part.walkedBefore, fed: part.fed.includes(characterId) }), hours: request.hours, ...(request.by && { by: request.by }), hotWeather: !!request.hotWeather, highAltitude: !!request.highAltitude, ...rationOf(request.perCharacter, characterId)! });
const always = (passed: boolean): AskSave => () => ({ total: null, passed });

/** Inventory rows that name rations ("Trail rations"), for the DM to see. Nothing is taken off. */
function rationsOf(sheet: Record<string, unknown>): Array<{ name: string; quantity: number }> {
  const items = Array.isArray(sheet.inventory) ? sheet.inventory as Array<{ name?: unknown; quantity?: unknown } | null> : [];
  return items.flatMap((item) => (typeof item?.name === 'string' && /\brations?\b/i.test(item.name) ? [{ name: item.name, quantity: typeof item.quantity === 'number' ? item.quantity : 1 }] : []));
}

/** The day worked out, nothing rolled or written: what comes if every save succeeds, and if every one fails. */
export async function previewTravel(campaignId: string, asked: TravelPreview) {
  const request = await withWeather(campaignId, asked);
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
      reasons: best.reasons.filter((r) => !/^(Forced march|Long swimming)/.test(r)).concat(
        best.saves.some((s) => s.for === 'march') ? ['Forced march: a Constitution save for each hour beyond 8'] : [],
        best.saves.some((s) => s.for === 'swim') ? ['Long swimming: a Constitution save for each hour'] : [],
      ),
      rations: rationsOf(c.sheet),
    });
  }
  return { ...await journey(campaignId, request, ready), characters: [...new Set(request.characterIds)].map((id) => worked.get(id)!) };
}

// ── Writing ──

/** One travel request of a campaign at a time, so a double press rolls once. What runs in it must not ask for a turn of its own. */
const busy = new Map<string, Promise<unknown>>();
export async function inTurn<T>(campaignId: string, work: () => Promise<T>): Promise<T> {
  const run = (busy.get(campaignId) ?? Promise.resolve()).catch(() => undefined).then(work);
  busy.set(campaignId, run);
  try { return await run; } finally { if (busy.get(campaignId) === run) busy.delete(campaignId); }
}

interface Write { characterId: string; next: TravelNumbers; /** The numbers the day was worked out from; left out where the DM names none. */ from?: TravelNumbers }
type Written = { status: 'applied' | 'already-applied' | 'not-found' } | { status: 'changed'; present: TravelNumbers };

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
      if (!row || !found(row)) { outcomes.set(characterId, { status: 'not-found' }); continue; }
      const sheet = (sheetAsRead(row.gameSystem, row.data) ?? {}) as Record<string, unknown>;
      if (sheet.lastTravelDay === dayId) { outcomes.set(characterId, { status: 'already-applied' }); continue; }
      const present = travelNumbers(sheet);
      if (from && !same(from, present)) { outcomes.set(characterId, { status: 'changed', present }); continue; }
      const tired = { ...sheet, ...next, needsExhaustion: Math.min(next.needsExhaustion, next.exhaustionLevel), lastTravelDay: dayId };
      const bonusOf = async (data: unknown) => (await hpMaxBonuses(tx, campaignId, [{ id: characterId, gameSystem: row.gameSystem, data }])).get(characterId)?.all ?? 0;
      const [was, now] = [await bonusOf(sheet), await bonusOf(tired)];
      // Exhaustion 4 halves the maximum, and the current hit points stay within it. No damage: no concentration save.
      const data = withinMaximum(tired, now);
      updated.push({ character: await tx.character.update({ where: { id: characterId }, data: { data: toJson(data) } }), hitPoints: was !== now || data !== tired || sheetIsDead(data) !== sheetIsDead(sheet) });
      outcomes.set(characterId, { status: 'applied' });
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

/** The day's miles, said to the table. */
export async function sayMiles(campaignId: string, miles: number, pace: TravelPace, by?: TravelBy): Promise<void> {
  const manner = by === 'ship' ? 'by ship' : `${by === 'mount' ? 'mounted ' : by === 'swim' ? 'swimming ' : ''}at a ${pace} pace`;
  await sendSystemMessage(campaignId, `The group travels ${miles} ${miles === 1 ? 'mile' : 'miles'} ${manner}.`);
}

/**
 * What began while those minutes waited has not lived through them: an effect or an area is given them before they pass.
 * shortcut: not the minutes of a Knock nor the hours of a creature stable since; give them theirs too if a table minds.
 */
async function spareWhatBegan(campaignId: string, waiting: readonly Waiting[]): Promise<void> {
  for (const { at, minutes } of waiting) {
    const [rounds, since] = [{ increment: minutes * 10 }, { gt: new Date(at) }];
    await prisma.activeEffect.updateMany({ where: { campaignId, createdAt: since }, data: { remainingRounds: rounds, controlRounds: rounds } });
    await prisma.mapArea.updateMany({ where: { map: { campaignId }, createdAt: since }, data: { remainingRounds: rounds } });
  }
}

/** Minutes pass for the effects, the scene, the long rests and the control, `rest` where they are a rest's; how many effects ended. `part`: of a broken night (services/nightWatch.ts), as passTime has it, with the clock `held` for it (services/calendar.ts), whose minutes pass now. Where one waits other minutes wait with it, and another rest ends it. The calendar and the encounters are the caller's. */
export async function passHours(campaignId: string, userId: string, more: number, rest?: RestKind, part?: { over: boolean; held?: HeldClock }): Promise<number> {
  if (!part && rest) await endNight(campaignId);
  else if (!part && await holdMinutes(campaignId, more)) {
    await strainNight(campaignId, more);
    return 0;
  }
  const waiting = part?.held?.waiting ?? [];
  const minutes = more + waiting.reduce((sum, w) => sum + w.minutes, 0);
  if (part && !part.over && minutes === 0) return 0;
  await spareWhatBegan(campaignId, waiting);
  const ended = await passTime(getSocketInstance(), campaignId, rest ? { rest } : { minutes }, part && { minutes, over: part.over, waiting });
  await passSceneTime(campaignId, minutes);
  await passLongRests(campaignId, userId, (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rules: true } }))?.rules, minutes, rest === 'long' && part?.over !== false, part?.held?.rested);
  await passControlTime(campaignId, minutes);
  return ended;
}

/** What follows the first store of a day: its hours pass, its miles are said. True where the time passed. */
async function afterStore(campaignId: string, userId: string, request: { passTime?: boolean; announce?: boolean } & Route, miles: number | null, pace?: TravelPace): Promise<boolean> {
  const { hours = 0, by } = request;
  await endNight(campaignId);
  // What the pace does in the scene it leads to (services/travelPace.ts). A day without an hour of travel has none.
  if (pace && request.hours !== 0) await setPace(campaignId, by === 'ship' ? null : pace);
  if (request.announce && pace && miles) await sayMiles(campaignId, miles, pace, by);
  const minutes = Math.round(hours * 60);
  if (!request.passTime || minutes < 1) return false;
  try {
    await passHours(campaignId, userId, minutes);
    await passCalendar(campaignId, minutes);
    await checkEncounters(campaignId, userId, minutes);
    return true;
  } catch (error) {
    // The levels are stored: the answer says that the time did not pass, and the DM lets it pass by time.pass.
    logger.error('The time of a day of travel did not pass; its levels stand', { err: error });
    return false;
  }
}

const REASON = { 'already-applied': ALREADY, 'not-found': NOT_HERE, changed: 'The sheet changed since the day was worked out: look at the numbers and confirm them' } as const;

// ── Rolled and not written ──
// Kept in this process for an hour, as the experience route keeps its answers: the same day sent again answers the same dice.

const KEPT_MS = 60 * 60 * 1000;
interface Kept { asked: string; outcome: TravelOutcome; expiresAt: number }
const kept = new Map<string, Kept>();
const keyOf = (campaignId: string, dayId: string, characterId: string) => JSON.stringify([campaignId, dayId, characterId]);

/** What was rolled for the character on this day, while its sheet still holds the numbers it was worked out from. */
function keptFor(key: string, now: TravelNumbers): Kept | undefined {
  for (const [k, entry] of kept) if (entry.expiresAt <= Date.now()) kept.delete(k);
  const entry = kept.get(key);
  if (entry && !same(entry.outcome.before, now)) kept.delete(key);
  return kept.get(key);
}

/** The saves of the day, rolled as any save the server rolls: bonuses, effects and exhaustion count, and the character's player and the DM read it. */
async function saveAsker(campaignId: string, c: Found, /** Of its player, with real dice (rollRowSave). */ mayAsk?: true): Promise<AskSave> {
  const keptTo = await playerController(campaignId, c.userId);
  return async (save, level) => {
    // The sheet still says the level the day began with: the disadvantage of level 3 is named here once the march has led there.
    const newlyTired = level >= 3 && exhaustionLevel(c.sheet.exhaustionLevel) < 3;
    const rolled = await rollRowSave(
      getSocketInstance(), campaignId, { targetCharacterId: c.id, targetTokenId: null, hidden: false }, save.ability, { march: 'Forced march', swim: 'Long swimming', water: 'Thirst' }[save.for], save.dc, undefined,
      { keptTo, ...(newlyTired && { disadvantage: `Exhaustion ${level}` }), ...(mayAsk && { mayAsk }) },
    );
    return rolled && rolled.passed !== null ? { total: rolled.total, passed: rolled.passed } : null;
  };
}

/** The days whose saves a player with real dice is asked for now, by keyOf. */
const asking = new Set<string>();
const ASKED = 'Its player rolls real dice and is asked for the saves. The day goes on its sheet once they are in';

/** Ask a player for the saves of the day, and count the day for that one character with them: as the DM's apply, whose time passes once. */
async function askForDay(campaignId: string, userId: string, c: Found, asked: TravelApply, day: ReturnType<typeof dayOf>, part?: PartOfDay): Promise<void> {
  const key = keyOf(campaignId, asked.dayId, c.id);
  if (asking.has(key)) return;
  asking.add(key);
  try {
    const outcome = await travelDay(c.who, day, await saveAsker(campaignId, c, true));
    if (!outcome) return await tellGms(campaignId, 'Travel', `${c.name}: the saves of this day of travel are yours to judge.`);
    kept.set(key, { asked: JSON.stringify(day), outcome, expiresAt: Date.now() + KEPT_MS });
    const done = (await inTurn(campaignId, () => applyPart(campaignId, userId, { ...asked, characterIds: [c.id] }, part)))?.characters[0];
    const failed = outcome.saves.filter((s) => !s.passed).length;
    await tellGms(campaignId, 'Travel', `${c.name}: ${failed} of ${outcome.saves.length} saves failed, exhaustion ${outcome.before.exhaustionLevel} to ${outcome.after.exhaustionLevel}.${done?.status === 'applied' ? '' : ' It is not written on the sheet.'}`);
  } finally {
    asking.delete(key);
  }
}

/** How the group set out, by campaign and `dayId`: once levels are written the same day would come to other miles. */
interface Began { route: string; slowed: Slowed | null; miles: number; expiresAt: number }
const begun = new Map<string, Began>();
const routeOf = (day: Route) => JSON.stringify([day.pace, day.hours, !!day.difficultTerrain, day.by ?? 'foot', day.vessel, !!day.gallop]);
function beganWith(campaignId: string, day: Route & { dayId: string }): Began | undefined {
  for (const [k, entry] of begun) if (entry.expiresAt <= Date.now()) begun.delete(k);
  const entry = begun.get(JSON.stringify([campaignId, day.dayId]));
  return entry?.route === routeOf(day) ? entry : undefined;
}

/** The day rolled, and written where the campaign's effects are `auto`. Null where the `dayId` was rolled for another day. */
export async function applyTravel(campaignId: string, userId: string, asked: TravelApply) {
  return inTurn(campaignId, () => applyPart(campaignId, userId, asked));
}

/** applyTravel for who has the campaign's turn already. `part`: a walk on a travel map; its time is passed and its miles are said by the walk. */
export async function applyPart(campaignId: string, userId: string, asked: TravelApply, part?: PartOfDay) {
  const request = await withWeather(campaignId, asked);
  const mode: Mode = await campaignEffectsMode(campaignId);
  const { ready, others } = await travellersOf(campaignId, request.characterIds);
  const results = new Map<string, TravelResult>(others);
  const writes: Write[] = [];
  const askedOf = (c: Found) => JSON.stringify(dayOf(request, c.id, part));
  const key = (id: string) => keyOf(campaignId, request.dayId, id);
  // The party has walked by now: what was rolled for another day under this id is rolled anew.
  if (part) for (const c of ready) { const held = keptFor(key(c.id), travelNumbers(c.sheet)); if (held && held.asked !== askedOf(c)) kept.delete(key(c.id)); }
  if (ready.some((c) => { const held = keptFor(key(c.id), travelNumbers(c.sheet)); return held && held.asked !== askedOf(c); })) return null;
  for (const c of ready) {
    const result = (status: TravelStatus, reasons: string[], outcome?: TravelOutcome) => results.set(c.id, { ...outcome, characterId: c.id, name: c.name, status, reasons });
    if (c.sheet.lastTravelDay === request.dayId) { result('already-applied', [ALREADY]); continue; }
    if (mode === 'manual') { result('by-hand', ['This campaign keeps effects by hand: the preview has the numbers']); continue; }
    const before = keptFor(key(c.id), travelNumbers(c.sheet))?.outcome;
    if (!before && (await throwsRealDice(campaignId, { targetCharacterId: c.id }))) {
      const day = dayOf(request, c.id, part);
      if ((await travelDay(c.who, day, always(true)))?.saves.length) {
        result('by-hand', [ASKED]);
        void bestEffort('travel.saves', () => askForDay(campaignId, userId, c, asked, day, part));
        continue;
      }
    }
    const outcome = before ?? await travelDay(c.who, dayOf(request, c.id, part), await saveAsker(campaignId, c));
    if (!outcome) { result('by-hand', ['The server cannot roll its save: roll it by hand']); continue; }
    const dies = diedOfExhaustion(outcome.after.exhaustionLevel);
    result('waiting', dies ? [...outcome.reasons, 'Confirm it: exhaustion 6 is never written by itself'] : outcome.reasons, outcome);
    kept.set(key(c.id), { asked: askedOf(c), outcome, expiresAt: Date.now() + KEPT_MS });
    if (mode === 'auto' && !dies) writes.push({ characterId: c.id, next: outcome.after, from: outcome.before });
  }
  const began = beganWith(campaignId, request);
  const group = { ...await journey(campaignId, request, ready, began), ...(part && { miles: part.miles }) };
  if (!began) {
    const slowed = await slowest(campaignId, ready.map((c) => ({ name: c.name, level: c.who.exhaustionLevel })));
    begun.set(JSON.stringify([campaignId, request.dayId]), { route: routeOf(request), slowed, miles: group.miles, expiresAt: Date.now() + KEPT_MS });
  }
  let timePassed = false;
  if (writes.length) {
    const { outcomes, first } = await store(campaignId, userId, request.dayId, writes);
    for (const [id, written] of outcomes) {
      const result = results.get(id)!;
      // Written, or worked out from numbers the sheet no longer holds: the next apply rolls from the present ones.
      kept.delete(key(id));
      if (written.status === 'changed') {
        results.set(id, { ...result, reasons: [...result.reasons, REASON.changed], present: written.present });
        continue;
      }
      results.set(id, { ...result, status: written.status, reasons: written.status === 'applied' ? result.reasons : [...result.reasons, REASON[written.status]] });
    }
    if (first && !part) timePassed = await afterStore(campaignId, userId, request, group.miles, request.pace);
  }
  return { dayId: request.dayId, mode, ...group, characters: [...new Set(request.characterIds)].map((id) => results.get(id)!), timePassed };
}

/** The DM's numbers written, whatever the mode: their own word, dice and rules unasked. Not where the sheet no longer holds the numbers they name as `before`. */
export async function confirmTravel(campaignId: string, userId: string, request: TravelConfirm) {
  return inTurn(campaignId, async () => {
    const rows = await charactersOf(campaignId, request.characters.map((c) => c.characterId));
    const writes = request.characters.filter((c) => found(rows.get(c.characterId))).map(({ characterId, before, ...next }) => ({ characterId, next, ...(before && { from: before }) }));
    // The miles the day was applied with; without them, by the levels of these characters before they are written.
    const began = beganWith(campaignId, request);
    const slowed = await slowest(campaignId, writes.map((w) => { const row = rows.get(w.characterId)!; return { name: row.name, level: exhaustionLevel((row.data as { exhaustionLevel?: unknown } | null)?.exhaustionLevel) }; }));
    const { pace, hours, difficultTerrain, slowedByExhaustion, by, vessel, gallop } = request;
    const allSwim = by === 'swim' && (await Promise.all(writes.map((w) => swims(campaignId, w.characterId, rows.get(w.characterId)!.data)))).every(Boolean);
    const miles = began?.miles ?? (pace && hours !== undefined ? milesOf({ pace, hours, difficultTerrain, slowedByExhaustion, by, vessel, gallop }, by === 'mount' ? null : slowed, allSwim) : null);
    const { outcomes, first } = writes.length ? await store(campaignId, userId, request.dayId, writes) : { outcomes: new Map<string, Written>(), first: false };
    const characters = request.characters.map(({ characterId }): TravelResult => {
      const row = rows.get(characterId);
      if (row && !found(row)) return { characterId, name: row.name, status: 'by-hand', reasons: ['Not a 5E character: work its day out by hand'] };
      const written = outcomes.get(characterId) ?? { status: 'not-found' as const };
      if (written.status !== 'changed') kept.delete(keyOf(campaignId, request.dayId, characterId));
      return { characterId, ...(written.status !== 'not-found' && { name: row!.name }), ...written, reasons: written.status === 'applied' ? [] : [REASON[written.status]] };
    });
    // A walk on a travel map has passed its own time and said its miles; numbers confirmed after it are no part of what it can take back.
    const walk = await prisma.travelWalk.findUnique({ where: { campaignId_dayId: { campaignId, dayId: request.dayId } }, select: { mapId: true, day: true } });
    if (walk) {
      if (first) await dropUndo(campaignId, walk.mapId);
      return { dayId: request.dayId, characters, timePassed: (walk.day as { timePassed?: unknown }).timePassed === true };
    }
    return { dayId: request.dayId, characters, timePassed: first ? await afterStore(campaignId, userId, request, miles, pace) : false };
  });
}
