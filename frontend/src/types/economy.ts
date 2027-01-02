// Added for Mistwarden on 2026-12-14 (C-p07).
/**
 * The turn economy, standard actions, Grapple and Shove contests and reaction
 * cards, as the server sends and takes them (backend services/turnEconomy.ts,
 * services/reactions.ts, validators/economy.ts).
 */

import type { TypedRoll } from '.';
import type { D20Ruling } from './tableCards';
import type { FreeGround, MoveMode } from '@/utils/movementCost';
import type { WeaponMatch } from '@/utils/rules/effects/bonusAttacks';
import type { DamageType } from '@/utils/rules/effects/model';

/**
 * What a combatant has spent since its turn began: `initiative.state`
 * combatants[].economy. `action`, `bonus` and `reaction` are true once spent;
 * `movementFt` is the feet moved this turn, counted while the campaign's
 * movement rule is on. All are cleared at the combatant's own turn start.
 */
/** A spell its caster holds until it goes off (backend services/heldSpells.ts); no slot for a cantrip or a ritual. */
export interface HeldSpell { id?: string; name: string; slotLevel: number | null; /** A long casting begun as the ritual. */ ritual?: true }

export interface TurnEconomy {
  action: boolean;
  bonus: boolean;
  reaction: boolean;
  movementFt: number;
  /** The creatures a won overrun lets it move through this turn, by token id; the DM and the token's player see it. */
  passes?: string[];
  /** It got on or off a mount this turn, for the DM and the token's player: the feet that took. Taken back with `undo: { ride: true }` while it stands where that left it. */
  rode?: { feet: number; to: { x: number; y: number } };
  /**
   * The feet it may move this turn, its speed with Dash, as the server holds it to them; null for an unknown speed.
   * Sent in a running fight to the DM and the token's player alone, and only while the movement rule is on.
   */
  budgetFt?: number | null;
  /** The walking speed, sent beside `budgetFt` to the same readers: half of it is what standing up costs (utils/movementCost.ts standUpSpeedFt). */
  walkFt?: number | null;
  /** Sent as `budgetFt` is: nonmagical difficult terrain costs it no extra movement (Land's Stride); `all`: no difficult terrain does, this turn. */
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
  /** Ready taken: the trigger the reaction waits for, until the DM fires it or the next turn starts. */
  readied?: {
    trigger: string;
    /** The spell cast with Ready, held by concentration. */
    spell?: HeldSpell;
    /** The reaction was taken: the spell can be cast now, without a slot. */
    released?: true;
  };
  /** A spell with a casting time of a minute or more under way: the turns whose action it takes, and how many it has had. */
  casting?: { spell: HeldSpell; rounds: number; done: number; at: number };
  /** The kind of move chosen: climbing or swimming without that speed costs 1 extra a foot (utils/movementCost.ts). Absent: not chosen. */
  moving?: MoveMode;
  /** This turn's weapon changes that were free (`economy.equip`); the GM and the token's player see it. Absent for none; cleared with the turn. */
  weaponChanges?: number;
  /** Each Dash and Disengage taken this turn, in order (`economy.set` `undo` takes the last back); the GM and the token's player see it. */
  taken?: TakenMove[];
  /** The Attack action under way: the weapon attacks still to make ("1 attack") and how many it gave; null where a stat block's Multiattack does not say. `second`: Action Surge's; `multi`: a Multiattack's, which a grapple or shove is no part of. The GM and the token's player see this and the four below. */
  attacks?: { left: number | null; of: number | null; second?: true; multi?: true };
  /** The attacks still to make with this turn's bonus action, where it gives more than one (Flurry of Blows). */
  bonusAttacks?: { left: number; of: number };
  /** This turn's Flurry of Blows strikes, by combat event id (backend websocket/initiativeState.ts). */
  flurry?: string[];
  /** The extra action of Haste is used this turn. */
  hasteUsed?: true;
  /** Action Surge used this turn. */
  surged?: true;
  /** Each attack and cast counted this turn, in order: `economy.set` `undo: { event: id }` gives back what one took. `rays`: how many of a cast's rays are still to roll. */
  counted?: CountedAct[];
  /** The bonus action attacks, shoves and grapples that something done this turn has opened, while the bonus action is there; absent for none. The GM and the token's player see it. */
  open?: OpenBonus[];
}

