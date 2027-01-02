// Added for Mistwarden on 2026-12-18. Duplicated directory: see model.ts.
/**
 * The combat event: one entry of a fight's log (an attack, a save, a cast,
 * damage, healing, an effect put on), with who made it, against whom, what
 * each target's outcome was, the damage each took after its defenses and what
 * followed from it. Types only here.
 *
 * Three shapes, because three parties hold it:
 * - `CombatRequest`, what a client asks for: who acts on whom, with which roll
 *   and spell. It carries no Armor Class, no outcome, no round and no turn:
 *   the server reads those itself. Checked by validators/combatEvent.ts.
 * - `CombatEvent`, the event as the server resolved and stored it: hit or
 *   miss, save outcome and the damage applied are worked out on the server,
 *   never in a browser, so no player's browser ever needs a target's Armor
 *   Class, save DC or defenses to decide anything.
 * - `CombatEventSent`, the event as one viewer is sent it: the numbers that
 *   viewer may not know are left out (see the fields marked "withheld").
 *
 * Creatures are named by their token: a creature without a sheet has its
 * Armor Class only in its token's stat block. `characterId` is there where
 * the token has a sheet. Hit points are never part of an event.
 *
 * Phase 2 (2026-12-18): the server resolves requests (services/combatEvents.ts),
 * stores events (the CombatEvent table) and sends each viewer its copy
 * (projectCombatEvent). A save asked of a player's creature waits for them:
 * the target is `pending` until they roll it, enter a d20 rolled at the table,
 * or let it fail (`CombatSaveAnswer`), or the GM resolves the event at once.
 *
 * Hit, then damage (2026-12-22): an attack asked for with `stopAfterHit` stops on a hit with `awaitsDamage`, before its
 * damage is rolled, until the actor's controller or a GM answers with what is added to it (`CombatDamageAnswer`).
 */

import type { BonusAttackBy } from './bonusAttacks';
import type { ThrownFlask } from '../gearRules';
import type { Metamagic } from './castingOptions';
import type { DamageRollPart } from './damageParts';
import type { LastingEnd } from './lasting';
import type { RollTerm } from './rollTerms';
import type { AbilityKey, DamageType, Effect, EffectCondition } from './model';
import type { DefenseLevel, HitPart, HitTraits, PartDefense } from './res';

/**
 * The word the log names an entry by. A spell that asks for a save or makes an attack is `cast`; `against` says which. A cast with neither
 * is `heal` (it gives hit points back), `effect` (it leaves its effect) or `cast` (nothing the server does), by its request; `against` is null.
 */
export const COMBAT_EVENT_KINDS = ['attack', 'save', 'check', 'damage', 'heal', 'effect', 'cast'] as const;
export type CombatEventKind = (typeof COMBAT_EVENT_KINDS)[number];

/** A creature in a fight, by its token on its map; `characterId` where the token has a sheet. */
export interface CombatCreatureRef {
  tokenId: string;
  mapId: string;
  characterId?: string;
}

/** A creature as the event names it: the name it goes under in front of the table (tokenPublicName), and for GMs its own (`realName`, withheld from everyone else). */
export interface CombatCreature extends CombatCreatureRef {
  name: string;
  realName?: string;
}

/**
 * What the roll is compared with. An attack's Armor Class is each target's
 * own (`CombatTarget.ac`, cover included); a DC is one for the whole event.
 * `abilities`: a save the target may make with any of these (`ability` among
 * them, the one named first); each target's pick is `CombatTarget.ability`.
 */
export type CombatAgainst = { kind: 'ac' } | { kind: 'dc'; dc: number; ability: AbilityKey; abilities?: AbilityKey[] };

export const COMBAT_OUTCOMES = ['hit', 'miss', 'success', 'fail'] as const;
export type CombatOutcome = (typeof COMBAT_OUTCOMES)[number];

/**
 * Dice an effect on the attacker adds to its attack roll (Bless), or takes off it (Bane, a dice `-1d4` and a `total` below 0): a part
 * of the roll's total. The server adds them from the attacker's effects, whatever the request's expression says of them.
 */
export interface CombatRollDice {
  /** The effect's name. Absent for a viewer who may not know of it: the die itself stands in the roll they are sent. */
  name?: string;
  /** Its dice (`1d4`, `-1d4`), or a number that is none (`10`). */
  dice: string;
  total: number;
  /** GMs only: whose the name is to know. `table`: who is sent the attacker; `sheet`: who reads its sheet whole; `dm`: the GMs. */
  from?: 'table' | 'sheet' | 'dm';
}

/** A d20 roll of the event: the stored roll (`DiceRoll`), its total and its kept natural d20 (`face`, null where it had none). */
export interface CombatRoll {
  rollId: string | null;
  total: number;
  face: number | null;
  /** An attack made with advantage or disadvantage (2d20 keeping one): the log's mode arrow; absent for a plain roll and on events stored before. */
  mode?: 'advantage' | 'disadvantage';
  /** The roll was stored as secret (the GM's own list hides it). Sent to GMs only, never to a player. */
  secret?: true;
  /** An attack's: what effects on the attacker added, each its own part of `total`; absent for none. */
  dice?: CombatRollDice[];
}

/** The damage rolled, by type (rules/effects/damageParts.ts damageByType; one part of type null where the roll had no types). Public: the dice are on the table. */
export interface CombatDamageRolled {
  rollId: string | null;
  parts: HitPart[];
  total: number;
  /** What it was made with, for the defenses (a magical, silvered or adamantine weapon; a spell is magical). */
  traits?: HitTraits;
}

/**
 * What a target took. `half` and the defenses can combine (a passed save
 * against a resisted type). The defenses are res.ts's, `both` where a
 * resistance and a vulnerability met.
 */
export interface CombatDamageTaken {
  /** The hit point change, after the half and the defenses (temporary hit points go first). Withheld where the viewer may see neither the target's hit points nor its defenses. */
  amount: number;
  /** GMs only: `amount` as who reads the target's hit points is told it, where it took hit points a maximum hidden from them gave. */
  told?: number;
  /** GMs only: what a ward (Arcane Ward) took of `amount`, before any hit points. */
  warded?: number;
  /** The server changed the hit points (`automation.effects` auto), or proposed the change to the GM. */
  applied: boolean;
  /** Server only, until it is applied: how many of its darts have struck, and what they took. */
  struck?: { darts: number; amount: number; told: number; warded: number };
  /** Halved by a passed save. Never withheld: it follows from the outcome, which is shown. */
  half?: true;
  /** Each defense that changed it, once. Withheld unless the campaign's `playersSeeDefenses` is on and no GM-only effect is among their sources. */
  defenses: Array<DefenseLevel | 'both'>;
  /** GMs only: per type, with the effects and features behind it (res.ts hitAfterDefenses). */
  parts?: PartDefense[];
  /** GMs only: the stat block's defense text the rules could not read. */
  unread?: string[];
  /** GMs only: a GM-only effect is among the defenses' sources, so they are told to nobody else. */
  secret?: true;
}

