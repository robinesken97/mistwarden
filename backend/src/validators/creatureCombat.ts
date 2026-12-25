// Added for Mistwarden on 2026-12-18.
/**
 * The GM's requests about a stat block creature in combat
 * (websocket/handlers/creatureCombat.ts; services/creatureCombat.ts).
 */

import { z } from 'zod';
import { CREATURE_COUNT_MAX } from '../utils/creatureState';

const id = z.string().min(1).max(100);
/** An entry's key: its name without its counting note, as a stat block entry's name is bounded. */
const key = z.string().trim().min(1).max(200);
const used = z.number().int().min(0).max(CREATURE_COUNT_MAX);
const step = z.union([z.literal(1), z.literal(-1)]);

/** `token.creature.get`: the GM's view of one creature. */
export const TokenCreatureGetSchema = z.object({ mapId: id, tokenId: id }).strict();

/** `token.creature.update`: one or more changes by hand, made together. */
export const TokenCreatureUpdateSchema = z.object({
  mapId: id,
  tokenId: id,
  recharge: z.object({ key, ready: z.boolean(), rolled: z.number().int().min(1).max(6).optional() }).strict().optional(),
  legendary: z.union([z.object({ spend: key }).strict(), z.object({ used }).strict(), z.object({ step }).strict()]).optional(),
  legendaryMax: z.number().int().min(1).max(CREATURE_COUNT_MAX).nullable().optional(),
  resistance: z.union([z.object({ spend: z.literal(true) }).strict(), z.object({ used }).strict(), z.object({ step }).strict()]).optional(),
  daily: z.union([z.object({ key, used }).strict(), z.object({ key, step }).strict()]).optional(),
  slot: z.union([z.object({ level: z.number().int().min(1).max(9), used }).strict(), z.object({ level: z.number().int().min(1).max(9), step }).strict()]).optional(),
  spell: z.union([z.object({ key, used }).strict(), z.object({ key, step }).strict()]).optional(),
  clearDamage: z.literal(true).optional(),
  // A name of its Shapechanger trait, or null for the true form (utils/creatureForms.ts).
  form: z.string().trim().min(1).max(100).nullable().optional(),
}).strict().refine(
  (u) => u.recharge !== undefined || u.legendary !== undefined || u.legendaryMax !== undefined || u.resistance !== undefined || u.daily !== undefined || u.slot !== undefined || u.spell !== undefined || u.clearDamage !== undefined || u.form !== undefined,
  { message: 'Nothing to change: send recharge, legendary, legendaryMax, resistance, daily, slot, spell, clearDamage or form' },
);
export type TokenCreatureUpdate = z.infer<typeof TokenCreatureUpdateSchema>;
