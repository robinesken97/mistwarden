// Added for Mistwarden on 2026-12-25.
/** What the DM does to a creature from its token menu or card, as the server takes and answers it. All of it is the DM's alone. */

import type { SharedFact } from '@/utils/tokenMask';
import type { CreatureRef } from '@/types/effects';
import type { DamageType } from '@/utils/rules/effects/model';
import type { Weakness } from '@/utils/rules/creatureTraits';

type Refused = { ok: false; error: string; /** Not the server's answer (no connection, none in time). */ local?: true };

/** `initiative.rollGroup`'s answer: which tokens shared a roll. The order comes as `initiative.state`. */
export type GroupRollAck = { ok: true; rolls: Array<{ tokenIds: string[]; value: number }> } | Refused;

/** `breath.out`'s answer: the effect that counts the last rounds, `hidden` from the players or not. */
export type BreathOutAck = { ok: true; id: string; hidden: boolean; constitutionModifier: number; rounds: number; holdBreathSeconds: number } | Refused;

/** `undead.weakness`: what befalls one creature. */
export interface WeaknessRequest { mapId: string; tokenId: string; weakness: Weakness }
/** Its answer: the damage after defenses (`byHand` where the token keeps no hit points), the effect set, or the end of it. */
export type WeaknessAck = { ok: true; damage?: { amount: number; type: DamageType; byHand?: true }; effectId?: string; destroyed?: true; note?: string } | Refused;

/** `affliction.apply`: one disease, poison or madness (constants/afflictions.ts) on up to 20 creatures. */
export interface AfflictionApplyRequest {
  affliction: string;
  targets: CreatureRef[];
  hidden?: boolean;
  /** A disease before its symptoms show. */
  incubating?: boolean;
  /** Drow poison: the save failed by 5 or more. */
  failedByFive?: boolean;
}
/** What became of one creature. No `id`: nothing stays on it, or it is immune. */
export interface AfflictedTarget { target: CreatureRef; id?: string; immune?: string; text: string[] }
export type AfflictionApplyAck = { ok: true; targets: AfflictedTarget[] } | Refused;

/** `affliction.advance`: one step of one creature's affliction. Without `result` the server rolls the save. */
export interface AfflictionAdvanceRequest { id: string; result?: 'success' | 'failure'; /** Sight Rot: a dose of Eyebright put on before this rest. */ ointment?: boolean }
export type AfflictionAdvanceAck = { ok: true; recovered: boolean; id?: string; save?: { total: number | null; passed: boolean }; text: string[] } | Refused;

/** `condition.source`: the creature a Charmed or Frightened set by hand comes from, null for none. */
export interface ConditionSourceRequest { tokenId: string; condition: 'charmed' | 'frightened'; sourceTokenId: string | null }

/** A fact of a stat block the DM may share with the players (`token.facts.get`), as it reads now. */
export interface FactOffered { fact: SharedFact; text: string; shared: boolean }
/** `token.fact.share`: one fact, shared or taken back. Answered with the whole list. */
export interface FactShareRequest { mapId: string; tokenId: string; fact: SharedFact; shared: boolean }
export type FactsAck = { ok: true; facts: FactOffered[] } | Refused;
