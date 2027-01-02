import { types } from 'util';
import { Server } from 'socket.io';
import type { CampaignRole } from '@prisma/client';
import { prisma } from '../config/database';
import { AuthenticatedSocket, authenticateSocket, authenticateCampaign, socketSessionIsLive } from './auth';
import { databaseBeingReplaced, RESTORING_MESSAGE } from '../services/restoreState';
import { broadcastPresence, getOnlineUserIds, clearCampaignFromLiveSockets, applyRoleToLiveSockets, tellJoinRefused } from './utils';
import { whyNotAMember } from './memberDepartures';
import logger from '../utils/logger';
import { unstorableTextRefusal } from '../validators/nulCharacter';
import { ackFrom } from './ack';
import {
  stateRequestAllowed, withinCeiling, refuseOncePerNotice, MAX_SOCKETS_PER_USER, TOO_MANY_SOCKETS,
  withinSocketBudget, TOO_MANY_SOCKET_EVENTS, REJOIN_EVENTS, type EventBudget,
} from './shared';
import { boundOutgoingQueue } from './outgoingQueue';
import { registerTokenHandlers } from './handlers/tokens';
import { registerDiceHandlers } from './handlers/dice';
import { registerChatHandlers } from './handlers/chat';
import { registerSpiritHandlers } from './handlers/spirit';
import { registerVibeHandlers } from './handlers/vibe';
import { registerMapHandlers } from './handlers/maps';
import { registerAtmosphereHandlers } from './handlers/atmosphere';
import { registerCharacterHandlers } from './handlers/characters';
import { registerInitiativeHandlers } from './handlers/initiative';
import { registerWallHandlers } from './handlers/walls';
import { registerFogHandlers } from './handlers/fog';
import { registerExplorationHandlers } from './handlers/exploration';
import { registerLightHandlers } from './handlers/lights';
import { registerPingHandlers } from './handlers/pings';
import { registerDrawingHandlers } from './handlers/drawings';
import { registerAreaHandlers } from './handlers/areas';
import { registerTrapHandlers } from './handlers/traps';
import { registerEffectHandlers } from './handlers/effects';
import { registerAfflictionHandlers } from './handlers/afflictions';
import { registerSuffocatingHandlers } from './handlers/suffocating';
import { registerFallHandlers } from './handlers/falls';
import { registerEconomyHandlers } from './handlers/economy';
import { registerStealthHandlers } from './handlers/stealth';
import { registerRollRequestHandlers } from './handlers/rollRequests';
import { registerCheckHandlers } from './handlers/checks';
import { registerItemUseHandlers } from './handlers/itemUse';
import { registerItemSecretHandlers } from './handlers/itemSecrets';
import { registerFeatureHealHandlers } from './handlers/featureHeal';
import { registerFogCrossing } from '../services/fogChange';
import { registerPlanes } from '../services/planes';
import { registerPlaceMoves } from '../services/travelMap';
import { registerWeatherHooks } from '../services/sceneWeather';
import { registerReactionHooks } from '../services/reactions';
import { registerDamageHandlers } from './handlers/damage';
import { registerCreatureCombatHandlers } from './handlers/creatureCombat';
import { registerCombatHandlers } from './handlers/combat';
import { registerSiegeHandlers } from './handlers/siege';
import { registerTurnUndeadHandlers } from './handlers/turnUndead';
import { registerEventPromptHandlers } from './handlers/eventPrompts';
import { registerTransformHandlers } from './handlers/transform';
import { registerAreaZoneHooks } from '../services/areaZones';
import { registerSummonHooks } from '../services/summons';
import { registerCompanionHooks } from '../services/companions';
import { registerTriggerHooks } from '../services/areaTriggers';
import { registerTrapHooks } from '../services/trapDetection';
import { registerEncounterHooks } from '../services/encounters';
import { registerNightHooks } from '../services/nightWatch';
import { registerEncounterHandlers } from './handlers/encounters';
import { registerChaseHooks } from '../services/chase';
import { registerChaseHandlers } from './handlers/chase';
import { registerUndoHandlers } from './handlers/undo';
import { registerMovementHooks } from '../services/movement';
import { registerDeathSaveHooks } from '../services/deathSavePrompt';
import { registerFrenzyHooks } from '../services/frenzy';
import { registerGearLightHooks } from '../services/itemUse';
import { registerBindingHooks } from '../services/bindingConditions';
import { registerHeldSpellHooks } from '../services/heldSpells';
import { registerPlayerResultHooks } from '../services/combatEvents';
import { registerFormHooks } from '../services/transform';

