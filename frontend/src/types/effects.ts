// Added for Mistwarden on 2026-12-12.
import type { DamageType, Effect } from '@/utils/rules/effects/model';
import type { PartDefense } from '@/utils/rules/effects/res';

/**
 * One effect of the table as `effects.state` sends it (services/effects.ts
 * on the server): on a character or on a token that has none, with what is
 * left of its rounds. The GM's copy also says where it came from.
 */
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
}

/** `effects.state`: every effect this member is sent. */
export interface EffectsStateEvent {
  effects: EffectView[];
}

/** `effect.hook`: what a turn hook of an effect says, sent to the GM and the target's owner. */
export interface EffectHookEvent {
  /** Absent where a character's own feature speaks (services/featureTurn.ts). */
  effectId?: string;
  effect: string;
  text: string;
  characterId?: string;
  tokenId?: string;
}

/** What `time.pass` takes. */
export type TimePassRequest = { minutes: number } | { rest: 'short' | 'long' };

/** A creature named to the server: a character, or a token without one. */
export type CreatureRef = { characterId: string } | { tokenId: string };

/** `effect.mark`'s answer: where the mark is now (a character's id, or a token's). */
export type EffectMarkAck = { ok: true; markTargetId: string } | { ok: false; error: string };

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
}

/** What a hit on a token met: each typed part after the defenses, their result lines ("Resisted: piercing ×½ (10 → 5)"), and (GM only) stat block text the rules could not read. */
export interface TokenDefense { parts: PartDefense[]; lines: string[]; unread?: string[] }

/** `token.damage`'s answer; `applied` is false where the campaign keeps effects by hand (the damage went in as sent). */
export type TokenDamageAck = { ok: true; hp: { current: number; max: number; temp: number }; amount: number; applied: boolean; defense: TokenDefense } | { ok: false; error: string };

/**
 * `token.damaged`: a hit on a token. The GM gets `defense` always; a player or spectator gets the
 * event only for a token they are sent, and `defense` only where the campaign's `playersSeeDefenses`
 * is on and no DM-only effect is among its sources.
 */
export interface TokenDamagedEvent { tokenId: string; mapId: string; amount: number; applied: boolean; defense?: TokenDefense }