/**
 * One of them, by the `feature` it comes from. An attack is asked for with `bonus: 'unlocked'` and `feature`, a shove or grapple with
 * `contest.start` `slot: 'bonus'` and `feature`. `with`: the weapon it is made with (absent: any melee weapon attack), `dice`: its damage
 * dice in place of the weapon's, `damage` and `push`: what a straight walk adds now; the server puts all three in itself. `hidden`: the
 * DM alone is told, since it came of a creature its player is not sent.
 */
export interface OpenBonus {
  feature: string;
  do: 'attack' | 'shove' | 'grapple';
  with?: WeaponMatch[];
  dice?: { count: number; sides: number };
  type?: DamageType;
  damage?: number;
  push?: 10;
  hidden?: true;
}

/** One attack or cast counted on the turn, by its combat event's id. `took` absent: nothing was left to take. */
export interface CountedAct {
  id: string;
  took?: 'attack' | 'action' | 'bonus' | 'haste' | 'reaction';
  second?: true;
  attack?: true;
  contest?: true;
  light?: true;
  monk?: true;
  spell?: 'bonus' | 'cantrip' | 'other';
  group?: string;
  rays?: number;
  /** One of the attacks of Whirlwind Attack or Volley: the feature, and the token attacked. */
  sweep?: { feature: string; target: string };
  frenzy?: string;
  /** The feature that opened this bonus action attack, shove or grapple; to the DM alone. */
  unlocked?: string;
  /** The feature that gave this attack beyond the action's, and the one it gave up its advantage for. */
  extra?: string;
  forgo?: string;
}

/**
 * What a `combat.request` may say of the turn it takes, beside what it asks to roll (backend validators/combatEvent.ts).
 * `requestId`: sent again with the same one, the first answer stands and nothing counts twice. `spend` false keeps the slot
 * in suggest mode. `castFrom`: a cast that asks for no prepared spell. `bonus` and `haste` go with a weapon attack: which
 * bonus attack it is (an off-hand row is known by its name), and that Haste's extra action pays for it.
 */
export interface CombatTurnFields {
  requestId?: string;
  spend?: boolean;
  castFrom?: 'ritual' | 'item' | 'scroll' | 'feature';
  /** Cast though a material component is missing: the answer to a refusal that carries `anyway` (the DM's always, a player's where the campaign suggests). */
  anyway?: true;
  /** Cast though a target is past the spell's range: the answer to a refusal that carries `range`. */
  beyondRange?: true;
  /** No new cast: it goes on with a spell that runs on the caster (Spiritual Weapon's attack on a later turn). `slot` is what that takes, for a spell the server does not know. */
  goesOn?: { slot?: 'action' | 'bonus' };
  bonus?: 'offHand' | 'martialArts' | 'flurry' | 'frenzy' | 'feature' | 'unlocked';
  /** With `bonus: 'unlocked'`: the feature that opened it (`economy.open`). On a save it is the request's own: the feature that asks for it. */
  feature?: string | { index: number; name: string };
  haste?: true;
}

/** One Dash or Disengage: taken as a bonus action, whether it marked its slot, whether it cost ki, and for a Disengage the feet moved and the square stood on when it was taken. */
export interface TakenMove { action: 'dash' | 'disengage' | 'dodge'; bonus?: true; spent?: true; ki?: true; movementFt?: number; at?: { x: number; y: number } }

/** The standard actions `economy.use` takes. Grapple and Shove are contests (`contest.start`). */
export type StandardAction = 'dash' | 'disengage' | 'dodge' | 'help' | 'hide' | 'ready' | 'search' | 'useObject';

