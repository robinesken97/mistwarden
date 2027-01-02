// Added for Mistwarden on 2027-01-01.
/**
 * The party walks its route on a travel map (routes/mapTravel.ts): a map whose square or hex is miles wide, where one token stands for all.
 *
 * `walkRoute`, one at a time for each campaign:
 * 1. The route is checked against where the party stands. A gap or another start is refused and nothing moves.
 * 2. Before anyone walks, the campaign's "Random encounters" table is rolled for each four hours begun. The first thing that comes stops
 *    them on a cell of those hours; else the day's march does, or the end of the way.
 * 3. In one transaction, under the map's lock: the party's token, the trail, the DM's route and stop, the day so far, the fog round the
 *    trail and the calendar. With `rest` the night has passed before.
 * 4. Then the day is worked out for the characters as a part of a day (services/travelDay.ts applyPart), and the hours pass for what
 *    counts them. These write rows of their own and roll in the open, so they cannot lie in the same transaction; the walk's own row
 *    (TravelWalk) lets a repeat of the same `dayId` finish what was cut off, and walk nothing twice.
 *
 * Who is told: everyone sees the token, the trail and the fog, as the map sends them (utils/spirit-layer.ts filterMapData). What was rolled, where they
 * are bound and why they stopped is the DM's alone, and is written to no log.
 */

import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { advanceDate, gameDateOf, type GameDate } from '../utils/calendar';
import { rollDice } from '../utils/dice-parser';
import { clampTokenPosition, withMapsLocked, writeThenSend } from '../utils/mapTokens';
import { readTokens, toJson } from '../utils/prisma-json';
import { restMinutes, tableRulesOf } from '../utils/rules/tableRules';
import { cellAt, isHexGrid, type GridFrame } from '../utils/tokenCentre';
import { statBlockIcon } from '../utils/tokenIcons';
import {
  encounterCells, hiddenPlaces, hoursAt, isTravelMap, marchEnd, milesPerCell, morningAfter, nightsWith, openedCells, reached, readTravel, ROUTE_CELLS_MAX, routeProblem,
  sameCell, todayOn, travelSentTo, walksOn, type MapTravel, type TravelEncounter, type TravelStop, type TravelToday,
} from '../utils/travelMap';
import { fiveMinutes, hoursOpen, type RoutePoint } from '../utils/travelSteps';
import type { FogState } from '../types/walls';
import type { MapTravelRequest } from '../validators/mapTravel';
import { GRID_FRAME_SELECT } from '../validators/maps';
import type { AuthenticatedFields } from '../websocket/auth';
import { broadcastFogState, broadcastMapData, fogFits, loadFogState, type Token } from '../websocket/shared';
import { bestEffort, getSocketInstance } from '../websocket/utils';
import { sendCalendar } from './calendar';
import { tellGms } from './falls';
import { afterFogChange, afterFogEdited, fogChange, sendFogChange, type FogChange } from './fogChange';
import { rollForGm } from './libraryTables';
import { offerRests } from './restOffers';
import { checkEncounters, encounterTable } from './timePassing';
import { endNight } from './nightWatch';
import { clearPace, setPace } from './travelPace';
import { applyPart, inTurn, passHours, routeSpeed, sayMiles, type PartOfDay } from './travelDay';
import { afterTokenMoved, onTokenMoved } from './tokenMoved';
import { forgetScenesOn, scenesNaming } from './travelScenes';
import { dropUndo, takeBackWalk, travelHash, WalkWrites } from './travelUndo';

export type Refused = { refused: string; status: 400 | 404 | 409 };
const refuse = (status: Refused['status'], refused: string): Refused => ({ status, refused });

export const NOT_A_TRAVEL_MAP = 'This is no travel map: its squares are not miles wide';
export const NO_PARTY = 'The party has no token on this map';
export const SOMETHING_SINCE = 'Something else has happened since the last walk, so it cannot be taken back. Nothing was changed.';
export const NOT_ALONE = 'Something else was changed while the party walked, so this walk cannot be taken back.';
const MAP_NOT_FOUND = 'Map not found';
const KEEPS_MOVING = 'The table kept changing while the party set out. Nothing moved: press Travel again.';

const WALK_READ = { campaignId: true, name: true, feetPerSquare: true, tokens: true, travel: true, fogEnabled: true, fogData: true, ...GRID_FRAME_SELECT } as const satisfies Prisma.MapSelect;
type WalkMap = Prisma.MapGetPayload<{ select: typeof WALK_READ }>;

