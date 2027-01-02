// Added for Mistwarden on 2027-01-02.
/**
 * A chase as it is kept (Campaign.chase, services/chaseState.ts) and its arithmetic, as pure functions: whose turn is next, how far a
 * creature may still move, and what a move does to the distances. The rules are in the head of services/chase.ts.
 *
 * A distance is kept for each pair of one that flees and one that follows, never as places on a line: on the map two hunters may
 * come from two sides. One that flees moves away from every hunter, a hunter comes nearer to everyone it hunts, and never past them.
 */

import { z } from 'zod';
import type { RolledDamage } from '../services/randomTables';
import type { Hindrance, TableEffect } from '../validators/randomTables';
import type { TableRules } from './rules/tableRules';

export const CHASE_SIDES = ['flees', 'follows'] as const;
export type ChaseSide = (typeof CHASE_SIDES)[number];
/** How a creature is in the chase, or why no longer. `out`: too exhausted, or the DM's word. */
export const CHASE_STATES = ['in', 'escaped', 'caught', 'gaveUp', 'split', 'out'] as const;
export type ChaseState = (typeof CHASE_STATES)[number];
export const CHASE_SPEEDS = ['walk', 'fly', 'swim', 'climb', 'burrow', 'mount'] as const;
export type ChaseSpeedKind = (typeof CHASE_SPEEDS)[number];
export type ChaseEdge = 'advantage' | 'disadvantage';

export const CHASE_PARTICIPANTS_MAX = 20;
export const CHASE_FEET_MAX = 100_000;
export const CHASE_STEPS_MAX = 40;
/** How many steps back can be taken. */
export const CHASE_HISTORY_MAX = 30;
/** SPRINT_DC: the check after a sprint beyond the free ones. OUT_AT: the level of exhaustion that ends the chase for a creature. */
export const SPRINT_DC = 10;
export const OUT_AT = 5;

/** What a creature did on the turn now, or since its last one ended (`lost`). */
export interface ChaseTurn { moved: number; sprints: number; /** Feet a complication takes from its turn. */ lost: number; /** The action is used: a sprint or a search. */ acted?: true }

export interface ChaseParticipant {
  id: string;
  side: ChaseSide;
  tokenId: string | null;
  characterId: string | null;
  name: string;
  state: ChaseState;
  initiative: number | null;
  /** The speeds its sheet or stat block gives now, a mount's as `mount`. */
  speeds: Partial<Record<ChaseSpeedKind, number>>;
  /** The one it goes at; `byHand`: the DM's number, which no sheet changes. Null: nobody knows it. */
  speed: { kind: ChaseSpeedKind; feet: number | null; byHand?: true };
  /** 3 + its Constitution modifier, at least 1, or the DM's number. */
  freeSprints: number;
  sprints: number;
  turn: ChaseTurn;
  /** Levels of exhaustion this chase brought. */
  exhaustion: number;
  /** The DM's word on whether the players know of it: always, or never; left out, each who was sent its token. */
  shown?: boolean;
  /** The players who were sent its token while the chase ran, by user id. */
  knownTo?: string[];
  /** The DM's word on whether those who follow have it in sight; left out, as the map says. */
  sight?: 'seen' | 'unseen';
  /** What the DM says helps or hinders it in getting away. */
  edge?: { mode: ChaseEdge; why?: string };
  /** A hunter that searches this round: its Perception total. */
  searched?: number;
  /** What is in its way this turn. */
  complication?: string;
  /** The DM's alone. */
  note?: string;
}

export interface ChaseDistance { flees: string; follows: string; feet: number }

/** A check as services/rollRequests.ts asks it. */
export type ChaseCheck = { kind: 'ability' | 'save'; ability: string } | { kind: 'skill'; skill: string };
/** What happens to a creature: what a failure costs, or its way out. */
export interface ChaseCost { exhaustion?: number; feet?: number; damage?: RolledDamage[]; effects?: TableEffect[]; end?: ChaseState }

/**
 * Something that waits. `sprint`: the check after a sprint. `complication`: the d20 for who is next. `hazard`: what is in the way, `coming` until
 * it is met. `escape`: Stealth against those who follow. `outcome`: what came of one of them, for the DM to confirm.
 */
