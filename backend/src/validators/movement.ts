// Added for Mistwarden on 2026-12-14 (C-p08).
/**
 * Movement payloads: a map's difficult squares (PUT /maps/:id
 * `difficultCells`) and `token.teleport` (services/teleport.ts).
 */

import { z } from 'zod';

const id = z.string().min(1).max(100);
const cell = z.object({ x: z.number().int().min(0).max(10000), y: z.number().int().min(0).max(10000) }).strict();

/** The most difficult squares one map holds. */
export const DIFFICULT_CELLS_MAX = 20000;

/** A map's difficult squares, as the GM paints them: whole grid cells, x from the left and y from the bottom, as token positions count. */
export const DifficultCellsSchema = z.array(cell).max(DIFFICULT_CELLS_MAX, { error: `At most ${DIFFICULT_CELLS_MAX} difficult squares on one map` });
export type DifficultCells = z.infer<typeof DifficultCellsSchema>;

/** The most creatures one teleport takes along (Teleport, SRD 5.1: up to eight willing creatures). */
export const TAKE_ALONG_MAX = 8;

/**
 * `token.teleport`: move a token by a spell, with no path between.
 * - `spell`: the spell's name. Misty Step and Dimension Door are known (services/teleport.ts TELEPORT_SPELLS); another needs `rangeFt`.
 * - `takeAlong`: willing creatures within 5 feet that arrive beside it, as many as the spell allows.
 * - `vanish`: the token is hidden until its next turn starts (in a fight only).
 * - `override`: the DM confirms it although a wall blocks the line of sight.
 * - `preview`: only check, move nothing; the answer's `check` says what a teleport there would meet.
 */
export const TeleportSchema = z.object({
  tokenId: id,
  mapId: id,
  to: z.object({ x: z.number(), y: z.number() }).strict(),
  /** With `spell` naming a feature of the token's sheet: which of its teleports (services/featureTeleport.ts). `takeAlong` names the creature one that moves another takes. */
  feature: z.number().int().min(0).max(9).optional(),
  requestId: z.string().min(1).max(100).optional(),
  spell: z.string().trim().min(1).max(100),
  rangeFt: z.number().int().min(0).max(100000).optional(),
  takeAlong: z.array(id).max(TAKE_ALONG_MAX).optional(),
  vanish: z.boolean().optional(),
  override: z.boolean().optional(),
  preview: z.boolean().optional(),
}).strict().refine((d) => new Set(d.takeAlong ?? []).size === (d.takeAlong ?? []).length, { error: 'Name each creature to take along once' });
export type TeleportRequest = z.infer<typeof TeleportSchema>;

/** `token.move.end` `drag`: the grappled creatures the moved token takes along (services/drag.ts). */
export const DragSchema = z.array(id).min(1).max(TAKE_ALONG_MAX).refine((ids) => new Set(ids).size === ids.length, { error: 'Name each creature to drag once' });

/** The most feet one push or pull moves a token. */
export const FORCED_MOVE_MAX_FT = 1000;

/**
 * `token.push`: forced movement (services/forcedMove.ts). The token is moved
 * `feet` away from (`away`) or toward (`toward`) the centre of `fromTokenId`,
 * or the point `from` in map pixels; exactly one of the two.
 * - `source`: what moves it, for the chat's line ("Thunderwave", "Shove").
 * - `eventId`: the resolved combat event that grants the push (services/pushGrants.ts):
 *   the server checks the spell, the target's outcome, the feet, the direction and the
 *   origin (its caster), and that it is made once.
 * - `preview`: only walk it, move nothing; the answer says where it would stop.
 */
export const ForcedMoveSchema = z.object({
  tokenId: id,
  mapId: id,
  fromTokenId: id.optional(),
  from: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
  feet: z.number().int().min(1, { error: 'Push or pull at least 1 foot.' }).max(FORCED_MOVE_MAX_FT, { error: `Push or pull at most ${FORCED_MOVE_MAX_FT} feet.` }),
  direction: z.enum(['away', 'toward'], { error: 'Push away or pull toward.' }),
  source: z.string().trim().min(1).max(100).optional(),
  eventId: id.optional(),
  preview: z.boolean().optional(),
}).strict().refine((d) => (d.fromTokenId === undefined) !== (d.from === undefined), { error: 'Name the creature or the point it is pushed from, one of the two.' });
export type ForcedMoveRequest = z.infer<typeof ForcedMoveSchema>;

/**
 * `area.move`: an area its caster moves (Flaming Sphere, services/areaMove.ts) to the square under `to`, in map
 * pixels, along a straight line. `preview`: only walk it; the answer says where it would stop and whom it would ram.
 */
export const AreaMoveSchema = z.object({
  mapId: id,
  areaId: id,
  to: z.object({ x: z.number().finite(), y: z.number().finite() }).strict(),
  preview: z.boolean().optional(),
}).strict();
export type AreaMoveRequest = z.infer<typeof AreaMoveSchema>;
