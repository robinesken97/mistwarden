/**
 * Initiative State Manager
 * Per-campaign combat state, kept in memory and in the database.
 *
 * Every read is from memory, so the order is read without waiting. Each
 * change is written to Campaign.combatState a moment later (WRITE_DELAY_MS,
 * several changes in one write), and the server loads every stored fight at
 * start (loadCombatStates), so a restart keeps the round, whose turn it is,
 * the combatants and which of them a player has rolled for. Ending the fight
 * stores null. Token initiative *values* are kept on the map tokens as
 * before.
 */

import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { inBackgroundAfter, type WaitingWork } from '../utils/backgroundWork';
import logger from '../utils/logger';
import type { FreeGround, MoveMode } from '../utils/movementCost';
import type { BonusEvent, BonusUnlock, WeaponMatch } from '../utils/rules/effects/bonusAttacks';
import type { DamageType } from '../utils/rules/effects/model';
import { toFirstTurn } from '../utils/rules/initiative';
import { openBonuses } from '../services/turnCosts';
import { playsToken } from '../utils/standIns';

export interface CombatantEntry {
  tokenId: string;
  /** The map the token is on, so a send can look the token up as it is now. */
  mapId: string;
  name: string;
  imageUrl: string;
  initiative: number | null;
  /** `form`: the character is in a form (Wild Shape, Polymorph); its hit points are the ones in play, `current` and `max` the character's own, kept (as `character.hp.updated` sends them). */
  hp: { current: number; max: number; temp: number; form?: { current: number; max: number } } | null;
  type: 'player' | 'npc' | 'object';
  disposition: 'friendly' | 'neutral' | 'hostile' | null;
  /** The token's character, for the tracker to open its sheet; null for a creature. */
  characterId: string | null;
  /** Set only on a projected copy, never stored: the token is down and `hp` was kept back (tokenSentTo). */
  down?: boolean;
  /** Set only on a projected copy, never stored: the form it has taken (a character's Wild Shape or Polymorph, a creature's Shapechanger), for who may know it (services/initiative.ts formsIn). */
  form?: string;
  /** What the combatant has spent this turn (TurnEconomy). Always on a sent copy; read a stored one through economyOf. */
  economy?: TurnEconomy;
  /**
   * Surprised (SRD 5.1, Surprise; the campaign's `rules.surprise` 2014-skip-turn): no move and no action on its first
   * turn, and no reaction until that turn ends. Set by the DM (economy.set), taken off when its first turn ends (nextTurn).
   */
  surprised?: true;
  /** The character it stands right behind in the order, a companion of that one (services/companionTurn.ts). Never sent to a player. */
  follows?: string;
  /** Two turns in the first round (rules/initiative.ts SecondTurnEntry). Never sent to a player. */
  secondTurn?: { first: number; now?: true; ahead?: string[]; behind?: string[] };
}

/**
 * What a combatant has spent since its turn began (Mistwarden, C-p07). The
 * contract C-p08 builds on: `action`, `bonus` and `reaction` are true once
 * spent, `movementFt` is the feet moved this turn (services/movement.ts counts
 * it while the campaign's movement rule is on). All are cleared at the
 * combatant's own turn start (startTurn).
 */
export interface TurnEconomy {
  action: boolean;
  bonus: boolean;
  reaction: boolean;
  movementFt: number;
  /**
   * Set only on a projected copy, never stored: the feet it may move this turn, its speed with Dash (services/movement.ts
   * budgetsOf); null for an unknown speed. Only the GM's and the token's controller's copy has it: to anyone else it
   * would tell a creature's speed. Absent while the campaign's movement rule is off.
   */
  budgetFt?: number | null;
  /** Set beside `budgetFt`, for the same readers: the walking speed before Dash, half of which standing up costs; null for an unknown one. */
  walkFt?: number | null;
  /** Set beside `budgetFt`, for the same readers: nonmagical difficult terrain costs it no extra movement (Land's Stride); `all`: no difficult terrain does, this turn. */
  strides?: true | 'all';
  /** The kinds of difficult terrain that cost it nothing more (utils/movementCost.ts FreeGround). */
  free?: FreeGround;
  /** Sent as `budgetFt` is: standing up costs it 5 feet. */
  rises?: true;
  /** Sent as `budgetFt` is: it moves through the space of any larger creature (Halfling Nimbleness). */
  nimble?: true;
  /** Dash taken: the movement budget is doubled for the rest of the turn. */
  dashed?: boolean;
  /** How many Dashes this turn (a second with Cunning Action or Action Surge); one where absent and `dashed`. */
  dashes?: number;
  /** Disengage taken: leaving a foe's reach asks for no opportunity attack this turn. */
  disengaged?: boolean;
  /** Ready taken: the trigger the reaction waits for, until the DM fires it (reaction.offer) or the next turn starts. */
  readied?: {
    trigger: string;
    /** The spell cast with Ready, held by concentration until it is let go (services/heldSpells.ts). */
    spell?: HeldSpell;
    /** The reaction was taken: the spell is let go and can be cast now. */
    released?: true;
  };
  /**
   * A spell with a casting time of a minute or more under way (services/heldSpells.ts): how many turns' actions it takes,
   * how many it has had, and the creature's turn (turnsBegun) that gave the last one. Goes on past a turn start.
   */
  casting?: { spell: HeldSpell; rounds: number; done: number; at: number };
  /** The kind of move chosen: climbing or swimming without that speed costs 1 extra a foot (utils/movementCost.ts moveIsSlowed). Absent: not chosen, any speed the creature has (services/creatureSpeeds.ts moveKinds). */
  moving?: MoveMode;
  /** This turn's weapon changes that were free (economy.equip, utils/rules/equipCosts.ts). Absent for none; gone with the next turn start. */
  weaponChanges?: number;
  /** Each Dash, Disengage and Dodge taken this turn, in order, so the last one can be taken back (economy.set `undo`). */
  taken?: TakenMove[];
  /**
   * The Attack action under way (services/turnCosts.ts): the weapon attacks still to make and how many it gave, both null
   * where a stat block's Multiattack does not say. Still there at 0 left; gone with the next turn start. `second`: it is
   * the additional action of Action Surge. `multi`: a stat block's Multiattack gave it, which a grapple or shove is no part of.
   */
  attacks?: { left: number | null; of: number | null; second?: true; multi?: true };
  /** The attacks still to make with this turn's bonus action, where it gives more than one (Flurry of Blows). */
  bonusAttacks?: { left: number; of: number };
  /**
   * The Flurry of Blows strikes of this turn, by combat event id, in every automation mode and the DM's secret ones too: an
   * odd number leaves one strike open, and each pair costs 1 ki (services/combatCosts.ts takeClaim). To the DM and the controller.
   */
  flurry?: string[];
  /** The extra action of Haste is used this turn. */
  hasteUsed?: true;
  /** Action Surge used this turn: `action` was free again. */
  surged?: true;
  /** The teleport that goes with this turn's Action Surge was made (services/featureTeleport.ts). */
  surgeStep?: true;
  /** Each attack and cast counted this turn, in order: what the rules of a later one ask for, and what taking one back gives back (economy.set `undo`). */
  counted?: CountedAct[];
  /** What happened this turn that can open a bonus action attack, shove or grapple (rules/effects/bonusAttacks.ts), only for a creature with such a feature. Never sent: `open` says what is open. Gone as the turn passes. */
  events?: TurnEvent[];
  /** The last stretch walked in one direction. Never sent, and gone as the turn passes. */
  straight?: StraightWalk;
  /** The creatures it made a melee attack against this turn, by token id, only for one with a feature that asks (rules/effects/model.ts OpportunityRule `notFromAttacked`). Never sent, to its player neither. Gone as the turn passes. */
  struck?: string[];
  /** The creatures a won overrun lets it move through this turn, by token id (services/movement.ts). To the DM and the token's controller alone, whose path is drawn through them. */
  passes?: string[];
  /**
   * It got on or off a mount this turn (services/riding.ts): the feet that took, and how it was before, to take it back. Once a
   * turn. To the DM and the token's controller alone, who is told the feet.
   */
  rode?: { feet: number; from: string | null; at: { x: number; y: number }; to: { x: number; y: number } };
  /** The turn (`turnId`) in which its free opportunity attack on a marked creature was made: one a turn. Never sent. */
  markStruck?: string;
  /** The companion its bonus action commands, in which turn, and for which of its acts (services/companionTurn.ts). Never sent. */
  commanded?: { tokenId: string; turnId?: string; acts: string[] };
  /** Set only on a copy, never stored: the bonus action attacks, shoves and grapples open now (services/turnCosts.ts openBonuses), to the DM and the token's controller alone. */
  open?: OpenBonus[];
}

