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
// A cycle (moments.ts reaches this file), used at call time only.
import { afterDeath, holderOfCharacter } from './moments';

const attunedCount = (sheet: unknown): number => {
  const { inventory } = (sheet ?? {}) as { inventory?: unknown };
  return Array.isArray(inventory) ? inventory.filter((row: { attuned?: unknown } | null) => row?.attuned === true).length : 0;
};

/** Tell of a death, and run what it does for the creatures near (moments.ts): `before` and `after` are the 5E sheet as a write found and left it. Nothing for one that lives or was dead already; the notice only for one attuned to something. Never throws. */
export async function tellDeath(campaignId: string, characterId: string, before: unknown, after: unknown): Promise<void> {
  if (sheetIsDead(before) || !sheetIsDead(after)) return;
  const own = await holderOfCharacter(campaignId, characterId).catch(() => null);
  if (own?.mapId) await afterDeath(getSocketInstance(), campaignId, { token: own.token, mapId: own.mapId });
  const attuned = attunedCount(after);
  if (attuned === 0) return;
  await bestEffort('character.died', () => toGms(getSocketInstance(), campaignId, (s) => s.emit('character.died', { characterId, attuned })));
}
