// Added for Mistwarden on 2026-12-12.
import type { ResumedRestEvent, WatchedRestEvent } from './beforeFight';
import type { LastingSpell, LastingKind } from '@/utils/rules/effects/lasting';
import type { TypedRoll } from '@/types';
import type { CheckOutcome, CheckRequest } from './tableCards';
import type { AbilityKey, DamageType, Effect } from '@/utils/rules/effects/model';
import type { PartDefense } from '@/utils/rules/effects/res';

/**
 * One effect of the table as `effects.state` sends it (services/effects.ts
 * on the server): on a character or on a token that has none, with what is
 * left of its rounds. The GM's copy also says where it came from.
 */
/** `effect.escape`: whether the creature is free, and the check's total against its `dc` (none for a grapple's contest). `local`: no answer came, so it may have been rolled. */
/** What the server would roll for a check thrown by hand (`ask`): nothing is rolled or spent. `floor`: a lower d20 counts as this. */
export type AskedThrow = { ok: true; expression: string; floor?: number; purpose?: string } | { ok: false; error: string; local?: true };
export type EscapeAck = { ok: true; free: boolean; total: number; dc?: number; warning?: string } | { ok: false; error: string; local?: true };

export interface EffectView {
  id: string;
  targetCharacterId?: string;
  targetTokenId?: string;
  /** Rounds left; null for an effect with no round clock. */
  remainingRounds: number | null;
  /** A player's proposal waiting for the GM; not counted in any number. */
  pending: boolean;
  /** Held by a concentration. */
  concentration: boolean;
  canEnd: boolean;
  canAccept: boolean;
  effect: Effect;
  /** GM only. */
  hidden?: true;
  sourceCharacterId?: string;
  sourceTokenId?: string;
  concentrationOf?: string;
  clockTokenId?: string;
  /** The control it hands over (Dominate Person); absent for an effect that hands over none, or one whose control has ended. */
  control?: EffectControlView;
  /** A feature's state that this member may still take back, with what it took (`effect.end` with `undo`). */
  canUndo?: true;
  /** This member may hand the creature back (`effect.giveBack`): its controller, or the GM. */
  canGiveBack?: true;
  /** May try to get free, of a DC that is not sent (a spell's save DC). */
  canEscape?: true;
  /** Your own character's effect carries a mark, on a creature you are not sent: that one is set, never whose. */
  marked?: true;
  /** Your own character's state that names a creature names none now: it may be put on another. */
  markFree?: true;
}

/**
 * The control part of an effect as `effects.state` sends it (services/effectControl.ts):
 * who controls the target's tokens now (a user id, or null for the DM), the rounds the
 * control has left on the effect's clock (null: as long as the effect), and whether
 * damage to the target owes the effect's save again. `returnsTo` (who gets them back,
 * null for the DM) goes to the GM alone.
 */
export interface EffectControlView {
  controlledBy: string | null;
  remainingRounds: number | null;
  endsOnDamage: boolean;
  returnsTo?: string | null;
}

/** `effects.state`: every effect this member is sent. */
export interface EffectsStateEvent {
  effects: EffectView[];
}

/** `effect.hook`: what a turn hook of an effect says, sent to the GM and the target's owner. */
/** A light from a character's inventory, by the word the server counts its minutes under. */
export type BurningLight = 'torch' | 'candle' | 'lamp' | 'lantern';

export interface EffectHookEvent {
  /** Absent where a character's own feature speaks (services/featureTurn.ts). */
  effectId?: string;
  effect: string;
  text: string;
  characterId?: string;
  tokenId?: string;
  /** The effect one press ends, for the DM and the player alike: a rage that may be over. `sheet:rage`: the one the sheet of `characterId` keeps by hand. */
  ends?: string;
  /** `effect` "Burn time", a light lit from the character's inventory: what burns, and the minutes it has left (0: burned out). For the DM and its holder. */
  burning?: { characterId: string; gear: BurningLight; minutesLeft: number };
  /** `effect` "Save due", for the DM alone: the saves this creature's diseases and poisons ask for now. `effectId` is what `affliction.advance` takes; `hidden`: the players do not know of it. */
  saves?: Array<{ effectId: string; affliction: string; name: string; ability: AbilityKey; dc: number; count: number; hidden: boolean }>;
  /** To the DM: what an asked check or the Search action came to. */
  outcome?: CheckOutcome;
  /** To the DM: a `check.request` ready to send, for a search the table does not roll by itself. */
  ask?: CheckRequest;
  /** `effect` "Mount", to the DM: a rider to bring down from its mount, or one that came off and can be put back (`undo`). */
  ride?: { id: string } | { undo: string };
  /** `effect` "Falling", to the DM: a fall that waits for the DM (`expression` is its dice, null for none; `types`: the total is typed), or one that is over and can be taken back (`undo`). */
  fall?: { id: string; expression: string | null; types?: true } | { undo: string };
}