/** A spell its caster holds: the library's id where it has one, and the slot it goes with (null for a cantrip or a ritual). */
export interface HeldSpell { id?: string; name: string; slotLevel: number | null; /** A long casting begun as the ritual. */ ritual?: true }

/** An attack, a cast, a Dash or points spent this turn. */
export interface TurnEvent {
  /** The attack's or the cast's combat event, 'dash' or 'spend'. */
  id: string;
  on: BonusEvent[];
  /** Those of `on` its player is not to know of: they came of a creature they are not sent. */
  hidden?: BonusEvent[];
  /** The features whose hook the weapon fits. */
  hooks: Array<{ feature: string; on: BonusEvent; unlock: BonusUnlock }>;
}

/** `at`: where it ended. `acts`: how many attacks and casts were counted before it, so one made since ends it. */
export interface StraightWalk { step: { x: number; y: number }; feet: number; at: { x: number; y: number }; acts: number }

/** A bonus action attack, shove or grapple that is open: the feature it comes from, the weapon it is made with, its damage dice and their type where the feature names them, what the straight walk adds now (`damage`, `push` in feet). `hidden`, to the DM alone: the player is not told. */
export interface OpenBonus { feature: string; do: BonusUnlock['do']; with?: WeaponMatch[]; dice?: { count: number; sides: number }; type?: DamageType; damage?: number; push?: 10; hidden?: true }

/** One attack or cast counted on the turn. */
export interface CountedAct {
  /** The combat event's id (a grapple's or shove's: the contest's). */
  id: string;
  /** What it took: an attack of the action, the action itself, the bonus action or an attack of it, Haste's action, the reaction. Absent where nothing was left to take, or its player kept the slot. */
  took?: 'attack' | 'action' | 'bonus' | 'haste' | 'reaction';
  /** What it took is of Action Surge's additional action. */
  second?: true;
  /** A weapon attack made with the Attack action (Haste's too), so a bonus attack may follow. */
  attack?: true;
  /** That attack was a grapple, a shove or an optional contest: it opens no mark. */
  contest?: true;
  /** That attack was with a light melee weapon (two-weapon fighting). */
  light?: true;
  /** That attack was an unarmed strike or with a monk weapon (Martial Arts). */
  monk?: true;
  /** What the turn's first action had left as this attack opened Action Surge's: comes back with it. */
  before?: TurnEconomy['attacks'];
  /** That attack was a shot of this weapon, which has the loading property. */
  loaded?: string;
  /** A spell: cast with a bonus action, a cantrip with a casting time of 1 action, or any other. */
  spell?: 'bonus' | 'cantrip' | 'other';
  /** The cast's group of attacks, and how many of its rays are still to roll where the spell says how many it has. */
  group?: string;
  rays?: number;
  /** One attack of a feature that makes one against each creature near (Whirlwind Attack, Volley): the feature, and the token attacked. */
  sweep?: { feature: string; target: string };
  /** The effect Frenzy this attack put on (services/combatCosts.ts startFrenzy): taking the attack back takes it off. */
  frenzy?: string;
  /** The feature that opened this bonus action attack, shove or grapple: once a turn. Sent to the DM alone (toldEconomy). */
  unlocked?: string;
  /** The feature that gave this attack beyond those of the action or of the Flurry of Blows (model.ts `extraAttack`): once a turn, and it took nothing. */
  extra?: string;
  /** The feature this attack gives up its advantage for (model.ts attackOption `forgo`); gone again where it had none. */
  forgo?: string;
  /** The creature attacked, by token id, and the weapon, for the extra attacks that ask. Never sent to a player. */
  aim?: { target: string; weapon: string };
}

/** One Dash, Disengage or Dodge: taken as a bonus action, whether it marked its slot, whether it cost ki (the client spends and returns the ki), and for a Disengage the feet moved and the square stood on when it was taken. */
export interface TakenMove { action: 'dash' | 'disengage' | 'dodge'; bonus?: true; spent?: true; ki?: true; movementFt?: number; at?: { x: number; y: number } }

/** Nothing spent. */
export const freshEconomy = (): TurnEconomy => ({ action: false, bonus: false, reaction: false, movementFt: 0 });

/** A combatant's economy, fresh where a stored fight from before C-p07 has none. */
export const economyOf = (entry: CombatantEntry): TurnEconomy => entry.economy ?? freshEconomy();