/** The healing rolled, once for every target. Public, as the damage is: the dice are on the table. */
export interface CombatHealRolled {
  rollId: string | null;
  total: number;
}

/**
 * Hit points given back: the healing rolled until it is `applied`, then what the target gained (its maximum caps it).
 * `amount` withheld as `CombatDamageTaken.amount` is (a capped heal tells the hit points).
 */
export interface CombatHealTaken {
  amount: number;
  applied: boolean;
  /** GMs only: the amount a player reads, where an effect hidden from the players raised the maximum it was healed to. */
  told?: number;
  /** GMs only: the server gives it none, for most healing has no effect on such a creature; the GM's to give by hand. */
  withheld?: 'undead' | 'construct';
}

/**
 * What followed for a target: put on by the server (`applied`) or waiting for
 * the GM (`proposed`, the effects automation's suggest). `effectId` is the
 * ActiveEffect row it put on or holds pending. `hidden`: it comes from a
 * GM-only effect row or a DM-only condition, so only GMs are sent it. A client
 * meeting a kind it does not know shows nothing for it (later packages add
 * kinds). This list is also the list of consequence symbols.
 * - `down`: a character dropped to 0 hit points (unconscious, dying).
 * - `killed`: a creature without a sheet dropped to 0 hit points (services/featureKill.ts counts it a kill).
 * - `concentrationBroken`: the target lost concentration on `spell` (a failed concentration save, or incapacitated).
 */
export type CombatConsequence = (
  | { kind: 'condition'; condition: EffectCondition }
  | { kind: 'effect'; name: string }
  | { kind: 'moved'; feet: number }
  | { kind: 'transformed'; into: string }
  | { kind: 'banished' }
  | { kind: 'down' }
  | { kind: 'killed' }
  | { kind: 'concentrationBroken'; spell: string }
) & { status: 'applied' | 'proposed'; effectId?: string; hidden?: true; /** GMs only: it comes from this one of the target's `followUps` (its place in the list), not from the event's spell. */ followUp?: number };

export const COMBAT_CONSEQUENCE_KINDS = ['condition', 'effect', 'moved', 'transformed', 'banished', 'down', 'killed', 'concentrationBroken'] as const;

/**
 * A reaction that changed the event after its roll, within the reaction
 * window (services/reactions.ts). `ac`: the target's Armor Class after it
 * (a +5 to AC spell turns a hit into a miss; withheld as `CombatTarget.ac` is).
 * `damage`: what it does to this target's damage (a feature that halves an
 * attack's damage, or takes a number of points off it: `less`, `reduced` of them;
 * `types`: only what it has of these).
 * `disadvantage`: the attack against this target was rolled with it. `cancels`:
 * on the event, the reaction stops the whole event (a spell that counters a
 * cast); `failed`, it was tried and did not. The event is re-sent with the same id.
 */
export interface CombatReaction {
  name: string;
  by: CombatCreature;
  ac?: number;
  damage?: 'half' | 'less' | 'none';
  /** GMs only: the points `less` took off, before the target's defenses. */
  reduced?: number;
  types?: DamageType[];
  /** GMs only: `by` takes this in the target's place once the target's own damage lands; `whole`, as it is, else by its own defenses. */
  instead?: { parts: Array<{ amount: number; type: DamageType | null }>; whole?: true };
  /** GMs only: once the hit lands, its attacker takes what this `less` took off, by the feature `with`. */
  back?: { type: DamageType; with: string };
  disadvantage?: true;
  /** One more d20 was rolled for the attack: which of the two counts. */
  d20?: 'higher' | 'lower';
  cancels?: true;
  /** GMs only: it made the critical hit a normal one, which holds whoever is hit in the end. */
  normal?: true;
  failed?: true;
  /** The reaction's own roll. Withheld where the reactor's rolls are not the viewer's to read. */
  rollId?: string;
  /** GMs only: a stat block's own (Parry), told to no player. */
  hidden?: true;
}

/**
 * What came of a follow-up: `takes`, the creature takes what it gives (its conditions stand among the `consequences`, its
 * damage in the event's); `saved`; `immune`, to every condition it gives; `notFor`, the text leaves such a creature out;
 * `byHand`, the server ran none of it (`automation.effects` manual, or what it does is not the server's to run).
 */
export const FOLLOW_UP_RESULTS = ['takes', 'saved', 'immune', 'notFor', 'byHand'] as const;

/** A lasting change a follow-up gives a character (lasting.ts): the hit point maximum lowered by the damage it took (of one type), a score by what was rolled, or a curse. */
export type FollowUpLasting = { ends: LastingEnd } & (
  | { kind: 'hpMax'; damage?: DamageType }
  | { kind: 'score'; ability: AbilityKey; reduceBy: number; diesAtZero?: true }
  | { kind: 'curse'; name: string; daily?: string }
);

/**
 * GMs only: what a hit or a failed save causes besides the attack (services/hitFollowUps.ts), from the stat block entry the
 * creature acts with (`action`) or a feature, item or effect of its sheet (`feature`). `does` is it in words, `notes` what is
 * left to the DM. `effect` is what applying the event puts on the creature (rules/effects/model.ts Effect, read back through
 * readEffects), on the turns of `clock`.
 */
export interface CombatFollowUp {
  /** It reaches one more creature within this many feet of its target, and whether that one's turn has come (`spread`). */
  second?: number;
  spread?: true;
  name: string;
  from: 'action' | 'feature';
  result: (typeof FOLLOW_UP_RESULTS)[number];
  does: string;
  notes?: string[];
  save?: { ability: AbilityKey; dc: number; roll?: CombatRoll };
  /** What it dealt before the creature's defenses, after its save; in the event's `damage` too. */
  damage?: { rollId: string | null; parts: HitPart[] };
  effect?: unknown;
  clock?: 'source' | 'target';
  /** Its effect is a mark the creature does not notice, on one creature at a time (model.ts Trigger `mark`). */
  mark?: true;
  /** It comes from an effect only the GMs may know of: a player reads the event's damage as one number (combatEventView.ts). */
  hidden?: true;
  /** Feet it is pushed straight away from the attacker as the event is applied. */
  push?: number;
  /** The push goes toward the attacker instead: it is pulled. */
  pull?: true;
  /** What applying the event keeps on the character's sheet until a rest or a spell ends it. */
  lasting?: FollowUpLasting;
  /** Hit points the attacker gets as the event is applied, `temp`orary ones or healing. `dealt`: what the hit dealt, whole or half, of `type` alone where given; `amount` is 0 until the damage is applied. */
  gains?: { amount: number; temp?: true; dealt?: 'all' | 'half'; type?: DamageType };
  /** They are given. */
  gained?: true;
}

