// Added for Mistwarden on 2026-12-12.
// ============================================
// Effect handlers (services/effects.ts, services/effectClock.ts):
// effect.apply / end / dispel / accept / hide / mark / giveBack, effects.request_state, time.pass, condition.source.
//
// The effects are sent to each member as they may see them (`effects.state`).
// Each handler checks the socket and calls the service, which holds the
// rules of who may.
// ============================================

import { Server } from 'socket.io';
import { undoableEvent } from '../../services/tableUndo';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { ConditionSourceSchema, EffectApplySchema, EffectDispelSchema, EffectEndSchema, EffectHideSchema, EffectIdSchema, EffectMarkSchema, RestWakeSchema, TimePassSchema } from '../../validators/effects';
import { effectInFormRefusal, putOnWithCast } from '../../services/combatEvents';
import { moveMark, switchOn, undoSwitch } from '../../services/featureStates';
import { endSheetRage, SHEET_RAGE } from '../../services/unconsciousStates';
import { acceptEffect, endEffect, sendEffectsState, setEffectHidden, type EffectMember, type EffectsRecipient } from '../../services/effects';
import { passCalendar } from '../../services/calendar';
import { passHours } from '../../services/travelDay';
import { passNight, wakeSleeper } from '../../services/nightWatch';
import { clearPaceOf } from '../../services/travelPace';
import { checkEncounters } from '../../services/timePassing';
import { defyGeas } from '../../services/spellResults';
import { dispelEffect } from '../../services/effectDispel';
import { giveBackControl } from '../../services/effectControl';
import { grantEffectTempHp } from '../../services/effectTempHp';
import { campaignSettings, type EconomyActor } from '../../services/turnEconomy';
import { restMinutes, tableRulesOf } from '../../utils/rules/tableRules';
import { claimsServerSource, setConditionSource } from '../../services/bindingSources';
import { tooSoonToRest } from '../../services/longRest';
import { declineRest, forgetTakenRests, offerRests } from '../../services/restOffers';
import { NothingSchema } from '../../validators/encounters';
import { RestDeclineSchema } from '../../validators/rests';
import { ackFrom, refuseRequest } from '../ack';
import { stateRequestAllowed, withinCeiling } from '../shared';

/** A cast has its own Undo (services/takeBack.ts) and a feature's state its own switch back (services/featureStates.ts). */
const ownWay = (data: unknown): boolean => {
  const { castEventId, effect } = (data ?? {}) as { castEventId?: unknown; effect?: { source?: { kind?: unknown } } };
  return castEventId !== undefined || effect?.source?.kind === 'feature';
};