/** The economy without what a readied action waits for, the spell being cast, the count of free weapon changes, what a Dash cost and the attacks counted: the table sees the action spent, not the plan nor how many attacks a creature has. */
function withoutTrigger(economy: TurnEconomy): TurnEconomy {
  const {
    readied: _readied, casting: _casting, weaponChanges: _weaponChanges, taken: _taken,
    attacks: _attacks, bonusAttacks: _bonusAttacks, flurry: _flurry, hasteUsed: _hasteUsed, surged: _surged, surgeStep: _surgeStep, counted: _counted, events: _events, straight: _straight, struck: _struck, open: _open, passes: _passes, markStruck: _mark, rode: _rode, commanded: _commanded, ...rest
  } = economy;
  return rest;
}

/** The economy as the DM (`all`) or the token's controller is sent it: what is open in place of what happened, on its own turn (`acting`) alone. `at`: where its token stands. */
export function toldEconomy(economy: TurnEconomy, { all, acting, at }: { all: boolean; acting: boolean; at?: { x: number; y: number } }): TurnEconomy {
  const { events: _events, straight: _straight, struck: _struck, markStruck: _mark, commanded: _commanded, ...rest } = economy;
  // Which feature a bonus action was opened by is the DM's alone, always: it may have come of a creature the player is not sent. So is who was attacked.
  if (!all && rest.counted) rest.counted = rest.counted.map(({ unlocked: _unlocked, aim: _aim, ...act }) => act);
  // The mount it got off may be one its player is not sent.
  if (!all && rest.rode) rest.rode = { ...rest.rode, from: null };
  const open = acting ? openBonuses(economy, all, at) : [];
  return { ...rest, ...(open.length > 0 && { open }) };
}

/** A turn of this fight that has begun. `ended`: its end has come once, with what comes of it. */
export interface BegunTurn { turnId: string; tokenId: string; round: number; ended?: true }

/** How many begun turns a fight keeps: as far back as Previous turn finds a turn under its own id. */
const TURNS_KEPT = 100;

/** The begun turns, the one now among them (a fight stored before they were kept has none). */
function turnsOf(state: CombatState): BegunTurn[] {
  const turns = state.turns ?? [];
  if (!state.turnId || !state.currentTokenId || turns.some((t) => t.turnId === state.turnId)) return turns;
  return [...turns, { turnId: state.turnId, tokenId: state.currentTokenId, round: state.round }];
}

/**
 * The marker one combatant back, over the start of a round into the round before (services/initiative.ts previousTurn).
 * Nothing is undone and nothing begins: the turn has its own id again, so what is counted by it (a use once a turn, a card,
 * a request sent twice) reads as it did, and everything spent stays spent. A combatant that had no turn there (it joined
 * later) gets one that counts as ended. Changes `state` in place; false on the fight's first turn, which has none before it.
 */
export function stepBack(state: CombatState): boolean {
  const at = state.combatants.findIndex((c) => c.tokenId === state.currentTokenId);
  const wraps = at <= 0;
  if (state.combatants.length === 0 || (wraps && state.round <= 1)) return false;
  const turns = turnsOf(state);
  const here = turns.findIndex((t) => t.turnId === state.turnId);
  const { tokenId } = state.combatants[wraps ? state.combatants.length - 1 : at - 1];
  const round = wraps ? state.round - 1 : state.round;
  const begun = turns.slice(0, Math.max(here, 0)).reverse().find((t) => t.tokenId === tokenId && t.round === round);
  const turn: BegunTurn = begun ?? { turnId: randomUUID(), tokenId, round, ended: true };
  state.turns = begun ? turns : [...turns.slice(0, Math.max(here, 0)), turn, ...turns.slice(Math.max(here, 0))];
  state.currentTokenId = tokenId;
  state.round = round;
  state.turnId = turn.turnId;
  return true;
}

/**
 * What the pass from the turn of `before` to the one now is, for what runs at a turn's end and start: without the end of a
 * turn that ended before, the start of one that had begun, or a round that had started. `before` is read before the pass.
 */
export function turnChange(before: CombatState, now: CombatState): { prev: string | null; next: string | null; roundWrapped: boolean } {
  const turns = before.turns ?? [];
  return {
    prev: turns.some((t) => t.turnId === before.turnId && t.ended) ? null : before.currentTokenId,
    next: turns.some((t) => t.turnId === now.turnId) ? null : now.currentTokenId,
    roundWrapped: now.round > Math.max(before.round, ...turns.map((t) => t.round)),
  };
}

/**
 * The acting combatant's turn begins: its economy is cleared, the turn gets a new id (`turnId`), and a stop at count 20
 * is over. A turn that had begun before Previous turn went back over it goes on instead: its id and all it has spent.
 * The turn before it (`turnId` as it comes in) has ended. Changes `state` in place, and returns it.
 */
export function startTurn(state: CombatState): CombatState {
  const { turnId: left } = state;
  const turns = (state.turns ?? []).map((t): BegunTurn => (t.turnId === left ? { ...t, ended: true } : t));
  const here = left === undefined ? -1 : turns.findIndex((t) => t.turnId === left);
  const ahead = here < 0 ? undefined : turns.slice(here + 1).find((t) => t.tokenId === state.currentTokenId && t.round === state.round);
  delete state.lairStop;
  delete state.lairRolls;
  if (ahead) {
    state.turns = turns;
    state.turnId = ahead.turnId;
    return state;
  }
  const acting = state.combatants.find((c) => c.tokenId === state.currentTokenId);
  // What the turn before opened is over with it.
  for (const c of state.combatants) if (c.economy) { delete c.economy.events; delete c.economy.straight; delete c.economy.struck; }
  if (acting) {
    const { casting } = economyOf(acting);
    acting.economy = { ...freshEconomy(), ...(casting && { casting }) };
    state.turnsBegun = { ...state.turnsBegun, [acting.tokenId]: (state.turnsBegun?.[acting.tokenId] ?? 0) + 1 };
  }
  state.turnId = randomUUID();
  if (state.currentTokenId) {
    // Right after the turn before it: those begun already stay ahead.
    const place = here < 0 ? turns.length : here + 1;
    state.turns = [...turns.slice(0, place), { turnId: state.turnId, tokenId: state.currentTokenId, round: state.round }, ...turns.slice(place)].slice(-TURNS_KEPT);
  }
  return state;
}

/**
 * A turn's id as a player is told it, `sent` saying which combatants their order lists: a hidden one's turn goes by the first
 * of the hidden turns in a row that it belongs to, so their copy does not say that the turn passed from one to the next. A
 * new round is told, and begins a new id.
 */
