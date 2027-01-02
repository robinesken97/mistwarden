// Added for Mistwarden on 2027-01-02.
/** The events of siege weapons (services/siege.ts). */

import { z } from 'zod';
import { typedFaces } from './typedRoll';

const tokenId = z.string({ error: 'Token not found' }).min(1).max(100);
const mapId = z.uuid({ error: 'Map not found' });
const coordinate = z.number().finite().min(-1_000_000).max(1_000_000);

/**
 * `siege.step`: the next step of a weapon. `step`: how many the sender sees done, so that two presses are no two steps.
 * `crewTokenId`: who takes it, beside the weapon; the DM may leave it out. Firing names its `target`; `cover` as in
 * `combat.request`. Real dice: `typed` the d20s as thrown, `typedDamage` what the damage dice of a save showed. `ask` only
 * answers what would be rolled.
 */
export const SiegeStepSchema = z.object({
  mapId,
  tokenId,
  crewTokenId: tokenId.optional(),
  step: z.number().int().min(0).max(5),
  target: z.union([
    z.object({ tokenId }).strict(),
    z.object({ wallId: z.uuid({ error: 'Wall segment not found' }) }).strict(),
    z.object({ point: z.object({ x: coordinate, y: coordinate }).strict() }).strict(),
  ], { error: 'A target is a token, a wall or a point' }).optional(),
  cover: z.enum(['half', 'threeQuarters']).optional(),
  typed: typedFaces.optional(),
  typedDamage: z.array(z.number().int().min(-10_000).max(10_000)).min(1).max(8).optional(),
  ask: z.boolean().optional(),
  spend: z.boolean().optional(),
  requestId: z.string().min(1).max(100).optional(),
}, { error: 'Token not found' }).strict();
export type SiegeStepRequest = z.infer<typeof SiegeStepSchema>;

/** `siege.undo`: the last step of a weapon taken back. */
export const SiegeUndoSchema = z.object({ mapId, tokenId }, { error: 'Token not found' }).strict();
export type SiegeUndo = z.infer<typeof SiegeUndoSchema>;
