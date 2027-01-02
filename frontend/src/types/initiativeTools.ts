// Added for Mistwarden on 2026-12-26.
/** What the DM asks the server from the initiative panel, as it takes and answers it. All of it is the DM's alone. */

/** `local`: not the server's answer (no connection, none in time). */
type Refused = { ok: false; error: string; local?: true };

/** One opponent of a hidden creature (`stealth.compare`). `passive` null: unknown, and `notices` then too. `mode` and `reasons`, the scene's conditions and the travel pace, are counted in `passive`. */
export interface StealthOpponent {
  tokenId: string;
  name: string;
  passive: number | null;
  mode: 'normal' | 'advantage' | 'disadvantage';
  /** Unconscious, petrified or asleep. */
  unaware?: true;
  /** The hidden one stands in darkness to it. */
  byHearingOnly?: true;
  reasons?: string[];
  /** It sees the hidden one clearly, so that one cannot hide from it; `hiddenBy`, a feature that lets it hide there, in words. Neither on a scene without dynamic lighting. */
  inView?: true;
  hiddenBy?: string;
  notices: boolean | null;
}
/** `pace`: it travels too fast to sneak, so its total does not count (types/beforeFight.ts). */
export interface HiddenCreature { tokenId: string; name: string; total: number; pace?: 'fast' | 'normal'; opponents: StealthOpponent[] }
/** `hints`: the scene's conditions on hearing, which are not counted. */
export type StealthCompareAck = { ok: true; hidden: HiddenCreature[]; hints?: string[] } | Refused;

/** `surprise.suggest`: token ids. `unknown`: no passive Perception to judge by. `byHearingOnly`: not surprised, though it sees no opponent. `reasons`: the scene's conditions and the travel pace counted, for all of them. */
export type SurpriseSuggestAck = { ok: true; surprised: string[]; unknown: string[]; byHearingOnly?: string[]; reasons?: string[] } | Refused;

/** Who takes no XP, and why. */
export interface XpSkipped { characterId: string; name?: string; reason: string }
/** `POST .../xp/preview`. `points` null: unknown. `share`: an equal part for each character that takes XP, rounded down. */
export interface XpPreview {
  /** `awarded`: XP was awarded for this creature already. */
  creatures: Array<{ tokenId: string; name: string; points: number | null; awarded?: boolean }>;
  unknownTokenIds: string[];
  sum: number;
  unknown: number;
  share: { each: number; rest: number; characterIds: string[] } | null;
  skipped: XpSkipped[];
}
/** `POST .../xp/award`: a `requestId` sent again within the hour gets the first answer with `repeated`, and nothing is added. */
export interface XpAwardRequest { requestId: string; characterIds: string[]; pointsEach: number; tokenIds?: string[] }
export interface XpAwarded {
  each: number;
  rest: number;
  /** `reachesLevel`: the points are enough for that level. */
  awarded: Array<{ characterId: string; name: string; experiencePoints: number; reachesLevel: number | null }>;
  skipped: XpSkipped[];
  repeated?: true;
}

/** `POST .../encounter/rate`, the parts the panel reads. `step` null: below the first threshold. */
export interface EncounterRating {
  adjustedXp: number;
  thresholds: Array<{ name: string; xp: number }>;
  step: { index: number; name: string } | null;
  creatures: Array<{ tokenId?: string; name: string }>;
  withoutXp: Array<{ name: string }>;
}