export function toldTurnId(state: CombatState, turnId: string, sent: (tokenId: string) => boolean): string {
  const turns = turnsOf(state);
  let at = turns.findIndex((t) => t.turnId === turnId);
  if (at < 0 || sent(turns[at].tokenId)) return turnId;
  while (at > 0 && !sent(turns[at - 1].tokenId) && turns[at - 1].round === turns[at].round) at -= 1;
  return turns[at].turnId;
}

/** The id a request to pass the turn must name: the stop's while the turn is held at count 20, else the turn's. */
export const turnIdNow = (state: Pick<CombatState, 'turnId' | 'lairStop'>): string | undefined => state.lairStop?.turnId ?? state.turnId;

export interface CombatState {
  active: boolean;
  round: number;
  /** tokenId of the currently-acting combatant, null if combat not started */
  currentTokenId: string | null;
  /** Ordered list of combatants (descending by initiative) */
  combatants: CombatantEntry[];
  /** Only on a projected copy: the acting combatant's death save is made this turn (deathSaveRolledNow). */
  deathSaveRolled?: boolean;
  /** Only on a projected copy: the characters whose death save is still owed from a turn Next Round passed (deathSavesOwed), each to the GM and its owner. */
  deathSavesOwed?: string[];
  /**
   * The turn now: a new id each time the turn passes (startTurn), absent outside a fight. `initiative.endTurn` and
   * `initiative.next` name it, so a request sent twice, or after the turn has passed, ends nothing (services/initiative.ts).
   */
  turnId?: string;
  /**
   * How many turns of its own each combatant has begun in this fight (`startTurn`): whether a reaction card is from before
   * its reactor's latest turn (services/reactions.ts cardLate). Server only: projectCombatState names its fields one by
   * one and leaves it out, so no player is told when a hidden creature's turn began. Stored with the fight; an older
   * stored fight without it reads as 0.
   */
  turnsBegun?: Record<string, number>;
  /** The combatants that have made an attack or taken damage since their last turn ended, by tokenId (services/idleTurn.ts). Server only, as `turnsBegun`. */
  stirred?: string[];
  /** Where their dice are rolled in this fight, by tokenId, as far as the server has seen (services/idleTurn.ts). Server only, as `turnsBegun`. */
  dice?: Record<string, 'screen' | 'hand'>;
  /** The slots a standard action took since their last turn ended, by tokenId (services/idleTurn.ts). Server only, as `turnsBegun`. */
  elsewhere?: Record<string, Array<'action' | 'bonus'>>;
  /** The turns begun in this fight, in their order: those after the turn now are what Previous turn went back over. Server only, as `turnsBegun`. */
  turns?: BegunTurn[];
  /**
   * The creatures the DM says are in their lair, by tokenId (services/lairTurn.ts), each with the lair actions marked as
   * used, of the last round and the one before. Here and not on the combatant, whose fields are copied into every
   * player's order. The GM's copy alone has it and `lairStop`.
   */
  lairs?: Record<string, LairMark>;
  /** The turn is held at initiative count 20 of `round`: the acting combatant's turn goes on, and requests to pass it name this id (turnIdNow). `ofTurn`: only on the GM's projected copy, the turn's own id, for what is used once a turn. */
  lairStop?: { turnId: string; round: number; ofTurn?: string };
  /** The dice of the new round a stop at a round's end stands before, by tokenId (the speedFactor variant). Read only while `lairStop` is there. Server only. */
  lairRolls?: Record<string, number>;
  /** The last round whose count 20 has passed; absent for none. Server only. */
  lairRound?: number;
  /** The last round each trap in the order has acted in, by its area's id (services/trapTurns.ts). Server only. */
  trapRounds?: Record<string, number>;
  /** The combatants whose players were asked to roll initiative, by tokenId (services/initiativeAsks.ts). Gone as the fight starts. Server only, as `turnsBegun`. */
  asked?: string[];
}

export interface LairMark { used?: Array<{ round: number; action: string }> }

const campaignStates = new Map<string, CombatState>();

/**
 * How many times each campaign's state has been replaced. A send reads the
 * state, then the combatants' tokens and each player's plane, before it
 * emits; a change that lands meanwhile starts its own send with the newer
 * state, and the older send checks this before emitting so it never arrives
 * after the newer one. Ending the fight is the case that bit: its send has
 * nothing to look up and finished first, and the earlier send then showed
 * every client a fight that had ended.
 */
const versions = new Map<string, number>();

function bump(campaignId: string): void {
  versions.set(campaignId, (versions.get(campaignId) ?? 0) + 1);
}

export function getVersion(campaignId: string): number {
  return versions.get(campaignId) ?? 0;
}

/**
 * Sends of the whole order to a campaign, numbered as they start. The
 * version above changes only with the order itself, but a send also carries
 * each combatant's token as it is now, and a token change (hit points, a
 * hidden creature) starts a send without changing the order. A send that a
 * later whole-campaign send has started behind is dropped, since the later
 * one reads newer tokens and reaches everyone.
 */
const sends = new Map<string, number>();

/** Number a send of the whole order to the campaign as it starts. */
export function startSend(campaignId: string): number {
  const next = (sends.get(campaignId) ?? 0) + 1;
  sends.set(campaignId, next);
  return next;
}

/** The number of the most recent whole-campaign send to have started. */
export function latestSend(campaignId: string): number {
  return sends.get(campaignId) ?? 0;
}

function defaultState(): CombatState {
  return {
    active: false,
    round: 0,
    currentTokenId: null,
    combatants: [],
  };
}

export function getState(campaignId: string): CombatState {
  return campaignStates.get(campaignId) ?? defaultState();
}

export function setState(campaignId: string, state: CombatState): void {
  // One that left the order is not asked for when it comes back.
  if (state.asked) state.asked = state.asked.filter((id) => state.combatants.some((c) => c.tokenId === id));
  campaignStates.set(campaignId, state);
  bump(campaignId);
  scheduleWrite(campaignId);
  // A combatant that has left the order may be rolled for again when it
  // comes back.
  const rolled = playerRolls.get(campaignId);
  if (rolled) {
    for (const tokenId of rolled) {
      if (!state.combatants.some((c) => c.tokenId === tokenId)) rolled.delete(tokenId);
    }
  }
  keepDeathSaveTurns(campaignId, state);
}

