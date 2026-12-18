// Added for Mistwarden on 2026-12-18. Duplicated directory: see model.ts.
/**
 * The combat event: one entry of a fight's log (an attack, a save, a cast,
 * damage, healing, an effect put on), with who made it, against whom, what
 * each target's outcome was, the damage each took after its defenses and what
 * followed from it. Types only; nothing reads or writes them yet (phase 1).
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
 */

import type { DamageRollPart } from './damageParts';
import type { AbilityKey, EffectCondition } from './model';
import type { DefenseLevel, HitPart, HitTraits, PartDefense } from './res';

/** The word the log names an entry by. A spell cast is `cast` whether it asks for a save or makes an attack; `against` says which. */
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
 */
export type CombatAgainst = { kind: 'ac' } | { kind: 'dc'; dc: number; ability: AbilityKey };

export const COMBAT_OUTCOMES = ['hit', 'miss', 'success', 'fail'] as const;
export type CombatOutcome = (typeof COMBAT_OUTCOMES)[number];

/** A d20 roll of the event: the stored roll (`DiceRoll`), its total and its kept natural d20 (`face`, null where it had none). */
export interface CombatRoll {
  rollId: string | null;
  total: number;
  face: number | null;
}

/** The damage rolled, by type (rules/effects/damageParts.ts damageByType; one part of type null where the roll had no types). Public: the dice are on the table. */
export interface CombatDamageRolled {
  rollId: string | null;
  parts: HitPart[];
  total: number;
}

/**
 * What a target took. `half` and the defenses can combine (a passed save
 * against a resisted type). The defenses are res.ts's, `both` where a
 * resistance and a vulnerability met.
 */
export interface CombatDamageTaken {
  /** The hit point change, after the half and the defenses (temporary hit points go first). Withheld where the viewer may see neither the target's hit points nor its defenses. */
  amount: number;
  /** The server changed the hit points (`automation.effects` auto), or proposed the change to the GM. */
  applied: boolean;
  /** Halved by a passed save. Never withheld: it follows from the outcome, which is shown. */
  half?: true;
  /** Each defense that changed it, once. Withheld unless the campaign's `playersSeeDefenses` is on and no GM-only effect is among their sources. */
  defenses: Array<DefenseLevel | 'both'>;
  /** GMs only: per type, with the effects and features behind it (res.ts hitAfterDefenses). */
  parts?: PartDefense[];
  /** GMs only: the stat block's defense text the rules could not read. */
  unread?: string[];
}

/** Hit points given back. `amount` withheld as `CombatDamageTaken.amount` is (a capped heal tells the hit points). */
export interface CombatHealTaken {
  amount: number;
  applied: boolean;
}

/**
 * What followed for a target: put on by the server (`applied`) or waiting for
 * the GM (`proposed`, the effects automation's suggest). `effectId` is the
 * ActiveEffect row it put on or holds pending. A client meeting a kind it does
 * not know shows nothing for it (later packages add kinds).
 */
export type CombatConsequence = (
  | { kind: 'condition'; condition: EffectCondition }
  | { kind: 'effect'; name: string }
  | { kind: 'moved'; feet: number }
  | { kind: 'transformed'; into: string }
  | { kind: 'banished' }
) & { status: 'applied' | 'proposed'; effectId?: string };

export const COMBAT_CONSEQUENCE_KINDS = ['condition', 'effect', 'moved', 'transformed', 'banished'] as const;

/** One target of the event and what happened to it. */
export interface CombatTarget {
  creature: CombatCreature;
  /** An attack's Armor Class, cover included; null where the target has none the server can read (the GM decides). Withheld (see CombatEventSent). */
  ac?: number | null;
  /** Cover from the attacker or the area's origin (rules/optionalRules.ts): its label and what it added to the AC or the Dexterity save. */
  cover?: { label: string; amount: number };
  /** The target's own roll: its save or check. An attack's roll is the event's. */
  roll?: CombatRoll;
  /** Null where the server could not decide (no AC, no save bonus): the GM's call. Absent for an entry with no roll against a number (damage, heal, effect). */
  outcome?: CombatOutcome | null;
  /** On an attack: a natural 20 or the attacker's crit range, or a hit the target's state makes critical (paralyzed or unconscious, within 5 feet); a natural 1 on a miss. */
  critical?: true;
  damage?: CombatDamageTaken;
  heal?: CombatHealTaken;
  consequences?: CombatConsequence[];
}