/** One target of the event and what happened to it. */
export interface CombatTarget {
  creature: CombatCreature;
  /** An attack's Armor Class, cover included; null where the target has none the server can read (the GM decides). Withheld (see CombatEventSent). */
  ac?: number | null;
  /** Cover from the attacker or the area's origin (rules/optionalRules.ts): its label and what it added to the AC or the Dexterity save. */
  cover?: { label: string; amount: number };
  /** The target's own roll: its save or check. An attack's roll is the event's. */
  roll?: CombatRoll;
  /** A save with a choice of ability (`against.abilities`): the one it was made with. Sent where its roll is. */
  ability?: AbilityKey;
  /** Null where the server could not decide (no AC, no save bonus): the GM's call. Absent for an entry with no roll against a number (damage, heal, effect). */
  outcome?: CombatOutcome | null;
  /** On an attack: a natural 20 or the attacker's crit range, or a hit the target's state makes critical (paralyzed or unconscious, within 5 feet); a natural 1 on a miss. */
  critical?: true;
  damage?: CombatDamageTaken;
  heal?: CombatHealTaken;
  consequences?: CombatConsequence[];
  /** Reactions that changed this target's result (its AC, its damage). */
  reactions?: CombatReaction[];
  /**
   * A save asked for and not rolled yet: its controller has the prompt (`combat.save.prompt`) and answers it
   * (CombatSaveAnswer), or the GM resolves the event. No `outcome` while it waits (`outcome: null` is the GM's call).
   */
  pending?: true;
  /** GMs only, while it waits: the reaction whose attack on the actor, where it hits, makes the save (model.ts `saveAsked`). */
  counter?: string;
  /** GMs only: the server added this target from the request's area; the caster did not name it. */
  added?: true;
  /** The casting option that made it pass its save without a roll (castingOptions.ts): Careful Spell, or Sculpt Spells (no damage on it either). */
  passedBy?: string;
  /** What gives its save against this cast disadvantage (Heightened Spell). */
  disadvantage?: string;
  /**
   * What decided its outcome without the dice: the conditions that fail its save, or make the hit on it critical. Absent where
   * none did, and on entries stored before it. NOT_CONFIRMED alone, for the GMs, where the request asked for a critical hit the
   * server found no reason for: `critical` is absent then.
   */
  automatic?: CombatAutomatic[];
  /**
   * GMs only: the stat block traits (utils/rules/creatureTraits.ts) the server counted for this target: the attacker's in
   * the roll against it (Pack Tactics), its own in its save (Magic Resistance) or at 0 hit points (Undead Fortitude; a character's
   * Relentless Endurance), and what else gave the roll disadvantage (HEAVY_FOR_SMALL).
   */
  byTraits?: string[];
  /**
   * GMs only: a feature's or a spell's save does not ask this creature, and why (SAVE_LEFT_OUT). It reads as a success without a roll, and to
   * everyone else as any other success (combatEventView.ts): that it was left out would tell what it is.
   */
  leftOut?: (typeof SAVE_LEFT_OUT)[number];
  /**
   * How many darts of a spell that hits by itself (Magic Missile) struck it, or would have where Shield stopped them (`outcome` `miss`): its
   * damage is the event's once for each, every dart against its defenses on its own. Withheld where the actor is masked, as the spell is.
   */
  darts?: number;
  /** GMs only: the hit on it was made to knock out (`knockOut` of the request), which a character's hit points read as the damage lands. */
  knockOut?: true;
  /** GMs only: its stat block traits that give its save advantage, which was not rolled: the d20 was made at the table, one die entered. */
  traitsNotRolled?: string[];
  /** GMs only: the id of the effect of oil on it that this event's fire sets alight, its damage counted in `damage`; over once that is dealt. */
  oil?: string;
  /** GMs only: the ids of the marks on it that double this hit (model.ts `nextHitDoubled`), counted in `damage`; over once that is dealt. */
  marks?: string[];
  /** GMs only: what the hit or the failed save causes besides (CombatFollowUp). */
  followUps?: CombatFollowUp[];
  /** The DM took back what the event did to it (`combat.undo`). To others only where they are sent something it did. */
  takenBack?: true;
  /** GMs only, beside `takenBack`: what somebody else changed since, which therefore stands as it is, until the DM takes it back too. */
  leftAsIs?: CombatLeftAsIs[];
  /** GMs only: what an undo, or putting it on again, leaves to them, a line each. */
  ranOn?: string[];
}

/** A value an undo left alone: what it is, what it reads now, and what it would read without the event. */
export interface CombatLeftAsIs {
  what: string;
  now: string;
  back: string;
}

/** Why a feature's save leaves a creature out: the user's side, its creature type, that it neither sees nor hears as it would have to, that it cannot be charmed; a transforming spell's (SRD 5.1, Polymorph): a shapechanger, one at 0 hit points. */
export const SAVE_LEFT_OUT = ['ally', 'type', 'senses', 'charmImmune', 'shapechanger', 'zeroHp'] as const;

/** The `reason` of a critical hit the request asked for and the server did not find. */
export const NOT_CONFIRMED = 'not confirmed';

/** A condition that decided a target's result (a paralyzed creature's Dexterity save, a melee hit on an unconscious one), as the server found it. */
export interface CombatAutomatic {
  result: 'fail' | 'critical';
  /** The condition's name ("Paralyzed"), or the effect's or feature's that says so; or NOT_CONFIRMED. */
  reason: string;
  /** GMs only: players are not sent that condition, so they are sent no entry for it (combatEventView.ts). */
  hidden?: true;
}

/**
 * Where an event stands. Damage and consequences are applied only once the
 * reaction window has closed:
 * - `rolled`: the rolls are made; outcomes are provisional.
 * - `awaitingReaction`: a reaction card is open (services/reactions.ts); a target may change the result. Before the rolls too
 *   (`announced`): the GMs are sent such an event as `rolled` without a roll, the others nothing of it.
 * - `resolved`: the window is closed and every outcome and amount is final, not yet applied (the GM's to accept under suggest).
 * - `applied`: hit points changed and consequences put on (or proposed), as the automation says.
 * An event no reaction can answer goes from `rolled` to `resolved` at once.
 * A hit that waits for its damage (`awaitsDamage`) is `rolled`: after the window that may turn it into a miss (Shield),
 * before the one that may halve the damage (Uncanny Dodge), so such an event may go back from `awaitingReaction` once. So does a hit
 * whose follow-up asks a save of a player's creature with real dice (`askedSaves`): its target is `pending` then.
 */
export const COMBAT_EVENT_STAGES = ['rolled', 'awaitingReaction', 'resolved', 'applied'] as const;
export type CombatEventStage = (typeof COMBAT_EVENT_STAGES)[number];

/** What a passed save does to the damage, and where that was read: the spell's library row, the placed area, the GM, the actor's feature, or none of them (`default`: half, as areas always did). */
export interface CombatOnSuccess {
  /** `full`: the damage is what a success takes, as a failure does more (Quivering Palm). */
  damage: 'half' | 'none' | 'full';
  from: 'spell' | 'area' | 'gm' | 'feature' | 'default';
}

/**
 * Server only: what a hit's damage roll needs, stored between the hit and the damage (services/combatEvents.ts). The AC,
 * the outcome and the critical stay the hit's; the target's defenses, form and hit points are read when the damage is rolled.
 */