/** TravelWalk.day: the day as it is worked out for the characters, so a repeat works out the same. */
interface WalkedDay extends PartOfDay { hours: number; minutes: number; timePassed: boolean }

/** The token that stands for the whole party, put in the middle of a map that becomes a travel map. Two cells wide on hexes, where a token of any size stands on one. */
export function partyToken(frame: GridFrame): Token {
  const side = isHexGrid(frame) ? 2 : 1;
  const middle = cellAt({ x: (frame.width * frame.gridSize) / 2, y: (frame.height * frame.gridSize) / 2 }, frame);
  const size = { width: side, height: side };
  return {
    id: randomUUID(), name: 'The party', imageUrl: '', icon: 'party', party: true, type: 'player', disposition: 'friendly', position: clampTokenPosition(middle, size, frame), size,
    characterId: null, controlledBy: null, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {}, hp: null, showHpBar: false, notes: '', displayMode: 'pog',
  };
}

/** The party's token on a map the campaign travels on, or why there is none to walk. */
function partyOn(campaignId: string, map: WalkMap | null): { party: Token; map: WalkMap } | Refused {
  if (!map || map.campaignId !== campaignId) return refuse(404, MAP_NOT_FOUND);
  if (!isTravelMap(map)) return refuse(400, NOT_A_TRAVEL_MAP);
  const party = readTokens(map.tokens).find((t) => t.party);
  return party ? { party, map } : refuse(400, NO_PARTY);
}

/** The GM's own pages are sent the map again: what changed is theirs alone, so nobody else hears that anything did. */
export const tellGmsTravel = (campaignId: string, mapId: string): Promise<void> =>
  bestEffort('the journey told to the DM', () => broadcastMapData(getSocketInstance(), campaignId, { id: mapId }, 'everyone', { passes: (member) => (member as AuthenticatedFields).role === 'GM' }));

// ── What comes ──

/** One roll on the campaign's table: what it gave, in its words, or null where they walk on. */
async function rollEncounter(campaignId: string, userId: string, own: NonNullable<Awaited<ReturnType<typeof encounterTable>>>): Promise<TravelEncounter | null> {
  const { steps, creatures } = await rollForGm(campaignId, userId, own.table, own.tables, false);
  const met = creatures?.filter((c) => c.count > 0);
  const text = steps.map((s) => s.result).filter(Boolean).join(', ');
  if (!steps[0] || walksOn(text, met)) return null;
  const known = met?.flatMap((c) => ('creatureId' in c && typeof c.creatureId === 'string' ? [c.creatureId] : []))[0];
  const icon = known ? statBlockIcon((await prisma.creatureTemplate.findUnique({ where: { id: known }, select: { statBlock: true } }))?.statBlock) : null;
  return {
    name: (text || met!.map((c) => `${c.count} ${c.name}`).join(', ')).slice(0, 200), table: own.table.name, roll: steps[0].roll,
    ...(icon && { icon }), ...(met?.length && { creatures: met.map(({ name, count }) => ({ name, count })) }),
  };
}

/** The first encounter of the hours ahead and the cell it comes at. A table that cannot be rolled stops nobody. */
async function encounterAhead(campaignId: string, userId: string, cells: readonly number[][]): Promise<{ at: number; encounter: TravelEncounter } | null> {
  const own = cells.length > 0 ? await encounterTable(campaignId) : null;
  if (!own) return null;
  for (const among of cells) {
    try {
      const encounter = await rollEncounter(campaignId, userId, own);
      if (encounter) return { at: among[rollDice(`1d${among.length}`).total - 1]!, encounter };
    } catch (err) {
      logger.warn('The encounter table could not be rolled for a walk', { err });
      return null;
    }
  }
  return null;
}

// ── The walk ──

/** All that is decided before anyone walks. */
interface Plan { end: number; route: RoutePoint[]; stop: TravelStop | null; hours: number; miles: number; today: TravelToday & { fed: string[] }; /** The calendar as it was planned with, and when they set out. */ now: GameDate | null; date: GameDate | null; restedMinutes: number }