/**
 * The turns ("round/tokenId") of each campaign's fight whose character made its death save: the prompt is not offered
 * again in them, also where the order brings one back in the same round. Keys rather than flags, as the turn moves by
 * changing the state in place. Never sent: a client is told of the acting combatant's alone (projectCombatState).
 */
const deathSaveTurns = new Map<string, Set<string>>();
/** A turn as its death save's mark names it: a second turn in the first round is one of its own. */
const turnKey = (state: CombatState, tokenId = state.currentTokenId) =>
  `${state.round}/${tokenId}${state.round === 1 && state.combatants.find((c) => c.tokenId === tokenId)?.secondTurn?.now ? '/2' : ''}`;

/** Forget the marks of another round, and those of tokens no longer in the order. One of a turn still kept (`turns`) stays: Previous turn may come back to it. */
function keepDeathSaveTurns(campaignId: string, state: CombatState): void {
  const turns = deathSaveTurns.get(campaignId);
  if (!turns) return;
  const inOrder = new Set(state.combatants.map((c) => c.tokenId));
  const now = new Set([...inOrder].map((tokenId) => turnKey(state, tokenId)));
  for (const t of state.turns ?? []) if (inOrder.has(t.tokenId)) now.add(`${t.round}/${t.tokenId}`).add(`${t.round}/${t.tokenId}/2`);
  // A first turn's mark stays while its combatant stands at its second.
  for (const tokenId of inOrder) now.add(`${state.round}/${tokenId}`);
  for (const key of turns) if (!now.has(key)) turns.delete(key);
  if (turns.size === 0) deathSaveTurns.delete(campaignId);
}

/** A new fight starts with no death save made or owed: started again without an end, or after an order emptied, the last one's would still stand. */
export function clearDeathSaves(campaignId: string): void {
  deathSaveTurns.delete(campaignId);
  deathSavesOwed.delete(campaignId);
}

/**
 * The characters of each campaign whose death save is owed from a turn the GM's Next Round passed over (services/initiative.ts
 * nextRound): that turn began and ended at once, so its save is made after it, off the character's turn. Taken by the save
 * (markDeathSaveRolled 'owed'), and lapsed as the character's next turn begins (that turn asks its own), as it is healed,
 * stable or dead (services/deathSavePrompt.ts registerDeathSaveHooks), or the fight ends.
 */
const deathSavesOwed = new Map<string, Set<string>>();

/** A death save is owed from a passed turn (services/deathSavePrompt.ts). */
export function oweDeathSave(campaignId: string, characterId: string): void {
  const owed = deathSavesOwed.get(campaignId) ?? new Set<string>();
  if (owed.has(characterId)) return;
  deathSavesOwed.set(campaignId, owed.add(characterId));
  bump(campaignId);
  scheduleWrite(campaignId);
}

/** A save owed from an earlier turn lapses: the character's own turn has begun and asks its own, or it makes no death saves any more. */
export function dropDeathSaveOwed(campaignId: string, characterId: string | null | undefined): void {
  if (!characterId || !deathSavesOwed.get(campaignId)?.delete(characterId)) return;
  bump(campaignId);
  scheduleWrite(campaignId);
}

/** The characters whose death save is owed now, while the fight runs. */
export function deathSavesOwedNow(campaignId: string): string[] {
  return campaignStates.get(campaignId)?.active ? [...(deathSavesOwed.get(campaignId) ?? [])] : [];
}

/**
 * Marks the death save of the acting combatant's character as made this
 * turn: 'marked'; 'already' where it was made this turn (a second tab, the
 * sheet's prompt and the table's); 'owed' where it is not its turn but a
 * save is owed from one Next Round passed (taken now); 'notTurn' where it is
 * neither. Synchronous, so of two requests only one is 'marked' or 'owed'.
 */
export function markDeathSaveRolled(campaignId: string, characterId: string): 'marked' | 'owed' | 'already' | 'notTurn' {
  const state = campaignStates.get(campaignId);
  if (!state?.active) return 'notTurn';
  const acting = state.combatants.find((c) => c.tokenId === state.currentTokenId);
  if (acting?.characterId !== characterId) {
    if (!deathSavesOwed.get(campaignId)?.delete(characterId)) return 'notTurn';
    bump(campaignId);
    scheduleWrite(campaignId);
    return 'owed';
  }
  if (deathSaveRolledNow(campaignId)) return 'already';
  // A save owed from a passed turn is taken by this one too (the turn may have come without passTurn: its combatant removed).
  deathSavesOwed.get(campaignId)?.delete(characterId);
  deathSaveTurns.set(campaignId, (deathSaveTurns.get(campaignId) ?? new Set<string>()).add(turnKey(state)));
  bump(campaignId);
  scheduleWrite(campaignId);
  return 'marked';
}

/**
 * Undoes a mark whose roll was refused, so the turn's save (or the one owed, `owedBy`'s) can still be made. An owed one
 * only while the fight still runs and that character's own turn has not begun meanwhile (that turn asks its own).
 * `turn`: the turn marked (actingTurn, read with the mark), as it may have passed while the roll was made.
 */
export function unmarkDeathSaveRolled(campaignId: string, owedBy?: string, turn = actingTurn(campaignId)): void {
  if (owedBy) {
    const state = campaignStates.get(campaignId);
    if (state?.active && state.combatants.find((c) => c.tokenId === state.currentTokenId)?.characterId !== owedBy) oweDeathSave(campaignId, owedBy);
    return;
  }
  if (!deathSaveTurns.get(campaignId)?.delete(turn)) return;
  bump(campaignId);
  scheduleWrite(campaignId);
}

/** The turn now, as its death save's mark names it. */
export const actingTurn = (campaignId: string): string => turnKey(getState(campaignId));

/** Whether the acting combatant's death save is made in the turn now. */
export function deathSaveRolledNow(campaignId: string): boolean {
  const state = campaignStates.get(campaignId);
  return !!state?.active && !!deathSaveTurns.get(campaignId)?.has(turnKey(state));
}

/**
 * Forget every campaign's combat state in memory, after a restore replaces
 * the database under it. Writes still waiting are dropped, so the state from
 * before the restore never lands in the restored database; the stored one
 * is read again by loadCombatStates.
 */
export function clearAllState(): void {
  for (const campaignId of campaignStates.keys()) bump(campaignId);
  for (const waiting of pendingWrites.values()) waiting.cancel();
  pendingWrites.clear();
  campaignStates.clear();
  playerRolls.clear();
  deathSaveTurns.clear();
  deathSavesOwed.clear();
}

