// Added for Mistwarden on 2026-12-18 (D3).
/**
 * Door locks: a mundane lock, Arcane Lock and Knock (SRD 5.1), on the doors
 * of a map's walls (types/walls.ts WallSegment).
 *
 * - Locked: a door of type `door-locked`, with `lockDc` the DC to pick it or
 *   force it. A player cannot open it (wall:update refuses) nor walk a token
 *   through it (playerMoveRefused: token.move.end, the REST token route),
 *   unless the drag was carried round it (wayIsClear); the GM can do both. Anyone but the GM is sent it as a closed door, with
 *   nothing of its lock (utils/spirit-layer.ts wallSentTo).
 * - Arcane Lock (`arcaneLock`): "the DC to break it or pick any locks on it
 *   increases by 10" (lockDcOf); "the caster and any creatures you
 *   designate" (`lockPasses`) "can open the object normally" (playerMayOpen);
 *   to anyone else the closed door is locked, so one a player closes is
 *   locked again (closedByPlayer). It lasts until dispelled: the GM takes it
 *   off in the Walls panel.
 * - Put on by the GM (the Walls panel), it locks a shut door at once (arcaneLockApplied).
 * - Stuck or barred (`stuck`, on a `door-locked` door): nobody but the GM opens it, not even whom an Arcane Lock lets
 *   through; Knock frees it. A door stored as anything but locked is stuck no longer (freed).
 * - Secret (`secret`, `findDc` the DC to find it, services/trapDetection.ts): a wall to anyone but the GM while it is
 *   shut, in what they are sent and in every answer; a walk across it passes as across a wall, or is refused as at one.
 * - With the table rule `wallsStopPlayers` on, walls, windows and shut doors stop a player's token as well, on a map with
 *   dynamic lighting (playerMoveRefused, services/wayRound.ts).
 * - Knock (`door.knock`, knock; the GM's, until a cast flow exists): "a target that is held shut by a mundane
 *   lock ... becomes unlocked"; one "held shut with arcane lock, that spell
 *   is suppressed for 10 minutes, during which time the target can be opened
 *   and shut normally": `lockSuppressedRounds` 100, counted down with the
 *   effect clock (passDoorRounds: a round as it wraps, ten a minute of time
 *   passed). When it runs out a closed door is locked again.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import type { WallSegment } from '../types/walls';
import { DOOR_LOCK_LIMITS } from '../validators/walls';
import { toJson } from '../utils/prisma-json';
import { clampTokenPosition, withMapsLocked } from '../utils/mapTokens';
import { wallChangeReachesPlayers, wallChangeSentTo, wallsReplacedSentTo } from '../utils/spirit-layer';
import { bestEffort, emitToMapReadersAs } from '../websocket/utils';
import { resendSightAfterChange, type Token } from '../websocket/shared';
import { zonesAfterWalls } from './areaZones';
import { BLOCKS_BODY, segmentCrosses } from './forcedMove';
import { waysRound, type Way } from './wayRound';
import { cellCentre, cellOnMap, isHexGrid, shiftCell, type GridFrame } from '../utils/tokenCentre';
import { PLAIN_DOOR } from '../utils/rules/worldRules';
import { tableRulesOf } from '../utils/rules/tableRules';
import { playsToken } from '../utils/standIns';
import { tokenDisplayName } from '../utils/tokenDisplayName';

/** Rounds Knock suppresses an Arcane Lock: 10 minutes. */
export const KNOCK_ROUNDS = DOOR_LOCK_LIMITS.knockRounds;
/** What Arcane Lock adds to the DC to break or pick the door. */
export const ARCANE_LOCK_DC_BONUS = 10;

export const DOOR_LOCKED = 'That door is locked';
/** A move refused at a wall, a window or a door, whatever it is and whether the player sees it: one sentence, so it tells nothing of a lock or a secret door. */
export const WALL_IN_THE_WAY = 'A wall or a shut door is in the way.';
export const DOOR_BROKEN = 'That is broken: it stays open until the DM mends it';
export const DOOR_NOT_LOCKED = 'That door is not locked';
export const NOT_A_DOOR = 'Knock opens a door';
export const KNOCK_GM_ONLY = 'Only the DM can cast Knock on a door; ask them to';

