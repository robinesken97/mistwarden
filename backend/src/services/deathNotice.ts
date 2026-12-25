// Added for Mistwarden on 2026-12-25.
/**
 * "A creature's attunement to an item ends ... if the creature dies" (SRD 5.1, Magic Items, Attunement).
 *
 * `character.died` tells the DMs, and nobody else, that a 5E character attuned to something has just died, and to how many
 * items it was. Nothing is changed: a failure ticked by mistake, or a revival a moment later, would have cost the attunements;
 * the DM ends them on the sheet. Called after the write, by each path that can kill: a save of the sheet, the socket's hit
 * points, a death save.
 */

import { sheetIsDead } from '../utils/rules/hitPoints';
import { bestEffort, getSocketInstance } from '../websocket/utils';
import { toGms } from './itemCurses';

const attunedCount = (sheet: unknown): number => {
  const { inventory } = (sheet ?? {}) as { inventory?: unknown };
  return Array.isArray(inventory) ? inventory.filter((row: { attuned?: unknown } | null) => row?.attuned === true).length : 0;
};

/** Tell of a death: `before` and `after` are the 5E sheet as a write found and left it. Nothing for one that lives, was dead already, or is attuned to nothing. Never throws. */
export async function tellDeath(campaignId: string, characterId: string, before: unknown, after: unknown): Promise<void> {
  const attuned = attunedCount(after);
  if (attuned === 0 || sheetIsDead(before) || !sheetIsDead(after)) return;
  await bestEffort('character.died', () => toGms(getSocketInstance(), campaignId, (s) => s.emit('character.died', { characterId, attuned })));
}
