// ============================================
// Explored memory handlers: exploration:reveal / exploration:request /
// exploration:reset
//
// What each player has seen of a map, kept per user so the client can grey
// it in when it is out of sight: a raster finer than the grid's squares
// (utils/exploredParts.ts), so it keeps the shape of what was seen.
//
// The server NEVER reads MapExploration when deciding which tokens to send:
// exploration only greys in map artwork every client already holds. A forged
// reveal can therefore show a player nothing they were not already given.
// See filterTokensByLighting.
// ============================================

import type { Prisma } from '@prisma/client';
import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import { prisma } from '../../config/database';
import { ExplorationRevealSchema } from '../../validators/walls';
import logger from '../../utils/logger';
import { emitToMapReaders } from '../utils';
import { explorationRevealLimiter, limiterKey, stateRequestAllowed, withinCeiling, broadcastExplorationState, fogFits, FogTooLargeError } from '../shared';
import { emitNewestState } from '../outgoingQueue';
import { toJson } from '../../utils/prisma-json';
import { addParts, addRuns, emptyParts, memoryFrame, newParts, partRaster } from '../../utils/exploredParts';
import { readMemory, sentMemory, storedMemory } from '../../utils/exploredMemory';
import { canReadMap } from '../../services/permissions';
import { weatherChanged } from '../../services/sceneWeather';
import { inBackgroundAfter, type WaitingWork } from '../../utils/backgroundWork';

const MAP_SELECT = {
  campaignId: true, explorationEnabled: true, width: true, height: true, gridSize: true, gridOffsetX: true, gridOffsetY: true,
  pictureWidth: true, pictureHeight: true,
  campaign: { select: { currentMapId: true } },
} as const;

/**
 * Reports a second, per user, all their tabs together. A page reports at
 * most every 300 ms per tab, in one part unless what it saw takes more than
 * MAX_EXPLORATION_REPORT_NUMBERS numbers to say, so this leaves room for a
 * dozen tabs or devices.
 * shortcut: the parts of a dropped report are remembered only once the page
 * loads the map again and still sees them; let the page join or repeat reports
 * when one look can take more than 65 of them.
 */
export const REVEALS_PER_SECOND = 65;

/** At most one write of a player's memory of a map in this long. */
const REVEAL_WRITE_MS = 1000;

/**
 * Parts reported and not yet written, per map and user: the reports that
 * arrive within a second are written together.
 */
interface QueuedReveal {
  campaignId: string;
  mapId: string;
  userId: string;
  /** The map the parts were seen on (memoryFrame). */
  frame: string;
  /** Null when nothing waits. */
  parts: Uint8Array | null;
  lastWrite: number;
  timer: WaitingWork | null;
  writing: boolean;
}
const queuedReveals = new Map<string, QueuedReveal>();

function queueReveal(io: Server, campaignId: string, mapId: string, userId: string, map: { width: number; height: number; gridSize: number }, runs: readonly number[]): void {
  if (runs.length === 0) return;
  const key = `${mapId}:${userId}`;
  const raster = partRaster(map);
  const frame = memoryFrame(map);
  let queued = queuedReveals.get(key);
  if (!queued) {
    queued = { campaignId, mapId, userId, frame, parts: null, lastWrite: 0, timer: null, writing: false };
    queuedReveals.set(key, queued);
  }
  // The map was resized since: what waited names parts of the old one.
  if (queued.frame !== frame) {
    queued.frame = frame;
    queued.parts = null;
  }
  queued.parts ??= emptyParts(raster);
  addRuns(queued.parts, runs, raster.cols * raster.rows);
  scheduleRevealWrite(io, key, queued);
}

function scheduleRevealWrite(io: Server, key: string, queued: QueuedReveal): void {
  if (queued.timer || queued.writing || !queued.parts) return;
  const wait = Math.max(0, queued.lastWrite + REVEAL_WRITE_MS - Date.now());
  queued.timer = inBackgroundAfter('explored ground written', wait, () => writeQueuedReveal(io, key, queued));
}

