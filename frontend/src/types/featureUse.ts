// Added for Mistwarden on 2027-01-02.
/** `feature.use`: one use of a feature whose effect says what it does, as the server takes and answers it (backend services/featureUse.ts, validators/featureUse.ts). */

import type { TypedRoll } from '.';
import type { FeatureHealRequest } from './featureHeal';

type Creature = { tokenId: string } | { characterId: string };
/** `which`: which one, where the feature has several of the kind. */
type Use = Pick<FeatureHealRequest, 'requestId' | 'characterId' | 'featureIndex' | 'featureName' | 'spend'> & { which?: number };
export type FeatureUseRequest = Use & (
  /** Points or uses for a slot of `level`, or a slot of it for them. */
  | { do: 'trade'; way: 'slot' | 'points'; level: number }
  /** So many points of a price that is chosen, on `target` where it falls on another creature. `typed`: what its dice showed at the table. */
  | { do: 'spend'; points: number; target?: Creature; typed?: TypedRoll }
  /** The point its aura or area is placed at, in map pixels; `area.move` moves it. `typed`: what the dice of its temporary hit points showed at the table. */
  | { do: 'place'; mapId: string; at: { x: number; y: number }; typed?: TypedRoll }
  /** The creature whose defenses the feature shows. */
  | { do: 'study'; target: Creature }
  /** The item the feature makes. */
  | { do: 'make' }
  /** The feature's dice rolled ahead of time, anew. `ask`: only answers what it rolls; `typed`: what each die showed at the table. */
  | { do: 'rollAhead'; ask?: boolean; typed?: number[] }
  /** One of them, by its id, for another creature's roll. */
  | { do: 'spendAhead'; die: string }
  /** The ally that may attack or move at once: a card asks its player. */
  | { do: 'order'; target: Creature }
);
export type FeatureUseAck = { ok: true; warning?: string; /** A card asks first: nothing is spent yet. */ asked?: true; /** What the creature studied is immune, resistant and vulnerable to, in words; for this player alone. */ shown?: Record<'immunities' | 'resistances' | 'vulnerabilities' | 'conditions', string[]>; /** What `ask` is answered: the dice it rolls. Nothing is rolled or spent. */ expression?: string; /** Answered from memory: the earlier use counted. */ repeated?: true } | { ok: false; error: string };
