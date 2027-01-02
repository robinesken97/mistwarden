// Added for Mistwarden on 2027-01-02.
/** The payloads of a chase (services/chase.ts). */

import { z } from 'zod';
import { CHASE_FEET_MAX, CHASE_PARTICIPANTS_MAX, CHASE_SIDES, CHASE_SPEEDS, CHASE_STATES } from '../utils/chase';
import { DAMAGE_TYPES } from '../utils/rules/effects/model';
import { TypedRollSchema } from './typedRoll';

const id = z.string().min(1).max(100);
const wrongFeet = { error: `A distance is a whole number of feet from 0 to ${CHASE_FEET_MAX.toLocaleString('en-US')}` };
const feet = z.number(wrongFeet).int(wrongFeet).min(0, wrongFeet).max(CHASE_FEET_MAX, wrongFeet);
const wrongSpeed = { error: 'A speed is a whole number of feet from 0 to 10,000' };
const speed = z.object({ kind: z.enum(CHASE_SPEEDS, { error: `A speed is one of ${CHASE_SPEEDS.join(', ')}` }).optional(), feet: z.number(wrongSpeed).int(wrongSpeed).min(0, wrongSpeed).max(10_000, wrongSpeed).optional() }).strict()
  .refine((s) => s.kind !== undefined || s.feet !== undefined, { error: 'Give the kind of speed or its feet' });
const initiative = z.number({ error: 'initiative must be a number' }).min(-1000).max(1000);
const sprints = z.number({ error: 'The sprints are a whole number from 0 to 100' }).int().min(0).max(100);
const note = z.string().trim().max(1000, { error: 'A note is at most 1,000 characters' });

/** What the GM's page had as they pressed (`stepsLeft` of chase.state), on each of their events that is a step: another since, and nothing is done. */
const stepsLeft = z.number().int().min(0).optional();

/** Who takes part: a token, or a sheet without one. `speed.feet` is the DM's number, `kind` alone takes the sheet's. `shown`: whether the players know of it; left out, as they are sent its token. */
const joins = { side: z.enum(CHASE_SIDES, { error: 'side is flees or follows' }), speed: speed.optional(), initiative: initiative.optional(), shown: z.boolean().optional() };
const participant = z.union([z.object({ tokenId: id, ...joins }).strict(), z.object({ characterId: id, ...joins }).strict()], { error: 'Each who takes part is { tokenId, side } or { characterId, side }' });
/** A distance typed for one pair, each named by its token or sheet as in `participants`, or in a chase that runs by its id there. */
const pair = z.object({ flees: id, follows: id, feet }).strict();
const pairs = z.array(pair).max(CHASE_PARTICIPANTS_MAX ** 2);
/** The app's own table for a town or the wild (services/chaseTables.ts), one of the campaign's by id, or none. */
const table = z.union([z.enum(['town', 'wild']), id]).nullable();

/** `chase.start`. `distance`: for each pair without one of its own that does not stand on one map. */
export const ChaseStartSchema = z.object({
  participants: z.array(participant).min(2, { error: 'A chase needs somebody who flees and somebody who follows' }).max(CHASE_PARTICIPANTS_MAX, { error: `At most ${CHASE_PARTICIPANTS_MAX} creatures take part` }),
  distance: feet.optional(),
  distances: pairs.optional(),
  table: table.optional(),
  note: note.optional(),
}).strict();
export type ChaseStart = z.infer<typeof ChaseStartSchema>;
export type ChaseJoins = ChaseStart['participants'][number];

/** `chase.add`: more creatures into the chase that runs. */
export const ChaseAddSchema = z.object({ stepsLeft, participants: z.array(participant).min(1).max(CHASE_PARTICIPANTS_MAX), distance: feet.optional(), distances: pairs.optional() }).strict();
export type ChaseAdd = z.infer<typeof ChaseAddSchema>;

/** `chase.remove`, and `chase.escape`: one creature tries to get away now. */
export const ChaseOneSchema = z.object({ stepsLeft, participantId: id }).strict();
export type ChaseOne = z.infer<typeof ChaseOneSchema>;