/** `token.fall`: land a fall the server told of, let a creature fall (its height where `feet` is left out), or take a fall back. */
export type TokenFallRequest = { fallId: string; typed?: { total: number } } | { mapId: string; tokenId: string; feet?: number; typed?: { total: number } } | { undo: string };
/** `token.unseat`: bring down the rider the server told of, one by hand (prone unless told otherwise, or asked for the save), or put one back. */
export type TokenUnseatRequest = { id: string } | { mapId: string; tokenId: string; prone?: boolean; save?: true } | { undo: string };

/** `waits`: a reaction is asked first. `taken`: the damage that got through. */
export type TokenFallAck = { ok: true; fallId: string; waits?: true; taken?: number; prone?: boolean } | { ok: false; error: string };

/** What `time.pass` takes. */
/** `anyway`: a long rest also where a character finished one within 24 hours, or while a broken one waits. */
export type TimePassRequest = { minutes: number } | { rest: 'short' | 'long'; anyway?: true } | WatchedRestEvent | ResumedRestEvent;

/** A creature named to the server: a character, or a token without one. */
export type CreatureRef = { characterId: string } | { tokenId: string };

/**
 * `effect.apply`: one effect put on up to 20 characters or tokens (validators/effects.ts EffectApplySchema).
 * A player names a character of their own as the source and may send neither `hidden`, a source token,
 * a clock nor `control`; on a creature they do not control the campaign's `effects` automation decides
 * (applied, held for the GM as pending, or refused).
 */
export interface EffectApplyRequest {
  targets: CreatureRef[];
  effect: Effect;
  /** The creature an `onlyMarked` rider holds against (Hunter's Mark). */
  markTarget?: CreatureRef;
  /** The cast this is the caster's own effect of: put on once that cast stands, not at all if it is countered. */
  castEventId?: string;
  sourceCharacterId?: string;
  /** GM only. */
  sourceTokenId?: string;
  /** GM only: whose turn start counts the rounds; the caster's where left out. */
  clockTokenId?: string;
  /** With a feature's state: where the player rolls (utils/diceWord.ts). */
  dice?: 'screen' | 'hand';
  /** Held by the source's concentration; needs a source. */
  concentration?: boolean;
  /** GM only: DM only, never sent to a player. */
  hidden?: boolean;
  /** GM only: hand the targets' tokens over while the effect lasts. */
  control?: EffectControlRequest;
}

/**
 * The Control section of Apply effect. `controlledBy`: a player of the campaign, or null for the DM.
 * `returnsTo`: who gets the tokens back (a player, or null for the DM); left out, whoever controls them
 * now. `rounds` (1 to 14400): how long the control lasts on the effect's clock; left out, as long as the
 * effect. `endsOnDamage`: each hit owes the effect's save again (its own save hook, else Wisdom against
 * the source's spell save DC), and a success ends the effect, under the campaign's `effects` automation.
 */
export interface EffectControlRequest {
  controlledBy: string | null;
  returnsTo?: string | null;
  rounds?: number;
  endsOnDamage?: boolean;
}

/** `effect.apply`'s answer: the ids of the rows in force and of those held for the GM. */
export type EffectApplyAck = { ok: true; applied: string[]; pending: string[]; /** What the rules say of a feature's state that went on all the same. */ warning?: string } | { ok: false; error: string; /** Not the server's answer (no connection, none in time). */ local?: true };

/** `character.lasting.give`'s answer. `dies`: the hit point maximum is 0 (the DM decides what that means). */
export type LastingGiveAck = { ok: true; id: string; hp: { current: number; max: number }; dies: boolean } | { ok: false; error: string; local?: true; unsent?: true };
/** `character.lasting.end`'s answer. */
export type LastingEndAck = { ok: true; ended: string[] } | { ok: false; error: string };
/** To the DMs alone: a cast of Greater Restoration or Remove Curse (`eventId`) reached a character that bears changes it ends. */
export interface LastingOffer { characterId: string; eventId: string; name: string; by: LastingSpell; changes: LastingChoice[] }
/** One choice of that offer: the changes it ends (the reductions of one ability score are one), `ability` and `amount` a score's. */
export interface LastingChoice { id: string; ids: string[]; name: string; source: string; kind: LastingKind; ability?: AbilityKey; amount?: number }
/** To the DMs alone: changes ended, and with `eventId` that cast's offer is answered. */
export interface LastingClosed { characterId: string; ids: string[]; eventId?: string }

