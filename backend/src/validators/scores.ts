// Added for Mistwarden on 2027-01-01.
/** A campaign's scores: named counters the DM keeps for each member (routes/campaignScores.ts). */

import { z } from 'zod';

export const SCORES_MAX = 20;
export const SCORE_NAME_MAX = 40;
export const SCORE_VALUE_MAX = 999999;

const ScoreSchema = z.object({
  name: z.string().trim().min(1, 'A score needs a name').max(SCORE_NAME_MAX),
  value: z.number().int().min(-SCORE_VALUE_MAX).max(SCORE_VALUE_MAX),
}).strict();
export type Score = z.infer<typeof ScoreSchema>;

/** PUT /api/campaigns/:campaignId/scores/:userId: the member's whole list. */
export const ScoresSchema = z.object({
  scores: z.array(ScoreSchema).max(SCORES_MAX)
    .refine((list) => new Set(list.map((s) => s.name.toLowerCase())).size === list.length, 'Each score needs a different name'),
}).strict();

/** A stored list as it is read: what is no score is left out. */
export const readScores = (stored: unknown): Score[] =>
  (Array.isArray(stored) ? stored : []).flatMap((entry) => { const read = ScoreSchema.safeParse(entry); return read.success ? [read.data] : []; });
