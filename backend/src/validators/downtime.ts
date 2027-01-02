// Added for Mistwarden on 2026-12-25.
// ============================================
// Request bodies of the days between adventures (routes/campaignDowntime.ts).
// ============================================

import { z } from 'zod';
import { LIFESTYLES, SPELL_SCHOOLS } from '../utils/rules/dayRules';
import { FIFTH_EDITION_SKILLS } from '../utils/rules/fifthEdition';
import { EFFECT_TARGETS_MAX } from './effects';

/** The most days let pass at once. */
export const DOWNTIME_DAYS_MAX = 365;
/** A million gold pieces: no price is higher. */
const PRICE_CP_MAX = 100_000_000;

const id = z.string().min(1).max(100);
const name = z.string().trim().min(1, 'Name what is made or learned').max(100);
/** The days a thing the DM sets the time for may take. */
const daysNeeded = z.number().int().min(1).max(100_000);
const count = z.number().int().min(0).max(1000);

/** The activities with checks, whose numbers SRD 5.1 does not print: all of them are the DM's. */
export const VENTURES = ['carousing', 'sellingItem', 'gambling', 'work', 'religiousService'] as const;
/** The most checks one of them asks for. */
export const VENTURE_CHECKS_MAX = 3;
const checks = z.array(z.object({
  skill: z.enum(FIFTH_EDITION_SKILLS.map((s) => s.key) as [string, ...string[]], { error: 'skill is a skill of the rules' }),
  dc: z.number().int().min(1, 'A DC is 1 to 40').max(40, 'A DC is 1 to 40'),
}).strict()).min(1, 'Name at least one check').max(VENTURE_CHECKS_MAX, `At most ${VENTURE_CHECKS_MAX} checks`);
/** The chance of a complication, in percent. */
const complication = z.number().int().min(0).max(100);

/** What a character does with the days (SRD 5.1, Downtime Activities); `none` lives by its lifestyle alone. */
const activity = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }).strict(),
  z.object({ kind: z.literal('crafting'), name, valueCp: z.number().int().min(1, 'An item to craft needs its market value').max(PRICE_CP_MAX), crafters: z.number().int().min(1).max(100).optional() }).strict(),
  z.object({ kind: z.literal('profession'), organization: z.boolean().optional(), performance: z.boolean().optional() }).strict(),
  z.object({ kind: z.literal('recuperating') }).strict(),
  /** With `checks`, they say how much it brings to light. */
  z.object({ kind: z.literal('researching'), checks: checks.optional(), complication: complication.optional() }).strict(),
  /** `gainCp`: the coins each check passed brings; of an item sold (`name`), its price where every check is passed. */
  z.object({ kind: z.enum(VENTURES), name: name.optional(), checks, costCp: z.number().int().min(0).max(PRICE_CP_MAX), daysNeeded, gainCp: z.number().int().min(0).max(PRICE_CP_MAX), complication }).strict()
    .refine((a) => a.kind !== 'sellingItem' || !!a.name, { path: ['name'], error: 'Name the item to sell' }),
  z.object({ kind: z.literal('training'), name }).strict(),
  /** A spell into a wizard's spellbook; `own`: one's own spell into another book. */
  z.object({ kind: z.literal('copying'), name, level: z.number().int().min(1).max(9), school: z.enum(SPELL_SCHOOLS), own: z.boolean().optional() }).strict(),
  /** SRD 5.1 names no price or time for a magic item: both are the DM's. */
  z.object({ kind: z.literal('magicItem'), name, costCp: z.number().int().min(0).max(PRICE_CP_MAX), daysNeeded }).strict(),
  /** Training for the next level, under the table rule `levelUpTraining`, at the DM's price. */
  z.object({ kind: z.literal('levelTraining'), costCp: z.number().int().min(1, 'Level training has a price').max(PRICE_CP_MAX), daysNeeded }).strict(),
], { error: `activity must be none, crafting, profession, recuperating, researching, training, copying, magicItem, levelTraining, ${VENTURES.join(', ')}` });

const plan = z.object({
  characterId: id,
  lifestyle: z.enum(LIFESTYLES, { error: `lifestyle must be one of ${LIFESTYLES.join(', ')}` }),
  activity,
  /** Hired for all the days. */
  hirelings: z.object({ skilled: count.optional(), untrained: count.optional() }).strict().optional(),
  /** A spell cast for the character, at the DM's price: SRD 5.1 names one for the 1st and 2nd level only. */
  spellService: z.object({ level: z.number().int().min(1).max(9), costCp: z.number().int().min(0).max(PRICE_CP_MAX) }).strict().optional(),
}).strict();
export type DowntimePlan = z.infer<typeof plan>;

const days = {
  days: z.number({ error: `days must be a whole number from 1 to ${DOWNTIME_DAYS_MAX}` }).int().min(1, `days must be a whole number from 1 to ${DOWNTIME_DAYS_MAX}`).max(DOWNTIME_DAYS_MAX, `days must be a whole number from 1 to ${DOWNTIME_DAYS_MAX}`),
  characters: z.array(plan).min(1, 'Name at least one character').max(EFFECT_TARGETS_MAX, `At most ${EFFECT_TARGETS_MAX} characters at once`)
    .refine((list) => new Set(list.map((c) => c.characterId)).size === list.length, { message: 'Name each character once' }),
};

/** POST /api/campaigns/:campaignId/downtime/preview */
export const DowntimePreviewSchema = z.object(days).strict();
export type DowntimePreview = z.infer<typeof DowntimePreviewSchema>;

/** POST /api/campaigns/:campaignId/downtime/apply. `passTime`: the days pass for the campaign too. */
export const DowntimeApplySchema = z.object({ ...days, downtimeId: z.string().min(1).max(64), passTime: z.boolean().optional() }).strict();
export type DowntimeApply = z.infer<typeof DowntimeApplySchema>;
