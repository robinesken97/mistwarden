// Added for Mistwarden on 2026-12-18.
/**
 * The GM's requests about a stat block creature in combat
 * (websocket/handlers/creatureCombat.ts; services/creatureCombat.ts).
 */

import { z } from 'zod';
import { CREATURE_COUNT_MAX } from '../utils/creatureState';

const id = z.string().min(1).max(100);
/** An entry's key: its name without its notes, as a stat block entry's name is bounded. */
const key = z.string().trim().min(1).max(200);
const used = z.number().int().min(0).max(CREATURE_COUNT_MAX);

/** `token.creature.get`: the GM's view of one creature. */
export const TokenCreatureGetSchema = z.object({ mapId: id, tokenId: id }).strict();

/** `token.creature.update`: one or more changes by hand, made together. */
export const TokenCreatureUpdateSchema = z.object({
  mapId: id,
  tokenId: id,
  recharge: z.object({ key, ready: z.boolean() }).strict().optional(),
  legendary: z.union([z.object({ spend: key }).strict(), z.object({ used }).strict()]).optional(),
  legendaryMax: z.number().int().min(1).max(CREATURE_COUNT_MAX).nullable().optional(),
  resistance: z.union([z.object({ spend: z.literal(true) }).strict(), z.object({ used }).strict()]).optional(),
  daily: z.object({ key, used }).strict().optional(),
  clearDamage: z.literal(true).optional(),
}).strict().refine(
  (u) => u.recharge !== undefined || u.legendary !== undefined || u.legendaryMax !== undefined || u.resistance !== undefined || u.daily !== undefined || u.clearDamage !== undefined,
  { message: 'Nothing to change: send recharge, legendary, legendaryMax, resistance, daily or clearDamage' },
);
export type TokenCreatureUpdate = z.infer<typeof TokenCreatureUpdateSchema>;
