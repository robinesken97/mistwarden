// ============================================
// Wall handlers: wall:add / wall:remove / wall:update / walls:replace /
// walls:request
// ============================================

import { fogCoverOf, FOG_SELECT } from '../../services/fogCover';
import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import { prisma } from '../../config/database';
import { WallSegmentSchema, WallSegmentsArraySchema, DUPLICATE_WALL_ID_MESSAGE, MAX_WALL_SEGMENTS, TOO_MANY_WALLS_MESSAGE } from '../../validators/walls';
import type { FogState, WallSegment } from '../../types/walls';
import { doorBesideRevealed } from '../../utils/doorFog';
import { squareOrigin } from '../../utils/tokenCentre';
import logger from '../../utils/logger';
import { emitToMapReaders, emitToMapReadersAs } from '../utils';
import {
  filterTokensByRole, getSpiritVisibility, playerSightOnLitMap, viewerIdFor, wallChangeReachesPlayers, wallChangeSentTo,
  TIME_OF_DAY_SELECT, wallListChangeReachesPlayers, wallSentTo, wallsReplacedSentTo, wallsSentTo, type PlayerSight,
} from '../../utils/spirit-layer';
import { effectiveGlobalIllumination } from '../../utils/lightsDecide';
import { withinCeiling, mapEditLimiter, MAP_EDITS_PER_SECOND, TOO_MANY_MAP_EDITS_MESSAGE, limiterKey, stateRequestAllowed, resendSightAfterChange, loadFogState, FogTooLargeError } from '../shared';
import { emitNewestState } from '../outgoingQueue';
import { toJson } from '../../utils/prisma-json';
import { canReadMap, canToggleDoor } from '../../services/permissions';
import { wallOutsideMap, WALL_OUTSIDE_MAP_MESSAGE, GRID_FRAME_SELECT } from '../../validators/maps';
import { withMapsLocked } from '../../utils/mapTokens';
import { withMagicalDarkness, zonesAfterWalls } from '../../services/areaZones';
import { echoedOpId } from '../opId';
import { ackFrom, refuseRequest } from '../ack';
import { readTokens } from '../../utils/prisma-json';
import { announceDoors, arcaneLockApplied, arcaneLocksApplied, closedByPlayer, KNOCK_GM_ONLY, creaturesOf, DOOR_LOCKED, isDoor, WAY_BLOCKED, knock, openedDoors, playerMayOpen, storedWalls } from '../../services/doorLocks';
import { triggersAfterDoorOpened } from '../../services/areaTriggers';
import { tryDoor } from '../../services/doorTry';
import { DoorKnockSchema, DoorTrySchema } from '../../validators/walls';

/** What a wall edit reads of the map to check it: whose it is, and its extent. */
const EXTENT = { campaignId: true, ...GRID_FRAME_SELECT } as const;

/**
 * Whether a door on a map with manual fog is beside a revealed square
 * (utils/doorFog.ts). A map too large for fog has none revealed: its players
 * are sent no revealed squares, so their whole screen is covered.
 */
function doorBesideRevealedFog(
  door: WallSegment,
  map: { width: number; height: number; gridSize: number; gridOffsetX: number; gridOffsetY: number; fogData: unknown }
): boolean {
  let fog: FogState;
  try {
    fog = loadFogState(map, map.fogData as FogState | null);
  } catch (error) {
    if (error instanceof FogTooLargeError) return false;
    throw error;
  }
  const origin = squareOrigin(map);
  return doorBesideRevealed(door, { ...fog, originX: origin.x, originY: origin.y }, (cell) => fog.revealed[cell] === true);
}

/** Whether a player sees a door, given their sight of a lit map (doorSightFor): the rule their toggle and their moves answer by. */
function seesDoor(door: WallSegment, map: Parameters<typeof doorBesideRevealedFog>[1] & { lightingEnabled: boolean; fogEnabled: boolean }, sight: PlayerSight | null): boolean {
  // On a lit map one of their tokens sees it, by the rule the map shows doors by; with no sight worked out, no door is seen yet.
  if (map.lightingEnabled && !(sight?.seesPoint((door.x1 + door.x2) / 2, (door.y1 + door.y2) / 2) ?? false)) return false;
  // Under manual fog, only a door beside a revealed square: one wholly under fog is covered on their screen.
  return !map.fogEnabled || doorBesideRevealedFog(door, map);
}

