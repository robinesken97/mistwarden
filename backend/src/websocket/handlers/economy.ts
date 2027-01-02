// Added for Mistwarden on 2026-12-14 (C-p07).
// ============================================
// Turn economy handlers (services/turnEconomy.ts, services/reactions.ts):
// economy.use / economy.set / economy.equip, contest.start / contest.roll,
// effect.escape (services/escape.ts),
// reaction.resolve, ready.fire, reactions.request_state; token.teleport
// (services/teleport.ts, C-p08); token.push (services/forcedMove.ts, D2)
// and area.move (services/areaMove.ts, D2).
//
// Each answers through its acknowledgement: `{ ok: true, ... }` or
// `{ ok: false, error }`. The economy itself goes out in `initiative.state`
// (combatants[].economy); contests as `contest.state`, cards as
// `reaction.offer` / `reaction.resolved`.
// ============================================

import { Server } from 'socket.io';
import type { ZodType } from 'zod';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { canRollDice } from '../../services/permissions';
import { equipItem, setEconomy, startContest, rollContest, useStandardAction, openContestsAsSent, type EconomyActor, type Outcome } from '../../services/turnEconomy';
import { fireReady, openFor, resolveReaction, skipEventCardsOf } from '../../services/reactions';
import { teleportToken } from '../../services/teleport';
import { dropShape, openCombatEvents, openSavePrompts } from '../../services/combatEvents';
import { openRollRequests } from '../../services/rollRequests';
import { hidingNow, openStealth } from '../../services/stealth';
import { openRestOffers } from '../../services/restOffers';
import { openTurnCards } from '../../services/turnUndead';
import { openEventPrompts } from '../../services/eventPrompts';
import { AreaMoveSchema, ForcedMoveSchema, TeleportSchema } from '../../validators/movement';
import { asSentence, forceMove } from '../../services/forcedMove';
import { moveArea } from '../../services/areaMove';
import { ContestRollSchema, ContestStartSchema, EconomyEquipSchema, EconomySetSchema, EconomyUseSchema, ReactionResolveSchema, ReadyFireSchema } from '../../validators/economy';
import { EffectEscapeSchema } from '../../validators/effects';
import { escapeEffect } from '../../services/escape';
import { ackFrom, refuseRequest } from '../ack';
import { getState, toldEconomy, type TurnEconomy } from '../initiativeState';
import { stateRequestAllowed, withinCeiling, type CeilingEvent } from '../shared';

