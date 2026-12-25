/** The DM's event for a creature that is out of breath (websocket/handlers/suffocating.ts). */

import { z } from 'zod';

/** `breath.out`: the creature on this token has no air left. */
export const BreathOutSchema = z.object({ tokenId: z.string().min(1).max(100) }).strict();
export type BreathOut = z.infer<typeof BreathOutSchema>;
