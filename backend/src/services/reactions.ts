// Added for Mistwarden on 2026-12-14 (C-p07).
/**
 * Reaction cards: opportunity attacks and readied actions.
 *
 * - A token that leaves a foe's reach in a fight (token-moved hook,
 *   services/tokenMoved.ts) offers the foe an opportunity attack, unless the
 *   mover took Disengage this turn. The campaign's
 *   `automation.opportunityAttacks` decides: `manual` offers nothing, `auto`
 *   and `suggest` send the card (`reaction.offer`, its `mode` says which, for
 *   the card to open at once or wait to be tapped). Only a combatant whose
 *   reaction is not spent, that is not incapacitated and not at 0 hit points,
 *   on the other side (players and friendly creatures against hostile ones)
 *   is offered one, and only where it notices the mover (noticesMover). The
 *   reach is that of the character's equipped melee weapons, or of the stat
 *   block (its form's in a form); height counts in the distance.
 * - A feature written as data changes that for its holder (rules/effects/model.ts OpportunityRule): Disengage does not protect
 *   from its attacks, one is offered too where a creature comes into the reach of a weapon it names, a spell may take the
 *   attack's place (the card then lists `options`: the attack, a spell), and none comes from a creature it attacked in melee this
 *   turn. A card used is remembered until the turn passes (opportunityOf), so that services/combatEvents.ts knows the attack
 *   or the spell that follows for one.
 * - A mover with Flyby on its stat block, sheet or form provokes none while it
 *   flies (SRD 5.1). The server does not tell walking from flying: a move
 *   counts as flight unless the creature is prone.
 * - A mount that leaves a reach provokes with its riders on it: "the attacker can target you or the mount" (SRD 5.1, Mounted Combat).
 *   One card, which lists the mount and each rider the reactor sees; a rider carried along provokes none itself. A foe of a rider is
 *   offered it though the mount is on no side.
 * - A surprised combatant (services/turnEconomy.ts surpriseRefusal) is offered
 *   no card and cannot use one until its first turn ends.
 * - A creature under an effect that takes its reactions (a `noReactions`
 *   modifier: Confusion, Slow) is offered no card and cannot use one while it
 *   lasts (reactionsBarred).
 * - A readied action (`economy.use` Ready) is offered when the DM fires it
 *   (`ready.fire`). A readied spell is then let go, and cast without its slot (services/heldSpells.ts).
 * - A combat event's reaction window (services/combatEvents.ts) offers one
 *   card per reacting creature (`kind: 'event'`, its `eventId`), listing the
 *   reactions it can take (`options`); `use` names one (`option`) where it
 *   lists several, and a spell's slot level (`slotLevel`, else the lowest left).
 *   Closing such a card is the event's own work, handed in with the card. A card still open when the reactor's own
 *   turn has begun is late (`cardLate`, counted by CombatState.turnsBegun): SRD 5.1, the reaction comes back at the start
 *   of your own turn, so a late `use` spends the slot and counts for that attack only (no reaction marked, no effect
 *   row). A reaction spent now closes only the cards that are not late, a late `use` the other late ones; one marked
 *   used by hand (`economy.set`) closes the cards that are not late.
 * - The moments such a window opens at, one at a time (services/combatEvents.ts): a spell cast and an attack on a creature near
 *   the reactor, before anything is rolled; a hit or a save that lets damage through, of the reactor or of a creature near it,
 *   before the damage lands; damage taken, by either, once the event is applied. A card names only what its reader's
 *   creature sees (whoNotices), and a spell being cast by neither its name nor its level. One card per creature holds what it can
 *   do for itself and for each creature near it (the option's key ends in that creature's token id); it is not offered for one
 *   its player is not sent.
 * - An event card may also offer the attacker what a feature does on its hit for a cost (services/hitFollowUps.ts, Stunning
 *   Strike). It costs no reaction, so a reaction spent meanwhile leaves it open (`free`).
 * - An opportunity attack's card goes as soon as either creature has 0 hit points or its token is gone from the map
 *   (dropMootOpportunities). It closes as one the DM let pass, so a player is not told which it was.
 * - The holder's controller or the DM answers with `reaction.resolve`: `use`
 *   spends the reaction (the attack itself is rolled from the card as any
 *   attack), `skip` lets it pass. With `automation.reactionTimeout` 30s or
 *   60s the card counts as Skip when the time runs out; with no limit (the
 *   default) it waits for the holder or the DM. Either way the outcome goes
 *   out as `reaction.resolved`.
 * - A grapple ends when the grappled creature is out of its grappler's
 *   reach after a move of either (SRD 5.1, Grappled); a grappler takes the
 *   creature along only where its move says so (services/drag.ts).
 *
 * The cards are held in memory: a restart drops the open ones, as a fight
 * that ends does (an offer outside an active fight is dropped when next read).
 */

import { randomUUID } from 'crypto';
import type { ActiveEffect } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { INCAPACITATING } from '../utils/creatureState';
import { tokenPublicName } from '../utils/tokenDisplayName';
import { readEffects, type OpportunityRule } from '../utils/rules/effects/model';
import { wieldedWith } from '../utils/rules/effects/reactions';
import { inChaseTogether } from './chaseState';
import { attackerModifiers } from './hitFollowUps';
import { longerReach, rowWeaponStats, srdWeaponByName } from '../utils/rules/effects/attacks';
import { tokenDistanceFt, type ContextMap } from '../utils/rules/targetContext';
import { canControlToken } from './permissions';
import { formSensed } from '../utils/visibilityRule';
import { onTokenMoved, type TokenMovedEvent } from './tokenMoved';
import { changeEconomy, campaignSettings, emitToTokenPeople, isProne, MARKED, mapTokens, modeOf, openContests, surpriseRefusal, tokenSheet, type AutomationMode, type EconomyActor, type Outcome } from './turnEconomy';
import { resendInitiativeState } from './initiative';
import { SAVE_FIRST, saveOwed, settleHeldSpell } from './heldSpells';
import { ridesByRules } from './riding';
import { sidesOf } from './sides';
import { tableRulesOf } from '../utils/rules/tableRules';
import { opposed, sideKnown, type Side } from '../utils/rules/effects/aura';
import { formCreatureOf, formOf } from './transform';
import { whoSees } from './stealth';
import { collectSheetFeatures } from '../utils/featureEntries';
import { clearEffectConditions, type EndedRow } from './effectConditions';
import { asHidden, fogCoverOf, FOG_SELECT } from './fogCover';
import { seenBy, endRows, inForce, sendEffectsState, sentToItsPlayers } from './effects';
import { sheetConditions } from '../utils/sheetConditions';
// A cycle (bindingConditions.ts calls dropMootOpportunities), used at call time only.
import { sheetAtZero } from './bindingConditions';
import { economyOf, getState } from '../websocket/initiativeState';
import { bestEffort, getSocketInstance } from '../websocket/utils';
import type { Token } from '../websocket/shared';
import { tokenPlayers } from '../utils/standIns';
import type { TypedRoll } from '../validators/typedRoll';
import { offerAsItComes } from './combatEvents';
import { afterWalk } from './moments';