async function writeQueuedReveal(io: Server, key: string, queued: QueuedReveal): Promise<void> {
  queued.timer = null;
  queued.writing = true;
  queued.lastWrite = Date.now();
  const { campaignId, mapId, userId, frame, parts: seen } = queued;
  queued.parts = null;
  if (!seen) return;
  try {
    // Read again: memory can be turned off, or the map moved or resized past
    // what memory can hold, within the second.
    const stillFits = async (db: Prisma.TransactionClient) => {
      const map = await db.map.findUnique({ where: { id: mapId }, select: MAP_SELECT });
      return map && map.campaignId === campaignId && map.explorationEnabled && fogFits(map) && memoryFrame(map) === frame ? map : null;
    };
    const before = await stillFits(prisma);
    if (!before) return;
    // Parts already remembered, which is what the page reports most of the
    // time it moves about known ground, are not worth a lock or a write.
    const held = await prisma.mapExploration.findUnique({ where: { mapId_userId: { mapId, userId } }, select: { explored: true } });
    if (!newParts(seen, readMemory(before, held?.explored ?? null))) return;
    // One writer per (map, user) at a time. Two tabs, or two reports in
    // flight, would each read the row and write back only their own parts;
    // the lock is released when the transaction ends. The map once more
    // under it: an edit that resizes it moves the memory holding the lock.
    const fresh = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${mapId}), hashtext(${userId}))`;
      const map = await stillFits(tx);
      if (!map) return null;
      const row = await tx.mapExploration.findUnique({
        where: { mapId_userId: { mapId, userId } },
        select: { explored: true },
      });
      const known = readMemory(map, row?.explored ?? null);
      const more = newParts(seen, known);
      // Nothing new: nothing to write, and nothing to send.
      if (!more) return null;
      addParts(known, more);
      const explored = toJson(storedMemory(map, known));
      await tx.mapExploration.upsert({
        where: { mapId_userId: { mapId, userId } },
        create: { mapId, userId, explored },
        update: { explored },
      });
      return more;
    });
    if (fresh) await broadcastExplorationState(io, campaignId, mapId, userId, sentMemory(partRaster(before), fresh, false));
  } catch (error) {
    logger.error('exploration:reveal failed', { err: error });
  } finally {
    queued.writing = false;
    if (queued.parts) {
      scheduleRevealWrite(io, key, queued);
    } else {
      // Kept a second after its write, so the next report still waits its turn.
      setTimeout(() => {
        const idle = queuedReveals.get(key) === queued && !queued.timer && !queued.writing && !queued.parts;
        if (idle) queuedReveals.delete(key);
      }, REVEAL_WRITE_MS).unref?.();
    }
  }
}

/** Drop what is waiting to be written for a map, when the GM forgets its memory or its ground moved under the parts. */
export function forgetQueuedReveals(mapId: string): void {
  for (const [key, queued] of queuedReveals) {
    if (queued.mapId !== mapId) continue;
    queued.timer?.cancel();
    queued.timer = null;
    queued.parts = null;
    if (!queued.writing) queuedReveals.delete(key);
  }
}

/**
 * Every player's lock on their memory of a map, the one a write of it holds:
 * a write that read the old rows before all of them change would write them
 * back after. The members too, whose first row may be being written. In a
 * fixed order, so two callers cannot wait on each other; a caller that also
 * holds the map's lock (withMapsLocked) takes that one first, and a write of
 * memory never takes it.
 */
export async function lockMemories(tx: Prisma.TransactionClient, campaignId: string, mapId: string): Promise<void> {
  const members = await tx.campaignMembership.findMany({ where: { campaignId }, select: { userId: true } });
  const rows = await tx.mapExploration.findMany({ where: { mapId }, select: { userId: true } });
  for (const userId of [...new Set([...members, ...rows].map((r) => r.userId))].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${mapId}), hashtext(${userId}))`;
  }
}

/**
 * Forget every player's explored memory of a map and tell its readers, for
 * the socket's exploration:reset and REST alike. False for a map that is not
 * in the campaign.
 */
export async function resetExploration(io: Server, campaignId: string, mapId: string): Promise<boolean> {
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: { campaignId: true, width: true, height: true } });
  if (!map || map.campaignId !== campaignId) return false;
  forgetQueuedReveals(mapId);
  await prisma.$transaction(async (tx) => {
    await lockMemories(tx, campaignId, mapId);
    await tx.mapExploration.deleteMany({ where: { mapId } });
  });
  await emitToMapReaders(io, campaignId, mapId, 'exploration:state', { mapId, userId: null, ...partRaster(map), whole: true, runs: [] });
  weatherChanged(io, campaignId, mapId);
  return true;
}