/**
 * What a player is told of a refused move (services/doorLocks.ts playerMoveRefused), `doors` the shut doors on its line:
 * "locked" where they see a locked one of them, else what a wall says. The same work for every door, locked or not, seen or
 * not, so that neither the words nor the time they take tell of a lock; none where no door stands that the player is sent
 * as one, a secret door being a wall to them.
 */
export async function moveRefusal(mapId: string, campaignId: string, role: string | undefined, userId: string, doors: readonly WallSegment[]): Promise<string> {
  if (doors.length === 0) return WAY_BLOCKED;
  const sight = await doorSightFor(mapId, campaignId, role, userId);
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: { ...GRID_FRAME_SELECT, fogData: true, fogEnabled: true, lightingEnabled: true } });
  const seen = map ? doors.filter((door) => seesDoor(door, map, sight)) : [];
  return seen.some((door) => door.type === 'door-locked') ? DOOR_LOCKED : WAY_BLOCKED;
}

/**
 * Every edit below reads the map's whole wall list, changes it and writes it
 * back. They run under the map's lock and read the list after taking it, so
 * edits sent together (a door placed on a wall is a remove and up to three
 * adds in one tick) apply one after another instead of each overwriting the
 * last. A refusal is returned as its message.
 */
type Locked<T> = { refused: string; current?: WallSegment } | { done: T };

/**
 * What a player's tokens can see of a lit map, for which doors they may open
 * or close: null on a map without dynamic lighting, where every door is
 * theirs to try, and on one they may not read, which the toggle then refuses.
 * Read without the map's lock: it reads the player's plane, which is a
 * database read of its own, and casts rays from each of their tokens, and a
 * player can send forty toggles a second.
 */
async function doorSightFor(
  mapId: string,
  campaignId: string,
  role: string | undefined,
  userId: string
): Promise<PlayerSight | null> {
  const map = await prisma.map.findUnique({
    where: { id: mapId },
    select: {
      ...EXTENT, ...FOG_SELECT, id: true, feetPerSquare: true, wallSegments: true, tokens: true, lightingEnabled: true, lights: true, globalIllumination: true,
      campaign: { select: { currentMapId: true, ...TIME_OF_DAY_SELECT } },
    },
  });
  if (!map || map.campaignId !== campaignId || !map.lightingEnabled) return null;
  if (!canReadMap(role, mapId, map.campaign.currentMapId)) return null;
  const [spiritVisible, cover] = await Promise.all([getSpiritVisibility(campaignId, userId), fogCoverOf(campaignId, map)]);
  const sightMap = await withMagicalDarkness(map);
  return playerSightOnLitMap(
    filterTokensByRole(cover, map.tokens, role ?? 'PLAYER', spiritVisible, userId, undefined, sightMap.sides), viewerIdFor(role, userId), map.wallSegments,
    sightMap, map.lights, effectiveGlobalIllumination(map.globalIllumination, map.campaign)
  );
}

