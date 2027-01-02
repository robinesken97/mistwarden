// Added for Mistwarden on 2027-01-02.
/** The DM's word on a fall (services/landing.ts, websocket/handlers/falls.ts). */

import { z } from 'zod';
import { FALL_MAX_DICE } from '../utils/movementCost';

const id = z.string().min(1).max(100);
const wrong = { error: `The total is a whole number from 1 to ${FALL_MAX_DICE * 6}` };
/** The dice rolled at the table: what they show together. */
const typed = z.object({ total: z.number(wrong).int(wrong).min(1, wrong).max(FALL_MAX_DICE * 6, wrong) }).strict().optional();

/**
 * `token.fall`, one of:
 * - `{ fallId, typed? }`: land a fall the server told of;
 * - `{ mapId, tokenId, feet?, typed? }`: a fall by hand, of its height above the ground where `feet` is left out;
 * - `{ undo }`: take back the fall of this id.
 */
export const TokenFallSchema = z.union([
  z.object({ fallId: id, typed }).strict(),
  z.object({ undo: id }).strict(),
  z.object({ mapId: id, tokenId: id, feet: z.number().int().min(1).max(100_000).optional(), typed }).strict(),
], { error: 'Name a fall, or the map and the token that falls' });
export type TokenFall = z.infer<typeof TokenFallSchema>;

/**
 * `token.unseat` (services/unseating.ts), one of:
 * - `{ id }`: bring down the rider the server told of;
 * - `{ undo }`: put a rider back that came off;
 * - `{ mapId, tokenId, prone? }`: a rider off its mount by hand, prone unless `prone` is false; with `save` it is asked for the save instead.
 */
export const TokenUnseatSchema = z.union([
  z.object({ id }).strict(),
  z.object({ undo: id }).strict(),
  z.object({ mapId: id, tokenId: id, prone: z.boolean().optional(), save: z.literal(true).optional() }).strict(),
], { error: 'Name the rider and its map, or what to take back' });
export type TokenUnseat = z.infer<typeof TokenUnseatSchema>;