type Door = Pick<WallSegment, 'type' | 'lockDc' | 'arcaneLock' | 'lockPasses' | 'lockSuppressedRounds' | 'breakDc' | 'stuck' | 'structure' | 'broken'>;

export const isDoor = (wall: Pick<WallSegment, 'type'>): boolean => wall.type === 'door-closed' || wall.type === 'door-open' || wall.type === 'door-locked';

/** Whether an Arcane Lock holds the door now: on it, and not suppressed by Knock. */
export const arcaneLockHolds = (door: Door): boolean => door.arcaneLock === true && !door.lockSuppressedRounds;

/** The DC to pick the door's lock, or to force the door (its `breakDc`, else its lock's), 10 more under an Arcane Lock that holds; null where the GM set none. */
export function lockDcOf(door: Door, how: 'pick' | 'force' = 'pick'): number | null {
  const dc = how === 'force' ? door.breakDc ?? door.lockDc : door.lockDc;
  if (dc === undefined) return null;
  return dc + (arcaneLockHolds(door) ? ARCANE_LOCK_DC_BONUS : 0);
}

/**
 * Whether a player whose creatures are `creatures` (character ids and token
 * ids) may open this locked door: only one an Arcane Lock alone holds, as
 * its caster or a creature they named. Not a stuck one: the spell lets them through its lock, not through a bar.
 * shortcut: a door with a mundane lock under an Arcane Lock counts as held by the spell alone (its caster's key); the GM unlocks it by hand otherwise.
 */
export function playerMayOpen(door: Door, creatures: ReadonlySet<string>): boolean {
  if (door.type !== 'door-locked' || door.stuck || !arcaneLockHolds(door)) return false;
  return (door.lockPasses ?? []).some((id) => creatures.has(id));
}

/** A door a player closed, as it is stored: an Arcane Lock that holds locks it again. */
export function closedByPlayer<D extends Door>(door: D): D {
  return door.type === 'door-closed' && arcaneLockHolds(door) ? { ...door, type: 'door-locked' } : door;
}

/** A door as it is stored: one that is not locked is stuck no longer. */
export function freed<D extends Door>(door: D): D {
  if (!door.stuck || door.type === 'door-locked') return door;
  const { stuck: _stuck, ...rest } = door;
  return rest as D;
}

/**
 * Knock on a door, as it is after: a mundane lock unlocked and a stuck or barred door freed (the door stays
 * shut), an Arcane Lock suppressed for 10 minutes and the door unlocked
 * meanwhile. A refusal for a wall that is no door, or a door nothing holds
 * shut.
 */
export function knock<D extends Door>(door: D): { door: D; suppressed: boolean } | { refused: string } {
  if (!isDoor(door)) return { refused: NOT_A_DOOR };
  if (arcaneLockHolds(door)) {
    return { door: freed({ ...door, type: door.type === 'door-locked' ? 'door-closed' : door.type, lockSuppressedRounds: KNOCK_ROUNDS }), suppressed: true };
  }
  if (door.type === 'door-locked') return { door: freed({ ...door, type: 'door-closed' }), suppressed: false };
  return { refused: DOOR_NOT_LOCKED };
}

/** A door or wall piece at 0 hit points: open for sight and for the way, whatever it was, and nobody shuts it (services/structures.ts). */
export function brokenWall<D extends Door>(wall: D): D {
  const structure = wall.structure ?? PLAIN_DOOR;
  return freed({ ...wall, type: 'door-open', broken: true, structure: { ...structure, hp: { ...structure.hp, current: 0 }, was: wall.type } });
}

/**
 * A wall as the GM sent it, its `broken` and its hit points saying the same: at 0 it breaks; a broken one given hit points, or
 * another type than the open door it stands as, is mended, whole again where no hit points were given.
 */