async function planWalk(campaignId: string, userId: string, asked: MapTravelRequest, { party, map }: { party: Token; map: WalkMap }): Promise<Plan | Refused> {
  const problem = routeProblem(asked.route, party.position, map);
  if (problem) return refuse(400, problem);
  const route = asked.difficultTerrain ? asked.route.map((cell) => ({ ...cell, hard: true })) : asked.route;
  const { milesPerHour, hard } = await routeSpeed(campaignId, asked);
  if (!(milesPerHour > 0)) return refuse(400, 'The group cannot travel: the speed of its slowest is 0');

  const { calendar, rules } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { calendar: true, rules: true } });
  const now = gameDateOf(calendar);
  const rest = asked.rest ? restMinutes(tableRulesOf(rules).restVariant, 'long') : 0;
  const morning = asked.rest && now ? morningAfter(now, rest) : null;
  const date = morning?.date ?? now;
  const travel = readTravel(map.travel);
  const today = todayOn(travel?.today, date, !!asked.rest);

  const at = hoursAt(route, milesPerCell(map), milesPerHour, asked.by === 'ship' ? 1 : hard);
  // A day too short for one cell would never end: whoever sets out walks that one.
  // The night they stopped for is the DM's card's: a party dragged on by hand has left it behind, and its card offers no forced march.
  const night = !asked.rest && today.hours > 0 && !!travelSentTo('GM', map.travel, readTokens(map.tokens))?.stop?.night;
  const open = hoursOpen(asked.hours || 8, today.hours, night);
  const day = Math.max(reached(at, open), today.hours === 0 ? 1 : 0);
  const met = await encounterAhead(campaignId, userId, encounterCells(at, day, today.hours));
  const end = met?.at ?? day;
  const place = readTokens(map.tokens).find((t) => !t.party && t.type === 'object' && sameCell(t.position, route[end]));
  return {
    end, route, hours: at[end]!, miles: Math.round(end * milesPerCell(map) * 100) / 100, today, now, date, restedMinutes: morning?.minutes ?? rest,
    stop: met ? { encounter: met.encounter } : end < route.length - 1 ? { night: true, why: marchEnd(today.hours + open, asked.by) } : place ? { placeTokenId: place.id } : null,
  };
}

type Write = { again: true } | { was: WalkMap; now: Prisma.MapGetPayload<{ select: typeof WALK_READ }>; date: GameDate | null; /** The calendar as it was. */ calendar: unknown; day: WalkedDay };

/** The walk written, all of it in this transaction; `again` where the party, the journey or the calendar are no longer what it was planned with. */
async function writeWalk(tx: Prisma.TransactionClient, campaignId: string, mapId: string, asked: MapTravelRequest, seen: WalkMap, { end, route, stop, hours, miles, today, now: planned, date }: Plan): Promise<Write> {
  await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
  const was = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: WALK_READ });
  const key = (map: WalkMap) => JSON.stringify([readTokens(map.tokens).filter((t) => t.party || t.type === 'object').map((t) => [t.id, t.position, t.visible]), map.travel]);
  const { calendar } = await tx.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { calendar: true } });
  if (key(was) !== key(seen) || JSON.stringify(gameDateOf(calendar)) !== JSON.stringify(planned)) return { again: true };

  const minutes = fiveMinutes(hours);
  const passes = asked.passTime === true && minutes > 0;
  const arrived = date && passes ? advanceDate(date, minutes) : date;
  const travel = readTravel(was.travel) ?? { trail: [] };
  const walked = route.slice(0, end + 1).map(({ x, y }) => ({ x, y }));
  const ahead = route.slice(end);
  const last = travel.trail[travel.trail.length - 1];
  const trail = [...travel.trail, ...walked.slice(sameCell(last, walked[0]) ? 1 : 0)].slice(-ROUTE_CELLS_MAX);
  // They slept where they stand: with this walk's rest, or since the march ended here.
  const nightFell = travel.stop?.night && sameCell(last, walked[0]) ? travel.stop : null;
  const nights = nightsWith(travel.nights, asked.rest || (nightFell && today.hours === 0) ? walked[0]! : null, nightFell?.at ?? planned, trail);
  const next: MapTravel = {
    trail, ...(nights.length > 0 && { nights }), ...(ahead.length > 1 && { route: ahead }), stop: stop && { ...stop, ...(arrived && { at: arrived }) }, canTakeBack: false, ...(travel.battleFeet && { battleFeet: travel.battleFeet }), ...(travel.lastSceneId && { lastSceneId: travel.lastSceneId }),
    today: { ...today, hours: Math.round((today.hours + hours) * 1e6) / 1e6, miles: today.miles + miles, fed: [...new Set([...today.fed, ...asked.characterIds])] },
  };
  const tokens = readTokens(was.tokens).map((t) => (t.party ? { ...t, position: walked[end]! } : t));
  const fog = was.fogEnabled && fogFits(was) ? loadFogState(was, was.fogData as FogState | null) : null;
  const revealed = fog && openRound(fog, travel, route, end + 1, hiddenPlaces(tokens), was);

  const day: WalkedDay = { hours, minutes, miles, walkedBefore: today.hours, fed: today.fed, timePassed: passes };
  await tx.travelWalk.updateMany({ where: { mapId }, data: { undo: Prisma.DbNull } });
  await tx.travelWalk.create({ data: { campaignId, dayId: asked.dayId, mapId, day: toJson(day) } });
  if (arrived) await tx.campaign.update({ where: { id: campaignId }, data: { calendar: toJson(arrived) }, select: { id: true } });
  const now = await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens), travel: toJson(next), ...(revealed && { fogData: toJson(revealed) }) }, select: WALK_READ });
  return { was, now, date: arrived, calendar, day };
}