export function registerEconomyHandlers(io: Server, socket: AuthenticatedSocket): void {
  const actor = (): EconomyActor => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role });

  /** One acknowledged request: checked, parsed, run, answered. */
  async function handle<T>(event: CeilingEvent, schema: ZodType<T>, data: unknown, ackArg: unknown, run: (data: T) => Promise<Outcome<object>>, sentences = false): Promise<void> {
    const ack = ackFrom(ackArg);
    // token.push and area.move (P8) answer every refusal as a sentence, ending with a period.
    const refuse = (message: string) => refuseRequest(socket, ack, sentences ? asSentence(message) : message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, event, ack)) return;
      if (!canRollDice(socket.role)) return refuse('Spectators cannot act in a fight');
      const parsed = schema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That request is not valid');
      const outcome = await run(parsed.data);
      // The whole refusal: some carry more than the message (token.teleport's reason and check).
      if (!outcome.ok) return ack ? ack(outcome) : refuse(outcome.error);
      // The asker controls the creature or is the DM: its economy as `initiative.state` tells it to them.
      if ('economy' in outcome && 'tokenId' in (parsed.data as object)) {
        const { active, currentTokenId } = getState(socket.campaignId);
        const acting = active && currentTokenId === (parsed.data as { tokenId?: unknown }).tokenId;
        return void ack?.({ ...outcome, economy: toldEconomy(outcome.economy as TurnEconomy, { all: socket.role === 'GM', acting }) });
      }
      ack?.(outcome);
    } catch (error) {
      logger.error(`${event} failed`, { err: error });
      refuse('That did not work. Try again.');
    }
  }

  /** ECONOMY.USE — take a standard action for a token in the fight, stand it up from prone, free its action again (`actionSurge`), ready a spell (`spell`), or begin and go on with a casting time of a minute or more (`castLong`, `castOn`) (validators/economy.ts EconomyUseSchema); Help may name the enemy and the ally who attacks it, or the ally it helps (`help`, `targetTokenId`, `allyTokenId`); answered with the new economy. */
  socket.on('economy.use', (data: unknown, ack?: unknown) => handle('economy.use', EconomyUseSchema, data, ack, (d) => useStandardAction(io, actor(), d)));

  /** ECONOMY.SET — change a token's economy by hand (the feet moved only the GM while the movement rule is on), the kind of move (walk, climb, swim, fly, burrow), give back what an attack or cast took (`undo` with its event's id), or (the GM) mark it surprised (EconomySetSchema); answered with the new economy, and after an `undo` of a move that cost ki with `ki: true`. */
  socket.on('economy.set', (data: unknown, ack?: unknown) => handle('economy.set', EconomySetSchema, data, ack, async (d) => {
    const done = await setEconomy(io, actor(), d);
    // A reaction marked used by hand leaves no card open for it: once the creature's turn begins a late card would be a second one in the same cycle (a late card has its own, earlier reaction).
    if (done.ok && d.patch.reaction === true) void skipEventCardsOf(actor().campaignId, d.tokenId, { late: false });
    if (done.ok && d.patch.undo && 'event' in d.patch.undo) await dropShape(io, actor().campaignId, d.tokenId, d.patch.undo.event).catch((err) => logger.warn('area of a cast taken back not taken off', { err }));
    return done;
  }));

  /** ECONOMY.EQUIP — change equipment, at the cost the campaign's rules set; the server reads the cost (EconomyEquipSchema); answered with the economy, the cost, whether a slot was marked, and a warning. */
  socket.on('economy.equip', (data: unknown, ack?: unknown) => handle('economy.equip', EconomyEquipSchema, data, ack, (d) => equipItem(io, actor(), d)));

  /** CONTEST.START — start a Grapple or Shove contest, or an optional one the campaign's rules have (`disarm`, `overrun`, `climb`, a shove `aside`), against a creature on the same map, at most one size larger (ContestStartSchema); a player is refused a larger one, the GM's answer carries a `warning`; `slot: 'bonus'` where something done this turn opened it (`economy.open`). */
  socket.on('contest.start', (data: unknown, ack?: unknown) => handle('contest.start', ContestStartSchema, data, ack, (d) => startContest(io, actor(), d)));

  /** CONTEST.ROLL — one side of a contest rolls its check on the server (ContestRollSchema). */
  socket.on('contest.roll', (data: unknown, ack?: unknown) => handle('contest.roll', ContestRollSchema, data, ack, (d) => rollContest(io, actor(), d)));

  /** EFFECT.ESCAPE — a creature spends its action on the check that frees it from an effect or a grapple (EffectEscapeSchema, services/escape.ts); the server rolls (or takes the `typed` total thrown by hand, after `ask` answered `{ ok: true, expression }`), a success ends the effect; answered with whether it is free and the total. */
  socket.on('effect.escape', (data: unknown, ack?: unknown) => handle('effect.escape', EffectEscapeSchema, data, ack, (d) => escapeEffect(io, actor(), d)));

  /** REACTION.RESOLVE — the holder's player or the DM uses a reaction card or lets it pass (ReactionResolveSchema). */
  socket.on('reaction.resolve', (data: unknown, ack?: unknown) => handle('reaction.resolve', ReactionResolveSchema, data, ack, (d) => resolveReaction(io, actor(), d.id, d.choice, { option: d.option, slotLevel: d.slotLevel, typed: d.typed })));

  /** READY.FIRE — the DM says a readied trigger happened, and the token's player is offered the reaction (ReadyFireSchema). */
  socket.on('ready.fire', (data: unknown, ack?: unknown) => {
    if (socket.role !== 'GM') { refuseRequest(socket, ackFrom(ack), 'Only the DM can fire a readied action'); return; }
    void handle('ready.fire', ReadyFireSchema, data, ack, (d) => fireReady(io, actor(), d.tokenId));
  });

  /** TOKEN.TELEPORT — move a token by a spell, with no path between (TeleportSchema, services/teleport.ts); answered with the check, or refused with its reason. */
  socket.on('token.teleport', (data: unknown, ack?: unknown) => handle('token.teleport', TeleportSchema, data, ack, (d) => teleportToken(io, actor(), d)));

  /** TOKEN.PUSH — forced movement: push or pull a token N feet from a creature or a point (ForcedMoveSchema, services/forcedMove.ts); answered with where it stopped and why. `eventId` names the resolved combat event that grants it (services/pushGrants.ts: Thunderwave 10 ft, Gust of Wind 15 ft on a failed save, Repelling Blast 10 ft on an Eldritch Blast hit where the sheet lists it): away from its caster, at most those feet, once per target, in the event's round (outside a fight within a minute, and before a later combat event is resolved or applied); a push that moves no square keeps it. A player pushes without `eventId` only where the campaign's table rule `rules.playersPushFreely` is on; the GM always may. Every refusal ends with a period. */
  socket.on('token.push', (data: unknown, ack?: unknown) => handle('token.push', ForcedMoveSchema, data, ack, (d) => forceMove(io, actor(), d), true));

  /** AREA.MOVE — its caster moves an area that moves (Flaming Sphere 30 ft as a bonus action, rams; Moonbeam 60 ft as an action, passes over creatures) along a straight line (AreaMoveSchema, services/areaMove.ts); answered with where it stopped, whom it rammed and `reach` (`feet`, `cost`). In a fight a player moves it only on its caster's combatant's turn (the concentrating character's token, else a token of its author's); with neither in the fight, only the GM. Every refusal ends with a period. */
  socket.on('area.move', (data: unknown, ack?: unknown) => handle('area.move', AreaMoveSchema, data, ack, (d) => moveArea(io, actor(), d), true));

  /** REACTIONS.REQUEST_STATE — the open reaction cards, contests, the DM's Turn Undead cards and event prompts, save prompts, roll requests (services/rollRequests.ts), Stealth totals (services/stealth.ts), rest cards (services/restOffers.ts) and combat events (open, or of the fight's round; services/combatEvents.ts) of this member, sent again after a reload. */
  socket.on('reactions.request_state', async () => {
    try {
      const { campaignId, role, userId } = socket;
      if (!campaignId || !stateRequestAllowed(socket, 'reactions.request_state')) return;
      const open = openFor(campaignId, role, userId);
      for (const offer of open.offers) socket.emit('reaction.offer', offer);
      for (const card of openTurnCards(campaignId, role)) socket.emit('undead.turn.card', card);
      for (const card of openEventPrompts(campaignId, role)) socket.emit('event.prompt', card);
      // Prompts first (quick, what a player acts on), then the events. Read after an await: a socket that joined another
      // campaign meanwhile is sent nothing of this one (as stillInCampaign does for the live sends).
      const contests = await openContestsAsSent(campaignId, role, userId);
      if (socket.campaignId !== campaignId) return;
      for (const contest of contests) socket.emit('contest.state', contest);
      const prompts = await openSavePrompts(campaignId, role, userId);
      if (socket.campaignId !== campaignId) return;
      for (const prompt of prompts) socket.emit('combat.save.prompt', prompt);
      const asked = await openRollRequests(campaignId, role, userId);
      if (socket.campaignId !== campaignId) return;
      for (const state of asked.states) socket.emit('check.state', state);
      for (const prompt of asked.prompts) socket.emit('check.prompt', prompt);
      const totals = await openStealth(campaignId, role, userId);
      if (socket.campaignId !== campaignId) return;
      for (const total of totals) socket.emit('stealth.kept', total);
      if (role === 'GM') {
        const hiding = await hidingNow(campaignId);
        if (socket.campaignId !== campaignId || socket.role !== 'GM') return;
        if (hiding.hidden.length > 0) socket.emit('stealth.hiding', hiding);
      }
      const rests = await openRestOffers(campaignId, role, userId);
      if (socket.campaignId !== campaignId) return;
      for (const offer of rests) socket.emit('rest.offer', offer);
      const events = await openCombatEvents(campaignId, role, userId);
      if (socket.campaignId !== campaignId) return;
      for (const event of events) socket.emit('combat.event', event);
    } catch (error) {
      logger.error('reactions.request_state failed', { err: error });
    }
  });
}