/** A reaction card, as `reaction.offer` sends it. */
export interface ReactionOffer {
  id: string;
  kind: 'opportunityAttack' | 'ready' | 'event';
  /** The creature that may react, and its map. */
  reactorTokenId: string;
  mapId: string;
  reactorName: string;
  /** The creature that set it off (the one leaving reach); null for a readied action. */
  triggerTokenId: string | null;
  triggerName: string | null;
  /** What it asks about, where that is no reaction (a feature just used): the card's title. */
  title?: string;
  /** One line for the card: "Cult Fanatic leaves your reach." or the readied trigger. */
  text: string;
  /** The automation mode it was offered in. */
  mode: AutomationMode;
  /** When it counts as Skip (ms since the epoch), or null for no limit. */
  expiresAt: number | null;
  /** An event card's: the combat event it answers, and the reactions the creature can take. An opportunity attack lists `options` only where a feature gives it another. */
  eventId?: string;
  options?: ReactionChoice[];
  /** Using it costs no reaction, whichever option is taken: the card says so. */
  free?: true;
}

/** One reaction an event card offers: its key, its name, and a spell's slot levels left (lowest first). */
export interface ReactionChoice { key: string; name: string; slotLevels?: number[]; /** An opportunity attack's: the weapons it is made with, where not every one will do. */ weapons?: string[]; /** A failed save whose total was typed is rolled again: the answer carries the new total (`typed`). */ typed?: true; /** The dice it rolls, which its player may throw instead (`typed`). */ dice?: string }

/** What a `use` names on an event card. */
export interface ReactionAnswer { option?: string; slotLevel?: number; /** The new total of a failed save, where the card asks for it, or what the option's `dice` came to, thrown at the table, with the number that goes with them. */ typed?: TypedRoll }

/** Closes an event card: the event's own work (services/combatEvents.ts), which ends the card itself (endOffer). */
export type EventCardClose = (io: Server, offer: ReactionOffer, choice: 'use' | 'skip', by: ReactionResolved['by'], answer: ReactionAnswer, actor?: EconomyActor) => Promise<Outcome>;

/** What `reaction.resolved` sends. `by`: the holder's side, the DM, or the time running out. */
export interface ReactionResolved { id: string; choice: 'use' | 'skip'; by: 'player' | 'dm' | 'timeout' }

/** What set a card off, in the GMs' words where the holder's leave a name out. */
export type OfferWords = Pick<ReactionOffer, 'triggerTokenId' | 'triggerName' | 'text'>;

/** `turnId`: an event card's, the turn its window opened in (initiativeState.ts `turnId`): that turn does not pass while it is open (cardsOfTurn). */
/** The creature the card is for, as far as who plays it goes; null: the DM's alone. */
type OfferHolder = Pick<Token, 'controlledBy' | 'characterId' | 'summon'>;
interface HeldOffer { offer: ReactionOffer; forGm?: OfferWords; campaignId: string; holder: OfferHolder | null; timer: NodeJS.Timeout | null; close?: EventCardClose; turnId?: string; turnsBegun?: number; free?: true; attack?: true; critical?: true; on?: string; from?: Stood; /** Where each rider of the mover stood then. */ stood?: Record<string, Stood> }

/** The moment an event card answers, read with the request (services/combatEvents.ts), not when the card goes out: the turn, and how many turns of its own the reactor had begun. */
export interface CardMoment { turnId?: string; turnsBegun: number; /** The same of every creature in the fight, by token id: a creature that acts for another counts its own. */ begun?: Record<string, number>; /** One of its options costs no reaction. */ free?: true; /** One of its options is an attack in answer: it stays worth taking whatever another card decided. */ attack?: true; /** It does no more than make a critical hit a normal one. */ critical?: true; /** What it answers, where one event has cards for more than one thing. */ on?: string }

const offers = new Map<string, HeldOffer>();

/** The time to react, in ms, or null for no limit. */
export function reactionTimeoutMs(automation: Record<string, unknown>): number | null {
  return automation.reactionTimeout === '30s' ? 30_000 : automation.reactionTimeout === '60s' ? 60_000 : null;
}

/**
 * The open offers of a campaign. Those of a fight that has ended are dropped here, except a combat event's card: it
 * goes on as Skip, so its event does not stay waiting (services/combatEvents.ts).
 */
function campaignOffers(campaignId: string): HeldOffer[] {
  const active = getState(campaignId).active;
  const held = [...offers.values()].filter((h) => h.campaignId === campaignId);
  if (active) return held;
  for (const h of held) {
    if (h.close) void finish(getSocketInstance(), h, 'skip', 'dm').catch((err) => logger.warn('reaction close failed', { err }));
    else drop(h);
  }
  return [];
}

function drop(held: HeldOffer): void {
  if (held.timer) clearTimeout(held.timer);
  offers.delete(held.offer.id);
}

/** The card as `role` is sent it. */
const cardFor = ({ offer, forGm }: HeldOffer, role: string | undefined): ReactionOffer => (role === 'GM' && forGm ? { ...offer, ...forGm } : offer);

/** Offer a reaction card, unless the same one is open already (a drag that crosses back and forth). */
export async function offerReaction(io: Server, campaignId: string, holder: OfferHolder | null, offer: Omit<ReactionOffer, 'id' | 'expiresAt'>, timeoutMs: number | null, close?: EventCardClose, at?: CardMoment | { from: Stood; stood?: Record<string, Stood>; free?: true }, forGm?: OfferWords): Promise<ReactionOffer | null> {
  const on = at && 'on' in at ? at.on : undefined;
  // Another moment of one event is another card; only the card for its damage stands alone.
  const same = campaignOffers(campaignId).some((h) => h.offer.kind === offer.kind && h.offer.reactorTokenId === offer.reactorTokenId && h.offer.triggerTokenId === offer.triggerTokenId && h.offer.eventId === offer.eventId && (h.on === on || h.on === 'damaged'));
  if (same) return null;
  const full: ReactionOffer = { ...offer, id: randomUUID(), expiresAt: timeoutMs === null ? null : Date.now() + timeoutMs };
  const held: HeldOffer = { offer: full, campaignId, holder, timer: null, ...(close && { close }), ...at, ...(forGm && { forGm }) };
  if (timeoutMs !== null) {
    held.timer = setTimeout(() => {
      void finish(io, held, 'skip', 'timeout').catch((err) => logger.warn('reaction timeout failed', { err }));
    }, timeoutMs);
    held.timer.unref();
  }
  offers.set(full.id, held);
  await emitToTokenPeople(io, campaignId, [holder], 'reaction.offer', (role: string | undefined) => cardFor(held, role));
  return full;
}