/**
 * The fog with the ground round the first `count` cells of `route` open, up to that of the places still hidden. Where they turn from the way they were
 * on, the strip behind them opens as far as it had drawn in toward a place ahead on that one.
 */
function openRound(fog: FogState, { trail, route: left = [] }: MapTravel, route: readonly RoutePoint[], count: number, hidden: ReturnType<typeof hiddenPlaces>, map: WalkMap): FogState {
  const open = openedCells([...trail, ...route], hidden, map, trail.length, trail.length + count);
  const was = openedCells([...trail, ...left], hidden, map, 0, trail.length);
  for (const cell of openedCells([...trail, ...route], hidden, map, 0, trail.length)) if (!was.has(cell)) open.add(cell);
  return { ...fog, revealed: fog.revealed.map((shown, i) => shown || open.has(i)) };
}

/** What everyone is sent of a walk, and what hangs on a token that moved or came out of the fog. */
async function tellWalk(campaignId: string, userId: string, mapId: string, was: WalkMap, now: WalkMap): Promise<void> {
  const io = getSocketInstance();
  await bestEffort('a walk on the travel map', async () => {
    await broadcastMapData(io, campaignId, { id: mapId });
    if (now.fogEnabled && fogFits(now)) await broadcastFogState(io, campaignId, mapId, loadFogState(now, now.fogData as FogState | null));
    await afterFogEdited(io, campaignId, mapId, was, now);
  });
  const [from, to] = [was, now].map((map) => readTokens(map.tokens).find((t) => t.party));
  if (from && to && !sameCell(from.position, to.position)) await afterTokenMoved({ campaignId, mapId, tokenId: to.id, from: from.position, to: to.position, byUserId: userId, kind: 'put', fogFollowed: true });
}

/** The night before the walk: what is left of the day until they sleep, and the long rest. Its checks for an encounter are told to the DM as after any rest. */
async function sleep(campaignId: string, userId: string, minutes: number): Promise<void> {
  const { rules } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { rules: true } });
  const rest = restMinutes(tableRulesOf(rules).restVariant, 'long');
  if (minutes > rest) await passHours(campaignId, userId, minutes - rest);
  await passHours(campaignId, userId, rest, 'long');
  await checkEncounters(campaignId, userId, minutes);
  await offerRests(getSocketInstance(), campaignId, 'long');
}

/** The day worked out for the characters, as often as it is asked for: each sheet takes it once. */
async function dayOf(campaignId: string, userId: string, { route: _route, rest: _rest, difficultTerrain: _hard, ...asked }: MapTravelRequest, { hours, miles, walkedBefore, fed, timePassed }: WalkedDay) {
  const applied = await applyPart(campaignId, userId, { ...asked, hours }, { miles, walkedBefore, fed });
  return { ...applied!, timePassed };
}