/** `chase.edit`: everything the DM sets by hand. `null` takes a word of the DM's back. `fromMap`: every distance read off the map again. */
export const ChaseEditSchema = z.object({
  stepsLeft,
  participantId: id.optional(),
  patch: z.object({
    state: z.enum(CHASE_STATES, { error: `state is one of ${CHASE_STATES.join(', ')}` }).optional(),
    speed: speed.nullable().optional(),
    initiative: initiative.nullable().optional(),
    freeSprints: sprints.optional(),
    sprints: sprints.optional(),
    lost: feet.optional(),
    shown: z.boolean().nullable().optional(),
    sight: z.enum(['seen', 'unseen'], { error: 'sight is seen or unseen' }).nullable().optional(),
    edge: z.object({ mode: z.enum(['advantage', 'disadvantage'], { error: 'mode is advantage or disadvantage' }), why: z.string().trim().max(200).optional() }).strict().nullable().optional(),
    note: note.optional(),
  }).strict().optional(),
  distances: pairs.optional(),
  fromMap: z.literal(true).optional(),
  table: table.optional(),
  note: note.optional(),
}).strict()
  .refine((e) => (e.participantId === undefined) === (e.patch === undefined), { error: 'A change to a creature names it: participantId and patch go together' })
  .refine((e) => Object.keys(e).some((key) => key !== 'stepsLeft'), { error: 'Nothing to change' });
export type ChaseEdit = z.infer<typeof ChaseEditSchema>;

/** `chase.move`, on the creature's own turn. `feet` left out: all it has left. `sprint`: first, its speed once more; `bonus`: as a bonus action. */
export const ChaseMoveSchema = z.object({ stepsLeft, participantId: id, turnId: id, feet: feet.optional(), sprint: z.literal(true).optional(), bonus: z.literal(true).optional() }).strict()
  .refine((m) => !m.bonus || m.sprint, { error: 'bonus goes with a sprint' });
export type ChaseMove = z.infer<typeof ChaseMoveSchema>;

/** `chase.endTurn`. `typed`: the Constitution total thrown with real dice, where the turn owes one; not beside a fight. */
export const ChaseEndTurnSchema = z.object({ turnId: id, typed: TypedRollSchema.optional(), skipCards: z.boolean().optional() }).strict();
export type ChaseEndTurn = z.infer<typeof ChaseEndTurnSchema>;

/** `chase.search`: a hunter's action, a Perception check in place of its passive one this round. */
export const ChaseSearchSchema = z.object({ stepsLeft, participantId: id, turnId: id, typed: TypedRollSchema.optional() }).strict();
export type ChaseSearch = z.infer<typeof ChaseSearchSchema>;

/** `chase.initiative`: one roll for the order, in the app or typed. Only without a fight. */
export const ChaseInitiativeSchema = z.object({ stepsLeft, participantId: id, typed: TypedRollSchema.optional() }).strict();
export type ChaseInitiative = z.infer<typeof ChaseInitiativeSchema>;

/** `chase.complication`: the DM rolls on the table for a creature, or types the die. `participantId` left out: the one it waits for, else the next. */
export const ChaseComplicationSchema = z.object({ stepsLeft, participantId: id.optional(), total: z.number().int().min(-10_000).max(10_000).optional() }).strict();
export type ChaseComplication = z.infer<typeof ChaseComplicationSchema>;

/**
 * `chase.settle`: the DM's word on a step that waits. `skip`: nothing comes of it. `ask`: a hazard that is coming is met, or a check is asked
 * again. `passed` or `total`: how a check went. `apply`: an outcome happens, with the DM's numbers where given.
 */
export const ChaseSettleSchema = z.object({
  stepsLeft,
  stepId: id,
  skip: z.literal(true).optional(),
  ask: z.literal(true).optional(),
  passed: z.boolean().optional(),
  total: z.number().int().min(-100).max(1000).optional(),
  apply: z.object({
    exhaustion: z.number().int().min(0).max(5).optional(), feet: feet.optional(),
    damage: z.array(z.object({ amount: z.number().int().min(0).max(100_000), type: z.enum(DAMAGE_TYPES).nullable() }).strict()).max(DAMAGE_TYPES.length + 1).optional(),
    effects: z.literal(false).optional(),
  }).strict().optional(),
}).strict().refine((s) => [s.skip, s.ask, s.passed ?? s.total, s.apply].filter((v) => v !== undefined).length === 1, { error: 'Say one thing: skip, ask, passed, total or apply' });
export type ChaseSettle = z.infer<typeof ChaseSettleSchema>;

/** `chase.undo`: the last step is taken back. */
export const ChaseUndoSchema = z.object({ stepsLeft }).strict();
export type ChaseUndo = z.infer<typeof ChaseUndoSchema>;

/** `chase.end`. `fight`: those still in it go into the initiative order, as they stand here, and the fight starts. */
export const ChaseEndSchema = z.object({ stepsLeft, fight: z.literal(true).optional() }).strict();
export type ChaseEnd = z.infer<typeof ChaseEndSchema>;
