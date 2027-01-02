// ============================================
// Spell area handlers: area:add / area:remove / area:clear / areas:request,
// and trigger.resolve / trigger.fire (services/areaTriggers.ts)
//
// The rules, the map's lock and the broadcasts are services/mapAreas.ts;
// these read the event, keep to the sender's ceiling and answer through the
// acknowledgement when one is passed (see ../ack.ts).
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import { prisma } from '../../config/database';
import logger from '../../utils/logger';
import { ackFrom, refuseRequest } from '../ack';
import { echoedOpId } from '../opId';
import { withinCeiling, stateRequestAllowed } from '../shared';
import { emitNewestState } from '../outgoingQueue';
import { canReadMap } from '../../services/permissions';
import { AreaAddEventSchema, AreaRemoveEventSchema, AreaClearEventSchema, AreasRequestEventSchema, TriggerFireSchema, TriggerResolveSchema } from '../../validators/areas';
import {
  addArea, removeArea, clearAreas, areasFor, areaSentTo, areaForReader, casterPlayers, playersSeeNumbers, followSentTo, followSight, AREA_MAP_NOT_FOUND, AREA_NOT_FOUND,
  type AreaActor, type AreaOutcome, type AreasStateBroadcast,
} from '../../services/mapAreas';
import { fireTrigger, openTriggers, resolveTrigger, TRIGGER_NOT_FOUND, TRIGGER_NOT_WAITING } from '../../services/areaTriggers';
import { antimagicList } from '../../services/antimagic';