export function registerExplorationHandlers(io: Server, socket: AuthenticatedSocket): void {
  /**
   * exploration:reveal — a player's vision covered these parts of the map's raster (utils/exploredParts.ts), as runs; remember them (a GM names a player with userId to record theirs).
   * Any member; the GM only for a player. Throttled to REVEALS_PER_SECOND per user; over-limit reveals are dropped.
   * Written at most once a second per map and user (queueReveal).
   * A GM may name another member and write that player's memory: Player
   * Preview records what the previewed token has seen, so a table the GM
   * drives alone still accrues it. What was new is then sent to
   * their own sockets and to the GM sockets previewing them, so a preview
   * follows it live (broadcastExplorationState).
   */
  socket.on('exploration:reveal', async (data: unknown) => {
    try {
      if (!socket.campaignId || !socket.userId) return;
      if (!explorationRevealLimiter.check(limiterKey(socket), REVEALS_PER_SECOND, 1000)) return;

      // A page loaded before memory had parts reports whole squares (`cells`), by itself as its player
      // moves: dropped without an error until it is loaded again.
      if (typeof data === 'object' && data !== null && 'cells' in data) return;
      const parsed = ExplorationRevealSchema.safeParse(data);
      if (!parsed.success) {
        socket.emit('error', { message: parsed.error.issues[0]?.message ?? 'Invalid exploration data' });
        return;
      }
      const { mapId, frame, runs, userId: named } = parsed.data;
      const isGM = socket.role === 'GM';
      // The page reports as the GM only for the player Player Preview shows,
      // so a report of the GM's own memory comes from no page; each would
      // read the whole map's memory, and write it. Dropped without an
      // answer, before anything is read.
      if (isGM && (named === undefined || named === socket.userId)) return;

      // A prepared map is the GM's until they switch to it, for writes as
      // for reads (canReadMap). A report is sent by the page on its own and
      // can cross a map switch, or memory being turned off, in flight, so
      // one that no longer applies is dropped without an error: the page
      // shows socket errors in the dice panel.
      const map = await prisma.map.findUnique({ where: { id: mapId }, select: MAP_SELECT });
      if (!map || map.campaignId !== socket.campaignId || !canReadMap(socket.role, mapId, map.campaign.currentMapId)) return;
      if (!map.explorationEnabled) return;
      // A map stored before the size limits can be too large to remember.
      // exploration:request says so; this one is sent by the page as vision
      // moves, so it is dropped without a word.
      if (!fogFits(map)) return;
      // Seen on a map since resized: its parts lie elsewhere now.
      if (frame !== memoryFrame(map)) return;

      let userId = socket.userId;
      if (named !== undefined && named !== socket.userId) {
        if (!isGM) {
          socket.emit('error', { message: 'You can only record your own explored memory' });
          return;
        }
        const member = await prisma.campaignMembership.findUnique({
          where: { userId_campaignId: { userId: named, campaignId: socket.campaignId } },
          select: { userId: true },
        });
        if (!member) {
          socket.emit('error', { message: 'That user is not a member of this campaign' });
          return;
        }
        // Player Preview shows the table's map, so a report for someone else
        // on a map the table is not on would remember ground they never saw
        // once the table goes there. Dropped as quietly as the rest: one can
        // cross a map switch in flight.
        if (map.campaign.currentMapId !== mapId) return;
        userId = named;
      }
      queueReveal(io, socket.campaignId, mapId, userId, map, runs);
    } catch (error) {
      logger.error('exploration:reveal failed', { err: error });
    }
  });

  /**
   * exploration:request — what this user has explored on a map. A GM may name
   * another user, for Player Preview; anyone else gets their own.
   */
  socket.on('exploration:request', async (data: { mapId?: unknown; userId?: unknown }) => {
    try {
      if (!socket.campaignId || !socket.userId) return;
      const userId = socket.role === 'GM' && typeof data?.userId === 'string' ? data.userId : socket.userId;
      // A GM naming a player is previewing them: that player's memory is
      // the one this socket follows from now on (broadcastExplorationState).
      // Before the limit, so a preview switched faster than it allows still
      // follows the player now shown; it reads nothing.
      if (socket.role === 'GM') socket.previewingMemoryOf = userId === socket.userId ? undefined : userId;
      if (!stateRequestAllowed(socket, 'exploration:request')) return;
      const mapId = typeof data?.mapId === 'string' ? data.mapId : null;
      if (!mapId) return;

      const map = await prisma.map.findUnique({ where: { id: mapId }, select: MAP_SELECT });
      if (!map || map.campaignId !== socket.campaignId) return;
      // A prepared map is the GM's alone; a player is answered only about
      // the map the campaign is showing.
      if (!canReadMap(socket.role, mapId, map.campaign.currentMapId)) return;
      if (!map.explorationEnabled) return;
      if (!fogFits(map)) throw new FogTooLargeError(map.width, map.height);

      const row = await prisma.mapExploration.findUnique({
        where: { mapId_userId: { mapId, userId } },
        select: { explored: true },
      });
      const memory = sentMemory(partRaster(map), readMemory(map, row?.explored ?? null), true);
      emitNewestState(socket, 'exploration:state', { mapId, userId, ...memory }, `${mapId}:${userId}`);
    } catch (error) {
      if (error instanceof FogTooLargeError) {
        socket.emit('error', { message: error.message });
        return;
      }
      logger.error('exploration:request failed', { err: error });
    }
  });

  /**
   * exploration:reset — GM forgets every player's explored areas on a map.
   */
  socket.on('exploration:reset', async (data: { mapId?: unknown }) => {
    try {
      if (!socket.campaignId) return;
      if (!withinCeiling(socket, 'exploration:reset')) return;
      if (socket.role !== 'GM') {
        socket.emit('error', { message: 'Only DMs can reset explored areas' });
        return;
      }
      const mapId = typeof data?.mapId === 'string' ? data.mapId : null;
      if (!mapId) {
        socket.emit('error', { message: 'mapId required' });
        return;
      }
      if (!(await resetExploration(io, socket.campaignId, mapId))) {
        socket.emit('error', { message: 'Map not found' });
      }
    } catch (error) {
      logger.error('exploration:reset failed', { err: error });
      socket.emit('error', { message: 'Failed to reset explored areas.' });
    }
  });
}