export function clearState(campaignId: string): void {
  campaignStates.delete(campaignId);
  playerRolls.delete(campaignId);
  deathSaveTurns.delete(campaignId);
  deathSavesOwed.delete(campaignId);
  bump(campaignId);
  scheduleWrite(campaignId);
}

/**
 * The combatants a player has rolled initiative for, by campaign. A player
 * rolls once each time their token joins the order: rolling again until a
 * good number came up was open to anyone. The GM can still change the
 * number. Kept apart from the state, which is sent to clients as it is; a
 * combatant leaving the order, or the fight ending, forgets its roll.
 */
const playerRolls = new Map<string, Set<string>>();

/** Whether a player has rolled for this combatant in this fight. */
export function playerHasRolled(campaignId: string, tokenId: string): boolean {
  return playerRolls.get(campaignId)?.has(tokenId) ?? false;
}

/** Record a player's roll for a combatant, or take it back (`rolled` false) when it did not happen. */
export function markPlayerRolled(campaignId: string, tokenId: string, rolled = true): void {
  let marks = playerRolls.get(campaignId);
  if (!marks) {
    if (!rolled) return;
    marks = new Set();
    playerRolls.set(campaignId, marks);
  }
  if (rolled) marks.add(tokenId);
  else marks.delete(tokenId);
  scheduleWrite(campaignId);
}

/** The players' rolls being worked out now, by campaign and token: marked as rolled, their value not in the order yet. */
const rollsUnderWay = new Set<string>();
const rollKey = (campaignId: string, tokenId: string) => `${campaignId}/${tokenId}`;
/** Work out a player's roll. Until it is done its mark must stand, or the player could roll beside it (services/initiative.ts askInitiative). */
export async function whileRolling<T>(campaignId: string, tokenId: string, roll: () => Promise<T>): Promise<T> {
  const key = rollKey(campaignId, tokenId);
  rollsUnderWay.add(key);
  try {
    return await roll();
  } finally {
    rollsUnderWay.delete(key);
  }
}
/** Whether a player's roll for this combatant is being worked out. */
export const rollUnderWay = (campaignId: string, tokenId: string): boolean => rollsUnderWay.has(rollKey(campaignId, tokenId));

// ---------------------------------------------------------------------------
// Kept in the database
// ---------------------------------------------------------------------------

/** How long after a change its campaign's state is written; changes meanwhile go in the same write. Well under the shutdown's wait for background work. */
export const WRITE_DELAY_MS = 200;

/** The write waiting to start, per campaign. */
const pendingWrites = new Map<string, WaitingWork>();
/** Each campaign's writes, one after another, so an older one never lands after a newer one. */
const writeChains = new Map<string, Promise<void>>();

/** What is stored: the state and the player-roll marks, or null when there is no fight. */
interface StoredCombat extends CombatState {
  playerRolls: string[];
  /** deathSaveTurns' keys. */
  deathSaveTurns?: string[];
  /** The one key a fight stored before every turn of the round was kept. Read only. */
  deathSaveTurn?: string;
  /** deathSavesOwed's characters. */
  deathSavesOwed?: string[];
}

function stored(campaignId: string): StoredCombat | null {
  const state = campaignStates.get(campaignId);
  const rolls = [...(playerRolls.get(campaignId) ?? [])];
  if (!state && rolls.length === 0) return null;
  const turns = [...(deathSaveTurns.get(campaignId) ?? [])];
  const owed = [...(deathSavesOwed.get(campaignId) ?? [])];
  return { ...(state ?? defaultState()), playerRolls: rolls, ...(turns.length > 0 && { deathSaveTurns: turns }), ...(owed.length > 0 && { deathSavesOwed: owed }) };
}

/** Write the campaign's state as it is now, after the writes before it. A campaign deleted meanwhile is skipped. */
function writeNow(campaignId: string): Promise<void> {
  // Raw, so the write leaves Campaign.updatedAt alone: a turn passing is no
  // change to the campaign's settings.
  const write = async () => {
    const value = stored(campaignId);
    const json = value ? JSON.stringify(value) : null;
    // The time is bound, not NOW(): the column holds UTC, whatever zone the database keeps.
    await prisma.$executeRaw`UPDATE "Campaign" SET "combatState" = ${json}::jsonb, "combatChangedAt" = ${new Date()} WHERE id = ${campaignId}`;
  };
  const chain = (writeChains.get(campaignId) ?? Promise.resolve()).then(write, write);
  writeChains.set(campaignId, chain);
  void chain.finally(() => {
    if (writeChains.get(campaignId) === chain) writeChains.delete(campaignId);
  }).catch(() => undefined);
  return chain;
}

/**
 * Store a change to the state that only the DMs are told of. The version stays, so a send to the table in flight is not
 * dropped and none is owed: a player cannot tell that anything changed.
 */
export function storeQuietly(campaignId: string): void {
  if (campaignStates.has(campaignId)) scheduleWrite(campaignId);
}

/** Change what nobody is told of (`stirred`, `dice`, `elsewhere`): written, with no new version and no send. */
export function setQuietly(campaignId: string, change: Pick<CombatState, 'stirred' | 'dice' | 'elsewhere'>): void {
  const state = campaignStates.get(campaignId);
  if (!state) return;
  Object.assign(state, change);
  storeQuietly(campaignId);
}

function scheduleWrite(campaignId: string): void {
  if (pendingWrites.has(campaignId)) return;
  pendingWrites.set(campaignId, inBackgroundAfter('initiative state written', WRITE_DELAY_MS, async () => {
    pendingWrites.delete(campaignId);
    await writeNow(campaignId);
  }));
}

/** Write every waiting change now, and wait for the writes. */
export async function flushCombatStates(): Promise<void> {
  const waiting = [...pendingWrites.keys()];
  for (const campaignId of waiting) {
    pendingWrites.get(campaignId)?.cancel();
    pendingWrites.delete(campaignId);
  }
  await Promise.all([...waiting.map(writeNow), ...writeChains.values()]);
}

