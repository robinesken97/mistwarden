// This file holds material under the ORC License, beside CozyVTT's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.

// ============================================
// Initiative tracker handlers (GM-only controls; the order is sent to every
// member as they may see it, see sendInitiativeState).
// initiative.add / remove / set / roll / reorder / start / next / previous /
// nextRound / end / request_state, and initiative.endTurn, a combatant's own End turn
// (the GM's, or the player's who controls the acting token).
// initiative.lair.set / lair.use, the GM's alone (services/lairTurn.ts).
//
// Each checks the socket (ceiling, role, a player's own roll) and calls the
// operation in services/initiative.ts, which REST calls too.
// ============================================

import { markLair, regionalLairs, rollRegional, sendRegionalLairs } from '../../services/regionalEffects';
import { getState, turnIdNow } from '../initiativeState';
import { Server } from 'socket.io';
import { pageOf, turnPassed, undoableEvent } from '../../services/tableUndo';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { canControlToken, canRollDice } from '../../services/permissions';
import { playerHasRolled, markPlayerRolled } from '../initiativeState';
import {
  sendInitiativeState,
  addCombatant,
  removeCombatant,
  setInitiative,
  rollInitiative,
  initiativeVariantOf,
  rollInitiativeGroup,
  reorderCombatants,
  startCombat,
  nextTurn,
  previousTurn,
  nextRound,
  endTurn,
  endCombat,
  forgetSocketOrders,
  type InitiativeActor,
  type InitiativeOutcome,
  type Recipient,
} from '../../services/initiative';
import { resendEncounter } from '../../services/encounters';
import { resendNight } from '../../services/nightWatch';
import { resendPace } from '../../services/travelPace';
import { markLairAction, setInLair } from '../../services/lairTurn';
import { stateRequestAllowed, withinCeiling } from '../shared';
import { ackFrom, refuseRequest } from '../ack';
import { TypedRollSchema } from '../../validators/typedRoll';
import { InitiativeEndSchema, InitiativeEndTurnSchema, InitiativeLairSetSchema, LairRegionalGetSchema, LairRegionalRollSchema, InitiativeLairUseSchema, InitiativePassSchema, InitiativeRollGroupSchema, InitiativeStartSchema } from '../../validators/initiative';

// Routes and tests import the senders from here.
export { sendInitiativeState, resendInitiativeState, resendInitiative } from '../../services/initiative';

