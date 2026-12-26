// Added for Mistwarden on 2026-12-25.
/** The requests of websocket/handlers/turnUndead.ts (services/turnUndead.ts). */

import { z } from 'zod';
import { WEAKNESSES } from '../utils/rules/creatureTraits';

const id = z.string().min(1).max(100);

/** `undead.turn`: the cleric's token, on its map; `feature` for a paladin's Turn the Unholy instead of Turn Undead. */
export const UndeadTurnSchema = z.object({ mapId: id, tokenId: id, feature: z.enum(['Turn Undead', 'Turn the Unholy']).optional() }).strict();
export type UndeadTurn = z.infer<typeof UndeadTurnSchema>;

/** `undead.turn.resolve`: the DM answers the card; `leaveOut` names creatures of it that neither see nor hear the cleric. */
export const UndeadTurnResolveSchema = z.object({
  id, choice: z.enum(['resolve', 'skip']), leaveOut: z.array(id).max(500).optional(),
}).strict();
export type UndeadTurnResolve = z.infer<typeof UndeadTurnResolveSchema>;

/** `undead.weakness`: what befalls one creature. */
export const UndeadWeaknessSchema = z.object({ mapId: id, tokenId: id, weakness: z.enum(WEAKNESSES) }).strict();
export type UndeadWeakness = z.infer<typeof UndeadWeaknessSchema>;
