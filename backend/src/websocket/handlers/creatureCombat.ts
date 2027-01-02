// Added for Mistwarden on 2026-12-18.
// ============================================
// A stat block creature in combat, the GM's alone (services/creatureCombat.ts):
// token.creature.get and token.creature.update.
//
// Its recharges, legendary actions, Legendary Resistance, its concentration and the damage types
// it took since its turn began are kept on its token as `creatureState`, which
// no player is ever sent. A change goes to the GM alone, as
// `token.creature.state { mapId, tokenId, creature }`.
// ============================================

import { Server } from 'socket.io';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { ackFrom, refuseRequest } from '../ack';
import { getState } from '../initiativeState';
import { withinCeiling } from '../shared';
import { readCreature, updateConcentration, updateCreature } from '../../services/creatureCombat';
import { offeredFacts, shareFact, TokenFactShareSchema, TokenFactsGetSchema } from '../../services/sharedFacts';
import { TokenCreatureGetSchema, TokenCreatureUpdateSchema } from '../../validators/creatureCombat';

export function registerCreatureCombatHandlers(io: Server, socket: AuthenticatedSocket): void {
  /**
   * TOKEN.CREATURE.GET — the GM asks what a creature's stat block gives in
   * combat and what of it is left. Takes `{ mapId, tokenId }`; answered
   * `{ ok: true, creature }` (utils/creatureState.ts CreatureView: its
   * recharges, legendary actions and their costs, Legendary Resistance,
   * turn-start heals, Multiattack as an ordered list, lair, spellcasting with
   * its slots and uses left, and `spellsUnread`), with `inLair`, whether the
   * DM has marked it as in its lair in the fight now, or `{ ok: false, error }`.
   */
  socket.on('token.creature.get', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'token.creature.get', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can see a creature\'s legendary actions and recharges'); return; }
      const parsed = TokenCreatureGetSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That is not a creature to show');
      const found = await readCreature(socket.campaignId, parsed.data.mapId, parsed.data.tokenId);
      if ('error' in found) return refuse(found.error);
      ack?.({ ok: true, creature: found.creature, inLair: !!getState(socket.campaignId).lairs?.[parsed.data.tokenId] });
    } catch (error) {
      logger.error('token.creature.get failed', { err: error });
      refuse('Failed to read the creature');
    }
  });

  /**
   * TOKEN.CREATURE.UPDATE — the GM changes a creature's state by hand. Takes
   * `{ mapId, tokenId }` and one or more of: `recharge: { key, ready, rolled? }`
   * (an entry used, or ready again; `rolled` a failed d6 by hand), `legendary:
   * { spend: key }` (a legendary action at its cost), `{ step: -1 }` or
   * `{ used }`, `legendaryMax` (a number, or null for the stat block's),
   * `resistance: { spend: true }`, `{ step }` or `{ used }`, `daily: { key, step }`
   * or `{ key, used }` (the uses of an "X/Day" entry spent; a step counts from
   * what is stored), `slot: { level, step }` or `{ level, used }` (spell slots spent),
   * `spell: { key, step }` or `{ key, used }` (uses spent of a spell with uses a day, by name), `clearDamage: true`,
   * `concentration`, alone: `{ start: { spell, librarySpellId? } }`, `{ end: true }` (with the effects and areas it holds up) or
   * `{ save: 'roll' | 'dismiss' }` (the oldest save it owes for damage; `concentration.result` says how it went),
   * `form: name` (a form its Shapechanger trait names, which sets the token's size too) or `form: null` (its true form). Answered `{ ok: true, creature }` or `{ ok: false, error }`;
   * the GM's pages are sent `token.creature.state`, and after a `form` the table the map, a player only where their copy changed.
   */
  socket.on('token.creature.update', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'token.creature.update', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can change a creature\'s legendary actions and recharges'); return; }
      const parsed = TokenCreatureUpdateSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That is not a change to make');
      const { mapId, tokenId, concentration, ...update } = parsed.data;
      if (concentration && 'save' in concentration && concentration.save === 'roll' && !withinCeiling(socket, 'dice.roll', ack)) return;
      const done = concentration
        ? await updateConcentration(io, socket.campaignId, mapId, tokenId, concentration)
        : await updateCreature(io, socket.campaignId, mapId, tokenId, update);
      if ('error' in done) return refuse(done.error);
      ack?.({ ok: true, creature: done.creature });
    } catch (error) {
      logger.error('token.creature.update failed', { err: error });
      refuse('Failed to change the creature');
    }
  });

  /**
   * TOKEN.FACTS.GET — the GM asks which facts of a creature may be shared with the players. Takes `{ mapId, tokenId }`; answered
   * `{ ok: true, facts: [{ fact, text, shared }] }` (services/sharedFacts.ts) or `{ ok: false, error }`.
   */
  socket.on('token.facts.get', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'token.facts.get', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can see a stat block'); return; }
      const parsed = TokenFactsGetSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That is not a creature to show');
      const outcome = await offeredFacts(socket.campaignId, parsed.data.mapId, parsed.data.tokenId);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error('token.facts.get failed', { err: error });
      refuse('Failed to read the creature');
    }
  });

  /**
   * TOKEN.FACT.SHARE — the GM shares one fact of a creature's stat block with the players, or takes it back. Takes
   * `{ mapId, tokenId, fact, shared }`; answered as `token.facts.get` is. Whoever is sent the token whole finds the fact in its `facts`.
   */
  socket.on('token.fact.share', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'token.fact.share', ack)) return;
      if (socket.role !== 'GM') { refuse('Only the DM can share a stat block'); return; }
      const parsed = TokenFactShareSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That is not a fact to share');
      const outcome = await shareFact(io, socket.campaignId, parsed.data);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error('token.fact.share failed', { err: error });
      refuse('Failed to share that');
    }
  });
}
