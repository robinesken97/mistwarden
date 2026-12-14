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
  spell: z.string().trim().min(1).max(100),
  rangeFt: z.number().int().min(0).max(100000).optional(),
  takeAlong: z.array(id).max(TAKE_ALONG_MAX).optional(),
  vanish: z.boolean().optional(),
  override: z.boolean().optional(),
  preview: z.boolean().optional(),
}).strict().refine((d) => new Set(d.takeAlong ?? []).size === (d.takeAlong ?? []).length, { error: 'Name each creature to take along once' });
export type TeleportRequest = z.infer<typeof TeleportSchema>;