export function structureSettled<D extends Door>(wall: D): D {
  const { structure, broken } = wall;
  if (!broken) {
    if (!structure) return wall;
    if (structure.hp.current === 0) return brokenWall(wall);
    const { was: _was, ...kept } = structure;
    return structure.was ? { ...wall, structure: kept } : wall;
  }
  if (structure?.hp.current === 0 && wall.type === 'door-open') return wall;
  const { broken: _broken, ...rest } = wall;
  if (!structure) return rest as D;
  const { was, ...kept } = structure;
  // What was no door is none again, though the door menu shut the gap that stood open.
  const type = wall.type === 'door-open' || (was && !was.startsWith('door-') && wall.type.startsWith('door-')) ? was ?? wall.type : wall.type;
  return { ...rest, type, structure: { ...kept, hp: { ...kept.hp, current: kept.hp.current || kept.hp.max } } } as D;
}

/**
 * A wall as stored after the GM's write, `before` as it was (none: a new wall): Arcane Lock just put on a shut door
 * locks it ("a closed door ... is locked"). A door left open locks when a player next shuts it (closedByPlayer).
 * Only as the spell goes on: the GM may still unlock a door it holds, by hand. A door that ends up not locked is freed.
 */
export function arcaneLockApplied<D extends Door>(before: Door | undefined, given: D): D {
  const after = structureSettled(given);
  if (!after.arcaneLock || before?.arcaneLock || after.lockSuppressedRounds || after.type !== 'door-closed') return freed(after);
  return { ...after, type: 'door-locked' };
}

/** A list of walls as stored after the GM's write, each against the wall of its id before (arcaneLockApplied). */
export function arcaneLocksApplied(before: readonly WallSegment[], after: readonly WallSegment[]): WallSegment[] {
  const was = new Map(before.map((w) => [w.id, w]));
  return after.map((w) => arcaneLockApplied(was.get(w.id), w));
}

/** A door after `rounds` more of Knock's suppression: done at 0, when a closed door is locked again by the Arcane Lock. */
export function afterRounds<D extends Door>(door: D, rounds: number): D {
  if (!door.lockSuppressedRounds) return door;
  const left = door.lockSuppressedRounds - rounds;
  if (left > 0) return { ...door, lockSuppressedRounds: left };
  const { lockSuppressedRounds: _done, ...rest } = door;
  return (rest.type === 'door-closed' && rest.arcaneLock ? { ...rest, type: 'door-locked' } : rest) as D;
}

type Pt = { x: number; y: number };

/** The first locked door a walk from one point to another crosses, if any. A secret one stops nobody here, as a wall does not: a refusal would tell of it. */
export function lockedDoorCrossed(walls: readonly WallSegment[], from: Pt, to: Pt): WallSegment | null {
  return walls.find((w) => w.type === 'door-locked' && !w.secret && segmentCrosses(from, to, w)) ?? null;
}

/** Whether a walk along these points meets nothing that stops a body: the way round a door a drag was carried. */
export function wayIsClear(walls: readonly WallSegment[], way: readonly Pt[]): boolean {
  const blocking = walls.filter((w) => BLOCKS_BODY.has(w.type));
  return way.every((to, i) => i === 0 || !blocking.some((w) => segmentCrosses(way[i - 1], to, w)));
}

/** Whether walls stop the tokens players move on this map: the table rule, read only with dynamic lighting on. */
export const wallsStopPlayersOn = (map: { lightingEnabled: boolean }, rules: unknown): boolean => map.lightingEnabled && tableRulesOf(rules).wallsStopPlayers;

/** One player's move as written, before it is: every token that moves (`moved`, where it is to stand), and the map's tokens `before`. */
export interface PlayerMove {
  moved: readonly Token[];
  before: readonly Token[];
  /** The tokens the player put down themselves, the others of `moved` are their mounts and riders. */
  put: ReadonlySet<string>;
  /** The one of them in hand, and the positions the drag took it over; null where they are not known. */
  held: string;
  carried: readonly Pt[] | null;
}

/**
 * The points a token is judged by where walls stop it, as offsets from its position: the middle of every square it covers, so
 * that one that grew beside a wall, or fills more than a corridor, still moves in its own room; on a hex map its hex. One of
 * them that gets to the same square of the new footprint is enough.
 * shortcut: so a token that straddles a wall may leave it on either side, and crosses the wall in two drops; one that shrinks
 * while it straddles one stands where its lower left square was, which may be the far side. Keep the side it came from on the
 * token if a table minds.
 */