export function registerAreaHandlers(io: Server, socket: AuthenticatedSocket): void {
  const actorOf = (data: unknown): AreaActor => ({
    campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role, ...echoedOpId(data),
  });

  /** Answer one write: authenticated, under its ceiling, then `run`, which reads the event and does it. */
  const answer = async (
    event: 'area:add' | 'area:remove' | 'area:clear' | 'trigger.resolve' | 'trigger.fire', data: unknown, ackArg: unknown,
    run: (actor: AreaActor) => Promise<AreaOutcome>, failure: string,
  ) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) {
        refuse('Not authenticated to a campaign');
        return;
      }
      if (!withinCeiling(socket, event, ack)) return;
      const outcome = await run(actorOf(data));
      if (!outcome.ok) {
        refuseRequest(socket, ack, outcome.error, outcome.anyway);
        return;
      }
      ack?.({ ...outcome, ...echoedOpId(data) });
    } catch (error) {
      logger.error(`${event} failed`, { err: error, userId: socket.userId });
      refuse(failure);
    }
  };
  const refusedBy = (issues: Array<{ message: string }>, fallback: string): AreaOutcome => ({ ok: false, error: issues[0]?.message ?? fallback });

  /**
   * area:add — Place a spell area on a map: the GM, or a player while Players may draw is on and the session is live.
   * Answered `{ ok: true, id, opId }`; `area:added` goes to each reader the
   * area may be sent to, the sender included. A player's is for everyone.
   */
  socket.on('area:add', (data: unknown, ackArg?: unknown) => answer('area:add', data, ackArg, async (actor) => {
    const parsed = AreaAddEventSchema.safeParse(data);
    return parsed.success ? addArea(actor, parsed.data.mapId, parsed.data.area, parsed.data.anyway) : refusedBy(parsed.error.issues, 'Invalid area');
  }, 'Failed to place the area'));

  /**
   * area:remove — Erase one area: the GM any, a player their own, at any time.
   * One the sender is not sent is answered as one that does not exist.
   */
  socket.on('area:remove', (data: unknown, ackArg?: unknown) => answer('area:remove', data, ackArg, async (actor) => {
    const parsed = AreaRemoveEventSchema.safeParse(data);
    return parsed.success ? removeArea(actor, parsed.data.mapId, parsed.data.areaId) : refusedBy(parsed.error.issues, AREA_NOT_FOUND);
  }, 'Failed to erase the area'));

  /**
   * area:clear — Clear a map's areas: the GM every one, a player their own; never a spectator.
   * `areas:cleared` goes to the readers who had any of them.
   */
  socket.on('area:clear', (data: unknown, ackArg?: unknown) => answer('area:clear', data, ackArg, async (actor) => {
    const parsed = AreaClearEventSchema.safeParse(data);
    return parsed.success ? clearAreas(actor, parsed.data.mapId) : refusedBy(parsed.error.issues, AREA_MAP_NOT_FOUND);
  }, 'Failed to clear the areas'));

  /**
   * areas:request — Any campaign member asks for a map's areas, on (re)join and on opening a map.
   * Answered with `areas:state`, those the sender may be sent; nothing for a
   * map they may not read. A GM is also sent the map's open trigger cards
   * again (`trigger.fired`), so a DM page that reloads keeps them.
   */
  socket.on('areas:request', async (data: unknown) => {
    try {
      if (!socket.campaignId) return;
      if (!stateRequestAllowed(socket, 'areas:request')) return;
      const parsed = AreasRequestEventSchema.safeParse(data);
      if (!parsed.success) return;
      const { mapId } = parsed.data;
      const map = await prisma.map.findUnique({ where: { id: mapId }, select: { campaignId: true, campaign: { select: { currentMapId: true } } } });
      if (!map || map.campaignId !== socket.campaignId || !canReadMap(socket.role, mapId, map.campaign.currentMapId)) return;
      const areas = await areasFor(mapId, 'GM', undefined);
      const casters = await casterPlayers(prisma, areas);
      const seeNumbers = socket.role === 'GM' || await playersSeeNumbers(prisma, socket.campaignId);
      // An area that follows a token only with that token (followSentTo).
      const sight = socket.role === 'GM' || !socket.userId ? null : await followSight(socket.campaignId, areas, { userId: socket.userId, role: socket.role ?? 'PLAYER' });
      const sent = areas.filter((a) => areaSentTo(socket.role, a) && followSentTo(socket.role, socket.userId, a, sight)).map((a) => areaForReader(a, socket.role, socket.userId, casters, seeNumbers));
      emitNewestState(socket, 'areas:state', { mapId, areas: sent } satisfies AreasStateBroadcast, mapId);
      if (socket.role === 'GM') for (const card of await openTriggers(socket.campaignId, mapId)) socket.emit('trigger.fired', card);
    } catch (error) {
      logger.error('areas:request failed', { err: error });
    }
  });

  /**
   * antimagic.list — The DM asks what pauses in each area where no magic works (services/antimagic.ts).
   * Takes `{}`. Answered `{ ok: true, fields }`; `antimagic.state` brings the same to the GMs when it changes.
   */
  socket.on('antimagic.list', async (_data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (socket.role !== 'GM') { refuse('Only the GM can list what pauses'); return; }
      if (!withinCeiling(socket, 'antimagic.list', ack)) return;
      ack?.({ ok: true, ...(await antimagicList(socket.campaignId)) });
    } catch (error) {
      logger.error('antimagic.list failed', { err: error });
      refuse('Failed to list what pauses');
    }
  });

  /**
   * trigger.resolve — The DM answers a fired trigger's card: `resolve` deals
   * its dice and save by the Attack and damage automation, `skip` lets it
   * pass. Answered `{ ok: true, id }`; `trigger.resolved` goes to the GMs.
   */
  socket.on('trigger.resolve', (data: unknown, ackArg?: unknown) => answer('trigger.resolve', data, ackArg, async (actor) => {
    const parsed = TriggerResolveSchema.safeParse(data);
    return parsed.success ? resolveTrigger(io, actor, parsed.data.id, parsed.data.choice) : refusedBy(parsed.error.issues, TRIGGER_NOT_WAITING);
  }, 'Failed to resolve the trap'));

  /**
   * trigger.fire — The DM sets a trigger off by hand: a Glyph of Warding on a
   * chest or a book opened, which the map does not know of. `tokenId` names
   * the creature that set it off. It fires as a creature moving in would:
   * once only gone, cards to the GMs. Answered `{ ok: true, id }`.
   */
  socket.on('trigger.fire', (data: unknown, ackArg?: unknown) => answer('trigger.fire', data, ackArg, async (actor) => {
    const parsed = TriggerFireSchema.safeParse(data);
    return parsed.success ? fireTrigger(io, actor, parsed.data.mapId, parsed.data.areaId, parsed.data.tokenId) : refusedBy(parsed.error.issues, TRIGGER_NOT_FOUND);
  }, 'Failed to set the trap off'));
}
