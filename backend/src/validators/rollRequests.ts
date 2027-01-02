// Added for Mistwarden on 2026-12-25.
/** The payloads of the DM's roll requests (services/rollRequests.ts). */

import { TypedRollSchema } from './typedRoll';
import { z } from 'zod';
import { ABILITY_KEYS, FIFTH_EDITION_SKILLS, MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE } from '../utils/rules/fifthEdition';
import { EFFECT_TARGETS_MAX } from './effects';
import { heldDieFields } from './dice';
import { DOOR_NOT_SECRET, TRAP_NOT_FOUND } from './traps';

const id = z.string().min(1).max(100);
const ability = z.enum(ABILITY_KEYS, { error: 'ability must be str, dex, con, int, wis or cha' });
const skill = z.string().refine((key) => FIFTH_EDITION_SKILLS.some((s) => s.key === key), { error: 'skill must be one of the eighteen skills' });

/** The highest DC a request may name. */
export const CHECK_DC_MAX = 99;

/** SRD 5.1, Blinded: "automatically fails any ability check that requires sight". */
const sight = z.literal(true).optional();

/** Thieves' tools, under any spelling of the apostrophe. */
export const isThievesTools = (tool: string): boolean => /^\s*thie(?:f|ves)['’]?s?['’]?\s+tools\s*$/i.test(tool);

/**
 * What is asked: an ability check, a skill check (`ability` in place of the skill's own), a check with a tool (Dexterity for
 * thieves' tools where no ability is named, any other tool needs one) or a saving throw. `sight`: the check needs sight.
 */
export const AskedCheckSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ability'), ability, sight }).strict(),
  z.object({ kind: z.literal('skill'), skill, ability: ability.optional(), sight }).strict(),
  z.object({ kind: z.literal('tool'), tool: z.string().trim().min(1).max(60), ability: ability.optional(), sight }).strict(),
  z.object({ kind: z.literal('save'), ability }).strict(),
], { error: 'check must be an ability check, a skill check, a check with a tool or a saving throw' })
  .refine((c) => c.kind !== 'tool' || c.ability !== undefined || isThievesTools(c.tool), { error: 'Name the ability the tool is used with' });
export type AskedCheck = z.infer<typeof AskedCheckSchema>;

/** A creature asked, as `effect.apply` names one. `helped`: another helps it (SRD 5.1, Working Together), so it has advantage. */
const helped = z.literal(true).optional();
const target = z.union([z.object({ characterId: id, helped }).strict(), z.object({ tokenId: id, helped }).strict()]);

/**
 * What the check is for (services/checkPurposes.ts), told to the DMs alone: to find a trap, a secret door or a creature that
 * hides (without `tokenId` any of the other side), against another creature's own check, or to disarm a trap (`setsOff`: a failure
 * sets it off at the creature). Each brings what the total is compared with.
 */
export const CheckPurposeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('trap'), areaId: z.uuid({ error: TRAP_NOT_FOUND }) }).strict(),
  z.object({ kind: z.literal('secretDoor'), mapId: z.uuid({ error: DOOR_NOT_SECRET }), wallId: z.uuid({ error: DOOR_NOT_SECRET }) }).strict(),
  z.object({ kind: z.literal('hidden'), tokenId: id.optional() }).strict(),
  z.object({ kind: z.literal('contest'), against: target, check: AskedCheckSchema }).strict(),
  z.object({ kind: z.literal('disarm'), areaId: z.uuid({ error: TRAP_NOT_FOUND }), setsOff: z.boolean().optional() }).strict(),
], { error: 'purpose must be a trap, a secretDoor, a hidden creature, a contest or to disarm a trap' });
export type CheckPurpose = z.infer<typeof CheckPurposeSchema>;

/**
 * `check.request`: the DM asks characters or tokens (at most EFFECT_TARGETS_MAX) for one roll each. `showDc`: the players asked are
 * told the DC and how it went; never for something to find, as the DC would tell of it.
 */
export const CheckRequestSchema = z.object({
  targets: z.array(target).min(1).max(EFFECT_TARGETS_MAX),
  check: AskedCheckSchema,
  dc: z.number().int().min(1).max(CHECK_DC_MAX).optional(),
  showDc: z.boolean().optional(),
  purpose: CheckPurposeSchema.optional(),
}).strict()
  .refine((r) => !r.purpose || r.dc === undefined, { error: 'What the check is for brings its own DC' })
  .refine((r) => !r.showDc || !r.purpose || r.purpose.kind === 'disarm', { error: 'A DC shown would tell that there is something to find, and a contest has none' })
  .refine((r) => !r.showDc || r.dc !== undefined || !!r.purpose, { error: 'showDc needs a dc' })
  .refine((r) => r.check.kind !== 'save' || !r.purpose, { error: 'A saving throw finds and disarms nothing' })
  .refine((r) => r.purpose?.kind !== 'contest' || r.purpose.check.kind !== 'save', { error: 'A contest is two ability checks, not a saving throw' })
  .refine((r) => r.check.kind !== 'save' || !r.targets.some((t) => t.helped), { error: 'Help is for an ability check, not a saving throw' })
  .refine((r) => r.purpose?.kind !== 'disarm' || r.targets.length === 1, { error: 'One creature disarms a trap' })
  .refine((r) => r.purpose?.kind !== 'disarm' || (r.check.kind === 'tool' ? isThievesTools(r.check.tool) : r.check.kind === 'skill' && r.check.skill === 'arcana'), { error: "A trap is disarmed with thieves' tools or Intelligence (Arcana)" });
export type CheckRequest = z.infer<typeof CheckRequestSchema>;

/**
 * `check.answer`: one creature's roll, made by the server, with `face`, the d20 rolled at the table, or with `typed`, the
 * total rolled with real dice (validators/typedRoll.ts). `mode` is what the roller picked, for a roll in the app only;
 * `bonus` the DM's alone, for a creature whose bonus the server cannot read. `told`: the keys of the prompt's `offers` that
 * are switched on, what the roller's features do in a situation the app cannot know; one that is not offered counts for
 * nothing. `die`: one the character holds (its sheet's `grantedDice`), added to the roll and used up; a `typed` total holds it already.
 */
export const CheckAnswerSchema = z.object({
  requestId: id,
  creatureId: id,
  face: z.number().int().min(1).max(20).optional(),
  typed: TypedRollSchema.optional(),
  mode: z.enum(['advantage', 'disadvantage'], { error: 'mode must be advantage or disadvantage' }).optional(),
  bonus: z.number().int().min(MIN_BONUS_OVERRIDE).max(MAX_BONUS_OVERRIDE).optional(),
  die: z.object(heldDieFields).strict().optional(),
  told: z.array(z.string().min(1).max(400)).min(1).max(20).optional(),
}).strict()
  .refine((a) => !a.told || !a.mode, { error: 'A situation brings its own advantage: give the mode or the situations, not both' })
  .refine((a) => (a.face === undefined && !a.typed) || !a.mode, { error: 'A d20 rolled at the table is the one that counts: advantage was rolled there' })
  .refine((a) => a.face === undefined || !a.typed, { error: 'Give the d20 or the total, not both' });
export type CheckAnswer = z.infer<typeof CheckAnswerSchema>;

/** `check.close`: the DM ends a request with what was rolled, or with `withdraw` as if it had not been asked. */
export const CheckCloseSchema = z.object({ requestId: id, withdraw: z.boolean().optional() }).strict();
export type CheckClose = z.infer<typeof CheckCloseSchema>;