/** An opportunity attack whose card was used and whose attack or spell has not come yet: against whom, in which turn, and whether a spell was chosen. In memory, as the cards are. */
export interface Opportunity { moverId: string; turnId?: string; spell: boolean; /** Where the mover stood before it left: what the attack is judged by. */ from?: Stood }
/** A place a creature stood in. */
export interface Stood { x: number; y: number; elevation?: number }
const opportunities = new Map<string, Opportunity>();
const opportunityKey = (campaignId: string, tokenId: string) => JSON.stringify([campaignId, tokenId]);
/** The opportunity attack this creature still has to make in the turn now, or null. */
export function opportunityOf(campaignId: string, tokenId: string): Opportunity | null {
  const key = opportunityKey(campaignId, tokenId);
  const held = opportunities.get(key);
  if (held && (!getState(campaignId).active || held.turnId !== getState(campaignId).turnId)) opportunities.delete(key);
  return opportunities.get(key) ?? null;
}
export const endOpportunity = (campaignId: string, tokenId: string): boolean => opportunities.delete(opportunityKey(campaignId, tokenId));
/** The attack or the spell that took it could not be rolled: it is still to make. */
export const giveOpportunityBack = (campaignId: string, tokenId: string, chance: Opportunity): void => { opportunities.set(opportunityKey(campaignId, tokenId), chance); };

/** The creatures a reaction lets move once in the turn now without provoking (model.ts ReactionHook `move`), and that turn. In memory, as the cards are. */
const freeMoves = new Map<string, string | undefined>();
export const giveFreeMove = (campaignId: string, tokenId: string): void => { freeMoves.set(opportunityKey(campaignId, tokenId), getState(campaignId).turnId); };
function takeFreeMove(campaignId: string, tokenId: string): boolean {
  const key = opportunityKey(campaignId, tokenId);
  const free = freeMoves.has(key) && freeMoves.get(key) === getState(campaignId).turnId;
  freeMoves.delete(key);
  return free;
}

/** What an opportunity attack's card lists where its holder may cast instead. */
const ATTACK_OPTION = 'attack';
const SPELL_OPTION = 'spell';

/** Close an offer: `use` spends the reaction (and a readied action), then everyone it was offered to is told. */
async function finish(io: Server, held: HeldOffer, choice: 'use' | 'skip', by: ReactionResolved['by'], answer: ReactionAnswer = {}, actor?: EconomyActor): Promise<Outcome> {
  const over = () => offers.get(held.offer.id) !== held;
  if (over()) return { ok: false, error: 'That reaction is over' };
  if (held.close) return held.close(io, held.offer, choice, by, answer, actor);
  if (choice === 'use') {
    const picked = answer.option ?? ATTACK_OPTION;
    if (held.offer.options && !held.offer.options.some((o) => o.key === picked)) return { ok: false, error: 'Pick one of the reactions offered' };
    const { rules } = await campaignSettings(held.campaignId);
    const reactor = (await mapTokens(held.campaignId, held.offer.mapId))?.tokens.find((t) => t.id === held.offer.reactorTokenId);
    const barred = reactor ? (await reactionsBarred(held.campaignId, [reactor])).get(reactor.id) : undefined;
    // Letting go ends the holding concentration, and a save it owes with it. The DM's press goes on; a creature's player is told nothing of what it concentrates on.
    const owes = held.offer.kind === 'ready' && actor?.role !== 'GM' && reactor?.characterId
      ? saveOwed((await prisma.character.findFirst({ where: { id: reactor.characterId, campaignId: held.campaignId }, select: { data: true } }))?.data) : false;
    // A skip (or the timeout) may have closed it during the reads: from here to the drop nothing waits.
    if (over()) return { ok: false, error: 'That reaction is over' };
    const surprised = surpriseRefusal(getState(held.campaignId).combatants.find((c) => c.tokenId === held.offer.reactorTokenId), rules, 'react');
    if (surprised) return { ok: false, error: surprised };
    if (barred) return { ok: false, error: barred };
    if (owes) return { ok: false, error: SAVE_FIRST };
    // Its concentration broke, or it was taken back, while the card stood open: no reaction is spent on nothing.
    const readied = getState(held.campaignId).combatants.find((c) => c.tokenId === held.offer.reactorTokenId)?.economy?.readied;
    if (held.offer.kind === 'ready' && (!readied || readied.released)) {
      await endOffer(io, held.offer.id, 'skip', by);
      return { ok: false, error: 'Nothing is readied any more' };
    }
    const changed = changeEconomy(held.campaignId, held.offer.reactorTokenId, (e) => {
      // The one free opportunity attack of a turn on a marked creature (the optional rule).
      const { turnId } = getState(held.campaignId);
      if (held.free && held.offer.kind === 'opportunityAttack') return e.markStruck === turnId ? 'The attack on the marked creature is made this turn' : { ...e, markStruck: turnId };
      if (e.reaction) return 'The reaction is used this round';
      const next = { ...e, reaction: true };
      // A readied spell is let go: it stays until it is cast, or the next turn starts (services/heldSpells.ts).
      if (held.offer.kind === 'ready') { if (next.readied?.spell) next.readied = { ...next.readied, released: true }; else delete next.readied; }
      return next;
    });
    if (!changed.ok) return changed;
    drop(held);
    if (held.offer.kind === 'opportunityAttack' && held.offer.triggerTokenId) {
      const rider = picked.startsWith(`${ATTACK_OPTION}>`) ? picked.slice(ATTACK_OPTION.length + 1) : null;
      const from = rider ? held.stood?.[rider] : held.from;
      opportunities.set(opportunityKey(held.campaignId, held.offer.reactorTokenId), { moverId: rider ?? held.offer.triggerTokenId, turnId: getState(held.campaignId).turnId, spell: !!held.offer.options && picked === SPELL_OPTION, ...(from && { from }) });
    }
    if (!held.free) void skipEventCardsOf(held.campaignId, held.offer.reactorTokenId, { late: false });
    await resendInitiativeState(io, held.campaignId);
    if (held.offer.kind === 'ready') await settleHeldSpell(held.campaignId, reactor?.characterId, held.offer.reactorTokenId);
  }
  drop(held);
  const resolved: ReactionResolved = { id: held.offer.id, choice, by };
  await emitToTokenPeople(io, held.campaignId, [held.holder], 'reaction.resolved', resolved);
  return { ok: true };
}

/** The holder's controller or the DM answers a card. */
export async function resolveReaction(io: Server, actor: EconomyActor, id: string, choice: 'use' | 'skip', answer: ReactionAnswer = {}): Promise<Outcome> {
  const held = offers.get(id);
  if (!held || held.campaignId !== actor.campaignId || !campaignOffers(actor.campaignId).includes(held)) return { ok: false, error: 'That reaction is over' };
  if (!canControlToken(actor.role, held.holder, actor.userId)) return { ok: false, error: 'Only the creature\'s player or the DM can answer this' };
  return finish(io, held, choice, actor.role === 'GM' ? 'dm' : 'player', answer, actor);
}

/** Whether an open card offers an attack in answer (CardMoment `attack`). */
export const offersAttack = (id: string): boolean => offers.get(id)?.attack === true;

/** Whether an open card is of no use once the hit is no critical one (CardMoment `critical`). */
export const asksCritical = (id: string): boolean => offers.get(id)?.critical === true;

/** Whether a card is still open. */
export const offerOpen = (id: string): boolean => offers.has(id);

/**
 * Whether the reactor's own turn has begun since the hit this event card answers. SRD 5.1: a spent reaction comes back at
 * the start of your own turn, so a reaction taken now pays with the one of BEFORE that turn (nothing is marked, and a
 * spell's effect that lasts until then, Shield, is over): it counts for the triggering attack only.
 */
