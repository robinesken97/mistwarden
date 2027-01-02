// Added for Mistwarden on 2027-01-02.
/**
 * A chase as the server sends and answers it (backend services/chase.ts, services/chaseView.ts, utils/chase.ts; the rules in
 * backend/docs/WEBSOCKET_DOCUMENTATION.md, "Chases"). `chase.state` carries the whole of it each time, for the DM everything and for a
 * player what they know of.
 */

import type { DamageType } from '@/utils/rules/effects/model';
import type { RolledDamage, TableEffect } from '@/types/rollTables';

export type ChaseSide = 'flees' | 'follows';
/** `in`, or how it left. `out`: too exhausted, or the DM's word. */
export type ChaseParticipantState = 'in' | 'escaped' | 'caught' | 'gaveUp' | 'split' | 'out';
export type ChaseSpeedKind = 'walk' | 'fly' | 'swim' | 'climb' | 'burrow' | 'mount';
/** `feet` null: nobody knows it. `byHand`: the DM's number, which no sheet changes. */
export interface ChaseSpeed { kind: ChaseSpeedKind; feet: number | null; byHand?: true }
/** `lost`: the feet something in the way takes from this turn. `acted`: a sprint or a search used the action, `bonus`: a sprint the bonus action. */
export interface ChaseTurn { moved: number; sprints: number; lost: number; acted?: true; bonus?: true }
/** Of two participants, by their ids. */
export interface ChaseDistance { flees: string; follows: string; feet: number }

interface Numbers {
  speed: ChaseSpeed;
  /** What the sheet or stat block gives, for a choice of `speed.kind`. */
  speeds: Partial<Record<ChaseSpeedKind, number>>;
  turn: ChaseTurn;
  freeSprints: number;
  sprints: number;
  /** Levels this chase brought. */
  exhaustion: number;
  initiative: number | null;
}
interface Named { id: string; side: ChaseSide; name: string; state: ChaseParticipantState; /** What is in its way this turn. */ complication?: string }

export interface ChaseParticipantForGm extends Named, Numbers {
  tokenId: string | null;
  characterId: string | null;
  /** The DM's word: known to every player, or to none. Left out, to whoever was sent its token. */
  shown?: boolean;
  knownTo?: string[];
  /** Its name is hidden from the players. */
  masked?: true;
  /** The DM's word on whether the hunters have it in sight; left out, as the map says. */
  sight?: 'seen' | 'unseen';
  edge?: { mode: 'advantage' | 'disadvantage'; why?: string };
  /** A hunter's Perception total of this round. */
  searched?: number;
  note?: string;
}
/** Of the player's own creatures (`mine`) the numbers too. */
export interface ChaseParticipantForPlayer extends Named, Partial<Numbers> {
  tokenId?: string;
  mine?: true;
  feetLeft?: number | null;
  /** The Constitution checks this turn owes as it ends: more than 0, and End turn may carry a typed total. */
  owed?: number;
  searched?: true;
}

export type ChaseCheck = { kind: 'ability' | 'save'; ability: string } | { kind: 'skill'; skill: string };
export interface ChaseCost { exhaustion?: number; feet?: number; damage?: RolledDamage[]; effects?: TableEffect[]; end?: ChaseParticipantState }
/**
 * What waits, the DM's alone. `sprint`, `escape`: a check that is asked (`requestId`, the card of `check.state`). `complication`: the d20 for `for` is to
 * roll (`chase.complication`). `hazard`: what came up, `coming` until it is met. `outcome`: the DM's to apply or skip.
 */
export interface ChaseStep {
  id: string;
  kind: 'sprint' | 'complication' | 'hazard' | 'escape' | 'outcome';
  for: string;
  check?: ChaseCheck;
  dc?: number | null;
  requestId?: string;
  text?: string;
  roll?: number;
  coming?: true;
  cost?: ChaseCost;
  against?: Array<{ name: string; score: number | null; by: 'passive' | 'check' }>;
  total?: number | null;
}