export interface CombatHit {
  /** The member who asked for the attack: its damage's `terms` are for them and the GMs alone, whoever rolls it. Absent on an older hit: the GMs alone. */
  by?: string;
  /** The attack's own damage, as the request sent it. */
  damage: { expression: string; parts?: DamageRollPart[]; weapon?: boolean; terms?: RollTerm[] };
  /** As the hit was made: with the effects on the actor then (Magic Weapon). */
  traits: HitTraits;
  weaponAttack?: CombatAttackRequest['weaponAttack'];
  knockOut?: true;
  /** The cast's options that touch the damage: how many dice Empowered Spell rerolls, Overchannel's most damage. */
  empowered?: number;
  overchannel?: true;
  /** The extra weapon dice of its critical hit (critDiceOf). */
  critDice?: number;
  /** Its d20 was typed (CombatAttackRequest `typed`), so its damage is asked for too. */
  typed?: true;
  /** What the dice of a dart showed at the table (CombatDartsRequest `typed`). */
  thrown?: number[];
  /** Its attacker did not ask to stop after the hit: the damage is rolled once the reaction window closes. */
  goesOn?: true;
  /** The fight's turn the hit was made in: a use once per turn counts there, however late the answer comes. Absent outside a fight. */
  turnId?: string;
  /** How many turns the target had begun then, so that a reaction of a later turn is not spent on this hit (services/reactions.ts CardMoment). */
  turnsBegun: number;
  /** The same of every creature in the fight, by token id. */
  begun?: Record<string, number>;
}

/** The windows an attack or a cast waits in before anything of it is rolled (model.ts ReactionMoment), in their order. */
export const ANNOUNCED_MOMENTS = ['castSpell', 'allyAttacked', 'attacked'] as const;

/**
 * Server only: an attack or a cast that waits for reactions before anything of it is rolled, with what it was asked with, so
 * that it goes on as asked, also after a restart (services/combatEvents.ts). Such an event goes to nobody but the GMs.
 */
export interface CombatAnnounced {
  /** The window open now. */
  at: (typeof ANNOUNCED_MOMENTS)[number];
  /** The CombatRequest, read back through its schema, and who sent it. */
  request: unknown;
  by: { userId: string; role: 'GM' | 'PLAYER' };
  /** The cast's options that touch its dice, as CombatHit's. */
  empowered?: number;
  overchannel?: true;
  /** The attack starts a frenzy. */
  frenzy?: true;
  /** The flask taken for the throw (services/itemUse.ts ThrownPiece), to be given back where it cannot be rolled. */
  piece?: { characterId: string; row: { name: string }; ammo?: true; weapon?: number; countOnly?: true };
  /** A new cast, not one gone on with nor a readied one let go: what its caster's features do at a cast is still to come. */
  newCast?: true;
  /** An area with nobody in it: nothing follows but the spell being countered, and nobody is told that there was nobody. */
  empty?: true;
  /** A later attack of one cast: it waits for this event's `castSpell` window, not for one of its own. */
  behind?: string;
  /** An opportunity attack on one that has just left: where it stood then, which the attack is judged by. */
  stood?: { tokenId: string; x: number; y: number; elevation?: number };
  /**
   * What the caster's own effect of this cast (`effect.apply` naming it) changed as it was put on, for a counter to take back:
   * its rows, the rows it took the place of, and the caster's temporary hit points from before with the grant they were (`hp.temporaryFrom`).
   */
  castEffect?: { rows: string[]; replaced: Array<{ id: string }>; temporary: number; grant?: { effectId: string; amount: number } };
  /** As CombatHit's. */
  turnId?: string;
  turnsBegun: number;
  begun?: Record<string, number>;
}

/** What the player said of the target for an addition that asks (Divine Smite: undead or fiend). A note for the GM: it changes no dice. */
export interface CombatVersus {
  types: string[];
  answer: boolean;
}

/** GM only: something added to a hit's damage. `known`: the target's type as the server knows it; `differs`: the answer says otherwise. */
export interface CombatAddition {
  name: string;
  versus?: CombatVersus;
  known?: string;
  differs?: true;
}

/** A save that a hit's follow-up asks of a creature whose player throws the dice by hand: asked before anything follows, one after the other. `answer` once it is in. */
export interface CombatAskedSave {
  tokenId: string;
  /** The follow-up's name, as CombatFollowUp's. */
  name: string;
  ability: AbilityKey;
  dc: number;
  /** What the save is against (services/effectClock.ts saveTags), for its prompt. */
  tags?: string[];
  /** As CombatSaveAnswer's, and who gave it. */
  answer?: { choice: CombatSaveAnswer['choice']; face?: number; total?: number; natural?: 1 | 20; by: { userId: string; role: 'GM' | 'PLAYER' } };
}