export const cardLate = (held: HeldOffer | undefined): boolean =>
  held?.turnsBegun !== undefined && (getState(held.campaignId).turnsBegun?.[held.offer.reactorTokenId] ?? 0) !== held.turnsBegun;
export const offerLate = (id: string): boolean => cardLate(offers.get(id));

/** Every open card of a campaign. */
export const openOffers = (campaignId: string): ReactionOffer[] => [...offers.values()].filter((h) => h.campaignId === campaignId).map((h) => h.offer);

/** The open cards of one combat event, whether or not its fight still runs. */
export const eventOffers = (campaignId: string, eventId: string): ReactionOffer[] =>
  [...offers.values()].filter((h) => h.campaignId === campaignId && h.offer.eventId === eventId).map((h) => h.offer);

/** The open combat event cards whose window opened in the turn `turnId`, without those of a turn's moment, which no event waits for (without `turnId`: all of the campaign's, those too). Synchronous: read in the same step as a turn pass checks its turn. */
export const cardsOfTurn = (campaignId: string, turnId?: string): ReactionOffer[] =>
  [...offers.values()].filter((h) => h.campaignId === campaignId && !!h.close && (turnId === undefined || (h.turnId === turnId && !!h.offer.eventId))).map((h) => h.offer);

/** The cards of a turn's moment (services/combatEvents.ts offerAtMoment) that outlived their turn go as skipped. */
export async function skipPastTurnCards(io: Server, campaignId: string): Promise<void> {
  const { turnId } = getState(campaignId);
  for (const { offer } of [...offers.values()].filter((h) => h.campaignId === campaignId && !!h.close && !h.offer.eventId && h.turnId !== turnId)) await endOffer(io, offer.id, 'skip', 'dm');
}

/**
 * A creature's reaction is spent: its open combat event cards go on as Skip, so no event waits for a reaction it can no
 * longer take. Not awaited: each closes in its own event's turn (services/combatEvents.ts), never inside another's.
 * With `spent`, only the cards of the same lateness (`cardLate`) and not `exceptId`: a late card has its own, earlier reaction.
 */
export async function skipEventCardsOf(campaignId: string, tokenId: string, spent?: { late: boolean; exceptId?: string }): Promise<void> {
  const closing = [...offers.values()]
    .filter((held) => held.close && held.campaignId === campaignId && held.offer.reactorTokenId === tokenId && held.offer.id !== spent?.exceptId && (!spent || (!held.free && cardLate(held) === spent.late)))
    .map((held) => finish(getSocketInstance(), held, 'skip', 'dm').catch((err) => logger.warn('reaction close failed', { err })));
  await Promise.all(closing);
}

/** These tokens' creatures are played by nobody any more: every open card of theirs goes on as Skip, an event's by its own work. */
export async function skipCardsOf(io: Server, campaignId: string, tokenIds: ReadonlySet<string>): Promise<void> {
  await Promise.all([...offers.values()].filter((held) => held.campaignId === campaignId && tokenIds.has(held.offer.reactorTokenId))
    .map((held) => finish(io, held, 'skip', 'dm').catch((err) => logger.warn('reaction close failed', { err }))));
}

/** Close an open card and tell everyone it was offered to (`reaction.resolved`); false where it was closed already. */
export async function endOffer(io: Server, id: string, choice: 'use' | 'skip', by: ReactionResolved['by']): Promise<boolean> {
  const held = offers.get(id);
  if (!held) return false;
  drop(held);
  const resolved: ReactionResolved = { id, choice, by };
  await emitToTokenPeople(io, held.campaignId, [held.holder], 'reaction.resolved', resolved);
  return true;
}

/** Close the card of a readied action that is gone. */
export async function endReadyCard(io: Server, campaignId: string, tokenId: string): Promise<void> {
  for (const { offer } of [...offers.values()].filter((h) => h.campaignId === campaignId && h.offer.kind === 'ready' && h.offer.reactorTokenId === tokenId)) await endOffer(io, offer.id, 'skip', 'dm');
}

/** The DM says a readied trigger happened: its holder is offered the reaction. */
export async function fireReady(io: Server, actor: EconomyActor, tokenId: string): Promise<Outcome<{ offer: ReactionOffer }>> {
  const entry = getState(actor.campaignId).active ? getState(actor.campaignId).combatants.find((c) => c.tokenId === tokenId) : undefined;
  if (!entry) return { ok: false, error: 'Only a creature in the fight has a readied action' };
  const economy = economyOf(entry);
  if (!economy.readied || economy.readied.released) return { ok: false, error: 'Nothing is readied' };
  if (economy.reaction) return { ok: false, error: 'The reaction is used this round' };
  const token = (await mapTokens(actor.campaignId, entry.mapId))?.tokens.find((t) => t.id === tokenId);
  if (!token) return { ok: false, error: 'Token not found' };
  const { automation, rules } = await campaignSettings(actor.campaignId);
  const surprised = surpriseRefusal(entry, rules, 'react');
  if (surprised) return { ok: false, error: surprised };
  const barred = (await reactionsBarred(actor.campaignId, [token])).get(token.id);
  if (barred) return { ok: false, error: barred };
  const offer = await offerReaction(io, actor.campaignId, token, {
    kind: 'ready', reactorTokenId: tokenId, mapId: entry.mapId, reactorName: tokenPublicName(token),
    triggerTokenId: null, triggerName: null, text: economy.readied.spell ? `${economy.readied.trigger} (${economy.readied.spell.name})` : economy.readied.trigger, mode: 'auto',
  }, reactionTimeoutMs(automation));
  return offer ? { ok: true, offer } : { ok: false, error: 'That reaction is offered already' };
}

/** What a member is still waiting on after a reload: their open cards and contests. */
export function openFor(campaignId: string, role: string | undefined, userId: string | undefined): { offers: ReactionOffer[]; contests: ReturnType<typeof openContests> } {
  const mine = campaignOffers(campaignId).filter((h) => canControlToken(role, h.holder, userId)).map((h) => cardFor(h, role));
  return { offers: mine, contests: openContests(campaignId, role, userId) };
}

/** Forget every open card (tests). */
export function clearOffers(): void {
  opportunities.clear();
  for (const held of [...offers.values()]) drop(held);
}

// ── Reach ──

/** What a distance on a map is measured by (rules/targetContext.ts tokenDistanceFt). */
export type ReachMap = Omit<ContextMap, 'tokens'>;

/** Whether `b` stands within `reachFt` of `a`, measured as an attack is: in the map's grid and diagonal rule, height counted. A creature next to another is 5 feet from it. */
export function withinReach(a: Token, b: Token, reachFt: number, map: ReachMap): boolean {
  return tokenDistanceFt(a, b, { ...map, tokens: [] }) <= reachFt;
}

/**
 * A stat block's reach in feet: the longest "reach N ft." in it, else 5. What a grapple holds by; an opportunity attack
 * reaches as far as attackReachFt says.
 */
export function reachFt(token: Pick<Token, 'statBlock'>): number {
  // Not the description: prose about a creature gives it no reach.
  const text = token.statBlock ? JSON.stringify({ ...token.statBlock, description: undefined }) : '';
  const found = [...text.matchAll(/reach (\d+) ?(?:ft|feet)/gi)].map((m) => Number(m[1]));
  return Math.max(5, ...found);
}