export async function walkRoute(campaignId: string, userId: string, mapId: string, asked: MapTravelRequest): Promise<Refused | object> {
  return inTurn(campaignId, async () => {
    const walkedAlready = () => prisma.travelWalk.findUnique({ where: { campaignId_dayId: { campaignId, dayId: asked.dayId } } });
    for (let attempt = 0; attempt < 3; attempt++) {
      const earlier = await walkedAlready();
      if (earlier) return dayOf(campaignId, userId, asked, earlier.day as unknown as WalkedDay);
      const seen = partyOn(campaignId, await prisma.map.findUnique({ where: { id: mapId }, select: WALK_READ }));
      if ('refused' in seen) return seen;
      const plan = await planWalk(campaignId, userId, asked, seen);
      if ('refused' in plan) return plan;
      if (plan.end === 0) return nightFalls(campaignId, userId, mapId, asked, plan);

      // What waited for a broken night passes first, and is no part of the walk.
      await endNight(campaignId);
      // All the walk writes from here on is known as its own (services/travelUndo.ts).
      const writes = new WalkWrites(campaignId, mapId);
      const done = await writes.run(() => withMapsLocked([mapId], (tx) => writeWalk(tx, campaignId, mapId, asked, seen.map, plan))).catch((err: unknown) => {
        // The same day from another process at the same moment: its walk is the one.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return { again: true as const };
        throw err;
      });
      if ('again' in done) continue;

      const answer = await writes.run(async () => {
        await tellWalk(campaignId, userId, mapId, done.was, done.now);
        if (done.date) sendCalendar(campaignId, done.date);
        if (plan.restedMinutes > 0) await bestEffort('the night before a walk', () => sleep(campaignId, userId, plan.restedMinutes));
        const day = await dayOf(campaignId, userId, asked, done.day);
        if (asked.announce && done.day.miles > 0) await bestEffort('the miles of a walk', () => sayMiles(campaignId, done.day.miles, asked.pace, asked.by));
        if (done.day.timePassed) await bestEffort('the hours of a walk', async () => { await passHours(campaignId, userId, done.day.minutes); });
        await setPace(campaignId, asked.by === 'ship' ? null : asked.pace);
        return day;
      });
      await bestEffort('what takes a walk back', () => keepUndo(campaignId, mapId, asked.dayId, writes, { was: done.calendar, left: done.date ?? done.calendar }));
      await tellGmsTravel(campaignId, mapId);
      return answer;
    }
    return refuse(409, KEEPS_MOVING);
  });
}

/** No hour of the march is left: nobody walks, and the DM is offered the night. */
async function nightFalls(campaignId: string, userId: string, mapId: string, asked: MapTravelRequest, { route, stop, today, now }: Plan): Promise<object> {
  await withMapsLocked([mapId], async (tx) => {
    const travel = readTravel((await tx.map.findUnique({ where: { id: mapId }, select: { travel: true } }))?.travel) ?? { trail: [] };
    // A party dragged here by hand now stands on its trail, or the stop would count for the place it left.
    const { x, y } = route[0]!;
    const trail = sameCell(travel.trail[travel.trail.length - 1], { x, y }) ? travel.trail : [...travel.trail, { x, y }].slice(-ROUTE_CELLS_MAX);
    await tx.map.update({ where: { id: mapId }, data: { travel: toJson({ ...travel, trail, route, stop: { ...stop, ...(now && { at: now }) }, today }) }, select: { id: true } });
    await dropUndo(campaignId, mapId, tx);
  });
  await tellGmsTravel(campaignId, mapId);
  const applied = await applyPart(campaignId, userId, { characterIds: [], pace: asked.pace, hours: 0, perCharacter: asked.perCharacter, dayId: asked.dayId }, { miles: 0, walkedBefore: today.hours, fed: today.fed });
  return applied!;
}

/** The walk is over and written: keep what takes it back. Where somebody else wrote to the same rows meanwhile there is nothing to keep, and the DM is told why. */
async function keepUndo(campaignId: string, mapId: string, dayId: string, writes: WalkWrites, calendar: { was: unknown; left: unknown }): Promise<void> {
  const kept = await withMapsLocked([mapId], async (tx) => {
    const undo = await writes.undo(tx, calendar);
    if (!undo) return false;
    await tx.$executeRaw`UPDATE "Map" SET "travel" = jsonb_set("travel", '{canTakeBack}', 'true') WHERE id = ${mapId}`;
    undo.after[`map:${mapId}:travel`] = await travelHash(tx, mapId);
    await tx.travelWalk.update({ where: { campaignId_dayId: { campaignId, dayId } }, data: { undo: toJson(undo) } });
    return true;
  });
  if (!kept) await tellGms(campaignId, 'Travel', NOT_ALONE);
}

/** The last walk taken back, all of it or nothing. */
export async function takeBackTravel(campaignId: string, userId: string, mapId: string): Promise<Refused | object> {
  return inTurn(campaignId, async () => {
    const was = await prisma.map.findUnique({ where: { id: mapId }, select: WALK_READ });
    if (!was || was.campaignId !== campaignId) return refuse(404, MAP_NOT_FOUND);
    if (!(await takeBackWalk(campaignId, userId, mapId))) {
      await tellGmsTravel(campaignId, mapId);
      return refuse(409, SOMETHING_SINCE);
    }
    await clearPace(campaignId);
    await tellWalk(campaignId, userId, mapId, was, await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: WALK_READ }));
    return { message: 'The last walk is taken back' };
  });
}