function pointsOf({ width, height }: { width: number; height: number }, frame: GridFrame): Pt[] {
  if (isHexGrid(frame)) return [{ x: width / 2, y: height / 2 }];
  /** The middles along one side: a part of a square at its end counts by the last whole one that fits. */
  const along = (side: number) => (side <= 1 ? [side / 2] : Array.from({ length: Math.ceil(side) }, (_, i) => Math.min(i + 0.5, side - 0.5)));
  return along(width).flatMap((x) => along(height).map((y) => ({ x, y })));
}

/** On which side of the line through a wall a point lies: above 0, below, or 0 on it. */
function sideOf(w: WallSegment, p: Pt): number {
  const side = (w.x2 - w.x1) * (p.y - w.y1) - (w.y2 - w.y1) * (p.x - w.x1);
  return Math.abs(side) <= 1e-6 ? 0 : side;
}

/** Whether a wall lies within the squares a token of this size covers at `position`, more than along their edge. Square maps only. */
function inFootprint(w: WallSegment, position: Pt, size: { width: number; height: number }, frame: GridFrame): boolean {
  const middle = cellCentre({ x: position.x + size.width / 2 - 0.5, y: position.y + size.height / 2 - 0.5 }, frame);
  const half = { x: (size.width * frame.gridSize) / 2 - 1e-3, y: (size.height * frame.gridSize) / 2 - 1e-3 };
  const inside = (x: number, y: number) => Math.abs(x - middle.x) < half.x && Math.abs(y - middle.y) < half.y;
  // A line that only passes through cuts a corner off or the box in two: it crosses a diagonal either way.
  const [left, right, top, bottom] = [middle.x - half.x, middle.x + half.x, middle.y - half.y, middle.y + half.y];
  return inside(w.x1, w.y1) || inside(w.x2, w.y2) || segmentCrosses({ x: left, y: top }, { x: right, y: bottom }, w) || segmentCrosses({ x: left, y: bottom }, { x: right, y: top }, w);
}

/** Whether a token larger than a square stands across a locked door, secret ones left out: one in its footprint, with its first square and its centre not on one side of it. */
function acrossLock(walls: readonly WallSegment[], position: Pt, size: { width: number; height: number }, map: GridFrame): boolean {
  const points = pointsOf(size, map);
  if (points.length < 2) return false;
  const at = (p: Pt) => cellCentre({ x: position.x + p.x - 0.5, y: position.y + p.y - 0.5 }, map);
  const [first, middle] = [at(points[0]), at({ x: size.width / 2, y: size.height / 2 })];
  return walls.some((w) => w.type === 'door-locked' && !w.secret && inFootprint(w, position, size, map) && sideOf(w, first) * sideOf(w, middle) <= 0);
}

/** Whether a token that is given this size and moved from `from` to `to` for it would get across a locked door or behind it. */
export function growsPastLock(map: GridFrame & { wallSegments: unknown }, from: Pt, to: Pt, size: { width: number; height: number }): boolean {
  const walls = storedWalls(map.wallSegments);
  return acrossLock(walls, to, size, map) || lockedDoorCrossed(walls, cellCentre(from, map), cellCentre(to, map)) !== null;
}

/**
 * Why a player may not make this move, or null (the GM may make any): the refusal's words, with the name of their own token
 * that is stopped where they put down several.
 *
 * - At a locked door always, secret ones left out: each token that moves by its centre, unless it was carried round. One of any
 *   size that grew across such a door goes by the square it grew from, its lower left one, and so stays on its own side; and no
 *   move ends across one, so that a token that stands so has grown there (or the GM put it there).
 * - Where the table rule stops them at walls too (wallsStopPlayersOn), but on the spirit layer: at anything that stops a body,
 *   where no way leads round that is short enough (services/wayRound.ts), by the squares it covers (pointsOf). A rider and its
 *   mount are judged as the mount, whichever was put down.
 */
