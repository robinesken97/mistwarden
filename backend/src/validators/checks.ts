// Added for Mistwarden on 2026-12-25.
/** The payload of a skill check the server works out (services/stealth.ts rollCheck). */

import { z } from 'zod';
import { FIFTH_EDITION_SKILLS, MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE } from '../utils/rules/fifthEdition';

const id = z.string().min(1).max(100);

/**
 * `check.roll`: a check for a token on the map shown with one of the eighteen skills (their keys, `sleightOfHand`). `mode` is what
 * the roller picked. `targetTokenId` is what a Perception check looks at; a check by ear names none. A
 * Medicine check names whom it stabilizes (services/unconsciousStates.ts firstAid). The DM's alone: `secret`, and
 * `bonus` for a creature whose bonus the server cannot read.
 */
export const CheckRollSchema = z.object({
  tokenId: id,
  skill: z.string().refine((s) => FIFTH_EDITION_SKILLS.some((k) => k.key === s), { error: 'skill must be one of the 5E skills' }),
  targetTokenId: id.optional(),
  mode: z.enum(['advantage', 'disadvantage'], { error: 'mode must be advantage or disadvantage' }).optional(),
  secret: z.boolean().optional(),
  bonus: z.number().int().min(MIN_BONUS_OVERRIDE).max(MAX_BONUS_OVERRIDE).optional(),
}).strict();
export type CheckRoll = z.infer<typeof CheckRollSchema>;