export interface ChaseStep {
  id: string;
  kind: 'sprint' | 'complication' | 'hazard' | 'escape' | 'outcome';
  for: string;
  check?: ChaseCheck;
  dc?: number | null;
  /** The open request it is asked with (`check.request`). */
  requestId?: string;
  text?: string;
  /** What the table's die showed. */
  roll?: number;
  coming?: true;
  cost?: ChaseCost;
  /** Of an escape: what each hunter notices by, and the total rolled. */
  against?: Array<{ name: string; score: number | null; by: 'passive' | 'check' }>;
  total?: number | null;
}

export interface Chase {
  id: string;
  round: number;
  /** In their order. */
  participants: ChaseParticipant[];
  distances: ChaseDistance[];
  /** Whose turn it is; null before the first and, beside a fight, while somebody else acts. */
  currentId: string | null;
  turnId: string;
  /** The fight of the initiative tracker gives the turns (`turnId` is its own). */
  linked?: true;
  steps: ChaseStep[];
  /** The campaign's table of complications; null for none. */
  tableId: string | null;
  note?: string;
  /** A turn has passed: a new initiative no longer chooses who begins. */
  begun?: true;
}

export const freshTurn = (): ChaseTurn => ({ moved: 0, sprints: 0, lost: 0 });
export const isIn = (p: Pick<ChaseParticipant, 'state'> | undefined): boolean => p?.state === 'in';
export const participantOf = (chase: Chase, id: string | null): ChaseParticipant | undefined => chase.participants.find((p) => p.id === id);

/** Nobody flees any more, or nobody follows: the DM's to end. */
export const isOver = ({ participants }: Pick<Chase, 'participants'>): boolean =>
  CHASE_SIDES.some((side) => !participants.some((p) => p.side === side && isIn(p)));

/** The feet still to go this turn; null for a speed nobody knows. */
export function feetLeft(p: Pick<ChaseParticipant, 'speed' | 'turn'>, sprints = p.turn.sprints): number | null {
  return p.speed.feet === null ? null : Math.max(0, p.speed.feet * (1 + sprints) - p.turn.lost - p.turn.moved);
}

/** How many of this turn's sprints were beyond the free ones, each of which asks for a check as the turn ends. */
export const sprintsOwed = (p: ChaseParticipant, rules: Pick<TableRules, 'chaseSprintLimit'>): number =>
  (rules.chaseSprintLimit ? Math.min(p.turn.sprints, Math.max(0, p.sprints - p.freeSprints)) : 0);

export const freeSprintsOf = (conModifier: number): number => Math.max(1, 3 + conModifier);

/** The distances after `p` went `feet`. */
export function movedBy(distances: readonly ChaseDistance[], p: Pick<ChaseParticipant, 'id' | 'side'>, feet: number): ChaseDistance[] {
  return distances.map((d) => {
    if (d[p.side] !== p.id) return d;
    return { ...d, feet: Math.min(CHASE_FEET_MAX, Math.max(0, d.feet + (p.side === 'flees' ? feet : -feet))) };
  });
}

/** The next in the order still in the chase after `id` (null: the first), and whether the order began anew on the way. */
export function nextAfter(participants: readonly ChaseParticipant[], id: string | null): { next: ChaseParticipant | null; wraps: boolean } {
  const at = participants.findIndex((p) => p.id === id);
  const later = participants.slice(at + 1).find(isIn);
  if (later) return { next: later, wraps: false };
  return { next: participants.find(isIn) ?? null, wraps: at >= 0 };
}

/** Highest initiative first, one without a value last; equals stay as they stand. */
export const inOrder = (participants: readonly ChaseParticipant[]): ChaseParticipant[] =>
  [...participants].sort((a, b) => (b.initiative ?? -Infinity) - (a.initiative ?? -Infinity) || 0);