export function playerMoveRefused(map: GridFrame & { lightingEnabled: boolean; wallSegments: unknown }, rules: unknown, move: PlayerMove): string | null {
  const walls = storedWalls(map.wallSegments);
  const before = new Map(move.before.map((t) => [t.id, t]));
  const getsThere = wallsStopPlayersOn(map, rules) ? waysRound(walls.filter((w) => BLOCKS_BODY.has(w.type)), map) : null;
  const sizeOf = (t: Token) => t.size ?? { width: 1, height: 1 };
  /** The token that is judged for this one: its mount where it has one here. */
  const mountOf = (t: Token) => (t.mountedOn && before.get(t.mountedOn)) || t;
  const put = [...move.put].flatMap((id) => before.get(id) ?? []);
  const inHand = before.get(move.held);

  for (const t of move.moved) {
    const was = before.get(t.id);
    if (!was) continue;
    const size = sizeOf(t);
    /** The ways of these points of the token. A drag sends where it carried the token; the others dropped with it went the same way, shifted and kept on the map. */
    const waysOf = (points: readonly Pt[], lead: Token | undefined): Way[] => {
      let carried: Pt[] | null = null;
      if (inHand && lead && move.carried?.length) {
        const ofLead = move.carried.map((p) => shiftCell(lead.position, inHand.position, p, map));
        const half = isHexGrid(map) ? { x: 0, y: 0 } : { x: sizeOf(lead).width / 2, y: sizeOf(lead).height / 2 };
        // No way round off the map, judged by the carried token's centre.
        if (ofLead.every((p) => cellOnMap({ x: p.x + half.x, y: p.y + half.y }, map))) {
          carried = ofLead.map((p) => clampTokenPosition(shiftCell(was.position, lead.position, p, map), size, map));
        }
      }
      return points.map((point) => {
        const at = (position: Pt) => (isHexGrid(map) ? cellCentre(position, map) : cellCentre({ x: position.x + point.x - 0.5, y: position.y + point.y - 0.5 }, map));
        return { from: at(was.position), to: at(t.position), carried: carried && carried.map(at) };
      });
    };
    const points = pointsOf(size, map);
    const centre = { x: size.width / 2, y: size.height / 2 };
    const [middle, first] = waysOf([centre, points[0]], inHand);
    const across = (position: Pt) => acrossLock(walls, position, size, map);
    const wasAcross = across(was.position);
    /** It stood over a wall, its first square on one side and its centre on it or beyond: in a corridor narrower than itself, say. */
    const astride = points.length > 1 && !wayIsClear(walls, [first.from, middle.from]);
    const wasBeyond = astride && wayIsClear(walls, [middle.from, middle.from]);
    // Grown at the map's edge it hangs over it, and is pulled back by its next move: its own square is where it stood.
    const fits = clampTokenPosition(was.position, size, map);
    const hangs = points.length > 1 && (fits.x !== was.position.x || fits.y !== was.position.y);
    const clearWay = ({ from, to, carried }: Way) => !!carried?.length && wayIsClear(walls, [from, ...carried, to]);
    const stopsAtLock = (way: Way) => lockedDoorCrossed(walls, way.from, way.to) !== null && !clearWay(way);
    const firstStops = stopsAtLock(first);
    const locked = wasAcross
      // Past no wall beside the door either. Nor does its centre get beyond one while that square stays, where it was not: it would go on from there.
      ? !(wayIsClear(walls, [first.from, first.to]) || clearWay(first))
        || (!wasBeyond && !across(t.position) && !wayIsClear(walls, [first.to, middle.to]) && wayIsClear(walls, [middle.to, middle.to]))
      // Astride a wall it may be on either side of it, as at any wall (pointsOf), and comes before a door by its first square alone.
      : (hangs || astride ? firstStops : stopsAtLock(middle)) || (across(t.position) && (!astride || firstStops));
    const byWalls = getsThere !== null && t.layer !== 'spirit' && put.some((p) => mountOf(p).id === t.id);
    // Of a token with a locked door under it, only the squares on its own side of the door get anywhere.
    const own = () => {
      if (wasAcross) return [points[0]];
      const under = points.length > 1 ? walls.filter((w) => w.type === 'door-locked' && !w.secret && inFootprint(w, was.position, size, map)) : [];
      const from = under.length > 0 ? waysOf(points, undefined).map((way) => way.from) : [];
      return under.length > 0 ? points.filter((_, i) => under.every((door) => sideOf(door, from[i]) * sideOf(door, middle.from) > 0)) : points;
    };
    if (!locked && (!byWalls || getsThere(waysOf(own(), inHand && mountOf(inHand))))) continue;
    const stopped = put.length > 1 ? put.find((p) => mountOf(p).id === mountOf(was).id) : undefined;
    return stopped ? `${tokenDisplayName(stopped)}: ${WALL_IN_THE_WAY}` : WALL_IN_THE_WAY;
  }
  return null;
}