/**
 * `economy.use`. `slot: 'bonus'` spends the bonus action (Cunning Action).
 * In `standardActions: 'suggest'` the card asks first and sends `spend: false`
 * when the player keeps the slot; `auto` always spends, `manual` never does.
 * Ready needs `trigger`.
 */
export interface EconomyUseRequest {
  tokenId: string;
  /** `actionSurge`: the action free again, once a turn. `standUp`: no action; half the walking speed from the movement, and prone comes off (backend services/turnEconomy.ts). `sleightOfHand`, `thievesTools`: with `slot: 'bonus'` alone, for who has Fast Hands; the check is rolled as any. */
  action: StandardAction | 'mark' | 'standUp' | 'actionSurge' | 'sleightOfHand' | 'thievesTools' | 'castLong' | 'castOn';
  slot?: 'action' | 'bonus';
  spend?: boolean;
  trigger?: string;
  /** It cost 1 ki (Step of the Wind): kept on the record so taking it back returns it. */
  ki?: true;
  /** Whom `mark` marks, or whom Help is against or on. */
  targetTokenId?: string;
  /** With `help`: advantage on an attack against the target, for the ally; or on the target's next ability check, out of a fight too. */
  help?: 'attack' | 'check';
  allyTokenId?: string;
  /** Ready with a spell, or the spell whose casting of a minute or more begins (`castLong`; `castOn` goes on with it). */
  spell?: { id?: string; name: string; slotLevel?: number };
  /** The concentration held now may end. */
  endsConcentration?: true;
  ritual?: true;
  /** With Search: the Perception total thrown with real dice, where `standardActions` is auto. */
  typed?: TypedRoll;
}

/** `economy.set`: the economy by hand; `readied: null` drops a readied action, `casting: null` breaks a long casting off. */
export interface EconomySetRequest {
  tokenId: string;
  patch: Partial<Pick<TurnEconomy, 'action' | 'bonus' | 'reaction' | 'movementFt' | 'dashed' | 'disengaged'>> & {
    /** 0 to 20: the free weapon changes made this turn. */
    weaponChanges?: number;
    readied?: null;
    casting?: null;
    /** null: no kind chosen. */
    moving?: MoveMode | null;
    /** DM only: the combatant is surprised (no move, action or reaction on its first turn). */
    surprised?: boolean;
    /** Take the last Dash, Disengage or Dodge back and free the slot it marked; `of` is how many there are, so it happens once. */
    undo?: { action: TakenMove['action']; of: number; slot?: 'bonus' } | { event: string } | { ride: true };
  };
}

/** `ki`: the move an `undo` took back had cost ki, so it goes back to the sheet. */
export type EconomyAck = { ok: true; economy: TurnEconomy; ki?: true; warning?: string; /** Action Surge's answer: false where nothing was spent (the action not used yet, the surge used), so its use stays on the sheet. */ spent?: boolean; /** What Search rolled, where the table rolls it. */ search?: { total: number; rollId: string } }
  /** Help with a check while no fight runs: whom it helps, and no turn to show. */
  | { ok: true; helped: string; warning?: string; economy?: undefined; ki?: undefined; spent?: undefined; search?: undefined }
  | { ok: false; error: string };

/**
 * `economy.equip`: a change of equipment, charged as the campaign's rules say
 * (`rules.equipCost*`, utils/rules/equipCosts.ts). The client sends no cost:
 * the server reads the campaign. `spend: false` keeps the slot in suggest mode.
 */
export interface EconomyEquipRequest {
  tokenId: string;
  change: 'weapon' | 'shield' | 'worn' | 'armor';
  spend?: boolean;
}

/**
 * The answer: `cost` is what the change cost (`free` is one of the turn's free weapon changes); `spent` is true only
 * when an action or bonus action was marked. A spent slot, a surprised creature or another creature's turn is not
 * refused: `ok: true`, `spent: false` and a `warning`. Refused only for a stranger's token or a creature not in the fight.
 */