/** What a passed save does to the damage, and where that was read: the spell's library row, the placed area, the GM, or neither (`default`: half, as areas always did). */
export interface CombatOnSuccess {
  damage: 'half' | 'none';
  from: 'spell' | 'area' | 'gm' | 'default';
}

/** The event as the server resolved and stored it. */
export interface CombatEvent {
  id: string;
  kind: CombatEventKind;
  /** Null for an area or trap that acts on its own. */
  actor: CombatCreature | null;
  targets: CombatTarget[];
  against: CombatAgainst | null;
  /** An attack's d20 roll (or a lone check's). */
  roll?: CombatRoll;
  damage?: CombatDamageRolled;
  /** The spell, its library row where it has one, and the slot it was cast with (null for a cantrip). */
  spell?: { id: string | null; name: string; slotLevel: number | null };
  onSuccess?: CombatOnSuccess;
  /** The fight's round and whose turn it was; null outside a fight (websocket/initiativeState.ts; 0 before the first turn). */
  round: number | null;
  turn: CombatCreature | null;
  /** Display only, never read to decide anything: the to-hit and damage parts as the sheet built them (#328 AttackPart[]); typed once that lands. */
  breakdown?: readonly unknown[];
  /** As a secret roll: the actor's player and the GMs only. */
  secret: boolean;
  createdAt: string;
}

/** A target as one viewer is sent it: withheld numbers absent, GM-only fields absent. A target the viewer is not sent the token of is left out of `targets` entirely. */
export type CombatTargetSent = Omit<CombatTarget, 'damage' | 'heal'> & {
  damage?: Omit<CombatDamageTaken, 'amount' | 'defenses'> & { amount?: number; defenses?: Array<DefenseLevel | 'both'> };
  heal?: Omit<CombatHealTaken, 'amount'> & { amount?: number };
};

/** The event as one viewer is sent it. A DC is withheld from a player except on their own target's save (CombatAgainst `dc` then present). */
export type CombatEventSent = Omit<CombatEvent, 'against' | 'targets'> & {
  against: { kind: 'ac' } | { kind: 'dc'; dc?: number; ability: AbilityKey } | null;
  targets: CombatTargetSent[];
};

/** A client asks the server to resolve an attack: one roll against one target. */
export interface CombatAttackRequest {
  kind: 'attack';
  mapId: string;
  actorTokenId: string;
  targetTokenId: string;
  /** The to-hit roll as dice.roll takes it: the modifiers are the sheet's, the server rolls (and reads the character off the actor's token). */
  roll: { expression: string };
  /** The damage to roll on a hit, as dice.roll takes it; the server rolls it per the attack automation. */
  damage?: { expression: string; parts?: DamageRollPart[]; weapon?: boolean };
  /** What the hit is made with, for the defenses. */
  traits?: HitTraits;
  /** A melee attack (an automatic critical hit within 5 feet of a paralyzed or unconscious target). */
  melee: boolean;
  spell?: { id?: string; name: string; slotLevel?: number };
  breakdown?: unknown[];
  secret?: boolean;
}

/** A client asks the server for saves: each target rolls against one DC, and the damage and what follows a fail are applied. */
export interface CombatSaveRequest {
  kind: 'save';
  mapId: string;
  /** Null for the GM's save with no actor (a trap). */
  actorTokenId: string | null;
  targetTokenIds: string[];
  ability: AbilityKey;
  /** GM only; a player's DC is their sheet's spell save DC, read by the server. */
  dc?: number;
  damage?: { expression: string; parts?: DamageRollPart[] };
  /** GM only: what a passed save does where the spell's row does not say. */
  onSuccess?: 'half' | 'none';
  spell?: { id?: string; name: string; slotLevel?: number };
  secret?: boolean;
}

export type CombatRequest = CombatAttackRequest | CombatSaveRequest;