/** The event as the server resolved and stored it. */
export interface CombatEvent {
  id: string;
  kind: CombatEventKind;
  stage: CombatEventStage;
  /**
   * The events of one action or cast share it (a spell of three rays is three attack events, one target each): the slot
   * is spent once per group, and the log may show a group as one entry or each event as its own. Null for an event alone.
   */
  groupId: string | null;
  /** Null for an area or trap that acts on its own. */
  actor: CombatCreature | null;
  targets: CombatTarget[];
  against: CombatAgainst | null;
  /** An attack's d20 roll (or a lone check's). */
  roll?: CombatRoll;
  damage?: CombatDamageRolled;
  /** A hit whose damage is still to be rolled: it waits for `combat.damage` (CombatDamageAnswer) or the GM's `combat.resolve`. */
  awaitsDamage?: true;
  /**
   * The targets, by token id, an applied spell turns into a creature still to be chosen (`character.form.start` with `cast`,
   * services/castForms.ts). To a GM, and to the actor's controller for the targets they are sent unmasked.
   */
  awaitsForm?: string[];
  /** Server only: what a missed attack would have dealt, kept where its attacker's sheet can turn the miss into a hit (Stroke of Luck; services/combatEvents.ts missToHit), or a reaction made a hit that waited for its damage a miss. */
  missed?: CombatHit;
  /** Server only: a reaction made a hit with rolled damage a miss, and that damage would have knocked the target out rather than killed it. */
  missedDown?: true;
  /** Server only: it settled once, so the target of an attack was asked what it does about it (`attackOver`), and whoever answers a save was asked too (`combat.spare` settles it again). */
  targetAsked?: true;
  /** GMs only: how many creatures the caster's Sculpt Spells may spare from this cast, for the DM to correct who they are (`combat.spare`). */
  spares?: number;
  /** Server only: a reaction made the hit a miss whatever the Armor Class, so no number added later lifts it. */
  denied?: true;
  /** Server only, there exactly while the damage is not rolled yet: during `awaitsDamage`, and in the reaction window before it. */
  hit?: CombatHit;
  /** GM only: what was added to the damage after the hit. */
  additions?: CombatAddition[];
  /** GMs only: it is applied and changed something that can be taken back (services/takeBack.ts). */
  undoable?: true;
  /** Server only: no event of the table's, but the record by which a fall is taken back (services/landing.ts). Sent to nobody. */
  record?: true;
  heal?: CombatHealRolled;
  /** The spell, its library row where it has one, and the slot it was cast with (null for a cantrip); of a told cast also what gave it (a feature, an item) and that it was a ritual. */
  spell?: { id: string | null; name: string; slotLevel: number | null; from?: string; ritual?: true };
  /** The weapon an attack is made with, by the name the sheet gives it (the log: "attacks with Longsword"). Sent as the spell's name is: a secret event's to its actor's controller and the GMs only. */
  weapon?: { name: string };
  /** GMs only: the stat block entry that asks for these saves, by name (CombatSaveRequest `action`). */
  action?: { name: string };
  /**
   * The feature of the actor's sheet that asks for these saves, by name; sent as the spell's name is. `effect` (what a failure
   * leaves) and `immunity` (what a success leaves, for the DM to know) are GMs only: whole Effects (model.ts), read back through readEffects.
   */
  feature?: { name: string; effect?: unknown; immunity?: unknown; /** Server only: what one that makes the save has all the same (a whole Effect), and the creature types that make it with disadvantage. */ passed?: unknown; hinders?: string[]; /** Server only: a failure takes the creature to 0 hit points. */ toZero?: true; /** Feet its actor may move one that fails, away or toward. */ move?: number; /** Server only: it is a rider's save to stay on its mount, the event's actor: one that fails comes off. */ unseat?: true };
  /** Server only: an attack that missed and may be repeated against another creature (services/combatEvents.ts openMissedWindow), as it was asked for and by whom. */
  redirect?: { request: unknown; by: { userId: string; role: 'GM' | 'PLAYER' } };
  /** Server only: this attack is such a repeat. */
  redirected?: true;
  /** GMs only: the flask of the actor's inventory this attack throws (services/thrownFlasks.ts), taken from it when it was asked for. */
  flask?: ThrownFlask;
  /** Server only: a siege weapon's shot (services/siege.ts), worked by the actor: nothing the actor's own features or weapons do goes with it. */
  siege?: true;
  /** Server only: the attack is a melee weapon's, by the range its request names. */
  melee?: true;
  /** Server only: a melee or a ranged attack, a weapon's or a spell's, for the reactions that ask; absent where nothing says. */
  attackKind?: 'melee' | 'ranged';
  /** Server only: how many feet the attacker had moved in a straight line toward the target right before the attack, for what follows the hit of a run-up. */
  ranFt?: number;
  /** Server only: the attack is an opportunity attack, for what follows the hit of one. */
  opportunity?: true;
  /** Server only: the bonus attack it was asked for as, for what follows a hit of that one (Flurry of Blows). */
  bonusAttack?: BonusAttackBy;
  /** The area of a save that has one, as the maps draw it while it stands (shapeStands). Gone from the event where its cast was countered or taken back. */
  area?: CombatShape;
  /** Server only: it waits before its roll. */
  announced?: CombatAnnounced;
  /** Server only: its open reaction card is the GMs' alone (a stat block's), so no player is told that one is open. */
  dmWindow?: true;
  /** GMs only: the follow-ups offered to the attacker, for a cost or as one of several (rules/effects/model.ts Trigger `cost`, `option`), by name, whether they were taken and their cost spent, and the `option` picked. */
  offered?: Array<{ name: string; spent: boolean; option?: string }>;
  /** GMs only, on a hit whose target is `pending`: the saves its follow-ups ask, until all are in. */
  askedSaves?: CombatAskedSave[];
  /** The casting options the cast was made with, by name (Metamagic, Sculpt Spells, Overchannel). */
  options?: string[];
  onSuccess?: CombatOnSuccess;
  /** Reactions to the event as a whole (one that `cancels` it). */
  reactions?: CombatReaction[];
  /** The fight's round and whose turn it was; null outside a fight (websocket/initiativeState.ts; 0 before the first turn). */
  round: number | null;
  turn: CombatCreature | null;
  /**
   * Server only, never sent to a player (combatEventView.ts): how many turns of its own the actor had begun in the fight when the
   * event was made (initiativeState.ts turnsBegun), for casterTurnBegan. Absent outside a fight and on older events.
   */
  actorTurnsBegun?: number;
  /** The members, besides the GMs, who may read `damage`: it is as much as a creature took, whose numbers not everyone reads. Absent: all who are sent the event. */
  damageFor?: string[];
  /** Display only, never read to decide anything: the to-hit and damage parts as the sheet built them (#328 AttackPart[]); typed once that lands. */
  breakdown?: readonly unknown[];
  /** As a secret roll: the actor's player and the GMs only. */
  secret: boolean;
  /** GMs only, while `resolved`: the targets (token ids) whose part the server left to the DM as it put the rest on (services/combatEvents.ts applyEvent). A player sent none of them reads the event as applied. */
  open?: string[];
  /** GM only: a player sent the request, so the event never applies itself; it waits for the GM's `combat.apply`. */
  byPlayer?: true;
  createdAt: string;
}

/** A target the viewer is not sent the token of, kept for the actor's controller only: a placeholder name, no token id. */
export interface CombatMaskedCreature {
  masked: true;
  name: string;
}

/**
 * A target as one viewer is sent it: withheld numbers absent, GM-only fields absent. A target the viewer is not sent
 * the token of is left out of `targets`, except for the actor's controller, who made the roll: they get it masked
 * (CombatMaskedCreature), with its outcome and without its AC, damage taken or defenses.
 */
export type CombatTargetSent = Omit<CombatTarget, 'damage' | 'heal' | 'creature' | 'added'> & {
  creature: CombatCreature | CombatMaskedCreature;
  damage?: Omit<CombatDamageTaken, 'amount' | 'defenses' | 'secret'> & { amount?: number; defenses?: Array<DefenseLevel | 'both'> };
  heal?: Omit<CombatHealTaken, 'amount'> & { amount?: number };
};

/**
 * The event as one viewer is sent it. A DC is withheld from a player except on their own target's save and on their own
 * cast (the DC is on their sheet). An event whose targets are all left out for a viewer is not sent to that viewer at all;
 * one with no targets (a `cast`) goes to who is sent its actor's token, and to the actor's controller.
 * The actor's controller gets an unseen target masked, but a target the server added from an area and they are not sent
 * not even masked: an area holding only such creatures sends them nothing, as an empty one does.
 *
 * Each member's copy is stored as sent (CombatEvent.told) and read again for good: a field may be added here, as an
 * optional one, but none renamed, removed or given another meaning, or old entries of the log no longer read.
 */
