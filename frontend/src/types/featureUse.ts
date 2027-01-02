// Added for Mistwarden on 2027-01-02.
/** `feature.use`: one use of a feature whose effect says what it does, as the server takes and answers it (backend services/featureUse.ts, validators/featureUse.ts). */

import type { FeatureHealRequest } from './featureHeal';

/** `at`: which one, where the feature has several of the kind. */
type Use = Pick<FeatureHealRequest, 'requestId' | 'characterId' | 'featureIndex' | 'featureName' | 'spend'> & { at?: number };
export type FeatureUseRequest = Use & (
  /** Points or uses for a slot of `level`, or a slot of it for them. */
  | { do: 'trade'; way: 'slot' | 'points'; level: number }
);
export type FeatureUseAck = { ok: true; warning?: string; /** Answered from memory: the earlier use counted. */ repeated?: true } | { ok: false; error: string };