/** The reach of the melee weapons a 5E sheet has equipped: 10 feet with the reach property (SRD 5.1, Weapon Properties), else 5. */
export function weaponReachFt(sheet: unknown): number {
  const inventory = (sheet as { inventory?: unknown } | null)?.inventory;
  const long = (Array.isArray(inventory) ? inventory : []).some((row: Record<string, unknown> | null) => {
    if (!row?.equipped || (row.requiresAttunement && !row.attuned)) return false;
    // As the sheet's attacks read a row (effects/attacks.ts deriveAttacks): its own weapon data, else the SRD table by its name.
    const stats = rowWeaponStats(row) ?? srdWeaponByName(typeof row.name === 'string' ? row.name : '');
    return !!stats && !stats.ranged && stats.properties.includes('reach');
  });
  return long ? 10 : 5;
}

/** What a creature reacts by: its stat block, or its form's while its character is in one (the sheet's weapons are then not in hand), and how far its melee attacks reach. */
interface ReactorBody { reachFt: number; senses: unknown }
async function reactorBody(campaignId: string, token: Token): Promise<ReactorBody> {
  const sheet = await tokenSheet(campaignId, token);
  // An opportunity attack is made on another's turn.
  const longer = longerReach(await attackerModifiers(campaignId, token), false);
  if (sheet && formOf(sheet)) {
    const statBlock = (await formCreatureOf(sheet))?.statBlock as Token['statBlock'];
    return { reachFt: reachFt({ statBlock }) + longer, senses: (statBlock as { senses?: unknown } | null | undefined)?.senses };
  }
  return { reachFt: Math.max(reachFt(token), sheet ? weaponReachFt(sheet) : 0) + longer, senses: (token.statBlock as { senses?: unknown } | null | undefined)?.senses };
}

const hasCondition = (token: Pick<Token, 'conditions'>, name: string): boolean =>
  (Array.isArray(token.conditions) ? token.conditions : []).some((c) => String(c).trim().toLowerCase() === name);

/**
 * Whether the reactor notices the mover where it left from: "a hostile creature that you can see" (SRD 5.1, Opportunity
 * Attacks). A blinded one, or one against an invisible mover, only by a sense that does without: blindsight in range,
 * tremorsense with both on the ground; truesight and seeing invisible against an invisible mover, not while blinded.
 * Range from the token's senses (in squares) or the `senses` line of its stat block. `inSight`: whether light, walls,
 * darkness and fog let it see the mover (stealth.ts whoSees); without that it goes by the same senses as a blinded one.
 */
export function noticesMover(reactor: Token, mover: Token, map: ReachMap, senses?: unknown, inSight = true): boolean {
  const blinded = hasCondition(reactor, 'blinded') || !inSight;
  if (!blinded && !hasCondition(mover, 'invisible')) return true;
  const away = tokenDistanceFt(reactor, mover, { ...map, tokens: [] });
  const line = typeof senses === 'string' ? senses : '';
  const by = (sense: 'blindsight' | 'truesight' | 'tremorsense', squares?: number | null): boolean => {
    const range = Math.max((squares ?? 0) * (map.feetPerSquare || 5), Number(new RegExp(`\\b${sense}\\s+(\\d+)`, 'i').exec(line)?.[1] ?? 0));
    return range > 0 && away <= range;
  };
  const own = formSensed(reactor);
  if (by('blindsight', own.blindsightRadius)) return true;
  if (!reactor.elevation && !mover.elevation && by('tremorsense')) return true;
  return !blinded && (reactor.seesInvisible === true || by('truesight', own.truesightRadius));
}

/**
 * Who of `reactors` sees `seen` where it stands now, by token id: noticed as an opportunity attack asks it (noticesMover,
 * light, walls and fog with it), the conditions of both sheets counted, a DM-only one too. A creature hidden from the table
 * is seen by none, and a player's creature sees only what its player is sent by name and drawn (effects.ts seenBy).
 * `at`: the map's tokens as they stood, for a square on the way of a move.
 */
export async function whoNotices(campaignId: string, mapId: string, reactors: readonly Token[], seen: Token, at?: Token[]): Promise<Set<string>> {
  const map = seen.visible === false || reactors.length === 0 ? null : await mapTokens(campaignId, mapId);
  if (!map) return new Set();
  const inState = async (t: Token): Promise<Token> => {
    const sheet = await tokenSheet(campaignId, t);
    return { ...t, conditions: [...(t.conditions ?? []), ...(t.hiddenConditions ?? []), ...(sheet ? sheetConditions('FIFTH_EDITION', sheet) : [])] };
  };
  const controllers = reactors.flatMap(tokenPlayers);
  const [target, inSight, players] = await Promise.all([
    inState(seen), whoSees(campaignId, mapId, at ?? map.tokens, reactors, seen),
    prisma.campaignMembership.findMany({ where: { campaignId, role: 'PLAYER', userId: { in: controllers } }, select: { userId: true } }),
  ]);
  const drawn = await seenBy(campaignId, players.map(({ userId }) => ({ userId, role: 'PLAYER' })));
  const noticing = await Promise.all(reactors.map(async (r) => {
    if ((r.layer ?? 'token') !== (seen.layer ?? 'token')) return false;
    if (tokenPlayers(r).some((userId) => drawn.get(userId)?.tokenIds.has(seen.id) === false)) return false;
    return noticesMover(await inState(r), target, map, (await reactorBody(campaignId, r)).senses, !inSight || inSight.has(r.id));
  }));
  return new Set(reactors.filter((_, i) => noticing[i]).map((r) => r.id));
}

const OUT_OF_ACTION = INCAPACITATING;

/**
 * The creatures among `tokens` that an effect in force keeps from reacting (a `noReactions` modifier: Confusion, Slow),
 * by token id: the refusal to give. An effect on a sheet counts for its token. A GM-only effect is not named.
 */
export async function reactionsBarred(campaignId: string, tokens: ReadonlyArray<Pick<Token, 'id' | 'characterId'>>): Promise<Map<string, string>> {
  const barred = new Map<string, string>();
  if (tokens.length === 0) return barred;
  const characterIds = tokens.flatMap((t) => (t.characterId ? [t.characterId] : []));
  const rows = await prisma.activeEffect.findMany({
    where: { ...inForce(campaignId), OR: [{ targetTokenId: { in: tokens.map((t) => t.id) } }, ...(characterIds.length ? [{ targetCharacterId: { in: characterIds } }] : [])] },
    select: { targetTokenId: true, targetCharacterId: true, effect: true, hidden: true },
  });
  for (const row of rows) {
    const effect = readEffects([row.effect])?.[0];
    if (!effect?.modifiers.some((m) => m.kind === 'noReactions')) continue;
    for (const t of tokens) {
      if (t.id !== row.targetTokenId && !(t.characterId && t.characterId === row.targetCharacterId)) continue;
      if (!barred.has(t.id) || !row.hidden) barred.set(t.id, row.hidden ? 'It cannot take reactions now' : `${effect.name}: it cannot take reactions`);
    }
  }
  return barred;
}

