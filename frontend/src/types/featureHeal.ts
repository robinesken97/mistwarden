// Added for Mistwarden on 2026-12-25.
/** `feature.heal`: one use of a feature that heals, as the server takes and answers it (backend services/featureHeal.ts, validators/featureHeal.ts). */

/** `points` and `cures` (Lay on Hands: 5 points each, a disease or a poison ended) where the feature's user chooses them. */
export interface FeatureHealTarget { tokenId?: string; characterId?: string; points?: number; cures?: number }

export interface FeatureHealRequest {
  /** The client's own id of this use: sent again with it, nothing is spent or healed twice. */
  requestId: string;
  characterId: string;
  featureIndex: number;
  featureName: string;
  /** Left out: the character itself. */
  targets?: FeatureHealTarget[];
  /** The answer to a question asked back. */
  anyway?: true;
  /** False keeps the action in suggest mode. */
  spend?: boolean;
}

/** `gained` only where the sender reads that creature's hit points. `ask`: nothing was spent; `anyway` goes on. */
export type FeatureHealAck =
  | { ok: true; total: number; points?: { spent: number; left: number }; healed: Array<{ tokenId?: string; characterId?: string; gained?: number }>; warning?: string; /** Answered from memory: the earlier use counted. */ repeated?: true }
  | { ok: false; error: string; ask?: 'range' | 'cures' };
