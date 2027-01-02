// Added for Mistwarden on 2026-12-26.
/** The payloads of finding and disarming traps (services/trapDetection.ts). */

import { z } from 'zod';

export const TRAP_NOT_FOUND = 'That trap is not on this map';
const areaId = z.uuid({ error: TRAP_NOT_FOUND });
const tokenId = z.string({ error: 'Name a creature on the map' }).min(1, { error: 'Name a creature on the map' }).max(100, { error: 'Name a creature on the map' });

/** `trap.notice`: who would notice this trap in passing. */
export const TrapNoticeSchema = z.object({ areaId }, { error: TRAP_NOT_FOUND }).strict();
export type TrapNotice = z.infer<typeof TrapNoticeSchema>;

export const DOOR_NOT_SECRET = 'That is no secret door on this map';

/** `door.notice`: who would notice this secret door in passing. */
export const DoorNoticeSchema = z.object({ mapId: z.uuid({ error: DOOR_NOT_SECRET }), wallId: z.uuid({ error: DOOR_NOT_SECRET }) }, { error: DOOR_NOT_SECRET }).strict();
export type DoorNotice = z.infer<typeof DoorNoticeSchema>;

/** `trap.state`: hide or show a trap, arm or disarm it. */
export const TrapStateSchema = z.object({ areaId, hidden: z.boolean().optional(), disabled: z.boolean().optional() }, { error: TRAP_NOT_FOUND }).strict()
  .refine((d) => d.hidden !== undefined || d.disabled !== undefined, { error: 'Say whether the trap is hidden or disabled' });
export type TrapState = z.infer<typeof TrapStateSchema>;

/** `trap.disarm`: the total of a check to disarm or dispel a trap; with `setsOff` a failure sets it off at the creature. */
export const TrapDisarmSchema = z.object({
  areaId,
  tokenId,
  total: z.number({ error: 'The total is a whole number' }).int({ error: 'The total is a whole number' }).min(-20, { error: 'The total is from -20 to 100' }).max(100, { error: 'The total is from -20 to 100' }),
  how: z.enum(['tools', 'arcana', 'dispel'], { error: 'Disarm by tools, arcana or dispel' }),
  setsOff: z.boolean().default(false),
  /** Sent twice with one id, by whichever DM, it is done once. That of the asked check it comes from, as `outcome.disarm` has it. */
  requestId: z.string().min(1).max(100).optional(),
}, { error: TRAP_NOT_FOUND }).strict();
export type TrapDisarm = z.infer<typeof TrapDisarmSchema>;

/** `trap.sense`: Find Traps cast by this creature. */
export const TrapSenseSchema = z.object({ tokenId }, { error: 'Name a creature on the map' }).strict();
export type TrapSense = z.infer<typeof TrapSenseSchema>;