export function registerEffectHandlers(io: Server, socket: AuthenticatedSocket): void {
  const member = (): EffectMember => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role });

  /**
   * EFFECT.APPLY — put an effect on characters or tokens.
   * Takes `{ targets, effect, sourceCharacterId?, concentration?, hidden?, markTarget?, control? }`; `markTarget` (`{ characterId }` or `{ tokenId }`) is the creature a marked rider holds against (Hunter's Mark).
   * `control` (GM only, `{ controlledBy, returnsTo?, rounds?, endsOnDamage? }`) hands the targets' tokens to a player or the DM while it lasts (services/effectControl.ts). Answered through the acknowledgement: `{ ok: true, applied, pending }` or `{ ok: false, error }`.
   * An effect with a `tempHp` modifier gives its targets temporary hit points as its rows go into force (services/effectTempHp.ts), before the answer; a proposal gives them when the GM accepts it.
   */
  socket.on('effect.apply', undoableEvent(socket, (d) => (ownWay(d) ? null : {}), async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'effect.apply', ack)) return;
      const parsed = EffectApplySchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That is not an effect to apply');
      if (socket.role !== 'GM' && claimsServerSource(parsed.data.effect)) return refuse('Only a won contest or the DM can put that on a creature');
      const inForm = await effectInFormRefusal(member(), parsed.data);
      if (inForm) return refuse(inForm);
      const { campaignId } = socket;
      const outcome = await putOnWithCast(member(), parsed.data, async (within) => {
        const done = await switchOn(io, member(), parsed.data, within);
        if (done.ok) await grantEffectTempHp(io, campaignId, done.created);
        return done;
      });
      // The caster's effect of a countered cast is dropped without a word.
      if (!outcome) return ack?.({ ok: true, applied: [], pending: [] });
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ok: true, applied: outcome.applied, pending: outcome.pending, ...('warning' in outcome && outcome.warning && { warning: outcome.warning }) });
    } catch (error) {
      logger.error('effect.apply failed', { err: error });
      refuse('Failed to apply the effect');
    }
  }));

  /**
   * EFFECT.END — end an effect, or decline a player's proposal.
   * Takes `{ id, undo? }`; `undo` takes a feature's state (Rage) back while its clock has not run: its use, its points and its action come back (services/featureStates.ts).
   */
  socket.on('effect.end', undoableEvent(socket, (d) => ((d as { undo?: unknown } | null)?.undo ? null : {}), async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'effect.end', ack)) return;
      const parsed = EffectEndSchema.safeParse(data);
      if (!parsed.success) return refuse('id (string) is required');
      const { characterId, undo } = parsed.data;
      const outcome = characterId && parsed.data.id === SHEET_RAGE ? await endSheetRage(member(), characterId) : undo ? await undoSwitch(io, member(), parsed.data.id) : await endEffect(io, member(), parsed.data.id);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ok: true });
    } catch (error) {
      logger.error('effect.end failed', { err: error });
      refuse('Failed to end the effect');
    }
  }));

  /**
   * EFFECT.DISPEL — Dispel Magic on one spell effect (services/effectDispel.ts).
   * Takes `{ id, slotLevel, casterCharacterId?, spellLevel?, checkBonus?, ask?, typed? }`; `ask` only answers `{ ok: true, expression }`, the check's dice, for who throws them by hand and sends the `typed` total. A spell of a level above the slot needs an ability check with the
   * caster's spellcasting ability, DC 10 + its level, rolled on the server and posted. Answered `{ ok: true, ended, check? }` (its `dc` only to who is told the level) or `{ ok: false, error }`.
   */
  socket.on('effect.dispel', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'effect.dispel', ack)) return;
      const parsed = EffectDispelSchema.safeParse(data);
      if (!parsed.success) return refuse('id (string) and slotLevel (3 to 9) are required');
      const outcome = await dispelEffect(io, member(), parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      if ('expression' in outcome) return ack?.({ ok: true, expression: outcome.expression });
      ack?.({ ok: true, ended: outcome.ended, ...(outcome.check && { check: outcome.check }) });
    } catch (error) {
      logger.error('effect.dispel failed', { err: error });
      refuse('Failed to dispel the effect');
    }
  });

  /**
   * EFFECT.MARK — move an effect's mark (Hunter's Mark) to another creature.
   * Takes `{ id, target: { characterId } | { tokenId } }`. Answered `{ ok: true, markTargetId }` or `{ ok: false, error }`; the new state comes as `effects.state`.
   */
  socket.on('effect.mark', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'effect.mark', ack)) return;
      const parsed = EffectMarkSchema.safeParse(data);
      if (!parsed.success) return refuse('id (string) and target ({ characterId } or { tokenId }) are required');
      const outcome = await moveMark(io, member(), parsed.data.id, parsed.data.target);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ok: true, markTargetId: outcome.markTargetId });
    } catch (error) {
      logger.error('effect.mark failed', { err: error });
      refuse('Failed to move the mark');
    }
  });

  /**
   * EFFECT.DEFIED — the DM says that a creature acted against its geas (services/spellResults.ts): 5d10 psychic damage, once in 24 hours.
   * Takes `{ id }`. Answered `{ ok: true, damage, applied }` or `{ ok: false, error }`; `applied` false: it is the DM's to apply by hand.
   */
  socket.on('effect.defied', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (socket.role !== 'GM') { refuse('Only the GM can say that a geas was defied'); return; }
      if (!withinCeiling(socket, 'effect.defied', ack)) return;
      const parsed = EffectIdSchema.safeParse(data);
      if (!parsed.success) return refuse('id (string) is required');
      const outcome = await defyGeas(io, member(), parsed.data.id);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ok: true, damage: outcome.damage, applied: outcome.applied });
    } catch (error) {
      logger.error('effect.defied failed', { err: error });
      refuse('Failed to deal the damage');
    }
  });

  /**
   * EFFECT.GIVEBACK — the one who controls a creature through an effect (Dominate Person), or the GM, hands it back now.
   * Takes `{ id }`. The tokens go to the effect's `returnsTo`; the effect itself stays. Answered `{ ok: true }` or `{ ok: false, error }`.
   */
  socket.on('effect.giveBack', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'effect.giveBack', ack)) return;
      const parsed = EffectIdSchema.safeParse(data);
      if (!parsed.success) return refuse('id (string) is required');
      const outcome = await giveBackControl(member(), parsed.data.id);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ok: true });
    } catch (error) {
      logger.error('effect.giveBack failed', { err: error });
      refuse('Failed to give the creature back');
    }
  });

  /**
   * EFFECT.ACCEPT — the GM puts a player's proposed effect in force.
   * Takes `{ id }`.
   */
  socket.on('effect.accept', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'effect.accept', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can accept an effect'); return; }
      const parsed = EffectIdSchema.safeParse(data);
      if (!parsed.success) return refuse('id (string) is required');
      const outcome = await acceptEffect(io, member(), parsed.data.id);
      if (!outcome.ok) return refuse(outcome.error);
      await grantEffectTempHp(io, socket.campaignId, [parsed.data.id]);
      ack?.({ ok: true });
    } catch (error) {
      logger.error('effect.accept failed', { err: error });
      refuse('Failed to accept the effect');
    }
  });

  /**
   * EFFECT.HIDE — the GM marks an effect DM only, or shows it to the table again.
   * Takes `{ id, hidden }`. A DM-only effect is sent to no player.
   */
  socket.on('effect.hide', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'effect.hide', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the GM can hide an effect'); return; }
      const parsed = EffectHideSchema.safeParse(data);
      if (!parsed.success) return refuse('id (string) and hidden (boolean) are required');
      const outcome = await setEffectHidden(io, member(), parsed.data.id, parsed.data.hidden);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ok: true });
    } catch (error) {
      logger.error('effect.hide failed', { err: error });
      refuse('Failed to hide the effect');
    }
  });

  /**
   * CONDITION.SOURCE — the GM says which creature a Charmed or Frightened condition ticked by hand comes from, or that none does.
   * Takes `{ tokenId, condition, sourceTokenId }`, `sourceTokenId` null to clear it (services/bindingSources.ts). Only the GMs are sent it, as a DM-only effect.
   */
  socket.on('condition.source', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'condition.source', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can say what a condition comes from'); return; }
      const parsed = ConditionSourceSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That is not a condition\'s source');
      const outcome = await setConditionSource(io, member() satisfies EconomyActor, parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.({ ok: true });
    } catch (error) {
      logger.error('condition.source failed', { err: error });
      refuse('Failed to set the source of the condition');
    }
  });

    /**
   * EFFECTS.REQUEST_STATE — a client asks for the effects it may see.
   * Sent on (re)connect and when the tokens the client is sent change.
   */
  socket.on('effects.request_state', async () => {
    try {
      if (!socket.campaignId) return;
      if (!stateRequestAllowed(socket, 'effects.request_state')) return;
      await sendEffectsState(io, socket.campaignId, [socket as unknown as EffectsRecipient]);
    } catch (error) {
      logger.error('effects.request_state failed', { err: error });
    }
  });

  /**
   * TIME.PASS — the GM lets time pass outside a fight.
   * Takes `{ minutes }` (1 to 1440) or `{ rest }`, short or long. A long rest within 24 hours of a character's last one is refused with `anyway: true` and goes on when the request says `anyway`. Round-counted effects lose ten rounds a minute, and a rest ends what lasts until it. A rest is also offered to each player's 5E character (`rest.offer`); the answer's `offered` counts the cards. Saves of the current map's scene conditions that come due are told to the DM as `effect.hook`, as are a stable creature that regains 1 hit point, a carried torch or lamp that burns out and the rolls on a table named "Random encounters".
   * A long rest may name its `watch` (character ids, in turns; `[]`: everybody sleeps): an encounter then breaks it off, answered with `night` in place of `offered`, and `{ rest: 'long', resume: true }` goes on with it (services/nightWatch.ts).
   */
  socket.on('time.pass', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'time.pass', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can let time pass'); return; }
      const parsed = TimePassSchema.safeParse(data);
      if (!parsed.success) return refuse('minutes (1 to 1440) or rest (short or long, a long one with watch or resume) is required');
      const settings = await campaignSettings(socket.campaignId);
      const rest = 'rest' in parsed.data ? parsed.data : null;
      const resume = !!rest && 'resume' in rest;
      const soon = rest?.rest === 'long' && !resume && !('anyway' in rest && rest.anyway) ? await tooSoonToRest(socket.campaignId, settings.rules) : null;
      if (soon) return ack ? ack({ ok: false, error: soon, anyway: true }) : refuse(soon);
      const passer = { campaignId: socket.campaignId, userId: socket.userId! };
      if (rest && (resume || 'watch' in rest)) {
        const night = await passNight(io, passer, settings.rules, { watch: 'watch' in rest ? (rest.watch as string[][] | undefined) : undefined, ...(resume && { resume }), ...('anyway' in rest && { anyway: rest.anyway as true | undefined }) });
        if (!night.ok) return ack && night.anyway ? ack(night) : refuse(night.error);
        if (night.night) forgetTakenRests(socket.campaignId);
        ack?.(night);
        return;
      }
      // A rest is as long as the campaign's variant says, as passTime has it.
      const minutes = 'rest' in parsed.data ? restMinutes(tableRulesOf(settings.rules).restVariant, parsed.data.rest) : parsed.data.minutes;
      const ended = await passHours(passer.campaignId, passer.userId, minutes, rest?.rest);
      await passCalendar(passer.campaignId, minutes);
      await checkEncounters(socket.campaignId, socket.userId!, minutes);
      // What the rest gives back on a sheet is its player's to take (services/restOffers.ts).
      let offered: number | undefined;
      if (rest) offered = await offerRests(io, socket.campaignId, rest.rest);
      ack?.({ ok: true, ended, ...(offered !== undefined && { offered }) });
    } catch (error) {
      logger.error('time.pass failed', { err: error });
      refuse('Failed to pass the time');
    }
  });

  /** REST.DECLINE — "Not now" on the card the DM's rest sent (`{ offerId }`), by who plays the character. The card closes on all their devices (`rest.over`); the character can still rest from its sheet. */
  socket.on('rest.decline', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId || !socket.userId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'rest.decline', ack)) return;
      const parsed = RestDeclineSchema.safeParse(data);
      if (!parsed.success) return refuse('offerId is required');
      const done = await declineRest(io, { campaignId: socket.campaignId, userId: socket.userId, role: socket.role }, parsed.data.offerId);
      if (!done.ok) return refuse(done.error);
      ack?.(done);
    } catch (error) {
      logger.error('rest.decline failed', { err: error });
      refuse('That did not work. Try again.');
    }
  });

  /** REST.WAKE — a creature asleep in a broken long rest wakes (RestWakeSchema, services/nightWatch.ts): one or all by the DM's word, or one by the action of the creature `tokenId` beside it, which a player names; answered with who woke. */
  socket.on('rest.wake', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId || !socket.userId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'rest.wake', ack)) return;
      const parsed = RestWakeSchema.safeParse(data ?? {});
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Name the creature to wake');
      const done = await wakeSleeper(io, { campaignId: socket.campaignId, userId: socket.userId, role: socket.role }, parsed.data);
      if (!done.ok) return refuse(done.error);
      ack?.(done);
    } catch (error) {
      logger.error('rest.wake failed', { err: error });
      refuse('That did not work. Try again.');
    }
  });

  /** TRAVEL.PACE.CLEAR — the GM forgets the pace of the last travel (services/travelPace.ts); answered with whether one was kept. */
  socket.on('travel.pace.clear', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId || !socket.userId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'travel.pace.clear', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can clear the travel pace'); return; }
      if (!NothingSchema.safeParse(data ?? {}).success) return refuse('Clearing the pace takes no fields');
      const done = await clearPaceOf({ campaignId: socket.campaignId, userId: socket.userId, role: socket.role });
      if (!done.ok) return refuse(done.error);
      ack?.(done);
    } catch (error) {
      logger.error('travel.pace.clear failed', { err: error });
      refuse('That did not work. Try again.');
    }
  });
}