export type CombatEventSent = Omit<CombatEvent, 'against' | 'targets' | 'actor' | 'turn' | 'spell' | 'onSuccess' | 'byPlayer' | 'actorTurnsBegun' | 'damageFor' | 'hit' | 'action' | 'melee' | 'offered' | 'askedSaves' | 'feature' | 'attackKind' | 'ranFt' | 'opportunity' | 'bonusAttack' | 'announced' | 'redirect' | 'redirected' | 'dmWindow'> & {
  /** By its name alone, but for GMs. */
  feature?: CombatEvent['feature'];
  /** What a creature's save is asked with: the GMs, and a player who is told who acts. */
  action?: CombatEvent['action'];
  /** GMs only. */
  offered?: CombatEvent['offered'];
  /** GMs only. */
  askedSaves?: CombatEvent['askedSaves'];
  /**
   * With `awaitsDamage`, to who may answer it (the actor's controller and the GMs). `turnId`: the turn of the hit, for uses
   * once per turn. `targetType`: the target's creature type, only where this viewer may know it (a GM; a character's sheet
   * they read), so that they need not be asked; absent, the question is the same whatever the creature is.
   */
  damageQuestion?: { turnId?: string; targetType?: string };
  /** Nobody answered it in time (services/unansweredCards.ts): it stays at its stage for the log, and nothing of it lands any more. */
  unanswered?: true;
  /** Without `from` where the actor is masked: it may name a spell. */
  onSuccess?: { damage: CombatOnSuccess['damage']; from?: CombatOnSuccess['from'] };
  /** Without `slotLevel` where the viewer is not told the slot (a creature's cast); null stays a cantrip's. */
  spell?: { id: string | null; name: string; slotLevel?: number | null; from?: string; ritual?: true };
  against: { kind: 'ac' } | { kind: 'dc'; dc?: number; ability: AbilityKey; abilities?: AbilityKey[] } | null;
  targets: CombatTargetSent[];
  /** A creature the viewer is not sent the token of goes under its placeholder name, without its token id. */
  actor: CombatCreature | CombatMaskedCreature | null;
  turn: CombatCreature | CombatMaskedCreature | null;
};

/** A client asks the server to resolve an attack: one roll against one target. */
export interface CombatAttackRequest {
  kind: 'attack';
  mapId: string;
  actorTokenId: string;
  targetTokenId: string;
  /**
   * The to-hit roll as dice.roll takes it: the modifiers are the sheet's, the server rolls (and reads the character off the
   * actor's token). Where `conditionsOnRolls` is auto the server adds the advantage of the actor's stat block traits (Pack
   * Tactics), which a player's client does not have: a `1d20` becomes `2d20kh1`, a `2d20kl1` a `1d20`. `settled`: this d20
   * stands as sent (an advantage and a disadvantage cancelled in it already, or its roller picked the mode). The dice effects on
   * the actor add (Bless, Bane) are the server's to add: one that stands here already counts once.
   */
  roll: {
    expression: string; terms?: RollTerm[]; settled?: true;
    /**
     * What of the d20's mode is the attacker's own, whoever it attacks (its conditions, its sheet's features, water): sent beside a d20
     * that is not plain where `conditionsOnRolls` is auto and the mode was not picked by hand. Read where the attack is repeated against
     * another creature (Stand Against the Tide): the first target's part is dropped and the new one's added. Trusted as the modifiers are.
     */
    own?: { adv?: true; dis?: true };
  };
  /**
   * The damage to roll on a hit, as dice.roll takes it; the server rolls it per the attack automation. `weapon`: a melee
   * weapon's damage (its own dice the first part), for the extra dice of a critical hit (Brutal Critical, Savage Attacks).
   */
  damage?: { expression: string; parts?: DamageRollPart[]; weapon?: boolean; /** What its flat bonus is made of, for the roll's log row. */ terms?: RollTerm[] };
  /** What the hit is made with, for the defenses. */
  traits?: HitTraits;
  /**
   * Cover as the attacker's client worked it out (rules/targetContext.ts) from what it is sent: the walls and the tokens
   * it sees. Trusted as the to-hit modifiers are; the server adds it to the target's AC. Advantage and disadvantage are
   * in `roll.expression` (2d20kh1).
   */
  cover?: 'half' | 'threeQuarters';
  /** The client found that a hit is a critical one (rules/targetContext.ts autoCritReason): counts only where the server finds the target's condition and the distance too. */
  autoCrit?: boolean;
  /** A melee hit that drops the target to 0 hit points knocks it out (`down`) instead of killing it. Trusted as `cover` is. */
  knockOut?: boolean;
  /**
   * A weapon attack's range in feet (its reach for a melee weapon, up to 10 ft is melee), properties and ability
   * (rules/effects/attacks.ts OptionAttack), for the extra weapon dice a critical hit rolls (critDiceOf: Brutal Critical,
   * Savage Attacks); only with `damage.weapon` and no spell. Trusted as `cover` is; without a range, no extra dice. A
   * thrown melee weapon names its throw's range and says `thrown`: it is no melee attack, whatever the range. `twoHanded`: held in two hands (the sheet's hand use), for Great Weapon
   * Fighting's rerolls, which touch the weapon's own dice (the first damage part) only, never a rider's (Divine Smite).
   */
  weaponAttack?: { range?: number | null; properties?: string[]; ability?: AbilityKey; twoHanded?: boolean; thrown?: boolean };
  /** The weapon's name, for the log; stored on the event as `weapon`. A stat block's action goes by its entry's name: what follows its hit is read there. */
  weapon?: { name: string };
  /**
   * The attack is the actor's reaction (an opportunity attack), taken by hand: only where the campaign's
   * `automation.opportunityAttacks` is `manual` (otherwise the card's `reaction.resolve` spends it), in a fight, with the
   * reaction not spent this round. The server marks it spent, and gives it back where the attack cannot be rolled.
   */
  reaction?: true;
  /**
   * One of the attacks a feature of this name makes against each creature near for the whole action (model.ts `sweep`: Whirlwind
   * Attack, Volley), each a request of its own. The server reads from the sheet whether it has the feature, and counts them.
   */
  sweep?: string;
  /** The feature that gives up this attack's advantage for one more against the target (model.ts attackOption `forgo`). Without advantage, or once it was used this turn, it does nothing. */
  forgo?: string;
  /**
   * Stop after a hit (or one the server cannot decide): the event waits with `awaitsDamage`, `damage` is rolled once
   * `combat.damage` says what is added to it. Ignored without `damage` or where the campaign's damage is rolled by hand.
   */
  stopAfterHit?: true;
  /**
   * The d20 was thrown at the table: what it showed, both faces with advantage or disadvantage, in the order thrown. The server adds
   * the bonus, rolls a d20 that is missing (it may know of a disadvantage the page does not) and leaves out one too many. The
   * damage then waits for `combat.damage` as with `stopAfterHit`, for its own typed totals.
   */
  typed?: number[];
  spell?: { id?: string; name: string; slotLevel?: number };
  casting?: CombatCasting;
  /** An earlier event's group this attack belongs to (the second ray of one cast): its slot is not spent again. */
  groupId?: string;
  breakdown?: unknown[];
  secret?: boolean;
}