/** What a table's result puts in the way. */
export function hazardOf(steps: ReadonlyArray<{ result: string; given?: { hindrance?: Hindrance } }>, damage?: RolledDamage[], effects?: TableEffect[]): Pick<ChaseStep, 'text' | 'check' | 'dc' | 'cost'> {
  const hindrance = [...steps].reverse().find((s) => s.given?.hindrance)?.given?.hindrance;
  const { dc, ...check } = hindrance?.check ?? { dc: undefined };
  const cost: ChaseCost = { ...(hindrance?.feet && { feet: hindrance.feet }), ...(damage?.length && { damage }), ...(effects?.length && { effects }) };
  return {
    text: steps.map((s) => s.result).join(' ').slice(0, 1000),
    ...(hindrance?.check && { check: check as ChaseCheck, dc }),
    ...(Object.keys(cost).length > 0 && { cost }),
  };
}

// ── In a campaign archive ──

const text = (max: number) => z.string().max(max);
const count = (max: number) => z.number().int().min(0).max(max);
const ArchivedParticipant = z.object({
  id: text(100).min(1), side: z.enum(CHASE_SIDES), tokenId: text(100).nullable().catch(null), name: text(200), state: z.enum(CHASE_STATES),
  initiative: z.number().min(-1000).max(1000).nullable().catch(null),
  speed: z.object({ kind: z.enum(CHASE_SPEEDS), feet: count(10_000).nullable(), byHand: z.literal(true).optional() }).strip(),
  freeSprints: count(100), sprints: count(1000), exhaustion: count(6),
  turn: z.object({ moved: count(CHASE_FEET_MAX), sprints: count(100), lost: count(CHASE_FEET_MAX), acted: z.literal(true).optional() }).strip().catch(freshTurn),
  shown: z.boolean().optional().catch(undefined), sight: z.enum(['seen', 'unseen']).optional().catch(undefined),
  edge: z.object({ mode: z.enum(['advantage', 'disadvantage']), why: text(200).optional() }).strip().optional().catch(undefined),
  note: text(1000).optional().catch(undefined),
}).strip();
const ArchivedChase = z.object({
  round: z.number().int().min(1).max(100_000), participants: z.array(ArchivedParticipant).min(1).max(CHASE_PARTICIPANTS_MAX),
  distances: z.array(z.object({ flees: text(100), follows: text(100), feet: count(CHASE_FEET_MAX) }).strip()).max(CHASE_PARTICIPANTS_MAX ** 2),
  currentId: text(100).nullable().catch(null), tableId: text(100).nullable().catch(null), note: text(4000).optional().catch(undefined), begun: z.literal(true).optional().catch(undefined),
}).strip();

/** The chase as an archive carries it: no steps that wait, no way back, nobody's account, and no sheet, which an archive has none of. */
export function chaseForArchive(chase: Chase | null): object | null {
  if (!chase) return null;
  const { round, participants, distances, currentId, tableId, note, begun } = chase;
  return {
    round, distances, currentId, tableId, ...(note && { note }), ...(begun && { begun }),
    participants: participants.map(({ characterId: _sheet, knownTo: _known, speeds: _speeds, complication: _way, searched: _search, ...p }) => p),
  };
}

/** An archive's chase in the import's campaign, by its tokens' and its table's new ids; null for none that can be read. A creature whose token did not come along stays by its name. */
export function importedChase(raw: unknown, newId: () => string, tokenOf: (id: string) => string | undefined, tableOf: (id: string) => string | undefined): Chase | null {
  const parsed = ArchivedChase.safeParse(raw);
  if (!parsed.success) return null;
  const { participants, distances, currentId, tableId, ...rest } = parsed.data;
  const ids = new Map(participants.map((p) => [p.id, newId()]));
  const sides = new Map(participants.map((p) => [p.id, p.side]));
  return {
    ...rest, id: newId(), turnId: newId(), steps: [], tableId: (tableId && tableOf(tableId)) || null, currentId: (currentId && ids.get(currentId)) || null,
    participants: participants.map((p) => ({ ...p, id: ids.get(p.id)!, tokenId: (p.tokenId && tokenOf(p.tokenId)) || null, characterId: null, speeds: {}, speed: { ...p.speed, byHand: true } })),
    distances: distances.flatMap((d) => (sides.get(d.flees) === 'flees' && sides.get(d.follows) === 'follows' ? [{ flees: ids.get(d.flees)!, follows: ids.get(d.follows)!, feet: d.feet }] : [])),
  };
}