/** Whether a stored value has the shape this file writes. */
function isStoredCombat(value: unknown): value is StoredCombat {
  const v = value as Partial<StoredCombat> | null;
  return typeof v === 'object' && v !== null
    && typeof v.active === 'boolean' && typeof v.round === 'number'
    && (v.currentTokenId === null || typeof v.currentTokenId === 'string')
    && Array.isArray(v.combatants)
    && v.combatants.every((c) => typeof c?.tokenId === 'string' && typeof c?.mapId === 'string')
    && (v.playerRolls === undefined || (Array.isArray(v.playerRolls) && v.playerRolls.every((id) => typeof id === 'string')))
    && (v.deathSaveTurns === undefined || (Array.isArray(v.deathSaveTurns) && v.deathSaveTurns.every((key) => typeof key === 'string')))
    && (v.deathSaveTurn === undefined || typeof v.deathSaveTurn === 'string')
    && (v.deathSavesOwed === undefined || (Array.isArray(v.deathSavesOwed) && v.deathSavesOwed.every((id) => typeof id === 'string')))
    && (v.turnId === undefined || typeof v.turnId === 'string')
    && (v.stirred === undefined || (Array.isArray(v.stirred) && v.stirred.every((id) => typeof id === 'string')))
    && (v.dice === undefined || (typeof v.dice === 'object' && v.dice !== null && Object.values(v.dice).every((word) => word === 'screen' || word === 'hand')))
    && (v.elsewhere === undefined || (typeof v.elsewhere === 'object' && v.elsewhere !== null && Object.values(v.elsewhere).every((slots) => Array.isArray(slots) && slots.every((slot) => slot === 'action' || slot === 'bonus'))))
    && (v.turns === undefined || (Array.isArray(v.turns) && v.turns.every((t) => typeof t?.turnId === 'string' && typeof t.tokenId === 'string' && typeof t.round === 'number')))
    && (v.lairRound === undefined || typeof v.lairRound === 'number')
    && (v.trapRounds === undefined || (typeof v.trapRounds === 'object' && v.trapRounds !== null && Object.values(v.trapRounds).every((n) => typeof n === 'number')))
    && (v.asked === undefined || (Array.isArray(v.asked) && v.asked.every((id) => typeof id === 'string')))
    && (v.lairStop === undefined || (typeof v.lairStop?.turnId === 'string' && typeof v.lairStop.round === 'number'))
    && (v.lairRolls === undefined || (typeof v.lairRolls === 'object' && v.lairRolls !== null && Object.values(v.lairRolls).every((n) => typeof n === 'number')))
    && (v.lairs === undefined || (typeof v.lairs === 'object' && v.lairs !== null && Object.values(v.lairs).every((l) => typeof l === 'object' && l !== null
      && (l.used === undefined || (Array.isArray(l.used) && l.used.every((u) => typeof u?.round === 'number' && typeof u.action === 'string'))))));
}

/** "mapId/tokenId" of every token on those of `mapIds` that are maps of the campaign. */
async function tokensOnMaps(campaignId: string, mapIds: string[]): Promise<Set<string>> {
  const maps = await prisma.map.findMany({ where: { id: { in: mapIds }, campaignId }, select: { id: true, tokens: true } });
  const there = new Set<string>();
  for (const map of maps) {
    for (const token of Array.isArray(map.tokens) ? map.tokens : []) {
      const id = (token as { id?: unknown } | null)?.id;
      if (typeof id === 'string') there.add(`${map.id}/${id}`);
    }
  }
  return there;
}

/**
 * Read every stored fight into memory, at start (server.ts). A value that is
 * not one this file wrote is logged and left out. Returns how many were read.
 */
export async function loadCombatStates(): Promise<number> {
  const rows = await prisma.campaign.findMany({
    where: { combatState: { not: Prisma.DbNull } },
    select: { id: true, combatState: true },
  });
  let loaded = 0;
  for (const row of rows) {
    try {
      const value: unknown = row.combatState;
      if (!isStoredCombat(value)) {
        logger.warn('Stored initiative state not read: not in the shape written', { campaignId: row.id });
        continue;
      }
      const { playerRolls: rolls = [], deathSaveTurn, deathSaveTurns: turns = deathSaveTurn ? [deathSaveTurn] : [], deathSavesOwed: owed = [], ...stored } = value;
      deathSaveTurns.set(row.id, new Set(turns));
      if (owed.length) deathSavesOwed.set(row.id, new Set(owed));
      else deathSavesOwed.delete(row.id);
      // A combatant whose token or map is gone (deleted, or a restore of an
      // older backup) is left out, and the turn passes on as a removal does.
      const there = await tokensOnMaps(row.id, [...new Set(stored.combatants.map((c) => c.mapId))]);
      const state = withoutCombatants(stored, (c) => !there.has(`${c.mapId}/${c.tokenId}`)) ?? stored;
      // A fight stored before turns had ids gets one, so the acting player can end the turn.
      if (state.active && !state.turnId) state.turnId = randomUUID();
      campaignStates.set(row.id, state);
      const kept = rolls.filter((id) => state.combatants.some((c) => c.tokenId === id));
      if (kept.length) playerRolls.set(row.id, new Set(kept));
      else playerRolls.delete(row.id);
      keepDeathSaveTurns(row.id, state);
      bump(row.id);
      if (state !== stored) scheduleWrite(row.id);
      loaded += 1;
    } catch (err) {
      logger.error('Stored initiative state not read', { campaignId: row.id, err });
    }
  }
  return loaded;
}

const emptiedListeners = new Set<(campaignId: string, rounds: number) => void>();
/** Hear of every fight that is over because its last combatant was deleted (removeCombatants); the writer waits for the call, so a listener works later. The returned function stops it. */
export function onFightEmptied(listener: (campaignId: string, rounds: number) => void): () => void {
  emptiedListeners.add(listener);
  return () => { emptiedListeners.delete(listener); };
}

/**
 * Drop the combatants `gone` names, when a token or a whole map is deleted.
 * An entry whose token is gone used to linger for the GM (the projection kept
 * the copy taken when it joined) while players no longer saw it, so the two
 * disagreed about the order. Returns whether anything was dropped.
 */
export function removeCombatants(campaignId: string, gone: (entry: CombatantEntry) => boolean): boolean {
  const before = getState(campaignId);
  const { active, round } = before;
  const next = withoutCombatants(before, gone);
  if (!next) return false;
  setState(campaignId, next);
  if (active && !next.active) for (const listener of emptiedListeners) listener(campaignId, round);
  return true;
}

/**
 * The order without the combatants `gone` picks, or null when it picks none.
 * If the acting combatant is among them the turn passes on as Next would: to
 * the first one after them who stays, or round to the top of the order in a
 * new round. With nobody left the fight is over: an active round with no
 * combatants can be neither advanced nor ended, since the tracker draws
 * those controls beside a combatant and the server refuses Next and Start on
 * an empty order. The tracker's Remove and a deleted token both go through
 * this.
 */