interface Common<P> {
  id: string;
  round: number;
  /** In their order. */
  participants: P[];
  distances: ChaseDistance[];
  /** Null while somebody acts whom the reader does not know of, or who has no part in it. */
  currentId: string | null;
  /** The initiative tracker gives the turns. */
  linked?: true;
}
export interface ChaseForGm extends Common<ChaseParticipantForGm> {
  turnId: string;
  steps: ChaseStep[];
  tableId: string | null;
  note?: string;
  /** Nobody flees any more, or nobody follows. */
  over: boolean;
  owed: number;
  /** What each of the DM's events that is a step names, so that a second press does nothing. */
  stepsLeft: number;
  undo: { what: string; stepsLeft: number } | null;
}
export interface ChaseForPlayer extends Common<ChaseParticipantForPlayer> {
  /** On their own creature's turn alone. */
  turnId?: string;
  /** Their move of this turn can be taken back. */
  undo?: true;
}
export interface ChaseStateEvent { chase: ChaseForGm | ChaseForPlayer | null }

/** Only the DM's copy has the steps. */
export const isGmChase = (chase: ChaseForGm | ChaseForPlayer): chase is ChaseForGm => 'steps' in chase;

// ── What the client sends ──

/** On the DM's events: `stepsLeft` of the chase as it is on the page. Refused where something has happened since. */
interface Pressed { stepsLeft?: number }

type Typed = { total: number; natural?: 1 | 20 };
type SpeedChoice = { kind?: ChaseSpeedKind; feet?: number };
export type ChaseJoining = ({ tokenId: string } | { characterId: string }) & { side: ChaseSide; speed?: SpeedChoice; initiative?: number; shown?: boolean };
/** In `chase.start` and `chase.add` each is named by its token or sheet as it joins, or in a chase that runs by its id. */
interface Distances { distance?: number; distances?: ChaseDistance[] }
/** `table`: the app's own for a town or the wild, one of the campaign's by id, or none. */
export interface ChaseStartRequest extends Distances { participants: ChaseJoining[]; table?: 'town' | 'wild' | (string & {}) | null; note?: string }
export interface ChaseAddRequest extends Distances, Pressed { participants: ChaseJoining[] }
export interface ChaseEditRequest extends Pressed {
  participantId?: string;
  /** `null` takes the DM's word back. */
  patch?: {
    state?: ChaseParticipantState; speed?: SpeedChoice | null; initiative?: number | null; freeSprints?: number; sprints?: number; lost?: number;
    shown?: boolean | null; sight?: 'seen' | 'unseen' | null; edge?: { mode: 'advantage' | 'disadvantage'; why?: string } | null; note?: string;
  };
  distances?: ChaseDistance[];
  fromMap?: true;
  table?: 'town' | 'wild' | (string & {}) | null;
  note?: string;
}
export interface ChaseMoveRequest extends Pressed { participantId: string; turnId: string; /** Left out: all it has left. */ feet?: number; sprint?: true; /** The sprint as a bonus action. */ bonus?: true }
export interface ChaseOneRequest extends Pressed { participantId: string }
export interface ChaseEndRequest extends Pressed { fight?: true }
export interface ChaseEndTurnRequest { turnId: string; /** Not beside a fight. */ typed?: Typed; skipCards?: boolean }
export interface ChaseSearchRequest extends Pressed { participantId: string; turnId: string; typed?: Typed }
export interface ChaseInitiativeRequest extends Pressed { participantId: string; typed?: Typed }
export interface ChaseComplicationRequest extends Pressed { participantId?: string; /** What the table's die showed. */ total?: number }
/** One of `skip`, `ask`, `passed`, `total` and `apply`. */
export interface ChaseSettleRequest extends Pressed {
  stepId: string; skip?: true; ask?: true; passed?: boolean; total?: number;
  apply?: { exhaustion?: number; feet?: number; damage?: Array<{ amount: number; type: DamageType | null }>; effects?: false };
}

export type ChaseAck<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