/** Whether a token can take a reaction now: not incapacitated, not at 0 hit points. */
export function canReact(token: Pick<Token, 'conditions' | 'hp'>): boolean {
  const conditions = (Array.isArray(token.conditions) ? token.conditions : []).map((c) => String(c).toLowerCase());
  if (conditions.some((c) => OUT_OF_ACTION.includes(c))) return false;
  return !(token.hp && token.hp.max > 0 && token.hp.current <= 0);
}

type Spot = { x: number; y: number; elevation?: number };
const standing = (mover: Token, at: Spot): Token => ({ ...mover, position: { x: at.x, y: at.y }, elevation: at.elevation ?? mover.elevation });

/** Whether this creature could take an opportunity attack on the mover at all: a foe on the same plane, able to react, neither on the other's back. */
const mayStrike = (r: Token, mover: Token, sides?: ReadonlyMap<string, Side>): boolean =>
  r.id !== mover.id && opposed(sideKnown(r, sides), sideKnown(mover, sides)) && canReact(r)
  && r.mountedOn !== mover.id && mover.mountedOn !== r.id && (r.layer ?? 'token') === (mover.layer ?? 'token');

/** The same of a mover with these riders on it: a foe of any of them, none of them itself. */
const mayStrikeAny = (r: Token, mover: Token, riders: readonly Token[], sides?: ReadonlyMap<string, Side>): boolean =>
  mayStrike(r, mover, sides) || (r.mountedOn !== mover.id && mover.mountedOn !== r.id && riders.some((rider) => mayStrike(r, rider, sides)));

/**
 * The foes whose reach the mover left in this step of its move: able to strike it (mayStrike), within reach where the step
 * started (`from`) and out of it where it ended, noticing it there. `bodies`: each reactor's reach and senses (reactorBody);
 * one not in it goes by its token's stat block. `seeing`: who has the mover in sight where the step started; null where the
 * map does not say. `sides`: services/sides.ts; one left out goes by its token.
 */
export function reachesLeft(mover: Token, from: Spot, reactors: readonly Token[], map: ReachMap, bodies: ReadonlyMap<string, ReactorBody> = new Map(), seeing: ReadonlySet<string> | null = null, sides?: ReadonlyMap<string, Side>, riders: readonly Token[] = []): Token[] {
  const before = standing(mover, from);
  return reactors.filter((r) => {
    if (!mayStrikeAny(r, mover, riders, sides)) return false;
    const body = bodies.get(r.id) ?? { reachFt: reachFt(r), senses: (r.statBlock as { senses?: unknown } | null | undefined)?.senses };
    return withinReach(r, before, body.reachFt, map) && !withinReach(r, mover, body.reachFt, map) && noticesMover(r, before, map, body.senses, !seeing || seeing.has(r.id));
  });
}

// ── What a feature changes ──

/** The rules on opportunity attacks a creature's features and effects give (model.ts OpportunityRule). */
export const opportunityRules = async (campaignId: string, token: Token): Promise<OpportunityRule[]> =>
  (await attackerModifiers(campaignId, token)).flatMap(({ modifier: m }) => (m.kind === 'opportunity' ? [m.rule] : []));

/** The foes that this step of the move brought the mover into the reach of, with a melee weapon their `onEnter` asks for in use, and those weapons; each notices it on the square it came to (`at`: the map's tokens then). None for one in a form, whose weapons are not in hand. */
async function reachesEntered(event: TokenMovedEvent, mover: Token, before: Token, foes: readonly Token[], map: ReachMap, at: Token[], rulesOf: ReadonlyMap<string, OpportunityRule[]>, sides: ReadonlyMap<string, Side>, riders: readonly Token[]): Promise<Array<{ foe: Token; weapons: string[] }>> {
  const met: Array<{ foe: Token; weapons: string[] }> = [];
  for (const foe of foes) {
    const wanted = (rulesOf.get(foe.id) ?? []).flatMap((r) => (r.do === 'onEnter' ? [r.wields] : []));
    if (wanted.length === 0 || !mayStrikeAny(foe, mover, riders, sides)) continue;
    const sheet = await tokenSheet(event.campaignId, foe);
    if (!sheet || formOf(sheet)) continue;
    const longer = longerReach(await attackerModifiers(event.campaignId, foe), false);
    const weapons = wanted.flatMap((wields) => wieldedWith(sheet, wields)).map((w) => ({ ...w, reachFt: w.reachFt === null ? null : w.reachFt + longer })).filter((w) => w.reachFt !== null && !withinReach(foe, before, w.reachFt, map) && withinReach(foe, mover, w.reachFt, map));
    if (weapons.length > 0) met.push({ foe, weapons: [...new Set(weapons.map((w) => w.name))] });
  }
  const noticing = met.length > 0 ? await whoNotices(event.campaignId, event.mapId, met.map((m) => m.foe), mover, at) : new Set<string>();
  return met.filter((m) => noticing.has(m.foe.id));
}

// ── Flyby ──

/**
 * Whether the creature has Flyby (SRD 5.1): a trait or feature of that name on its stat block or sheet. A form has its
 * creature's traits, and a form that replaces the mind (Polymorph) those only (as combatEvents.ts evadesSave reads them).
 */
async function hasFlyby(campaignId: string, token: Token): Promise<boolean> {
  const named = (list: unknown) => Array.isArray(list) && list.some((f) => typeof f?.name === 'string' && f.name.trim().toLowerCase() === 'flyby');
  const sheet = await tokenSheet(campaignId, token);
  if (!sheet) return named((token.statBlock as { traits?: unknown } | null | undefined)?.traits);
  const form = formOf(sheet);
  if (form && named(((await formCreatureOf(sheet))?.statBlock as { traits?: unknown } | null | undefined)?.traits)) return true;
  if (form && form.mind !== 'own') return false;
  return named(collectSheetFeatures(sheet));
}

// ── Cards whose cause is gone ──

/** Whether a creature is at 0 hit points: its sheet's in play, else its token's. */
export async function isDown(campaignId: string, token: Token): Promise<boolean> {
  const sheet = await tokenSheet(campaignId, token);
  return sheet ? sheetAtZero(sheet) : !!token.hp && token.hp.max > 0 && token.hp.current <= 0;
}

/** Close the open opportunity attack cards whose mover or reactor is at 0 hit points or no longer on the map (the head of this file). Called wherever a creature may have come to that. */
export async function dropMootOpportunities(campaignId: string): Promise<void> {
  await bestEffort('reactions.moot', async () => {
    for (const { offer } of campaignOffers(campaignId).filter((h) => h.offer.kind === 'opportunityAttack')) {
      const tokens = (await mapTokens(campaignId, offer.mapId))?.tokens ?? [];
      const both = [offer.reactorTokenId, offer.triggerTokenId].map((id) => tokens.find((t) => t.id === id));
      const moot = (await Promise.all(both.map(async (t) => !t || (await isDown(campaignId, t))))).includes(true);
      if (moot) await endOffer(getSocketInstance(), offer.id, 'skip', 'dm');
    }
  });
}

// ── The move hook ──

/**
 * Offer the opportunity attacks a move sets off, one a foe at most: at the first square on its way that gives that foe cause.
 * A move without a known way (event `path`) goes in one step from its start to its end. One that changes its height too rises or sinks
 * evenly along its way, as nothing says where on it the creature climbed.
 */