export function withoutCombatants(state: CombatState, gone: (entry: CombatantEntry) => boolean): CombatState | null {
  let kept = state.combatants.filter((c) => !gone(c));
  if (kept.length === state.combatants.length) return null;
  if (kept.length === 0) return defaultState();
  let { currentTokenId, round } = state;
  const currentIndex = state.combatants.findIndex((c) => c.tokenId === currentTokenId);
  if (currentIndex !== -1 && gone(state.combatants[currentIndex])) {
    const after = state.combatants.slice(currentIndex + 1).find((c) => !gone(c));
    if (after) {
      currentTokenId = after.tokenId;
    } else {
      if (state.active) {
        round += 1;
        // The first round is over: whoever stands at a second turn goes back.
        kept = kept.map((c) => (c.secondTurn ? { ...c, secondTurn: { ...c.secondTurn } } : c));
        for (const c of [...kept]) kept = toFirstTurn(kept, c.tokenId);
      }
      currentTokenId = kept[0].tokenId;
    }
    const next = startTurn({ ...withoutLairsOf(state, kept), combatants: kept, currentTokenId, round });
    // The round ended with its count 20 still to come (everyone at 20 or higher): it has passed now, unheld (services/lairTurn.ts tellCountPassed).
    if (round > state.round && (state.lairRound ?? 0) < state.round) next.lairRound = state.round;
    return next;
  }
  return { ...withoutLairsOf(state, kept), combatants: kept, currentTokenId, round };
}

/** The state without the lairs of those not in `kept`; with none left a stop held for them is over. */
function withoutLairsOf(state: CombatState, kept: CombatantEntry[]): CombatState {
  if (!state.lairs) return state;
  const { lairs, lairStop, ...rest } = state;
  const left = Object.entries(lairs).filter(([tokenId]) => kept.some((c) => c.tokenId === tokenId));
  return left.length === 0 ? rest : { ...rest, lairs: Object.fromEntries(left), ...(lairStop && { lairStop }) };
}

/**
 * A sorted copy: descending initiative, the unrolled last. Ties keep the order
 * the combatants were added in (the sort is stable). A tie broken by name
 * would tell a player where an obscured combatant's real name falls in the
 * alphabet; the order of adding says nothing. One that `follows` a character in the order stands right behind it, with its number.
 */
export function sortCombatants(combatants: CombatantEntry[]): CombatantEntry[] {
  const leader = (c: CombatantEntry) => (c.follows ? combatants.find((o) => o.characterId === c.follows && o.tokenId !== c.tokenId) : undefined);
  const sorted = combatants.filter((c) => !leader(c)).sort((a, b) => {
    if (a.initiative === null) return b.initiative === null ? 0 : 1;
    if (b.initiative === null) return -1;
    return b.initiative - a.initiative;
  });
  return sorted.flatMap((c) => [c, ...combatants.filter((o) => leader(o) === c).map((o) => ({ ...o, initiative: c.initiative }))]);
}

/** The fields of a map token a combatant is read from. */
export interface CombatantSource {
  id: string;
  name: string;
  imageUrl: string;
  hp?: { current: number; max: number; temp: number } | null;
  type?: 'player' | 'npc' | 'object';
  disposition?: 'friendly' | 'neutral' | 'hostile' | null;
  characterId?: string | null;
  down?: boolean;
  /** Its form's name, where this recipient may know it. */
  form?: string;
  /** Who controls it: their readied trigger is sent to them (projectCombatState). */
  controlledBy?: string | null;
  position?: { x: number; y: number };
}

/**
 * The state as one recipient may see it. Entries follow their tokens: a
 * player is given only the combatants the role filter keeps for them, with
 * the name, picture, hit points and character exactly as that token is sent
 * to them (the filter has already dropped hidden and off-plane tokens, the
 * hit points they may not know, and an obscured token's identity). The lighting rule is not applied here: the
 * order is public once the GM adds a token to it, so a combatant out of a
 * player's sight on a lit or fogged map is still listed, and hiding the
 * token is what keeps it out. The GM gets every combatant with the token as
 * it is now, and the copy taken when it joined if the token is gone. The
 * stored state is not changed.
 */
export function projectCombatState(
  state: CombatState,
  tokens: ReadonlyMap<string, CombatantSource>,
  isGM: boolean,
  /** deathSaveRolledNow for the campaign. */
  deathSaveRolled = false,
  /** The player the copy is for: a readied trigger and the movement budget go to the GM and the token's controller alone. */
  viewerId?: string,
  /** Each combatant's movement budget (services/movement.ts budgetsOf). */
  budgets?: ReadonlyMap<string, Pick<TurnEconomy, 'budgetFt' | 'walkFt' | 'strides' | 'free' | 'rises' | 'nimble'>>,
  /** deathSavesOwedNow, those of them this recipient is told (the GM all, a player their own characters'). */
  deathSavesOwed: readonly string[] = []
): CombatState {
  const combatants: CombatantEntry[] = [];
  for (const entry of state.combatants) {
    const token = tokens.get(entry.tokenId);
    const told = () => toldEconomy(economyOf(entry), { all: isGM, acting: state.active && state.currentTokenId === entry.tokenId, at: token?.position });
    if (!token) {
      if (isGM) combatants.push({ ...entry, economy: told() });
      continue;
    }
    const { secondTurn: _secondTurn, follows: _follows, ...sent } = entry;
    combatants.push({
      ...(isGM ? entry : sent),
      name: token.name,
      imageUrl: token.imageUrl || '',
      hp: token.hp ?? null,
      type: token.type ?? 'npc',
      disposition: token.disposition ?? null,
      characterId: token.characterId ?? null,
      economy: isGM || playsToken(viewerId, token)
        ? { ...told(), ...budgets?.get(entry.tokenId) }
        : withoutTrigger(economyOf(entry)),
      // As the token is sent to this recipient, so a masked one never carries it.
      ...(token.down === true && { down: true }),
      ...(token.form && { form: token.form }),
    });
  }
  const currentTokenId = combatants.some((c) => c.tokenId === state.currentTokenId) ? state.currentTokenId : null;
  return {
    active: state.active, round: state.round, currentTokenId, combatants,
    ...(deathSaveRolled && currentTokenId && { deathSaveRolled: true }),
    ...(state.active && deathSavesOwed.length > 0 && { deathSavesOwed: [...deathSavesOwed] }),
    ...(state.active && state.turnId && { turnId: isGM ? turnIdNow(state) : toldTurnId(state, state.turnId, (tokenId) => tokens.has(tokenId)) }),
    ...(isGM && state.lairs && { lairs: state.lairs }),
    ...(isGM && state.active && state.lairStop && { lairStop: { ...state.lairStop, ...(state.turnId && { ofTurn: state.turnId }) } }),
  };
}
