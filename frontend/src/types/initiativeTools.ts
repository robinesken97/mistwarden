// Added for Mistwarden on 2026-12-26.
/** What the DM asks the server from the initiative panel, as it takes and answers it. All of it is the DM's alone. */

import type { CreatureRef } from '@/types/effects';
import type { AbilityKey } from '@/utils/rules/effects/model';

/** `local`: not the server's answer (no connection, none in time). */
type Refused = { ok: false; error: string; local?: true };

/** `check.request` (backend validators/rollRequests.ts): up to 20 creatures for one roll each. `showDc`: the players asked are told the DC and how it went. */
export interface CheckRequest {
  targets: CreatureRef[];
  check: { kind: 'ability' | 'save'; ability: AbilityKey } | { kind: 'skill'; skill: string; ability?: AbilityKey };
  dc?: number;
  showDc?: boolean;
}
/** The request as the DMs hold it; how it goes on comes as `check.state`. */
export type CheckRequestAck = { ok: true; request: { requestId: string; label: string; creatures: Array<{ creatureId: string; name: string }> } } | Refused;

/** One opponent of a hidden creature (`stealth.compare`). `passive` null: unknown, and `notices` then too. `mode` and `reasons`, the scene's conditions, are counted in `passive`. */
export interface StealthOpponent {
  tokenId: string;
  name: string;
  passive: number | null;
  mode: 'normal' | 'advantage' | 'disadvantage';
  /** Unconscious or petrified. */
  unaware?: true;
  /** The hidden one stands in darkness to it. */
  byHearingOnly?: true;
  reasons?: string[];
  notices: boolean | null;
}
export interface HiddenCreature { tokenId: string; name: string; total: number; opponents: StealthOpponent[] }
/** `hints`: the scene's conditions on hearing, which are not counted. */
export type StealthCompareAck = { ok: true; hidden: HiddenCreature[]; hints?: string[] } | Refused;

/** `surprise.suggest`: token ids. `unknown`: no passive Perception to judge by. `byHearingOnly`: not surprised, though it sees no opponent. `reasons`: the scene's conditions counted, for all of them. */
export type SurpriseSuggestAck = { ok: true; surprised: string[]; unknown: string[]; byHearingOnly?: string[]; reasons?: string[] } | Refused;

/** `initiative.rollGroup`'s answer: which tokens shared a roll. The order comes as `initiative.state`. */
export type GroupRollAck = { ok: true; rolls: Array<{ tokenIds: string[]; value: number }> } | Refused;

/** Who takes no XP, and why. */
export interface XpSkipped { characterId: string; name?: string; reason: string }
/** `POST .../xp/preview`. `points` null: unknown. `share`: an equal part for each character that takes XP, rounded down. */
export interface XpPreview {
  creatures: Array<{ tokenId: string; name: string; points: number | null }>;
  unknownTokenIds: string[];
  sum: number;
  unknown: number;
  share: { each: number; rest: number; characterIds: string[] } | null;
  skipped: XpSkipped[];
}
/** `POST .../xp/award`: a `requestId` sent again within the hour gets the first answer, and nothing is added. */
export interface XpAwardRequest { requestId: string; characterIds: string[]; pointsEach: number }
export interface XpAwarded {
  each: number;
  rest: number;
  /** `reachesLevel`: the points are enough for that level. */
  awarded: Array<{ characterId: string; name: string; experiencePoints: number; reachesLevel: number | null }>;
  skipped: XpSkipped[];
}

/** `POST .../encounter/rate`, the parts the panel reads. `step` null: below the first threshold. */
export interface EncounterRating {
  adjustedXp: number;
  thresholds: Array<{ name: string; xp: number }>;
  step: { index: number; name: string } | null;
  creatures: Array<{ tokenId?: string; name: string }>;
  withoutXp: Array<{ name: string }>;
}
