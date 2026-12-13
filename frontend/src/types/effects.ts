// Added for Mistwarden on 2026-12-12.
import type { Effect } from '@/utils/rules/effects/model';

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