export async function opportunityAttacksAfterMove(io: Server, event: TokenMovedEvent): Promise<number> {
  const state = getState(event.campaignId);
  // SRD 5.1, Opportunity Attacks: none "when you teleport or when someone or something moves you without using your movement, action, or reaction" (a push).
  if (!state.active || event.kind === 'drop' || event.kind === 'teleport' || event.kind === 'push') return 0;
  // The DM putting its height right by hand is no movement of the creature's.
  if (event.kind === 'put' && event.from.x === event.to.x && event.from.y === event.to.y) return 0;
  if (takeFreeMove(event.campaignId, event.tokenId)) return 0;
  const moverEntry = state.combatants.find((c) => c.tokenId === event.tokenId);
  const disengaged = !!moverEntry && economyOf(moverEntry).disengaged === true;
  const { automation, rules } = await campaignSettings(event.campaignId);
  // Who marked the mover (the optional rule): an opportunity attack on it costs them no reaction, once a turn.
  const marked = tableRulesOf(rules).markFoe ? await markersOf(event.campaignId, event.tokenId) : new Set<string>();
  const free = (c: (typeof state.combatants)[number]) => marked.has(c.tokenId) && economyOf(c).markStruck !== state.turnId;
  const reactorsHere = state.combatants.filter((c) => c.mapId === event.mapId && c.tokenId !== event.tokenId && (!economyOf(c).reaction || free(c)));
  if (reactorsHere.length === 0) return 0;
  const freeIds = new Set(reactorsHere.filter(free).map((c) => c.tokenId));
  const mode = modeOf(automation, 'opportunityAttacks');
  if (mode === 'manual') return 0;
  // As stored: whether the painted fog hides it is asked for where it stood and for where it stands, each for its own cards.
  const [map, fog] = await Promise.all([mapTokens(event.campaignId, event.mapId, true), prisma.map.findUnique({ where: { id: event.mapId }, select: { tokens: true, ...FOG_SELECT } })]);
  const mover = map?.tokens.find((t) => t.id === event.tokenId);
  // A hidden mover is not named on any card: the DM handles it by hand.
  // An object is dragged, it does not move; nor does one react.
  // Carried by its mount, which provokes for both.
  const rides = await ridesByRules(event.campaignId);
  if (rides && mover?.mountedOn && event.group?.includes(mover.mountedOn)) return 0;
  if (!map || !fog || !mover || mover.visible === false || mover.type === 'object' || (await isDown(event.campaignId, mover))) return 0;
  if (!isProne(mover) && (await hasFlyby(event.campaignId, mover))) return 0;
  // A surprised creature has no reaction until its first turn ends (SRD 5.1, Surprise).
  const ids = new Set(reactorsHere.filter((c) => !surpriseRefusal(c, rules, 'react')).map((c) => c.tokenId));
  const reactors = map.tokens.filter((t) => ids.has(t.id) && t.type !== 'object');
  const bodies = new Map(await Promise.all(reactors.map(async (t) => [t.id, await reactorBody(event.campaignId, t)] as const)));
  const seated = map.tokens.filter((t) => rides && t.mountedOn === mover.id && t.visible !== false && t.type !== 'object');
  const downed = await Promise.all(seated.map((t) => isDown(event.campaignId, t)));
  const riders = seated.filter((_, i) => !downed[i]);
  const sides = await sidesOf(event.campaignId, [mover, ...riders, ...reactors]);
  const [low, high] = [event.fromElevation ?? mover.elevation ?? 0, mover.elevation ?? 0];
  const way = event.path?.length ? event.path : [event.to];
  const stops: Spot[] = [{ ...event.from, elevation: event.fromElevation }, ...way.map(({ x, y }, i) => ({ x, y, ...(low !== high && i < way.length - 1 && { elevation: Math.round(low + ((high - low) * (i + 1)) / way.length) }) }))];
  const last = stops.length - 1;
  // The map as it was with the mover on a stop, and what moved with it as far along: a rider's torch, a foe it drags.
  const tokensAt = (stop: number): Token[] => (stop === last ? map.tokens : map.tokens.map((t) => {
    const was = event.groupFrom?.get(t.id);
    if (t.id === mover.id) return standing(mover, stops[stop]);
    return was ? { ...t, position: { x: was.x + stops[stop].x - event.from.x, y: was.y + stops[stop].y - event.from.y } } : t;
  }));
  const rulesOf = new Map(await Promise.all(reactors.map(async (t) => [t.id, await opportunityRules(event.campaignId, t)] as const)));
  const does = (id: string, what: OpportunityRule['do']) => rulesOf.get(id)?.some((r) => r.do === what) === true;
  const cover = await fogCoverOf(event.campaignId, fog);
  const players = new Set((await prisma.campaignMembership.findMany({ where: { campaignId: event.campaignId, role: 'PLAYER' }, select: { userId: true } })).map((m) => m.userId));
  // Those who have the mover in sight on a stop: a player's creature only where that player was sent it there, and nobody's where no player was.
  const seeingAt = async (foes: Token[], stop: number): Promise<Token[]> => {
    if (foes.length === 0) return [];
    const there = standing(mover, stops[stop]);
    if ((await asHidden(event.campaignId, fog, [there]))[0].visible === false) return [];
    const sent = foes.filter((r) => !tokenPlayers(r).some((userId) => players.has(userId) && cover.covers(there, userId, userId)));
    const seeing = sent.length ? await whoSees(event.campaignId, event.mapId, tokensAt(stop), sent, there) : null;
    return sent.filter((r) => noticesMover(r, there, map, bodies.get(r.id)?.senses, !seeing || seeing.has(r.id)));
  };
  let foes: Array<{ foe: Token; weapons: string[] | null; verb: string; at: Spot }> = [];
  for (let stop = 1; stop <= last; stop++) {
    const [here, there, at] = [standing(mover, stops[stop - 1]), standing(mover, stops[stop]), tokensAt(stop)];
    const waiting = () => at.filter((t) => ids.has(t.id) && t.type !== 'object' && !foes.some((f) => f.foe.id === t.id));
    const left = await seeingAt(reachesLeft(there, stops[stop - 1], waiting(), map, bodies, null, sides, riders), stop - 1);
    foes.push(...left.map((foe) => ({ foe, weapons: null, verb: 'leaves', at: stops[stop - 1] })));
    const reaches = (t: Token, body: Token) => withinReach(t, body, bodies.get(t.id)!.reachFt, map);
    const inside = await seeingAt(waiting().filter((t) => does(t.id, 'onMove') && mayStrikeAny(t, there, riders, sides) && reaches(t, here) && reaches(t, there)), stop);
    foes.push(...inside.map((foe) => ({ foe, weapons: null, verb: 'moves within', at: stops[stop] })));
    const entered = await reachesEntered(event, there, here, waiting(), map, at, rulesOf, sides, riders);
    const seen = new Set((await seeingAt(entered.map((e) => e.foe), stop)).map((t) => t.id));
    foes.push(...entered.filter((e) => seen.has(e.foe.id)).map((e) => ({ ...e, verb: 'enters', at: stops[stop] })));
  }
  foes = foes.filter(({ foe }) => !disengaged || does(foe.id, 'ignoreDisengage'));
  // Nobody who runs in a chase stops for one on another in it (services/chase.ts), but by the campaign's word.
  if (foes.length > 0 && !tableRulesOf(rules).chaseOpportunityAttacks) {
    const together = await inChaseTogether(event.campaignId);
    foes = foes.filter(({ foe }) => !together(mover, foe));
  }
  const struck = foes.length > 0 && moverEntry ? economyOf(moverEntry).struck ?? [] : [];
  if (struck.length > 0 && (await opportunityRules(event.campaignId, mover)).some((r) => r.do === 'notFromAttacked')) foes = foes.filter(({ foe }) => !struck.includes(foe.id));
  const barred = await reactionsBarred(event.campaignId, foes.map((f) => f.foe));
  let offered = 0;
  for (const { foe, weapons, verb, at } of foes.filter((f) => !barred.has(f.foe.id))) {
    // The riders it may strike in the mount's place, where they stood as it left.
    const seen = (await Promise.all(riders.map(async (r) => ((await sentToItsPlayers(event.campaignId, foe, r.id)) && noticesMover(foe, r, map, bodies.get(foe.id)?.senses) ? [r] : [])))).flat();
    const stood = Object.fromEntries(seen.map((r): [string, Stood] => [r.id, { x: at.x + r.position.x - mover.position.x, y: at.y + r.position.y - mover.position.y, ...(at.elevation !== undefined && { elevation: at.elevation }) }]));
    const attack = weapons ? { key: ATTACK_OPTION, name: `Attack with ${weapons.join(' or ')}`, weapons } : { key: ATTACK_OPTION, name: 'Attack' };
    const onRiders = seen.map((r) => ({ key: `${ATTACK_OPTION}>${r.id}`, name: `Attack ${tokenPublicName(r)}`, ...(weapons && { weapons }) }));
    const first = onRiders.length > 0 ? { ...attack, name: `Attack ${tokenPublicName(mover)}` } : attack;
    const options = does(foe.id, 'spell') ? [first, ...onRiders, { key: SPELL_OPTION, name: 'Cast a spell of 1 action at it alone' }] : (weapons || onRiders.length > 0) && [first, ...onRiders];
    const offer = await offerReaction(io, event.campaignId, foe, {
      kind: 'opportunityAttack', reactorTokenId: foe.id, mapId: event.mapId, reactorName: tokenPublicName(foe),
      triggerTokenId: mover.id, triggerName: tokenPublicName(mover), text: `${tokenPublicName(mover)} ${verb} your reach.${freeIds.has(foe.id) ? ' It is marked: attack with advantage, at no reaction.' : ''}`, mode, ...(options && { options }),
    }, reactionTimeoutMs(automation), undefined, { from: { x: at.x, y: at.y, ...(at.elevation !== undefined && { elevation: at.elevation }) }, ...(seen.length > 0 && { stood }), ...(freeIds.has(foe.id) && { free: true as const }) });
    if (offer) offered += 1;
  }
  return offered;
}