/** A client asks the server for saves: each target rolls against one DC, and the damage and what follows a fail are applied. */
export interface CombatSaveRequest {
  kind: 'save';
  mapId: string;
  /** Null for the GM's save with no actor (a trap). */
  actorTokenId: string | null;
  /** The creatures the caster picked (edge tokens included); may be empty where `area` names them. */
  targetTokenIds: string[];
  /** Where the spell's area lies: the server adds every token whose centre is inside it, those the caster is not sent included. */
  area?: CombatArea;
  /** Left out with `feature` alone, whose sheet names it. */
  ability?: AbilityKey;
  /**
   * The save is asked by a feature of the actor's sheet (saveAttack.ts), by its place in the list and its name. The server reads
   * the DC, ability, dice, area, whom it leaves out and its cost off the stored sheet, and the request may carry none of them: only
   * the one creature named, or `place`. Needs a `requestId`: a use is taken once for it.
   */
  feature?: { index: number; name: string };
  /** With `feature`: where its cone or line leaves the user (a point in the user's space, and the angle), or the centre of a sphere that is placed. Map pixels, radians. */
  place?: { anchorX: number; anchorY: number; angle?: number };
  /**
   * A save the target may make with any of these abilities (a spell or feature that lets it choose): two to six, each
   * once, `ability` among them. Its controller picks one when answering (CombatSaveAnswer `ability`); a save the server
   * rolls (a creature with no player, the GM's `combat.resolve`, an answer without a pick) takes the best bonus.
   */
  abilities?: AbilityKey[];
  /** GM only; a player's DC is their sheet's for the spell, read by the server. */
  dc?: number;
  damage?: { expression: string; parts?: DamageRollPart[]; terms?: RollTerm[] };
  /** GM only: what a passed save does where the spell's row does not say. */
  onSuccess?: 'half' | 'none' | 'full';
  /** The stat block entry of the actor that asks for the save, by name: what else a failed one does follows from its text. */
  action?: { name: string };
  /** `castAbility`: which of the sheet's spells of that name is cast, where they differ in it (utils/rules/spellAbility.ts); one the sheet does not have counts for nothing. */
  spell?: { id?: string; name: string; slotLevel?: number; castAbility?: AbilityKey };
  casting?: CombatCasting;
  secret?: boolean;
}

/** What a cast without an attack or a save shares: who casts, at whom, with what. The slot is the sheet's cast path's to spend. */
interface CombatPlainRequest {
  mapId: string;
  actorTokenId: string;
  targetTokenIds: string[];
  casting?: CombatCasting;
  secret?: boolean;
}

/** A client asks the server to heal: one roll, the same for each target (one at least). `spell` absent: a potion or a feature. Where the spells table has an effect for the spell too (Aid), it goes on with it. */
export interface CombatHealRequest extends CombatPlainRequest {
  kind: 'heal';
  heal: { expression: string; terms?: RollTerm[] };
  spell?: { id?: string; name: string; slotLevel?: number };
}

/** A client asks the server to put a spell's effect on each target (one at least; Bless): the spells table's, for this slot. */
export interface CombatEffectRequest extends CombatPlainRequest {
  kind: 'effect';
  spell: { id?: string; name: string; slotLevel?: number };
}

/** A cast the server only tells (Misty Step): no roll, nothing on anybody, targets or none. */
export interface CombatCastRequest extends CombatPlainRequest {
  kind: 'cast';
  spell: { id?: string; name: string; slotLevel?: number };
  /** For the log alone, nothing is checked by it: the feature or item that gave the spell, and options the sheet's own roll had. */
  said?: { from?: string; options?: Array<Metamagic | 'Overchannel'> };
}

/**
 * A spell whose darts hit by themselves (SRD 5.1, Magic Missile): no attack roll and no save. Each creature once in `targetTokenIds`, and at
 * the same place in `darts` how many of them strike it; together as many as the spell's row gives at this slot, which the server checks. All
 * strike at the same moment, so `damage`, one dart's, is rolled once for all of them.
 */
export interface CombatDartsRequest extends CombatPlainRequest {
  kind: 'darts';
  darts: number[];
  damage: { expression: string; parts?: DamageRollPart[]; terms?: RollTerm[] };
  spell: { id?: string; name: string; slotLevel?: number };
  /** The dice were thrown at the table: one total for each part of `damage` that has dice, in order, without its flat number. */
  typed?: number[];
}

export type CombatRequest = CombatAttackRequest | CombatSaveRequest | CombatHealRequest | CombatEffectRequest | CombatCastRequest | CombatDartsRequest;

/**
 * A cast's options (castingOptions.ts), each checked by the server against the actor's sheet and the spell's row:
 * Metamagic by name (one per cast, Empowered Spell aside); the targets Careful Spell or Sculpt Spells lets pass their
 * save (Sculpt Spells: no damage on it either); the target Heightened Spell gives disadvantage; Overchannel's most damage.
 * Sorcery points and Overchannel's own cost are the sheet's cast path's to spend, as the slot is.
 */
export interface CombatCasting {
  metamagic?: Metamagic[];
  careful?: string[];
  sculpt?: string[];
  heightened?: string;
  overchannel?: boolean;
}

/** A spell's area as a save request places it: the fields a placed area stores (utils/areaGeometry.ts AreaSpec), map pixels, radians. */
export interface CombatArea {
  shape: 'sphere' | 'cylinder' | 'cone' | 'line' | 'cube';
  anchorX: number;
  anchorY: number;
  angle?: number;
  sizeFt: number;
  /** A line's width only. */
  widthFt?: number;
  exact?: boolean;
}

/** Where a cast's area lies, for the maps (`CombatEvent.area`): the request's own, on its map, and what it deals first. */
export type CombatShape = CombatArea & { mapId: string; damageType?: DamageType };

/** An area nobody ended leaves the maps after this long. */
export const SHAPE_LONGEST_MS = 10 * 60_000;

/**
 * An event's area still stands on the maps: until its damage is applied; with none to apply, until its saves are in; never
 * longer than SHAPE_LONGEST_MS by the server's clock. It goes by what everyone sent the event knows, so that its end says
 * nothing of a creature kept from them.
 */
export const shapeStands = (event: Pick<CombatEvent, 'stage' | 'damage' | 'createdAt'>): boolean =>
  event.stage !== 'applied' && (event.stage !== 'resolved' || !!event.damage) && Date.now() - Date.parse(event.createdAt) < SHAPE_LONGEST_MS;

/**
 * `combat.area`: the moment a save's area goes off, once and never again on a reload. To each who sees the caster (an area on
 * its own: who is sent the event), and always the same: over nobody, or only over creatures they are not sent, it is all they hear.
 */
export interface CombatAreaMoment {
  eventId: string;
  area: CombatShape;
  spell?: CombatEventSent['spell'];
  feature?: CombatEventSent['feature'];
  secret: boolean;
  /** GMs only: the caster's token, for their preview of a player who is not sent it. */
  actorTokenId?: string;
}