export type EconomyEquipAck =
  | { ok: true; economy: TurnEconomy; cost: 'none' | 'free' | 'bonus' | 'action'; spent: boolean; warning?: string }
  | { ok: false; error: string };

/** `attack`: the attack roll of a disarm. */
export type ContestSkill = 'athletics' | 'acrobatics' | 'attack';
export type ContestKind = 'grapple' | 'shove' | 'disarm' | 'overrun' | 'climb';
export interface ContestSide { tokenId: string; name: string; skill: ContestSkill | null; total: number | null; /** As sent to who rolls this side. */ d20?: Partial<Record<ContestSkill, D20Ruling>> }

/** A Grapple, Shove or optional contest, as `contest.state` sends it to the DM and the players of both tokens. */
export interface Contest {
  id: string;
  kind: ContestKind;
  /** A shove's choice: knock prone, push 5 feet, or 5 feet to the side. */
  shove: 'prone' | 'push' | 'aside' | null;
  mapId: string;
  attacker: ContestSide;
  target: ContestSide;
  /** Set once both have rolled; the contest is then over. */
  result: null | {
    winner: 'attacker' | 'target';
    /** The Grappled or Prone effect: in force, held for the DM, or to be set by hand (also a push). */
    effect: 'applied' | 'pending' | 'byHand' | null;
    text: string;
  };
}

/** `contest.start`. `shove` defaults to prone. */
export interface ContestStartRequest {
  tokenId: string;
  targetTokenId: string;
  mapId: string;
  kind: ContestKind;
  shove?: 'prone' | 'push' | 'aside';
  spend?: boolean;
  /** As the bonus action that `economy.open` offers, by the feature it names. */
  slot?: 'bonus';
  feature?: string;
}

/** `contest.roll`: which skills a side may roll goes by the kind (utils/turnActions.ts contestSkills); `expression` as for dice.roll ("1d20+5"). */
export interface ContestRollRequest {
  contestId: string;
  side: 'attacker' | 'target';
  skill: ContestSkill;
  expression?: string;
  /** Rolled with real dice (the sheet's switch), in place of `expression`. */
  typed?: TypedRoll;
}

export type ContestAck = { ok: true; contest: Contest } | { ok: false; error: string };

/** A reaction card, `reaction.offer`: to the DM and the player of the reacting token. */
export interface ReactionOffer {
  id: string;
  /** `event`: a combat event's reaction window (an attack hits the reactor); `options` lists what it can take. */
  kind: 'opportunityAttack' | 'ready' | 'event';
  reactorTokenId: string;
  mapId: string;
  reactorName: string;
  /** The creature leaving reach; null for a readied action. */
  triggerTokenId: string | null;
  triggerName: string | null;
  /** What it asks about, where that is no reaction (a feature just used): the card's title. */
  title?: string;
  /** One line for the card. */
  text: string;
  /** The automation mode it was offered in: `auto` opens the card at once, `suggest` waits to be tapped. */
  mode: 'auto' | 'suggest' | 'manual';
  /** When it counts as Skip (ms since the epoch), or null for no limit. */
  expiresAt: number | null;
  /** An event card's: the combat event it answers, and the reactions the creature can take (`reaction.resolve` names one as `option`, a spell's slot as `slotLevel`). */
  eventId?: string;
  options?: Array<{ key: string; name: string; slotLevels?: number[]; weapons?: string[]; /** A failed save whose total was typed is rolled again: the answer carries the new total. */ typed?: true; /** The dice it rolls, which its player may throw instead (`typed` in the answer, with the number that goes with them). */ dice?: string }>;
  /** Using it costs no reaction: what a feature or an item does at a moment of its holder's. */
  free?: true;
}

/** `reaction.resolved`: the card closed. */
export interface ReactionResolved { id: string; choice: 'use' | 'skip'; by: 'player' | 'dm' | 'timeout' }

export type ReadyFireAck = { ok: true; offer: ReactionOffer } | { ok: false; error: string };