/**
 * WebSocket Event Handlers — orchestrator.
 *
 * Per-domain handlers live under ./handlers/*. This file owns only the
 * connection lifecycle (connect → authenticateSocket → authenticate/
 * disconnect/ping/error) and wires each domain's
 * `registerXxxHandlers(io, socket)` per connection. Shared state (rate
 * limiters, fog helpers, the Token shape) lives in ./shared.
 */

/**
 * Register all WebSocket event handlers
 * @param io - Socket.io server instance
 */
export function registerEventHandlers(io: Server): void {
  // First, so that a token gone under the painted fog has left the players' order before anything else follows its move; each hooked once per process.
  registerFogCrossing();
  registerPlanes();
  registerPlaceMoves();
  registerWeatherHooks();
  // Opportunity attacks and grapple ends follow token moves (services/reactions.ts).
  registerReactionHooks();
  // Zones and auras follow token moves (services/areaZones.ts).
  registerAreaZoneHooks();
  // A summoned creature goes with the concentration that holds it (services/summons.ts).
  registerSummonHooks();
  registerCompanionHooks();
  // Triggers fire on token moves (services/areaTriggers.ts).
  registerTriggerHooks();
  registerTrapHooks();
  // Who meets whom is looked at after a map was written to (services/encounters.ts).
  registerEncounterHooks();
  registerNightHooks();
  // What players see of a chase follows the map (services/chaseView.ts).
  registerChaseHooks();
  // A creature healed or stable owes no death save (services/deathSavePrompt.ts); before the next hook, which sends the order.
  registerDeathSaveHooks();
  registerFrenzyHooks();
  registerGearLightHooks();
  // A combatant's sheet change sends its movement budget again (services/movement.ts).
  registerMovementHooks();
  // A Wild Shape ends as its druid falls unconscious (services/transform.ts).
  registerFormHooks();
  // An incapacitated creature concentrates on nothing and grapples nobody (services/bindingConditions.ts).
  registerBindingHooks();
  // A readied spell and a long casting go with their caster's concentration (services/heldSpells.ts).
  registerHeldSpellHooks();
  // A player's concentration spell goes on as its concentration begins (services/combatEvents.ts).
  registerPlayerResultHooks();

  io.on('connection', async (socket: AuthenticatedSocket) => {
    logger.debug('ws connection attempt', { socketId: socket.id });

    // What waits to be sent to this socket is bounded from its first packet.
    boundOutgoingQueue(socket);

    // While a restore replaces the database, nobody's sign-in is the one in
    // it, and a write would land on the restored rows (services/restoreState).
    if (databaseBeingReplaced()) {
      socket.emit('error', { message: RESTORING_MESSAGE });
      socket.disconnect(true);
      return;
    }

    // CRITICAL: Authenticate the socket connection
    const authenticated = await authenticateSocket(socket);

    if (!authenticated) {
      logger.warn('ws unauthenticated connection rejected', { socketId: socket.id });
      socket.emit('error', { message: 'Unauthorized' });
      socket.disconnect(true);
      return;
    }

    // Add socket to user's personal room (for direct messaging), which is
    // also how this user's open sockets are counted. Counted and joined in
    // one step, with nothing awaited between, so sockets opened together
    // cannot all pass the count.
    if (socket.userId) {
      if ((io.sockets.adapter.rooms.get(socket.userId)?.size ?? 0) >= MAX_SOCKETS_PER_USER) {
        socket.emit('error', { message: TOO_MANY_SOCKETS });
        socket.disconnect(true);
        return;
      }
      socket.join(socket.userId);
      logger.debug('ws joined user room', { socketId: socket.id, userId: socket.userId });
    }

    // An event holding U+0000 in any text, which PostgreSQL cannot store,
    // is refused before any handler reads it (validators/nulCharacter.ts):
    // through its acknowledgement every time, and otherwise with `error` once
    // in ten seconds, as an event past its ceiling is. The event's name is
    // not text a handler stores, and an `error` a client sends is never
    // read, nor answered (below).
    //
    // Before that, every event this socket sends is counted together, the
    // ones no handler takes included: past SOCKET_EVENTS_PER_SECOND it is
    // dropped unanswered, an acknowledgement too, and the socket is told
    // once in ten seconds. Answering each would be the flood's own reply.
    // The join and the requests that load the map (REJOIN_EVENTS) are
    // neither counted nor dropped: socket.io sends them after whatever the
    // page queued while the connection was down.
    const budget: EventBudget = { windowStart: 0, sent: 0 };
    socket.use(([event, ...args], next) => {
      if (!REJOIN_EVENTS.has(event) && !withinSocketBudget(budget)) {
        refuseOncePerNotice(socket, null, 'events', TOO_MANY_SOCKET_EVENTS);
        return;
      }
      // U+0000 and a lone surrogate: text the database cannot store (validators/nulCharacter.ts).
      const refusal = event === 'error' ? null : unstorableTextRefusal(args);
      if (!refusal) {
        next();
        return;
      }
      refuseOncePerNotice(socket, ackFrom(args[args.length - 1]), 'nul', refusal);
    });

    // Send connection acknowledgment
    socket.emit('connected', {
      userId: socket.userId,
      timestamp: new Date().toISOString(),
    });

    // ============================================
    // AUTHENTICATE EVENT
    // User requests to join a campaign room
    // ============================================
    // One at a time per socket. Two of these overlapping both read the room
    // to leave before either has joined its own, and the socket ends up in
    // two campaign rooms carrying one role. The chain never rejects (the
    // handler catches everything), so a refused attempt does not block the
    // next.
    //
    // Counted before it is queued, so a flood cannot grow the chain.
    socket.on('authenticate', (data: { campaignId: string; keepsWalls?: unknown }) => {
      if (!withinCeiling(socket, 'authenticate')) return;
      socket.authenticating = (socket.authenticating ?? Promise.resolve()).then(() => authenticateInto(data));
    });

    async function authenticateInto(data: { campaignId: string; keepsWalls?: unknown }): Promise<void> {
      try {
        logger.debug('authenticate', { campaignId: data.campaignId, userId: socket.userId });

        if (!data.campaignId || typeof data.campaignId !== 'string') {
          socket.emit('error', { message: 'Campaign ID required' });
          return;
        }

        // The sign-in has to be live now, not only at the handshake. The
        // same answer a refused handshake gets, then the connection ends; the
        // client then asks the server whether it is still signed in.
        if (!(await socketSessionIsLive(socket))) {
          socket.emit('error', { message: 'Unauthorized' });
          socket.disconnect(true);
          return;
        }

        // How the page reads `map.changed`, whichever campaign it joins. What it holds is kept either way: it is this connection's.
        socket.keepsWalls = data.keepsWalls === true;
        const result = await authenticateCampaign(socket, data.campaignId);

        if (!result.success) {
          // A tab that reconnects after its member left or was removed, or
          // after the campaign was deleted (a computer that slept through
          // it), or an address the user was never in: out of every campaign
          // room, and told so, as an open tab is.
          const reason = result.refusal === 'no-campaign'
            ? 'campaign-deleted'
            : result.refusal === 'not-member' && socket.userId ? whyNotAMember(socket.userId, data.campaignId) : null;
          if (reason) {
            await leaveCampaignRooms([...socket.rooms].filter((room) => room !== socket.id && room !== socket.userId));
            tellJoinRefused(socket, data.campaignId, reason);
          } else {
            socket.emit('error', { message: result.error });
          }
          return;
        }

        // Already in this campaign with this role: nothing about this socket
        // changes for anyone else, so the table is not told again.
        const rejoined = socket.campaignId === data.campaignId && socket.role === result.role && socket.rooms.has(data.campaignId);

        // SECURITY: one campaign per socket. Leave every other campaign room
        // before taking the new campaign's role, or a role-filtered fan-out in
        // an old room would find this socket still there and answer it with
        // the new role's view of that campaign. A socket's rooms are its own
        // id, its user room and campaign rooms, nothing else.
        //
        // Nothing is awaited from the membership read to the new room and
        // role: a removal or role change for this campaign made while the old
        // campaigns are told below finds the socket in it, and reaches it
        // (clearCampaignFromLiveSockets, applyRoleToLiveSockets).
        const oldRooms = [...socket.rooms].filter(
          (room) => room !== socket.id && room !== socket.userId && room !== data.campaignId
        );
        const leaving = oldRooms.map((room) => socket.leave(room));
        const previous = socket.campaignId;
        // The role is refreshed even when the campaign is the same, since a
        // client re-authenticates after a reconnect.
        socket.join(data.campaignId);
        socket.campaignId = data.campaignId;
        socket.role = result.role;
        // A token carried in the campaign this socket has left goes back
        // where it stands there: its put-down would go to this campaign now.
        if (previous && previous !== data.campaignId) socket.releaseHeldTokens?.(previous);
        await Promise.all(leaving);
        await tellRoomsLeft(oldRooms);

        // Removed meanwhile, and told so: the join is over.
        if (socket.campaignId !== data.campaignId) return;

        // Before the socket is told it has joined: a client asks for the
        // table's state as soon as it is, and is answered with socket.role.
        await settleMembership(data.campaignId);
        if (socket.campaignId !== data.campaignId) return;

        // Notify the user they've been authenticated
        socket.emit('authenticated', {
          userId: socket.userId,
          campaignId: data.campaignId,
          role: socket.role,
          timestamp: new Date().toISOString(),
        });

        if (rejoined) {
          socket.emit('presence.state', { campaignId: data.campaignId, onlineUserIds: await getOnlineUserIds(data.campaignId) });
        } else {
          // No "X has joined" chat message. This handler runs on every socket
          // authentication — so once per page load, per refresh and per recovered
          // network blip — and each one wrote a permanent Message row as well as
          // a live notification. A player reloading twice buried the actual
          // conversation. Who is present is now shown as a dot in the campaign
          // roster instead, which is what the message was really trying to say.
          socket.to(data.campaignId).emit('user.joined', {
            userId: socket.userId,
            timestamp: new Date().toISOString(),
          });

          await broadcastPresence(data.campaignId);

          logger.info('authenticated', { userId: socket.userId, campaignId: data.campaignId, role: socket.role });
        }
      } catch (error) {
        logger.error('authenticate failed', { err: error });
        socket.emit('error', { message: 'Authentication failed' });
      }
    }

    /**
     * Take the socket out of these campaign rooms and out of its campaign,
     * for a join the server refused. The same as switching campaigns does,
     * with no campaign to switch to.
     */
    async function leaveCampaignRooms(rooms: string[]): Promise<void> {
      const previous = socket.campaignId;
      const leaving = rooms.map((room) => socket.leave(room));
      socket.campaignId = undefined;
      socket.role = undefined;
      if (previous) socket.releaseHeldTokens?.(previous);
      await Promise.all(leaving);
      await tellRoomsLeft(rooms);
    }

    /** Tell each campaign this socket has just left that it has gone. */
    async function tellRoomsLeft(rooms: string[]): Promise<void> {
      for (const room of rooms) {
        // Notify old campaign that user left
        socket.to(room).emit('user.left', {
          userId: socket.userId,
          timestamp: new Date().toISOString(),
        });

        // Re-broadcast the old campaign's presence too. The roster is driven
        // by the full `presence.state` snapshot, so telling only the new
        // campaign would leave the old one showing this user online forever.
        // Recomputed after the leave above, so a second tab still counts.
        await broadcastPresence(room);
      }
    }

    /**
     * Read the membership once more and apply it. A removal or role change
     * committed after `authenticate` read the membership, whose live update
     * ran before the socket had joined, is caught here. A failed read leaves
     * the first one standing.
     */
    async function settleMembership(campaignId: string): Promise<void> {
      const userId = socket.userId;
      if (!userId) return;
      let membership: { role: CampaignRole } | null;
      try {
        membership = await prisma.campaignMembership.findUnique({
          where: { userId_campaignId: { userId, campaignId } },
          select: { role: true },
        });
      } catch (error) {
        logger.error('authenticate could not read the membership again', { err: error, userId, campaignId });
        return;
      }
      if (socket.campaignId !== campaignId) return;
      if (!membership) {
        // Told why, as the leave or removal told the tabs open at the time.
        await clearCampaignFromLiveSockets(userId, campaignId, whyNotAMember(userId, campaignId));
        await broadcastPresence(campaignId);
      } else if (membership.role !== socket.role) {
        await applyRoleToLiveSockets(userId, campaignId, membership.role);
      }
    }

    // ============================================
    // PRESENCE REQUEST
    // A client asking who is online right now.
    // ============================================
    // Presence is pushed on every join and leave, but a component that mounts
    // after this socket authenticated would have missed its own snapshot and
    // would then show everyone offline until somebody else moved. This lets it
    // ask. Replies to the caller alone — nobody else's view has changed.
    socket.on('presence.request', async () => {
      if (!socket.campaignId) return;
      if (!stateRequestAllowed(socket, 'presence.request')) return;
      try {
        const onlineUserIds = await getOnlineUserIds(socket.campaignId);
        socket.emit('presence.state', { campaignId: socket.campaignId, onlineUserIds });
      } catch (error) {
        logger.error('presence.request failed', { err: error });
      }
    });

    // ============================================
    // DOMAIN HANDLERS — one registrar per domain
    // ============================================
    registerTokenHandlers(io, socket);
    registerDiceHandlers(io, socket);
    registerChatHandlers(io, socket);
    registerSpiritHandlers(io, socket);
    registerVibeHandlers(io, socket);
    registerMapHandlers(io, socket);
    registerAtmosphereHandlers(io, socket);
    registerCharacterHandlers(io, socket);
    registerInitiativeHandlers(io, socket);
    registerWallHandlers(io, socket);
    registerFogHandlers(io, socket);
    registerExplorationHandlers(io, socket);
    registerLightHandlers(io, socket);
    registerPingHandlers(io, socket);
    registerDrawingHandlers(io, socket);
    registerAreaHandlers(io, socket);
    registerTrapHandlers(io, socket);
    registerEffectHandlers(io, socket);
    registerAfflictionHandlers(io, socket);
    registerSuffocatingHandlers(io, socket);
    registerFallHandlers(io, socket);
    registerEconomyHandlers(io, socket);
    registerStealthHandlers(io, socket);
    registerEncounterHandlers(io, socket);
    registerChaseHandlers(io, socket);
    registerUndoHandlers(io, socket);
    registerRollRequestHandlers(io, socket);
    registerCheckHandlers(io, socket);
    registerItemUseHandlers(io, socket);
    registerItemSecretHandlers(io, socket);
    registerFeatureHealHandlers(io, socket);
    registerDamageHandlers(io, socket);
    // Mistwarden, 2026-12-18: a stat block creature in combat, the GM's alone.
    registerCreatureCombatHandlers(io, socket);
    registerCombatHandlers(io, socket);
    registerSiegeHandlers(io, socket);
    registerTurnUndeadHandlers(io, socket);
    registerEventPromptHandlers(io, socket);
    registerTransformHandlers(io, socket);

    // ============================================
    // DISCONNECT EVENT
    // Clean up when user disconnects
    // ============================================
    socket.on('disconnect', async (reason: string) => {
      logger.debug('ws disconnected', { socketId: socket.id, reason });

      // Notify campaign members if user was in a campaign
      if (socket.campaignId) {
        // No "X has left" chat message — a dropped connection is not news, and
        // writing one per blip is what filled the log. Presence covers it.
        socket.to(socket.campaignId).emit('user.left', {
          userId: socket.userId,
          timestamp: new Date().toISOString(),
        });

        // Recomputed AFTER this socket has left the room, so a user with a
        // second tab open still reads as online.
        await broadcastPresence(socket.campaignId);
      }

      // Leave all rooms
      socket.rooms.forEach((room) => {
        if (room !== socket.id) {
          socket.leave(room);
        }
      });
    });

    // ============================================
    // PING/PONG HEARTBEAT
    // Connection health monitoring
    // ============================================
    // Under a ceiling of its own, as every event a client sends is: each
    // is answered, and a client that sent them without reading filled the
    // server's memory with the answers.
    socket.on('ping', () => {
      if (!withinCeiling(socket, 'ping')) return;
      socket.emit('pong', { timestamp: new Date().toISOString() });
    });

    // ============================================
    // ERROR HANDLER
    // Socket.io emits 'error' for a packet it cannot decode and for one a
    // middleware refuses, always as an Error. It does not reserve the name,
    // so a client can emit 'error' too, with any payload up to a megabyte;
    // that arrives as plain JSON, never an Error, and none of it is logged.
    // The listener has to stay either way: an 'error' with no listener is
    // thrown, and would end the process.
    // ============================================
    socket.on('error', (error: unknown) => {
      if (types.isNativeError(error)) {
        logger.error('socket error', { err: error, socketId: socket.id, userId: socket.userId });
        return;
      }
      logger.debug('ws client sent an error event; ignored', { socketId: socket.id, userId: socket.userId });
    });
  });
}