export function registerWallHandlers(io: Server, socket: AuthenticatedSocket): void {
  /**
   * wall:add — GM adds a single wall segment. Sent with an acknowledgement,
   * it is answered once, `{ ok: true }` or `{ ok: false, error }`, the edit
   * ceiling included, so the page can take back a wall it drew and the
   * server refused.
   */
  socket.on('wall:add', async (data: { mapId: string; segment: unknown; opId?: unknown }, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return;
      if (!mapEditLimiter.check(limiterKey(socket), MAP_EDITS_PER_SECOND, 1000)) {
        // Flood ceiling, per user: dropped without a word unless it asked for an answer.
        ack?.({ ok: false, error: TOO_MANY_MAP_EDITS_MESSAGE });
        return;
      }
      if (socket.role !== 'GM') {
        refuse('Only DMs can add wall segments');
        return;
      }

      const { mapId, segment } = data;
      if (!mapId) { refuse('mapId required'); return; }

      const parsed = WallSegmentSchema.safeParse(segment);
      if (!parsed.success) {
        refuse(parsed.error.issues[0]?.message ?? 'Invalid wall segment');
        return;
      }

      const campaignId = socket.campaignId;
      // Arcane Lock on a new shut door locks it (services/doorLocks.ts).
      const added = arcaneLockApplied(undefined, parsed.data);
      const outcome = await withMapsLocked([mapId], async (tx): Promise<Locked<null>> => {
        const map = await tx.map.findUnique({ where: { id: mapId }, select: { ...EXTENT, wallSegments: true } });
        if (!map || map.campaignId !== campaignId) return { refused: 'Map not found' };
        if (wallOutsideMap([added], map)) return { refused: WALL_OUTSIDE_MAP_MESSAGE };

        const existing = (Array.isArray(map.wallSegments) ? map.wallSegments : []) as unknown as WallSegment[];
        if (existing.length >= MAX_WALL_SEGMENTS) return { refused: TOO_MANY_WALLS_MESSAGE };
        if (existing.some((w) => w.id === added.id)) return { refused: DUPLICATE_WALL_ID_MESSAGE };

        await tx.map.update({ where: { id: mapId }, data: { wallSegments: toJson([...existing, added]) } });
        return { done: null };
      });
      if ('refused' in outcome) {
        refuse(outcome.refused);
        return;
      }
      // Stored: answered now, so a failure to tell the table takes nothing back.
      ack?.({ ok: true });

      await emitToMapReadersAs(io, campaignId, mapId, 'wall:added', (role) => ({
        event: 'wall:added', data: { mapId, segment: wallSentTo(role, added), ...echoedOpId(data) },
      }));
      void zonesAfterWalls(io, campaignId, mapId);
      resendSightAfterChange(io, campaignId, mapId);
    } catch (error) {
      logger.error('wall:add failed', { err: error });
      refuse('Failed to add wall segment');
    }
  });

  /**
   * wall:remove — GM removes a wall segment by id.
   */
  socket.on('wall:remove', async (data: { mapId: string; segmentId: string; opId?: unknown }) => {
    try {
      if (!socket.campaignId) return;
      if (!mapEditLimiter.check(limiterKey(socket), MAP_EDITS_PER_SECOND, 1000)) return; // flood ceiling, per user
      if (socket.role !== 'GM') {
        socket.emit('error', { message: 'Only DMs can remove wall segments' });
        return;
      }

      const { mapId, segmentId } = data;
      if (!mapId || !segmentId) { socket.emit('error', { message: 'mapId and segmentId required' }); return; }

      const campaignId = socket.campaignId;
      const outcome = await withMapsLocked([mapId], async (tx): Promise<Locked<null>> => {
        const map = await tx.map.findUnique({ where: { id: mapId }, select: { campaignId: true, wallSegments: true } });
        if (!map || map.campaignId !== campaignId) return { refused: 'Map not found' };

        const existing = (Array.isArray(map.wallSegments) ? map.wallSegments : []) as unknown as WallSegment[];
        // As the REST route answers 404: a wall the map does not have is not
        // written over, and nobody is told it went.
        if (!existing.some((s) => s.id === segmentId)) return { refused: 'Wall segment not found' };
        const filtered = existing.filter((s) => s.id !== segmentId);
        await tx.map.update({ where: { id: mapId }, data: { wallSegments: toJson(filtered) } });
        return { done: null };
      });
      if ('refused' in outcome) {
        socket.emit('error', { message: outcome.refused });
        return;
      }

      await emitToMapReaders(io, campaignId, mapId, 'wall:removed', { mapId, segmentId, ...echoedOpId(data) });
      void zonesAfterWalls(io, campaignId, mapId);
      resendSightAfterChange(io, campaignId, mapId);
    } catch (error) {
      logger.error('wall:remove failed', { err: error });
      socket.emit('error', { message: 'Failed to remove wall segment.' });
    }
  });

  /**
   * wall:update — Update a wall segment; a player may only open or close an unlocked door, and cannot move it.
   * Players may only toggle unlocked doors.
   */
  socket.on('wall:update', async (data: { mapId: string; segment: unknown; opId?: unknown }) => {
    try {
      if (!socket.campaignId) return;
      if (!canToggleDoor(socket.role)) {
        socket.emit('error', { message: 'Spectators cannot open or close doors' });
        return;
      }
      if (!mapEditLimiter.check(limiterKey(socket), MAP_EDITS_PER_SECOND, 1000)) return; // flood ceiling, per user

      const { mapId, segment } = data;
      if (!mapId) { socket.emit('error', { message: 'mapId required' }); return; }

      const parsed = WallSegmentSchema.safeParse(segment);
      if (!parsed.success) {
        socket.emit('error', { message: parsed.error.issues[0]?.message ?? 'Invalid wall segment' });
        return;
      }

      const campaignId = socket.campaignId;
      const role = socket.role;
      const userId = socket.userId!;
      const sent = parsed.data;
      // A player's sight on a lit map, worked out before the lock is taken,
      // so no edit of this map waits on it; the door is judged against it
      // under the lock, where it is and as it is then.
      const sight = role === 'GM' ? null : await doorSightFor(mapId, campaignId, role, userId);
      const outcome = await withMapsLocked([mapId], async (tx): Promise<Locked<{ before: WallSegment; after: WallSegment }>> => {
        // A player may toggle doors only on the map the campaign is showing;
        // a prepared map is the GM's until they switch to it.
        const map = await tx.map.findUnique({
          where: { id: mapId },
          select: { ...EXTENT, wallSegments: true, tokens: true, lightingEnabled: true, fogEnabled: true, fogData: true, campaign: { select: { currentMapId: true } } },
        });
        if (!map || map.campaignId !== campaignId || !canReadMap(role, mapId, map.campaign.currentMapId)) {
          return { refused: 'Map not found' };
        }

        const existing = (Array.isArray(map.wallSegments) ? map.wallSegments : []) as unknown as WallSegment[];
        const idx = existing.findIndex((s) => s.id === sent.id);
        if (idx === -1) return { refused: 'Wall segment not found' };

        // Non-GM users may only toggle unlocked doors (door-closed ↔ door-open),
        // and only that: the segment they send is otherwise ignored, so the door
        // stays where the GM drew it. Storing the whole segment let a player
        // move or stretch any unlocked door across the map by toggling it.
        let updated: WallSegment;
        if (role !== 'GM') {
          // Asked of the wall as they are sent it: a secret door that is shut answers as the wall it is to them.
          if (!isDoor(wallSentTo(role, existing[idx]))) return { refused: 'Players may only toggle doors', current: existing[idx] };
          // Only a door they can see; asked before whether it is locked, so a
          // door in the dark tells them nothing. The door is judged where it
          // is now, so one the GM moved since the sight was worked out is
          // refused if it went out of it.
          const door = existing[idx];
          if (!seesDoor(door, map, sight)) return { refused: 'You cannot see that door', current: door };
          const targetType = sent.type;
          const currentType = existing[idx].type;
          // Locked doors cannot be opened by players, but for an Arcane Lock's
          // caster and the creatures they named (services/doorLocks.ts). The
          // refusal carries the segment, so the player's page, which drew the
          // door open as it asked, is put back.
          if (currentType === 'door-locked') {
            if (targetType !== 'door-open' || !playerMayOpen(door, creaturesOf(readTokens(map.tokens), userId))) {
              return { refused: DOOR_LOCKED, current: existing[idx] };
            }
            updated = { ...door, type: 'door-open' };
          } else {
            const isDoorToggle = targetType === 'door-open' || targetType === 'door-closed';
            const currentIsDoor = currentType === 'door-open' || currentType === 'door-closed';
            if (!isDoorToggle || !currentIsDoor) return { refused: 'Players may only toggle doors', current: existing[idx] };
            // Shut, a door an Arcane Lock holds is locked again.
            updated = closedByPlayer({ ...existing[idx], type: targetType });
          }
        } else {
          // The GM may move a wall, within the map's bounds. One stored outside
          // them before they existed may stay where it is.
          if (wallOutsideMap([sent], map, [existing[idx]])) return { refused: WALL_OUTSIDE_MAP_MESSAGE };
          // Arcane Lock put on a shut door locks it (services/doorLocks.ts).
          updated = arcaneLockApplied(existing[idx], sent);
        }

        const before = existing[idx];
        existing[idx] = updated;
        await tx.map.update({ where: { id: mapId }, data: { wallSegments: toJson(existing) } });
        return { done: { before, after: updated } };
      });
      if ('refused' in outcome) {
        socket.emit('error', { message: outcome.refused });
        // The wall as this socket may see it, with no operation id, so its page
        // takes it in place of what it drew; a locked door stays closed to
        // anyone but the GM.
        if (outcome.current) socket.emit('wall:updated', { mapId, segment: wallSentTo(role, outcome.current) });
        return;
      }

      // A member whose copy of the wall is unchanged, a player's of a closed
      // door locked or unlocked, is told nothing, and is not sent the map again.
      const { before, after } = outcome.done;
      // The sender's page skips the echo of its own edit, having drawn it. Where what is stored is not what it drew (a
      // secret door shut, a wall again; a stuck one freed), the event goes without the id, so the page takes it.
      const theirs = wallSentTo(role, after);
      const asDrawn = role === 'GM' ? theirs.stuck === sent.stuck : theirs.type === sent.type;
      await emitToMapReadersAs(io, campaignId, mapId, 'wall:updated', (role) =>
        wallChangeSentTo(role, mapId, before, after, asDrawn ? echoedOpId(data) : {})
      );
      void zonesAfterWalls(io, campaignId, mapId);
      if (wallChangeReachesPlayers(before, after)) resendSightAfterChange(io, campaignId, mapId);
      // A Glyph of Warding on the door goes off (services/areaTriggers.ts).
      await triggersAfterDoorOpened(io, campaignId, mapId, openedDoors([before], [after]), role === 'GM' ? null : userId);
    } catch (error) {
      logger.error('wall:update failed', { err: error });
      socket.emit('error', { message: 'Failed to update wall segment.' });
    }
  });

  /**
   * door.knock — Knock cast on a door (services/doorLocks.ts): a mundane lock
   * is unlocked, an Arcane Lock suppressed for 10 minutes. The GM's alone
   * until a cast flow exists (a player casting Knock goes through the GM), so
   * no answer tells a player whether a door is locked. Answered
   * `{ ok: true, suppressed }`, or `{ ok: false, error }` (a door nothing
   * holds shut). The door does not open, so no glyph on it goes off.
   */
  socket.on('door.knock', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return;
      // A player's Knock goes through the GM until a cast flow exists: nothing a player sends learns a lock's state.
      if (socket.role !== 'GM') {
        refuse(KNOCK_GM_ONLY);
        return;
      }
      if (!withinCeiling(socket, 'door.knock', ack)) return;
      const parsed = DoorKnockSchema.safeParse(data);
      if (!parsed.success) {
        refuse(parsed.error.issues[0]?.message ?? 'Wall segment not found');
        return;
      }
      const { mapId, doorId } = parsed.data;
      const campaignId = socket.campaignId;
      const role = socket.role;
      const outcome = await withMapsLocked([mapId], async (tx): Promise<Locked<{ before: WallSegment; after: WallSegment; suppressed: boolean }>> => {
        const map = await tx.map.findUnique({
          where: { id: mapId },
          select: { campaignId: true, wallSegments: true, campaign: { select: { currentMapId: true } } },
        });
        if (!map || map.campaignId !== campaignId || !canReadMap(role, mapId, map.campaign.currentMapId)) return { refused: 'Map not found' };
        const walls = storedWalls(map.wallSegments);
        const idx = walls.findIndex((w) => w.id === doorId);
        if (idx === -1) return { refused: 'Wall segment not found' };
        const door = walls[idx];
        const knocked = knock(door);
        if ('refused' in knocked) return { refused: knocked.refused };
        walls[idx] = knocked.door;
        await tx.map.update({ where: { id: mapId }, data: { wallSegments: toJson(walls) } });
        return { done: { before: door, after: knocked.door, suppressed: knocked.suppressed } };
      });
      if ('refused' in outcome) {
        refuse(outcome.refused);
        return;
      }
      const { before, after, suppressed } = outcome.done;
      ack?.({ ok: true, suppressed });
      await announceDoors(io, campaignId, mapId, [{ before, after }]);
    } catch (error) {
      logger.error('door.knock failed', { err: error });
      refuse('Failed to cast Knock');
    }
  });

  /**
   * door.try — a player's creature beside a locked door of the current map
   * forces it or picks it against its DC (DoorTrySchema, services/doorTry.ts).
   * Answered `{ ok: true, opened, how, total }` or `{ ok: false, error }`;
   * neither names the DC.
   */
  socket.on('door.try', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return;
      if (socket.role !== 'PLAYER') {
        refuse('A player forces or picks a door; the DM opens it by the door menu');
        return;
      }
      if (!withinCeiling(socket, 'door.try', ack)) return;
      const parsed = DoorTrySchema.safeParse(data);
      if (!parsed.success) {
        refuse(parsed.error.issues[0]?.message ?? 'Wall segment not found');
        return;
      }
      const campaignId = socket.campaignId;
      const role = socket.role;
      const userId = socket.userId!;
      const outcome = await tryDoor(io, { campaignId, userId, role }, parsed.data, {
        sees: async (mapId, door) => {
          const sight = await doorSightFor(mapId, campaignId, role, userId);
          const map = await prisma.map.findUnique({ where: { id: mapId }, select: { ...EXTENT, ...FOG_SELECT, lightingEnabled: true } });
          return !!map && seesDoor(door, map, sight);
        },
        changed: async (mapId, before, after) => {
          await announceDoors(io, campaignId, mapId, [{ before, after }]);
          // A Glyph of Warding on the door goes off (services/areaTriggers.ts).
          await triggersAfterDoorOpened(io, campaignId, mapId, openedDoors([before], [after]), userId);
        },
      });
      if (!outcome.ok) refuse(outcome.error);
      else ack?.({ ...outcome });
    } catch (error) {
      logger.error('door.try failed', { err: error });
      refuse('That did not work. Try again.');
    }
  });

  /**
   * walls:replace — GM bulk-replaces all wall segments. Answered through an
   * acknowledgement as wall:add is.
   */
  socket.on('walls:replace', async (data: { mapId: string; segments: unknown; opId?: unknown }, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return;
      if (!mapEditLimiter.check(limiterKey(socket), MAP_EDITS_PER_SECOND, 1000)) {
        ack?.({ ok: false, error: TOO_MANY_MAP_EDITS_MESSAGE });
        return;
      }
      if (socket.role !== 'GM') {
        refuse('Only DMs can replace wall segments');
        return;
      }

      const { mapId, segments } = data;
      if (!mapId) { refuse('mapId required'); return; }

      const parsed = WallSegmentsArraySchema.safeParse(segments);
      if (!parsed.success) {
        refuse(parsed.error.issues[0]?.message ?? 'Invalid segments array');
        return;
      }

      const campaignId = socket.campaignId;
      const next = parsed.data;
      // Answers the list it replaced, so each member is told only of a change to their copy.
      const outcome = await withMapsLocked([mapId], async (tx): Promise<Locked<{ before: unknown; stored: WallSegment[] }>> => {
        const map = await tx.map.findUnique({ where: { id: mapId }, select: { ...EXTENT, wallSegments: true } });
        if (!map || map.campaignId !== campaignId) return { refused: 'Map not found' };
        if (wallOutsideMap(next, map, map.wallSegments)) return { refused: WALL_OUTSIDE_MAP_MESSAGE };

        // Arcane Lock put on a shut door locks it (services/doorLocks.ts).
        const stored = arcaneLocksApplied(storedWalls(map.wallSegments), next);
        await tx.map.update({ where: { id: mapId }, data: { wallSegments: toJson(stored) } });
        return { done: { before: map.wallSegments, stored } };
      });
      if ('refused' in outcome) {
        refuse(outcome.refused);
        return;
      }
      ack?.({ ok: true });

      // A player whose walls are as they were, closed doors locked or
      // unlocked, is told nothing, and is not sent the map again.
      const { before, stored } = outcome.done;
      // Without the sender's id where a door was freed, as wall:update: the page takes the list, not writing `stuck` back.
      const asDrawn = stored.every((wall, i) => wall.stuck === next[i].stuck);
      await emitToMapReadersAs(io, campaignId, mapId, 'walls:replaced', (role) =>
        wallsReplacedSentTo(role, mapId, before, stored, asDrawn ? echoedOpId(data) : {})
      );
      void zonesAfterWalls(io, campaignId, mapId);
      if (wallListChangeReachesPlayers(before, stored)) resendSightAfterChange(io, campaignId, mapId);
      await triggersAfterDoorOpened(io, campaignId, mapId, openedDoors(storedWalls(before), stored), null);
    } catch (error) {
      logger.error('walls:replace failed', { err: error });
      refuse('Failed to replace wall segments');
    }
  });

  /**
   * walls:request — Any campaign member requests current wall segments on (re)join.
   */
  socket.on('walls:request', async (data: { mapId: string }) => {
    try {
      if (!socket.campaignId) return;
      if (!stateRequestAllowed(socket, 'walls:request')) return;
      const { mapId } = data;
      if (!mapId) return;

      const map = await prisma.map.findUnique({
        where: { id: mapId },
        select: { campaignId: true, wallSegments: true, campaign: { select: { currentMapId: true } } },
      });
      if (!map || map.campaignId !== socket.campaignId) return;
      // A prepared map is the GM's alone; a player is answered only about
      // the map the campaign is showing.
      if (!canReadMap(socket.role, mapId, map.campaign.currentMapId)) return;

      // A locked door goes to anyone but the GM as a closed one.
      emitNewestState(socket, 'walls:replaced', { mapId, segments: wallsSentTo(socket.role, map.wallSegments) }, mapId);
    } catch (error) {
      logger.error('walls:request failed', { err: error });
    }
  });
}