/** The token ids of those whose mark is on this creature. */
async function markersOf(campaignId: string, tokenId: string): Promise<Set<string>> {
  const entry = getState(campaignId).combatants.find((c) => c.tokenId === tokenId);
  const rows = await prisma.activeEffect.findMany({
    where: { ...inForce(campaignId), ...(entry?.characterId ? { OR: [{ targetTokenId: tokenId }, { targetCharacterId: entry.characterId }] } : { targetTokenId: tokenId }) }, select: { effect: true },
  });
  return new Set(rows.flatMap((row) => (readEffects([row.effect]) ?? []).filter((e) => e.name === MARKED && e.source.name === 'Mark' && e.source.id).map((e) => e.source.id!)));
}

/** The grapples in force: the rows a won contest left (services/turnEconomy.ts decide). */
export async function grappleRows(campaignId: string): Promise<ActiveEffect[]> {
  return (await prisma.activeEffect.findMany({ where: inForce(campaignId) }))
    .filter((r) => { const e = readEffects([r.effect])?.[0]; return e?.name === 'Grappled' && e.source.kind === 'condition' && e.source.name === 'Grapple'; });
}

const names = (token: Pick<Token, 'id' | 'characterId'>, tokenId: string | null, characterId: string | null): boolean =>
  (!!tokenId && token.id === tokenId) || (!!characterId && token.characterId === characterId);

/** Whether this row is `target` held by `grappler`. */
export const heldBy = (row: ActiveEffect, target: Token, grappler: Token): boolean =>
  names(target, row.targetTokenId, row.targetCharacterId) && names(grappler, row.sourceTokenId, row.sourceCharacterId);

/** The grapples of these tokens, whichever side of them, whose two sides are out of reach of each other on this map. */
export async function grapplesOutOfReach(campaignId: string, mapId: string, tokenIds: readonly string[]): Promise<ActiveEffect[]> {
  const rows = await grappleRows(campaignId);
  if (rows.length === 0) return [];
  const map = await mapTokens(campaignId, mapId);
  if (!map) return [];
  return rows.filter((r) => {
    const { held, by } = sidesOfGrapple(r, map.tokens);
    if (![...held, ...by].some((t) => tokenIds.includes(t.id)) || held.length === 0 || by.length === 0) return false;
    // A character with several tokens on the map: any of them that still holds keeps it.
    return !by.some((g) => held.some((t) => withinReach(g, t, reachFt(g), map)));
  });
}

/** Of these tokens, the ones of the creature held and of the one that holds it. */
export const sidesOfGrapple = <T extends Pick<Token, 'id' | 'characterId'>>(row: ActiveEffect, tokens: readonly T[]): { held: T[]; by: T[] } =>
  ({ held: tokens.filter((t) => names(t, row.targetTokenId, row.targetCharacterId)), by: tokens.filter((t) => names(t, row.sourceTokenId, row.sourceCharacterId)) });

/**
 * End the grapples a move breaks: the grappled creature is out of its
 * grappler's reach, whichever of the two moved and however. A creature the
 * grappler dragged along is stored with its move, so it is still in reach here.
 */
export async function grapplesAfterMove(io: Server, event: TokenMovedEvent): Promise<number> {
  const broken = await grapplesOutOfReach(event.campaignId, event.mapId, [event.tokenId]);
  if (broken.length === 0) return 0;
  event.grapplesEnded?.push(...broken);
  const ended: EndedRow[] = [];
  const count = await endRows(prisma, { campaignId: event.campaignId, id: { in: broken.map((r) => r.id) } }, ended);
  await clearEffectConditions(ended);
  if (count) await sendEffectsState(io, event.campaignId);
  return count;
}

let unhook: (() => void) | null = null;

/** Hook the opportunity attacks and grapple ends onto token moves, once per process. */
export function registerReactionHooks(): void {
  if (unhook) return;
  unhook = onTokenMoved(async (event) => {
    const io = getSocketInstance();
    if (event.kind === 'undo') return;
    await grapplesAfterMove(io, event);
    await opportunityAttacksAfterMove(io, event);
    await offerAsItComes(io, event);
    await afterWalk(io, event);
  });
}
