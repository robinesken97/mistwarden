// ============================================
// Request bodies of the experience point routes (routes/campaignXp.ts).
// ============================================

import { z } from 'zod';

export const MAX_XP_TOKENS = 200;
export const MAX_XP_CHARACTERS = 100;
/** The most one request awards, each or in total. */
export const MAX_XP_AWARD = 10_000_000;

const id = z.string().min(1).max(100);
const characterIds = z.array(id).max(MAX_XP_CHARACTERS, `At most ${MAX_XP_CHARACTERS} characters at once`);
const points = z.number().int('Award a whole number of XP').min(1, 'Award 1 XP or more').max(MAX_XP_AWARD, `Award at most ${MAX_XP_AWARD} XP at once`);

/** POST /api/campaigns/:campaignId/xp/preview */
export const XpPreviewSchema = z.object({
  tokenIds: z.array(id).min(1, 'Name at least one token').max(MAX_XP_TOKENS, `At most ${MAX_XP_TOKENS} tokens at once`),
  characterIds: characterIds.optional(),
}).strict();

/** POST /api/campaigns/:campaignId/xp/award */
export const XpAwardSchema = z.object({
  requestId: id,
  characterIds: characterIds.min(1, 'Name at least one character'),
  pointsEach: points.optional(),
  total: points.optional(),
  // The creature tokens this is awarded for: they are marked, and none counts twice.
  tokenIds: z.array(id).max(MAX_XP_TOKENS, `At most ${MAX_XP_TOKENS} tokens at once`).optional(),
}).strict().refine((body) => (body.pointsEach === undefined) !== (body.total === undefined), { message: 'Give either pointsEach or total' });
export type XpAward = z.infer<typeof XpAwardSchema>;