export function registerInitiativeHandlers(io: Server, socket: AuthenticatedSocket): void {
  /** The socket as the operations' actor, read once the handler has checked it. */
  const actor = (): InitiativeActor => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role });

  socket.on('disconnect', () => forgetSocketOrders(socket.id));

  /** An operation's refusal goes to this socket as `error`. */
  function answer(outcome: InitiativeOutcome): boolean {
    if (!outcome.ok) socket.emit('error', { message: outcome.error });
    return outcome.ok;
  }

  /**
   * INITIATIVE.ADD — GM adds a token to the combatant list.
   */
  socket.on('initiative.add', undoableEvent(socket, (d) => ({ tokenId: d?.tokenId }), async (data: { tokenId: string; mapId: string }) => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return false; }
      if (!withinCeiling(socket, 'initiative.add')) return false;
      if (socket.role !== 'GM') { socket.emit('error', { message: 'Only the DM can modify initiative' }); return false; }
      return answer(await addCombatant(io, actor(), data));
    } catch (error) {
      logger.error('initiative.add failed', { err: error });
      socket.emit('error', { message: 'Failed to add to initiative.' });
      return false;
    }
  }, 'own'));

  /**
   * INITIATIVE.REMOVE — GM removes a token from the combatant list.
   */
  socket.on('initiative.remove', undoableEvent(socket, (d) => ({ tokenId: d?.tokenId }), async (data: { tokenId: string }) => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return false; }
      if (!withinCeiling(socket, 'initiative.remove')) return false;
      if (socket.role !== 'GM') { socket.emit('error', { message: 'Only the DM can modify initiative' }); return false; }
      return answer(await removeCombatant(io, actor(), data));
    } catch (error) {
      logger.error('initiative.remove failed', { err: error });
      socket.emit('error', { message: 'Failed to remove from initiative.' });
      return false;
    }
  }, 'own'));

  /**
   * INITIATIVE.SET — GM manually sets a token's initiative value.
   */
  socket.on('initiative.set', undoableEvent(socket, (d) => ({ tokenId: d?.tokenId }), async (data: { tokenId: string; mapId: string; value: number | null }) => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return false; }
      if (!withinCeiling(socket, 'initiative.set')) return false;
      if (socket.role !== 'GM') { socket.emit('error', { message: 'Only the DM can modify initiative' }); return false; }
      return answer(await setInitiative(io, actor(), data));
    } catch (error) {
      logger.error('initiative.set failed', { err: error });
      socket.emit('error', { message: 'Failed to set initiative value.' });
      return false;
    }
  }, 'own'));

  /**
   * INITIATIVE.ROLL — roll initiative for a token using a dice expression.
   *
   * The GM may roll for anything on the map. A player may roll only for a token
   * they control, and only once the GM has put that token into the initiative
   * order — rolling is how you take your turn in a fight you are already part
   * of, not a way to insert yourself into one. Everything else about initiative
   * (who is in it, the order, whose turn it is) stays GM-only.
   *
   * `typed` ({ total, natural? }) is the total rolled with real dice, for a
   * combatant that has no value yet, under the same checks.
   *
   * This check is the real boundary: the tracker and the map menu only decide
   * whether to *offer* the control, and neither is trustworthy on its own.
   */
  socket.on('initiative.roll', async (data: { tokenId: string; mapId: string; expression?: unknown; characterName?: string; typed?: unknown }) => {
    // `characterName` is what older clients sent along; the server names the token itself now.
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return; }
      // The GM rolls for a whole encounter, so the GM's rolls have a ceiling
      // of their own. Everyone else's is a dice roll: it writes the map, tells
      // the table and re-sends the order, and is counted against the dice
      // ceiling before anything is checked, as dice.roll is, so a flood of
      // rolls that would be refused is held to it too.
      if (!withinCeiling(socket, socket.role === 'GM' ? 'initiative.roll' : 'dice.roll')) return;

      // A spectator may not roll, as with dice.roll, and is told so before
      // anything is read. The token check below refuses one too, for a role
      // that changes while this handler waits on the database.
      if (!canRollDice(socket.role)) {
        socket.emit('error', { message: 'Spectators cannot roll initiative' });
        return;
      }

      // A player's roll is checked where the roll has read the token and the
      // order, before anything else is awaited (rollInitiative).
      const campaignId = socket.campaignId;
      const typed = TypedRollSchema.optional().safeParse(data?.typed);
      if (!typed.success) { socket.emit('error', { message: typed.error.issues[0]?.message ?? 'That total is not valid' }); return; }
      const bySide = socket.role !== 'GM' && await initiativeVariantOf(campaignId) === 'side';
      answer(await rollInitiative(io, actor(), { ...data, typed: typed.data }, (token, existingIndex, state) => {
        // Authorize. `controlledBy` is the same ownership field that decides who
        // may move a token (see handlers/tokens.ts), so a player can roll for
        // exactly the tokens they can already move.
        //
        // The same predicate that decides who may move the token: a spectator
        // never, even one `controlledBy` still names from before a demotion.
        if (!canControlToken(socket.role, token, socket.userId)) {
          return socket.role === 'SPECTATOR'
            ? 'Spectators cannot roll initiative'
            : 'You can only roll initiative for your own token';
        }
        if (existingIndex === -1) return 'That token is not in the initiative order yet';
        // Initiative is rolled to establish the order, not to renegotiate it
        // mid-fight. Re-rolling re-sorts the combatants, and the turn pointer
        // walks the list by position — so a player who rolls their way above the
        // current combatant ends the round early and skips whoever was between
        // them. It would also be spammable until a good number came up. A GM can
        // still re-roll anyone, which is the case where it is a deliberate call.
        if (state.active) return 'Combat has started — ask your DM to change your initiative';
        // Once each time the token joins the order, recorded now so a second
        // roll sent at the same moment is refused too.
        if (playerHasRolled(campaignId, token.id)) {
          return 'You have rolled initiative for this fight already. Ask your DM to change it.';
        }
        // A value it has stands: an ask for initiative may have taken the mark above away (askInitiative). Under side
        // initiative a player's roll for one that has its side's value throws nothing and keeps it (rollInitiative).
        if ((typed.data || !bySide) && state.combatants[existingIndex].initiative !== null) return 'That combatant has an initiative already. Ask your DM to change it.';
        markPlayerRolled(campaignId, token.id);
        return null;
      }));
    } catch (error) {
      logger.error('initiative.roll failed', { err: error });
      socket.emit('error', { message: 'Failed to roll initiative.' });
    }
  });

  /**
   * INITIATIVE.ROLLGROUP — GM rolls for several tokens at once, one roll for identical creatures; the groups are in the GM's answer alone.
   */
  socket.on('initiative.rollGroup', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    try {
      if (!socket.campaignId) { refuseRequest(socket, ack, 'Not authenticated to a campaign'); return; }
      if (!withinCeiling(socket, 'initiative.rollGroup', ack)) return;
      if (socket.role !== 'GM') { refuseRequest(socket, ack, 'Only the DM can roll initiative for a group'); return; }
      const parsed = InitiativeRollGroupSchema.safeParse(data);
      if (!parsed.success) { refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'That request is not valid'); return; }
      const outcome = await rollInitiativeGroup(io, actor(), parsed.data);
      if (!outcome.ok) refuseRequest(socket, ack, outcome.error);
      else ack?.(outcome);
    } catch (error) {
      logger.error('initiative.rollGroup failed', { err: error });
      refuseRequest(socket, ack, 'Failed to roll initiative.');
    }
  });

  /**
   * INITIATIVE.REORDER — GM drags combatants into a custom order.
   */
  socket.on('initiative.reorder', undoableEvent(socket, (_data) => ({}), async (data: { orderedTokenIds: string[] }) => {
    try {
      if (!socket.campaignId) { socket.emit('error', { message: 'Not authenticated to a campaign' }); return false; }
      if (!withinCeiling(socket, 'initiative.reorder')) return false;
      if (socket.role !== 'GM') { socket.emit('error', { message: 'Only the DM can reorder initiative' }); return false; }
      return answer(await reorderCombatants(io, actor(), data));
    } catch (error) {
      logger.error('initiative.reorder failed', { err: error });
      socket.emit('error', { message: 'Failed to reorder initiative.' });
      return false;
    }
  }, 'whole'));

  /**
   * A turn control's payload and acknowledgement: an older client sends no payload, and one that wants an answer
   * may pass the acknowledgement as the only argument.
   */
  function payload(data: unknown, ackArg: unknown): { data: unknown; ack: ReturnType<typeof ackFrom> } {
    if (typeof data === 'function') return { data: {}, ack: ackFrom(data) };
    return { data: data ?? {}, ack: ackFrom(ackArg) };
  }

  /**
   * INITIATIVE.START — GM begins combat (round 1, first combatant active); `surprised` names who is surprised; with `beforeStart`, only an order whose fight has not begun.
   */
  socket.on('initiative.start', async (raw?: unknown, ackArg?: unknown) => {
    const { data, ack } = payload(raw, ackArg);
    try {
      if (!socket.campaignId) { refuseRequest(socket, ack, 'Not authenticated to a campaign'); return; }
      if (!withinCeiling(socket, 'initiative.start', ack)) return;
      if (socket.role !== 'GM') { refuseRequest(socket, ack, 'Only the DM can start combat'); return; }
      const parsed = InitiativeStartSchema.safeParse(data);
      if (!parsed.success) { refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'That request is not valid'); return; }
      const outcome = await startCombat(io, actor(), parsed.data);
      if (!outcome.ok) refuseRequest(socket, ack, outcome.error);
      else ack?.({ ok: true });
    } catch (error) {
      logger.error('initiative.start failed', { err: error });
      refuseRequest(socket, ack, 'Failed to start combat.');
    }
  });

  /**
   * INITIATIVE.NEXT — GM advances to the next combatant; with `turnId`, only while that turn is the one now.
   */
  socket.on('initiative.next', async (raw?: unknown, ackArg?: unknown) => {
    const { data, ack } = payload(raw, ackArg);
    try {
      if (!socket.campaignId) { refuseRequest(socket, ack, 'Not authenticated to a campaign'); return; }
      if (!withinCeiling(socket, 'initiative.next', ack)) return;
      if (socket.role !== 'GM') { refuseRequest(socket, ack, 'Only the DM can advance the turn'); return; }
      const parsed = InitiativePassSchema.safeParse(data);
      if (!parsed.success) { refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'That request is not valid'); return; }
      const was = getState(socket.campaignId);
      const before = { id: turnIdNow(was), tokenId: was.currentTokenId, lair: !!was.lairStop };
      const outcome = await nextTurn(io, actor(), parsed.data);
      if (!outcome.ok) { refuseRequest(socket, ack, outcome.error); return; }
      ack?.(outcome);
      await turnPassed(pageOf(socket), before);
    } catch (error) {
      logger.error('initiative.next failed', { err: error });
      refuseRequest(socket, ack, 'Failed to advance initiative.');
    }
  });

  /**
   * INITIATIVE.PREVIOUS — GM moves the marker one combatant back; nothing is undone. With `turnId`, only while that turn is the one now.
   */
  socket.on('initiative.previous', async (raw?: unknown, ackArg?: unknown) => {
    const { data, ack } = payload(raw, ackArg);
    try {
      if (!socket.campaignId) { refuseRequest(socket, ack, 'Not authenticated to a campaign'); return; }
      if (!withinCeiling(socket, 'initiative.previous', ack)) return;
      if (socket.role !== 'GM') { refuseRequest(socket, ack, 'Only the DM can go back a turn'); return; }
      const parsed = InitiativePassSchema.safeParse(data);
      if (!parsed.success) { refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'That request is not valid'); return; }
      const outcome = await previousTurn(io, actor(), parsed.data);
      if (!outcome.ok) refuseRequest(socket, ack, outcome.error);
      else ack?.(outcome);
    } catch (error) {
      logger.error('initiative.previous failed', { err: error });
      refuseRequest(socket, ack, 'Failed to go back a turn.');
    }
  });

  /**
   * INITIATIVE.NEXTROUND — GM ends the acting combatant's turn and starts the next round at the top of the order.
   */
  socket.on('initiative.nextRound', async (raw?: unknown, ackArg?: unknown) => {
    const { data, ack } = payload(raw, ackArg);
    try {
      if (!socket.campaignId) { refuseRequest(socket, ack, 'Not authenticated to a campaign'); return; }
      if (!withinCeiling(socket, 'initiative.nextRound', ack)) return;
      if (socket.role !== 'GM') { refuseRequest(socket, ack, 'Only the DM can start the next round'); return; }
      const parsed = InitiativePassSchema.safeParse(data);
      if (!parsed.success) { refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'That request is not valid'); return; }
      const outcome = await nextRound(io, actor(), parsed.data);
      if (!outcome.ok) refuseRequest(socket, ack, outcome.error);
      else ack?.(outcome);
    } catch (error) {
      logger.error('initiative.nextRound failed', { err: error });
      refuseRequest(socket, ack, 'Failed to start the next round.');
    }
  });

  /**
   * INITIATIVE.ENDTURN — the acting combatant's GM or controlling player ends its turn; a stale or repeated `turnId` ends nothing.
   */
  socket.on('initiative.endTurn', async (raw?: unknown, ackArg?: unknown) => {
    const { data, ack } = payload(raw, ackArg);
    try {
      if (!socket.campaignId) { refuseRequest(socket, ack, 'Not authenticated to a campaign'); return; }
      if (!withinCeiling(socket, 'initiative.endTurn', ack)) return;
      if (!canRollDice(socket.role)) { refuseRequest(socket, ack, 'Spectators cannot end a turn'); return; }
      const parsed = InitiativeEndTurnSchema.safeParse(data);
      if (!parsed.success) { refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'That request is not valid'); return; }
      const outcome = await endTurn(io, actor(), parsed.data);
      if (!outcome.ok) refuseRequest(socket, ack, outcome.error);
      else ack?.(outcome);
    } catch (error) {
      logger.error('initiative.endTurn failed', { err: error });
      refuseRequest(socket, ack, 'Failed to end the turn.');
    }
  });

  /**
   * INITIATIVE.LAIR.SET — GM says that a creature in the order is in its lair, or is not, and with `mapId` that the scene is its lair; only GMs are sent the change.
   */
  socket.on('initiative.lair.set', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    try {
      if (!socket.campaignId) { refuseRequest(socket, ack, 'Not authenticated to a campaign'); return; }
      if (!withinCeiling(socket, 'initiative.lair.set', ack)) return;
      if (socket.role !== 'GM') { refuseRequest(socket, ack, 'Only the DM can say which creature is in its lair'); return; }
      const parsed = InitiativeLairSetSchema.safeParse(data);
      if (!parsed.success) { refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'That request is not valid'); return; }
      const { mapId, ...mark } = parsed.data;
      // The scene's mark stays when the fight is over; with it, a creature need not be in the order.
      const scene = mapId ? await markLair(socket.campaignId, { ...mark, mapId }) : null;
      const fights = getState(socket.campaignId).combatants.some((c) => c.tokenId === mark.tokenId);
      const outcome = scene?.ok === false ? scene : scene && !(fights && (scene.acts || !mark.inLair)) ? { ok: true as const } : await setInLair(io, socket.campaignId, mark);
      // Once the fight's mark is set too: either makes the scene its lair.
      if (mapId && outcome.ok) await sendRegionalLairs(io, socket.campaignId, mapId);
      if (!outcome.ok) refuseRequest(socket, ack, outcome.error);
      else ack?.(outcome);
    } catch (error) {
      logger.error('initiative.lair.set failed', { err: error });
      refuseRequest(socket, ack, 'Failed to change the lair.');
    }
  });

  /**
   * LAIR.REGIONAL.GET — GM asks for the regional effects of the lairs on a map, with what each lets roll.
   */
  socket.on('lair.regional.get', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    try {
      if (!socket.campaignId) { refuseRequest(socket, ack, 'Not authenticated to a campaign'); return; }
      if (!withinCeiling(socket, 'lair.regional.get', ack)) return;
      if (socket.role !== 'GM') { refuseRequest(socket, ack, 'Only the DM can see the effects of a lair'); return; }
      const parsed = LairRegionalGetSchema.safeParse(data);
      if (!parsed.success) { refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'That request is not valid'); return; }
      const lairs = await regionalLairs(socket.campaignId, parsed.data.mapId);
      if (!lairs) refuseRequest(socket, ack, 'Map not found');
      else ack?.({ ok: true, lairs });
    } catch (error) {
      logger.error('lair.regional.get failed', { err: error });
      refuseRequest(socket, ack, 'Failed to read the effects of the lair.');
    }
  });

  /**
   * LAIR.REGIONAL.ROLL — GM rolls what a regional effect names, dice or a chance, in secret.
   */
  socket.on('lair.regional.roll', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    try {
      if (!socket.campaignId) { refuseRequest(socket, ack, 'Not authenticated to a campaign'); return; }
      if (!withinCeiling(socket, 'lair.regional.roll', ack)) return;
      if (socket.role !== 'GM') { refuseRequest(socket, ack, 'Only the DM can roll the effects of a lair'); return; }
      const parsed = LairRegionalRollSchema.safeParse(data);
      if (!parsed.success) { refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'That request is not valid'); return; }
      const outcome = await rollRegional(io, { campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, parsed.data);
      if (!outcome.ok) refuseRequest(socket, ack, outcome.error);
      else ack?.(outcome);
    } catch (error) {
      logger.error('lair.regional.roll failed', { err: error });
      refuseRequest(socket, ack, 'Failed to roll that.');
    }
  });

  /**
   * INITIATIVE.LAIR.USE — GM marks the lair action used on count 20; the same as the round before is answered with a `warning`.
   */
  socket.on('initiative.lair.use', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    try {
      if (!socket.campaignId) { refuseRequest(socket, ack, 'Not authenticated to a campaign'); return; }
      if (!withinCeiling(socket, 'initiative.lair.use', ack)) return;
      if (socket.role !== 'GM') { refuseRequest(socket, ack, 'Only the DM can mark a lair action'); return; }
      const parsed = InitiativeLairUseSchema.safeParse(data);
      if (!parsed.success) { refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'That request is not valid'); return; }
      const outcome = await markLairAction(io, socket.campaignId, parsed.data);
      if (!outcome.ok) refuseRequest(socket, ack, outcome.error);
      else ack?.(outcome);
    } catch (error) {
      logger.error('initiative.lair.use failed', { err: error });
      refuseRequest(socket, ack, 'Failed to mark the lair action.');
    }
  });

  /**
   * INITIATIVE.END — GM ends combat and clears all state; with `beforeStart`, only an order whose fight has not begun.
   */
  socket.on('initiative.end', async (raw?: unknown, ackArg?: unknown) => {
    const { data, ack } = payload(raw, ackArg);
    try {
      if (!socket.campaignId) { refuseRequest(socket, ack, 'Not authenticated to a campaign'); return; }
      if (!withinCeiling(socket, 'initiative.end', ack)) return;
      if (socket.role !== 'GM') { refuseRequest(socket, ack, 'Only the DM can end combat'); return; }
      const parsed = InitiativeEndSchema.safeParse(data);
      if (!parsed.success) { refuseRequest(socket, ack, parsed.error.issues[0]?.message ?? 'That request is not valid'); return; }
      const outcome = await endCombat(io, actor(), parsed.data);
      if (!outcome.ok) refuseRequest(socket, ack, outcome.error);
      else ack?.({ ok: true });
    } catch (error) {
      logger.error('initiative.end failed', { err: error });
      refuseRequest(socket, ack, 'Failed to end combat.');
    }
  });

  /**
   * INITIATIVE.REQUEST_STATE — Client requests current state on (re)connect; with it come the open asks for initiative and, to a GM, the open encounter, a long rest broken off and the pace of the last travel.
   */
  socket.on('initiative.request_state', async () => {
    try {
      if (!socket.campaignId) return;
      if (!stateRequestAllowed(socket, 'initiative.request_state')) return;
      await sendInitiativeState(io, socket.campaignId, [socket as unknown as Recipient]);
      if (socket.campaignId) await resendEncounter(io, socket.campaignId, socket);
      if (socket.campaignId) await resendNight(socket.campaignId, socket);
      if (socket.campaignId) await resendPace(socket.campaignId, socket);
    } catch (error) {
      logger.error('initiative.request_state failed', { err: error });
    }
  });
}