/** `effect.giveBack`'s answer; the new state comes as `effects.state` and the map. */
export type EffectGiveBackAck = { ok: true } | { ok: false; error: string };

/** `effect.mark`'s answer: where the mark is now (a character's id, or a token's). */
/** An area where no magic works, and what pauses for who is in it (`antimagic.state`, the GM's alone). `byHand`: what the app cannot pause. */
export interface AntimagicField {
  areaId: string; mapId: string; label: string; /** False with the campaign's effects by hand: this is what would pause. */ paused: boolean;
  creatures: Array<{ tokenId: string; name: string; characterId: string | null; effects: Array<{ id: string; name: string }>; items: string[]; gone: boolean; /** On another plane, over the field. */ away?: true; byHand: string[] }>;
}
export type AntimagicListAck = { ok: true; fields: AntimagicField[] } | { ok: false; error: string };
export type EffectDefiedAck = { ok: true; damage: number; applied: boolean } | { ok: false; error: string };
export type EffectMarkAck = { ok: true; markTargetId: string } | { ok: false; error: string };
/** `effect.dispel`'s answer (backend services/effectDispel.ts): whether it ended, and the check where one was rolled, its `dc` only to who is told the spell's level. */
export type EffectDispelAck = { ok: true; ended: boolean; check?: { dc?: number; total: number; bonus: number } } | { ok: false; error: string };
/** `effect.dispel`: Dispel Magic on one effect, with a slot of 3rd to 9th level, from a caster's sheet. */
export interface EffectDispelRequest { id: string; slotLevel: number; casterCharacterId?: string; spellLevel?: number; checkBonus?: number; /** The caster's sheet spent the slot already (Dispel Magic cast from its spell list): nothing more is spent. */ slotSpent?: boolean; /** The check thrown by hand, used where one is needed. */ typed?: TypedRoll }

/**
 * `token.damage` (GM only): one typed hit on a token without a sheet. One part per damage type
 * (a weapon and its riders, utils/rules/effects/attacks.ts attackDamage); `itemId` is the weapon
 * from the Item Library, which gives a part without a type the weapon's, and its traits.
 */
export interface TokenDamageRequest {
  mapId: string;
  tokenId: string;
  parts: Array<{ amount: number; type?: DamageType }>;
  itemId?: string;
  magical?: boolean;
  silvered?: boolean;
  adamantine?: boolean;
  /** A spell deals it. */
  spell?: boolean;
  /** False: no attack deals it (a fall, a trap's save). */
  attack?: boolean;
  /** A trap deals it. */
  trap?: boolean;
  /** The character whose hit this is: a kill is told as `creature.reducedToZero` and its kill hooks act (backend services/featureKill.ts). */
  attackerCharacterId?: string;
  /** The `shareId` of the `area.damage` this applies. */
  shareId?: string;
}

/** What a hit on a token met: each typed part after the defenses, their result lines ("Resisted: piercing ×½ (10 → 5)"), and (GM only) stat block text the rules could not read. */
export interface TokenDefense { parts: PartDefense[]; lines: string[]; unread?: string[] }

/** `token.damage`'s answer; `applied` is false where the campaign keeps effects by hand (the damage went in as sent). */
export type TokenDamageAck = { ok: true; hp: { current: number; max: number; temp: number }; amount: number; applied: boolean; defense: TokenDefense } | { ok: false; error: string };

/**
 * `token.damaged`: a hit on a token. The GM gets `defense` always; a player or spectator gets the
 * event only for a token they are sent, and `defense` only where the campaign's `playersSeeDefenses`
 * is on and no DM-only effect is among its sources. For a token whose hit points are kept back from
 * them (not theirs, bar off) they get no event at all unless they may see its defenses.
 */
/**
 * `creature.reducedToZero`: a character's hit brought a creature to 0 hit points (backend services/featureKill.ts). Sent to the GM
 * and the attacker's owner; the attacker's sheet says its `after: 'critOrKill'` attack notes.
 */
export interface ReducedToZeroEvent { attackerCharacterId: string; targetTokenId?: string; targetCharacterId?: string; targetName: string; hostile: boolean }

export interface TokenDamagedEvent { tokenId: string; mapId: string; amount: number; applied: boolean; defense?: TokenDefense }