/**
 * A pending save answered (`combat.save`): by its creature's controller or the GM. `roll`: the server rolls it with the
 * creature's bonus; `face`: the d20 the player rolled at the table (1 to 20), the server adds the bonus; `typed`:
 * the whole total they rolled there (-20 to 99), and that the d20 showed a 1 or a 20 where they say so; `fail`: the creature
 * lets it fail. `ability`: where the save offers a choice (`CombatSavePrompt.abilities`), the one picked,
 * refused unless offered; without one the server takes the best bonus. `pass`, the GM's alone: the save of a hit's follow-up is
 * not made and nothing of that follow-up happens. `at`: which of a hit's saves is answered (`CombatSavePrompt.at`).
 */
export type CombatSaveAnswer =
  | { eventId: string; tokenId: string; choice: 'roll'; ability?: AbilityKey; at?: number }
  | { eventId: string; tokenId: string; choice: 'face'; face: number; ability?: AbilityKey; at?: number }
  | { eventId: string; tokenId: string; choice: 'typed'; total: number; natural?: 1 | 20; ability?: AbilityKey; at?: number }
  | { eventId: string; tokenId: string; choice: 'fail'; at?: number }
  | { eventId: string; tokenId: string; choice: 'pass'; at?: number };

/**
 * The DM corrects whom Sculpt Spells spares (`combat.spare`), while nothing of the event is applied: `on` puts the creature under it, a
 * success without a roll that takes nothing; off, it makes its save as any other.
 */
export interface CombatSpare { eventId: string; tokenId: string; on: boolean }

/** Extra dice added to a hit's damage: `expression` without a sign in front, `type` null for the weapon's own (the first part's). */
export interface CombatDamageAddition {
  name: string;
  expression: string;
  type: DamageType | null;
  versus?: CombatVersus;
  /** The slot level the addition takes (Divine Smite): the server spends it with the damage. */
  spend?: number;
}

/**
 * A hit's damage asked for (`combat.damage`), by the actor's controller or a GM: the stored damage with `additions` after
 * it, at most eight parts and 200 characters together. Answered once: a second answer is refused. The slot of an
 * addition's `spend` is taken in the step that stores the damage, unless the campaign's slotsOnCast is `manual`; an
 * answer without one takes none (a page from before spends it by the sheet). A use counted once per turn is the sheet's.
 */
export interface CombatDamageAnswer {
  eventId: string;
  additions: CombatDamageAddition[];
  /** Nothing is rolled or spent: the answer says what would be rolled, for real dice (CombatDamageAsked). */
  ask?: true;
  /** What the dice showed at the table: one total for each part of CombatDamageAsked that has dice, in order, without its flat number. */
  typed?: number[];
}

/** One part of a waiting hit's damage as real dice throw it: its dice (doubled on a critical hit), what they can show together, and the number the app adds. */
export interface CombatDamageThrow { dice: string; low: number; high: number; flat: number; type: DamageType | null }

/** The answer to `ask`. No `parts`: nothing of it can be typed (no dice, or dice at their most), so the app rolls it. */
export interface CombatDamageAsked { critical?: true; parts: CombatDamageThrow[] }

/** The prompt card of a pending save (`combat.save.prompt`), to the creature's controller and the GMs. The DC is theirs to see: it is their own save. */
export interface CombatSavePrompt {
  eventId: string;
  tokenId: string;
  mapId: string;
  name: string;
  ability: AbilityKey;
  /** A hit may ask several saves, one after the other: which one this is. */
  at?: number;
  /** The abilities the save may be made with, where it offers a choice (`ability` among them). */
  abilities?: AbilityKey[];
  dc: number | null;
  /** Who asks for it (a placeholder for a creature the viewer is not sent) and with what (null for a player not sent who asks). */
  by: string | null;
  spell: string | null;
  /** The creature action that asks for it, where the viewer may know who asks. */
  action?: string;
  /** The feature that asks for it, where one does and the viewer may know who asks. */
  feature?: string;
  /** What gives this save disadvantage (Heightened Spell; the placeholder for a player not sent who asks): for a d20 rolled at the table. */
  disadvantage?: string;
  /** The creature its own state names asks for it: the dice against that one, by ability, on top of the sheet's other dice. Absent where none counts or the player is not sent who asks. */
  dice?: Partial<Record<AbilityKey, string>>;
  /** For real dice: what the server would do to the d20, by ability, where it is not plain. No reason is given. `plus`: a bonus of the creature's own feature that counts on this save alone, by name. */
  d20?: Partial<Record<AbilityKey, { mode?: 'advantage' | 'disadvantage'; modifier?: number; plus?: { label: string; amount: number } }>>;
}

/**
 * A spell's effects keyed by the outcome they follow (Hold Person: `fail`; an effect on a hit: `hit`), beside the
 * mapping's `effects`, which the GM applies by hand as today. For the spell mapping (validators/featureMappings.ts,
 * srdSpells.ts) in phase 2; a new outcome needs no new field.
 */
export type OutcomeEffects = Partial<Record<CombatOutcome, Effect[]>>;

/** The server's refusal of the GM's Next, Next Round or End turn while a reaction card of the turn is open (services/combatEvents.ts turnPassRefusal): the tracker asks to skip it, and passes with `skipCards`. */
export const TURN_CARDS_OPEN = 'A reaction card of this turn is still open';

/** The order of a fight as the rule below reads it, the server's or a viewer's copy (a creature the viewer is not sent is missing from it). */
export interface FightOrder {
  round: number;
  currentTokenId: string | null;
  combatants: ReadonlyArray<{ tokenId: string }>;
}

/**
 * Whether what an event granted its caster (a push: Thunderwave, Repelling Blast) is over: it holds until the caster's
 * own next turn begins, however late the event's rolls came in. Where the event kept the count of turns its caster had
 * begun (`casterTurnsBegun`) and the fight counts them (`turnsBegun`, the server's copy: initiativeState.ts), it is over
 * once that count has grown, whatever the GM does to the order meanwhile. Else, read off the order as it is now: that
 * turn is later in the event's round where the event was made before the caster's turn in it, else in the next round.
 * Where the order no longer holds the caster, or (uncounted) the creature whose turn it was, it holds for the event's
 * own round.
 */
export function casterTurnBegan(
  event: { round: number; turnTokenId: string | null; casterTurnsBegun?: number },
  casterTokenId: string,
  fight: FightOrder & { turnsBegun?: Readonly<Record<string, number>> },
): boolean {
  const place = (tokenId: string | null) => fight.combatants.findIndex((c) => c.tokenId === tokenId);
  const caster = place(casterTokenId);
  if (event.casterTurnsBegun !== undefined && fight.turnsBegun && caster !== -1) {
    return fight.round < event.round ? true : (fight.turnsBegun[casterTokenId] ?? 0) > event.casterTurnsBegun;
  }
  const turn = place(event.turnTokenId);
  if (fight.round < event.round || caster === -1 || turn === -1) return fight.round !== event.round;
  const round = turn < caster ? event.round : event.round + 1;
  return fight.round > round || (fight.round === round && place(fight.currentTokenId) >= caster);
}
