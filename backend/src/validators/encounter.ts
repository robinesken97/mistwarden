// Added for Mistwarden on 2026-12-26.
/**
 * The encounter table an administrator stores, and the body of a rating
 * (routes/campaignEncounter.ts). The app ships no table: the shape is all it
 * knows, the numbers are the administrator's.
 */

import { z } from 'zod';
import { MAX_XP_CHARACTERS, MAX_XP_TOKENS } from './xp';

export const ENCOUNTER_LEVELS = 20;
export const ENCOUNTER_STEPS = 4;
/** Factors are read to three decimals, so a product is exact. */
export const FACTOR_SCALE = 1000;
export const MAX_ENCOUNTER_COUNT = 500;

const LIMITS = { rungs: 30, ranges: 50, xp: 100_000_000, factor: 1000, size: 1000 } as const;

const xp = z.number().int().min(1).max(LIMITS.xp);
const size = z.number().int().min(1).max(LIMITS.size);
/** `to` null: open to the top. */
const range = { from: size, to: size.nullable() };

const factor = z.number().min(1 / FACTOR_SCALE).max(LIMITS.factor)
  .refine((n) => Math.abs(n * FACTOR_SCALE - Math.round(n * FACTOR_SCALE)) < 1e-6, { message: 'A factor has at most three decimals' });

const rising = (list: readonly number[]) => list.every((n, i) => i === 0 || n > list[i - 1]);

export const EncounterTableSchema = z.object({
  /** The names of the four steps, the lowest first. */
  steps: z.array(z.string().trim().min(1).max(60)).length(ENCOUNTER_STEPS),
  /** By character level, 1 to 20 in order: the adjusted XP at which each step begins, for one character. */
  thresholds: z.array(z.array(xp).length(ENCOUNTER_STEPS).refine(rising, { message: 'The four thresholds of a level rise' })).length(ENCOUNTER_LEVELS),
  /** The ladder: the factors the raw XP may be multiplied by, rising. A rung may be one only a party size reaches. */
  factors: z.array(factor).min(1).max(LIMITS.rungs).refine(rising, { message: 'The factors rise' }),
  /** How many creatures stand on which rung (its place in `factors`, from 0): every number from 1 up, once. */
  counts: z.array(z.object({ ...range, rung: z.number().int().min(0) }).strict()).min(1).max(LIMITS.ranges),
  /** Party sizes that move the rung down (negative) or up; a size not named moves nothing. */
  partySizes: z.array(z.object({ ...range, shift: z.number().int().min(-LIMITS.rungs).max(LIMITS.rungs).refine((n) => n !== 0, { message: 'A shift moves at least one rung' }) }).strict()).max(LIMITS.ranges).default([]),
  /** By character level, 1 to 20 in order: the adjusted XP one character can take in a day. */
  dayBudget: z.array(xp).length(ENCOUNTER_LEVELS).optional(),
}).strict().superRefine((table, ctx) => {
  const issue = (path: Array<string | number>, message: string) => ctx.addIssue({ code: 'custom', path, message });
  for (const key of ['counts', 'partySizes'] as const) {
    let next = 1;
    table[key].forEach((r, i) => {
      if (r.to !== null && r.to < r.from) issue([key, i, 'to'], 'A range ends at or after its start');
      if (r.from < next) issue([key, i, 'from'], 'The ranges rise and do not overlap');
      else if (key === 'counts' && r.from > next) issue([key, i, 'from'], `No range holds ${next}`);
      next = r.to === null ? Infinity : r.to + 1;
    });
    if (key === 'counts' && next !== Infinity) issue([key, table.counts.length - 1, 'to'], 'The last range is open (null)');
  }
  table.counts.forEach((r, i) => { if (r.rung >= table.factors.length) issue(['counts', i, 'rung'], 'The ladder has no such rung'); });
});
export type EncounterTableData = z.infer<typeof EncounterTableSchema>;

const id = z.string().min(1).max(100);
/** Leaves the creature out of the number the factor is read by; its XP counts. */
const leftOut = z.boolean().optional();

/** POST /api/campaigns/:campaignId/encounter/rate */
export const EncounterRateSchema = z.object({
  tokens: z.array(z.object({ tokenId: id, leftOut }).strict()).max(MAX_XP_TOKENS, `At most ${MAX_XP_TOKENS} tokens at once`).default([])
    .refine((list) => new Set(list.map((t) => t.tokenId)).size === list.length, { message: 'Name each token once' }),
  creatures: z.array(z.object({ creatureId: id, count: z.number().int().min(1).max(MAX_ENCOUNTER_COUNT).default(1), leftOut }).strict()).max(MAX_XP_TOKENS, `At most ${MAX_XP_TOKENS} creatures at once`).default([]),
  /** The party; the campaign's characters where absent. */
  characterIds: z.array(id).min(1, 'Name at least one character').max(MAX_XP_CHARACTERS, `At most ${MAX_XP_CHARACTERS} characters at once`).optional(),
}).strict().refine((body) => body.tokens.length + body.creatures.length > 0, { message: 'Name at least one creature' });
export type EncounterRate = z.infer<typeof EncounterRateSchema>;