/** The doors that were not open in `before` and are in `after`, matched by id: what sets off a glyph on a door. */
export function openedDoors(before: readonly WallSegment[], after: readonly WallSegment[]): WallSegment[] {
  const was = new Map(before.map((w) => [w.id, w.type]));
  return after.filter((w) => w.type === 'door-open' && was.has(w.id) && was.get(w.id) !== 'door-open');
}

/** A map's walls as stored. */
export function storedWalls(value: unknown): WallSegment[] {
  return (Array.isArray(value) ? value : []) as WallSegment[];
}

/** The creatures a player answers for on a map: the tokens they control there, by token id and character id. */
export function creaturesOf(tokens: ReadonlyArray<{ id: string; characterId?: string | null; controlledBy?: string | null }>, userId: string): Set<string> {
  const ids = new Set<string>();
  for (const t of tokens) {
    if (!playsToken(userId, t)) continue;
    ids.add(t.id);
    if (t.characterId) ids.add(t.characterId);
  }
  return ids;
}

/** Tell a map's readers of changed doors, as wall:update does: the GM each, a player only one whose copy changed. */
export async function announceDoors(io: Server, campaignId: string, mapId: string, changes: ReadonlyArray<{ before: WallSegment; after: WallSegment }>): Promise<void> {
  for (const { before, after } of changes) {
    await emitToMapReadersAs(io, campaignId, mapId, 'wall:updated', (role) => wallChangeSentTo(role, mapId, before, after));
  }
  void zonesAfterWalls(io, campaignId, mapId);
  if (changes.some(({ before, after }) => wallChangeReachesPlayers(before, after))) resendSightAfterChange(io, campaignId, mapId);
}

/** announceDoors for changes written together: several go as one list (`walls:replaced`), `before` and `after` all the map's walls. */
export async function announceWalls(io: Server, campaignId: string, mapId: string, before: readonly WallSegment[], after: readonly WallSegment[]): Promise<void> {
  const changes = after.flatMap((w, i) => (w !== before[i] ? [{ before: before[i], after: w }] : []));
  if (changes.length <= 1) return changes.length ? announceDoors(io, campaignId, mapId, changes) : undefined;
  await emitToMapReadersAs(io, campaignId, mapId, 'walls:replaced', (role) => wallsReplacedSentTo(role, mapId, before, after));
  void zonesAfterWalls(io, campaignId, mapId);
  if (changes.some((c) => wallChangeReachesPlayers(c.before, c.after))) resendSightAfterChange(io, campaignId, mapId);
}

/**
 * Knock's suppression counts down: `rounds` off every door of the campaign's
 * maps that has some left (a round as it wraps, ten a minute of time
 * passed), and a closed door whose Arcane Lock comes back is locked. Read
 * with one query for the maps that hold such a door; never fails the clock.
 */
export async function passDoorRounds(io: Server, campaignId: string, rounds: number): Promise<void> {
  if (rounds <= 0) return;
  await bestEffort('doors.clock', async () => {
    const maps = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Map" WHERE "campaignId" = ${campaignId}
        AND jsonb_typeof("wallSegments") = 'array'
        AND jsonb_path_exists("wallSegments", '$[*] ? (exists(@.lockSuppressedRounds))')`;
    for (const { id: mapId } of maps) {
      const changes = await withMapsLocked([mapId], async (tx) => {
        const map = await tx.map.findUnique({ where: { id: mapId }, select: { wallSegments: true } });
        if (!map) return [];
        const before = storedWalls(map.wallSegments);
        const after = before.map((w) => afterRounds(w, rounds));
        const changed = before.flatMap((w, i) => (after[i] !== w ? [{ before: w, after: after[i] }] : []));
        if (changed.length) await tx.map.update({ where: { id: mapId }, data: { wallSegments: toJson(after) } });
        return changed;
      });
      await announceDoors(io, campaignId, mapId, changes);
    }
  });
}