// ── Beside the walk ──

/** A hidden place as it was: where it stood and how much ground it kept. */
type Place = Parameters<typeof hiddenPlaces>[0][number];

/**
 * A place of a travel map is hidden no more, or not there: shown to the players, moved, deleted or taken to another map. The ground it kept under the
 * fog opens as far as the trail sees it; that of the places still hidden stays. `was`: these places as they were.
 */
export async function openPlaces(campaignId: string, mapId: string, was: readonly Place[]): Promise<void> {
  const places = hiddenPlaces(was);
  if (places.length === 0) return;
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: { feetPerSquare: true, fogEnabled: true, travel: true } });
  if (!map || !isTravelMap(map) || !map.fogEnabled || !readTravel(map.travel)?.trail.length) return;
  const io = getSocketInstance();
  const change = await writeThenSend(mapId, async (tx): Promise<{ fog: FogState; change: FogChange } | null> => {
    const now = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: WALK_READ });
    const travel = readTravel(now.travel);
    if (!travel || !now.fogEnabled || !fogFits(now)) return null;
    const hidden = hiddenPlaces(readTokens(now.tokens));
    // Only what these held back: fog the DM has laid elsewhere since stays.
    // The way ahead shapes the edge as it did when they walked (writeWalk).
    const way = [...travel.trail, ...(travel.route ?? [])];
    const held = openedCells(way, [...hidden, ...places], now, 0, travel.trail.length);
    const open = new Set([...openedCells(way, hidden, now, 0, travel.trail.length)].filter((cell) => !held.has(cell)));
    if (open.size === 0) return null;
    const before = loadFogState(now, now.fogData as FogState | null);
    const fog = { ...before, revealed: before.revealed.map((shown, i) => shown || open.has(i)) };
    await tx.map.update({ where: { id: mapId }, data: { fogData: toJson(fog) }, select: { id: true } });
    return { fog, change: await fogChange(tx, mapId, { ...now, fogData: before }) };
  }, async (written, turn) => {
    if (written) await bestEffort('the ground of a place', () => sendFogChange(io, campaignId, mapId, written.fog, written.change, turn));
  });
  if (change) await afterFogChange(io, campaignId, mapId, change.change);
}

let unhook: (() => void) | null = null;
/** Let the ground of a hidden place open behind it when it is moved, however that is done; once per process. */
export function registerPlaceMoves(): void {
  unhook ??= onTokenMoved(async ({ campaignId, mapId, tokenId, from }) => {
    const map = await prisma.map.findUnique({ where: { id: mapId }, select: { feetPerSquare: true } });
    if (!map || !isTravelMap(map)) return;
    const place = readTokens((await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } }))?.tokens ?? []).find((t) => t.id === tokenId);
    if (place) await openPlaces(campaignId, mapId, [{ ...place, position: from }]);
  });
}

/** A scene is deleted: what named it is told to the DM. */
export async function forgetScene(campaignId: string, sceneId: string): Promise<void> {
  for (const mapId of await scenesNaming(prisma, campaignId, [sceneId])) {
    await withMapsLocked([mapId], (tx) => forgetScenesOn(tx, mapId, [sceneId]));
    await tellGmsTravel(campaignId, mapId);
  }
}

/** The table goes back to the travel map, in the transaction that puts it there: from the scene this journey opened, what stopped them is fought. True where that was so. */
export async function backFromFight(tx: Prisma.TransactionClient, campaignId: string, mapId: string, leftId: string): Promise<boolean> {
  const map = await tx.map.findUnique({ where: { id: mapId }, select: { travel: true, tokens: true } });
  const travel = readTravel(map?.travel);
  const { encounter, at: stoppedAt } = travel?.stop ?? {};
  if (!travel || !encounter || encounter.fought || !travel.setups?.some((s) => s.sceneId === leftId)) return false;
  // At the very end of the way the place they have reached is there too.
  const at = travel.trail[travel.trail.length - 1];
  const place = travel.route ? undefined : readTokens(map!.tokens).find((t) => !t.party && t.type === 'object' && sameCell(t.position, at));
  await tx.map.update({
    where: { id: mapId },
    data: { travel: toJson({ ...travel, stop: { encounter: { ...encounter, fought: true }, ...(place && { placeTokenId: place.id }), ...(stoppedAt && { at: stoppedAt }) } }) },
    select: { id: true },
  });
  await dropUndo(campaignId, mapId, tx);
  return true;
}
